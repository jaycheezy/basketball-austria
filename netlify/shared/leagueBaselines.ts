import {
  encodeZlibBase64Url,
  fetchSportradarJson,
  parseFixtureStatus,
  type EdgeLeague,
  type FixtureStatusLike,
} from './sportradar.ts';

const API_BASE = 'https://embed-api.eui.connect.sportradar.com/v1/embed';

export const BASELINE_ZONE_IDS = [
  'paint',
  'rim',
  'mid_left',
  'mid_center',
  'mid_right',
  'three_corner_l',
  'three_corner_r',
  'three_wing_l',
  'three_top',
  'three_wing_r',
] as const;

export type BaselineZoneId = (typeof BASELINE_ZONE_IDS)[number];

/** [attempts, made] */
export type ZoneCountPair = [number, number];

export type ZoneCountRecord = Record<BaselineZoneId, ZoneCountPair>;

export interface ProvisionalFixtureMeta {
  checkedAt: string;
  checks: number;
  shots: number;
}

export interface TeamBoxProvisionalMeta {
  checkedAt: string;
  checks: number;
}

/**
 * Additive season box-score totals for one team (offense + allowed) across finished games.
 * Used to compute Pace, ORtg, DRtg, Net Rating, Four Factors, and league percentiles.
 */
export interface TeamSeasonBoxTotals {
  games: number;
  minutes: number;
  pts: number;
  fg2m: number;
  fg2a: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  orb: number;
  drb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  oppPts: number;
  oppFg2m: number;
  oppFg2a: number;
  oppFg3m: number;
  oppFg3a: number;
  oppFtm: number;
  oppFta: number;
  oppOrb: number;
  oppDrb: number;
  oppTov: number;
}

export interface LeagueBaselineSnapshot {
  version: 1;
  leagueKey: string;
  leagueSlug: string;
  websiteId: string;
  seasonId: string;
  updatedAt: string;
  gamesCount: number;
  finishedGamesTotal: number;
  totalShots: number;
  processedFixtureIds: string[];
  provisionalFixtures?: Record<string, ProvisionalFixtureMeta>;
  zones: ZoneCountRecord;
  byTeam: Record<string, ZoneCountRecord>;
  teamBoxGamesCount?: number;
  teamBoxProcessedIds?: string[];
  teamBoxProvisionalFixtures?: Record<string, TeamBoxProvisionalMeta>;
  teamBox?: Record<string, TeamSeasonBoxTotals>;
}

const MIN_COMPLETE_GAME_SHOTS = 20;
const MIN_COMPLETE_TEAM_FGA = 10;
const PROVISIONAL_RECHECK_MS = 3 * 60 * 60 * 1000; // 3 hours
const PROVISIONAL_MAX_CHECKS = 6;

export function createEmptyTeamBoxTotals(): TeamSeasonBoxTotals {
  return {
    games: 0,
    minutes: 0,
    pts: 0,
    fg2m: 0,
    fg2a: 0,
    fg3m: 0,
    fg3a: 0,
    ftm: 0,
    fta: 0,
    orb: 0,
    drb: 0,
    ast: 0,
    stl: 0,
    blk: 0,
    tov: 0,
    pf: 0,
    oppPts: 0,
    oppFg2m: 0,
    oppFg2a: 0,
    oppFg3m: 0,
    oppFg3a: 0,
    oppFtm: 0,
    oppFta: 0,
    oppOrb: 0,
    oppDrb: 0,
    oppTov: 0,
  };
}

function cloneTeamBoxTotals(src: TeamSeasonBoxTotals): TeamSeasonBoxTotals {
  return { ...createEmptyTeamBoxTotals(), ...src };
}

export function createEmptyZoneCounts(): ZoneCountRecord {
  const out = {} as ZoneCountRecord;
  for (const id of BASELINE_ZONE_IDS) {
    out[id] = [0, 0];
  }
  return out;
}

function cloneZoneCounts(src: ZoneCountRecord): ZoneCountRecord {
  const out = {} as ZoneCountRecord;
  for (const id of BASELINE_ZONE_IDS) {
    const pair = src[id];
    out[id] = pair ? [pair[0], pair[1]] : [0, 0];
  }
  return out;
}

/**
 * Exact same FIBA half-court normalization and zone classification as src/seasonShots.ts & src/shotZones.ts.
 */
function classifyRawShot(
  x: number,
  y: number,
  isThree: boolean
): BaselineZoneId {
  const fold = x > 50;
  const normX = fold ? 100 - x : x;
  const normY = fold ? 100 - y : y;

  const svgX = Math.max(4, Math.min(146, normY * 1.5));
  const svgY = Math.max(4, Math.min(136, normX * 2.8));

  const dx = svgX - 75;
  const dy = svgY - 15.75;
  const dist = Math.hypot(dx, dy);
  const angle = (Math.atan2(dx, dy) * 180) / Math.PI;

  if (!isThree) {
    if (dist <= 16) return 'rim';
    if (svgX >= 50.5 && svgX <= 99.5 && svgY <= 58) return 'paint';
    if (angle < -28) return 'mid_left';
    if (angle > 28) return 'mid_right';
    return 'mid_center';
  }

  if (svgY <= 29.9 && (svgX <= 30 || svgX >= 120)) {
    return svgX < 75 ? 'three_corner_l' : 'three_corner_r';
  }
  if (dy <= 0) return 'three_top';
  if (angle < -24) return 'three_wing_l';
  if (angle > 24) return 'three_wing_r';
  return 'three_top';
}

interface RawFixtureItem {
  fixtureId?: string;
  status?: FixtureStatusLike;
}

interface RawPbpEvent {
  eventId?: string | null;
  eventType?: string | null;
  entityId?: string | null;
  success?: boolean | null;
  x?: number | null;
  y?: number | null;
}

interface RawEntityStats {
  minutes?: string | null;
  points?: number | null;
  pointsTwoMade?: number | null;
  pointsTwoAttempted?: number | null;
  pointsThreeMade?: number | null;
  pointsThreeAttempted?: number | null;
  freeThrowsMade?: number | null;
  freeThrowsAttempted?: number | null;
  rebounds?: number | null;
  reboundsOffensive?: number | null;
  reboundsDefensive?: number | null;
  assists?: number | null;
  steals?: number | null;
  blocks?: number | null;
  turnovers?: number | null;
  foulsTotal?: number | null;
}

interface RawFixtureDetail {
  seasonId?: string;
  banner?: {
    season?: { id?: string };
  };
  fixture?: {
    fixtureId?: string;
    seasonId?: string;
    status?: FixtureStatusLike;
    competitors?: Array<{
      entityId?: string;
      isHome?: boolean;
      score?: string | number | null;
    }>;
    profile?: {
      numberOfPeriods?: number;
      periodLength?: number;
      overtimeLength?: number;
    };
  };
  periodData?: Array<{
    periodId?: number;
    isOvertime?: boolean;
    started?: boolean;
    ended?: boolean;
    durationMinutes?: number;
    teamScore?: Record<string, number>;
    events?: RawPbpEvent[];
  }>;
  statistics?: {
    data?: {
      base?: {
        home?: { entity?: RawEntityStats };
        away?: { entity?: RawEntityStats };
      };
      advanced?: {
        home?: { entity?: RawEntityStats };
        away?: { entity?: RawEntityStats };
      };
    };
  };
}

interface SideBoxNumbers {
  pts: number;
  fg2m: number;
  fg2a: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  orb: number;
  drb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
}

function readNonNegNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return null;
}

function parseIsoDurationMinutes(raw?: string | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
  if (!match) return null;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  const totalMin = h * 60 + m + s / 60;
  return totalMin > 0 ? totalMin : null;
}

function inferGameMinutes(detail: RawFixtureDetail, homeEntity?: RawEntityStats): number {
  const regPeriods = detail.fixture?.profile?.numberOfPeriods || 4;
  const regLen = detail.fixture?.profile?.periodLength || 10;
  const otLen = detail.fixture?.profile?.overtimeLength || 5;
  const baseRegMinutes = regPeriods * regLen;

  const periods = detail.periodData || [];
  if (periods.length > 0) {
    let total = 0;
    let counted = 0;
    for (const p of periods) {
      if (p.started === false && !p.ended && !p.teamScore && !(p.events && p.events.length)) {
        continue;
      }
      const isOt = Boolean(p.isOvertime || (p.periodId != null && p.periodId > regPeriods));
      const dur =
        typeof p.durationMinutes === 'number' && p.durationMinutes > 0
          ? p.durationMinutes
          : isOt
          ? otLen
          : regLen;
      total += dur;
      counted += 1;
    }
    if (counted >= regPeriods && total >= baseRegMinutes) {
      return Math.round(total);
    }
  }

  const teamMins = parseIsoDurationMinutes(homeEntity?.minutes);
  if (teamMins != null && teamMins >= 150) {
    // 5 players on court -> divide total team player-minutes by 5 and snap to FIBA 5-min increments
    const gameMin = Math.round(teamMins / 5 / 5) * 5;
    if (gameMin >= baseRegMinutes) return gameMin;
  }

  return baseRegMinutes;
}

function parseSideBox(
  entity: RawEntityStats | undefined,
  competitorScore?: string | number | null
): SideBoxNumbers | null {
  if (!entity) return null;
  const fg2m = readNonNegNumber(entity.pointsTwoMade);
  const fg2a = readNonNegNumber(entity.pointsTwoAttempted);
  const fg3m = readNonNegNumber(entity.pointsThreeMade);
  const fg3a = readNonNegNumber(entity.pointsThreeAttempted);
  if (fg2m == null || fg2a == null || fg3m == null || fg3a == null) return null;

  const fga = fg2a + fg3a;
  if (fga < MIN_COMPLETE_TEAM_FGA || fg2m > fg2a || fg3m > fg3a) return null;

  const ftm = readNonNegNumber(entity.freeThrowsMade) ?? 0;
  const fta = readNonNegNumber(entity.freeThrowsAttempted) ?? 0;
  if (ftm > fta) return null;

  const orb = readNonNegNumber(entity.reboundsOffensive) ?? 0;
  const drb = readNonNegNumber(entity.reboundsDefensive) ?? 0;
  const ast = readNonNegNumber(entity.assists) ?? 0;
  const stl = readNonNegNumber(entity.steals) ?? 0;
  const blk = readNonNegNumber(entity.blocks) ?? 0;
  const tov = readNonNegNumber(entity.turnovers) ?? 0;
  const pf = readNonNegNumber(entity.foulsTotal) ?? 0;

  const derivedPts = fg2m * 2 + fg3m * 3 + ftm;
  const pts =
    readNonNegNumber(entity.points) ??
    readNonNegNumber(competitorScore) ??
    derivedPts;

  return { pts, fg2m, fg2a, fg3m, fg3a, ftm, fta, orb, drb, ast, stl, blk, tov, pf };
}

function extractFixtureTeamBox(
  fid: string,
  detail: RawFixtureDetail | null,
  expectedSeasonId?: string
): {
  homeId: string;
  awayId: string;
  minutes: number;
  home: SideBoxNumbers;
  away: SideBoxNumbers;
} | null {
  if (!detail) return null;
  if (detail.fixture?.fixtureId && detail.fixture.fixtureId !== fid) return null;
  if (detail.fixture?.status && !parseFixtureStatus(detail.fixture.status).finished) {
    return null;
  }

  if (expectedSeasonId) {
    const reportedSeasons = [
      detail.seasonId,
      detail.fixture?.seasonId,
      detail.banner?.season?.id,
    ].filter((s): s is string => Boolean(s));
    if (reportedSeasons.some((s) => s !== expectedSeasonId)) {
      return null;
    }
  }

  const comps = detail.fixture?.competitors || [];
  const homeComp = comps.find((c) => c.isHome === true);
  const awayComp = comps.find((c) => c.isHome === false);
  if (
    !homeComp?.entityId ||
    !awayComp?.entityId ||
    homeComp.entityId === awayComp.entityId
  ) {
    return null;
  }

  const statRoot = detail.statistics?.data?.advanced || detail.statistics?.data?.base;
  if (!statRoot?.home?.entity || !statRoot?.away?.entity) return null;

  const home = parseSideBox(statRoot.home.entity, homeComp.score);
  const away = parseSideBox(statRoot.away.entity, awayComp.score);
  if (!home || !away) return null;

  const minutes = inferGameMinutes(detail, statRoot.home.entity);
  return {
    homeId: homeComp.entityId,
    awayId: awayComp.entityId,
    minutes,
    home,
    away,
  };
}

function accumulateSideIntoTeamBox(
  target: TeamSeasonBoxTotals,
  own: SideBoxNumbers,
  opp: SideBoxNumbers,
  minutes: number
): void {
  target.games += 1;
  target.minutes += minutes;
  target.pts += own.pts;
  target.fg2m += own.fg2m;
  target.fg2a += own.fg2a;
  target.fg3m += own.fg3m;
  target.fg3a += own.fg3a;
  target.ftm += own.ftm;
  target.fta += own.fta;
  target.orb += own.orb;
  target.drb += own.drb;
  target.ast += own.ast;
  target.stl += own.stl;
  target.blk += own.blk;
  target.tov += own.tov;
  target.pf += own.pf;
  target.oppPts += opp.pts;
  target.oppFg2m += opp.fg2m;
  target.oppFg2a += opp.fg2a;
  target.oppFg3m += opp.fg3m;
  target.oppFg3a += opp.fg3a;
  target.oppFtm += opp.ftm;
  target.oppFta += opp.fta;
  target.oppOrb += opp.orb;
  target.oppDrb += opp.drb;
  target.oppTov += opp.tov;
}

export async function fetchLeagueFinishedFixtureIds(
  websiteId: string,
  seasonId?: string,
  timeoutMs = 5000
): Promise<{ seasonId: string; finishedIds: string[] }> {
  const locale = 'de-AT';
  const qs = new URLSearchParams({ locale });
  if (seasonId) qs.set('seasonId', seasonId);

  const upcomingData = await fetchSportradarJson<{
    seasonId?: string;
    fixtures?: RawFixtureItem[];
  }>(`${API_BASE}/${websiteId}/fixtures?${qs.toString()}`, timeoutMs);

  const resolvedSeasonId = seasonId || upcomingData?.seasonId || '';
  const upcomingFixtures = upcomingData?.fixtures || [];

  let resultsFixtures: RawFixtureItem[] = [];
  if (resolvedSeasonId) {
    const state = await encodeZlibBase64Url({
      s: resolvedSeasonId,
      l: locale,
      z: 'RESULTS',
    });
    const resQs = new URLSearchParams({ locale, state });
    const resultsData = await fetchSportradarJson<{
      fixtures?: RawFixtureItem[];
    }>(`${API_BASE}/${websiteId}/fixtures?${resQs.toString()}`, timeoutMs);
    resultsFixtures = resultsData?.fixtures || [];
  }

  const finishedSet = new Set<string>();
  for (const fx of [...resultsFixtures, ...upcomingFixtures]) {
    if (!fx?.fixtureId) continue;
    if (parseFixtureStatus(fx.status).finished) {
      finishedSet.add(fx.fixtureId);
    }
  }

  return {
    seasonId: resolvedSeasonId,
    finishedIds: Array.from(finishedSet),
  };
}

export function buildBaselineBlobKey(
  websiteId: string,
  seasonId?: string
): string {
  const cleanSeason = (seasonId || 'current')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return `v1/${websiteId}/${cleanSeason}.json`;
}

export interface RefreshBaselineResult {
  snapshot: LeagueBaselineSnapshot;
  addedGames: number;
  remainingGames: number;
  addedBoxGames: number;
  remainingBoxGames: number;
  changed: boolean;
}

/**
 * Incrementally updates a LeagueBaselineSnapshot by fetching only finished fixtures
 * not yet in `existing.processedFixtureIds`, bounded by `timeBudgetMs` so serverless
 * and scheduled functions never risk timing out.
 */
export async function refreshLeagueBaselineSnapshot(params: {
  league: EdgeLeague;
  websiteId?: string;
  seasonId?: string;
  existing?: LeagueBaselineSnapshot | null;
  timeBudgetMs?: number;
  batchSize?: number;
}): Promise<RefreshBaselineResult | null> {
  const {
    league,
    websiteId = league.websiteId,
    seasonId = league.seasonId,
    existing = null,
    timeBudgetMs = 18000,
    batchSize = 10,
  } = params;

  const startedAt = Date.now();
  const { seasonId: resolvedSeasonId, finishedIds } =
    await fetchLeagueFinishedFixtureIds(websiteId, seasonId, 5500);

  if (!resolvedSeasonId && finishedIds.length === 0) {
    return existing
      ? {
          snapshot: existing,
          addedGames: 0,
          remainingGames: 0,
          addedBoxGames: 0,
          remainingBoxGames: 0,
          changed: false,
        }
      : null;
  }

  // Reuse existing snapshot only if same version and same season
  const canReuse =
    existing != null &&
    existing.version === 1 &&
    existing.websiteId === websiteId &&
    (!resolvedSeasonId || existing.seasonId === resolvedSeasonId);

  const zones: ZoneCountRecord = canReuse
    ? cloneZoneCounts(existing.zones)
    : createEmptyZoneCounts();

  const byTeam: Record<string, ZoneCountRecord> = {};
  if (canReuse && existing.byTeam) {
    for (const [tid, counts] of Object.entries(existing.byTeam)) {
      byTeam[tid] = cloneZoneCounts(counts);
    }
  }

  const teamBox: Record<string, TeamSeasonBoxTotals> = {};
  if (canReuse && existing.teamBox) {
    for (const [tid, totals] of Object.entries(existing.teamBox)) {
      teamBox[tid] = cloneTeamBoxTotals(totals);
    }
  }

  const processedSet = new Set<string>(
    canReuse ? existing.processedFixtureIds || [] : []
  );
  const provisionalFixtures: Record<string, ProvisionalFixtureMeta> = {};
  if (canReuse && existing.provisionalFixtures) {
    for (const [fid, meta] of Object.entries(existing.provisionalFixtures)) {
      if (!processedSet.has(fid)) {
        provisionalFixtures[fid] = { ...meta };
      }
    }
  }
  let gamesCount = canReuse ? existing.gamesCount || 0 : 0;
  let totalShots = canReuse ? existing.totalShots || 0 : 0;

  const teamBoxProcessedSet = new Set<string>(
    canReuse ? existing.teamBoxProcessedIds || [] : []
  );
  const teamBoxProvisionalFixtures: Record<string, TeamBoxProvisionalMeta> = {};
  if (canReuse && existing.teamBoxProvisionalFixtures) {
    for (const [fid, meta] of Object.entries(existing.teamBoxProvisionalFixtures)) {
      if (!teamBoxProcessedSet.has(fid)) {
        teamBoxProvisionalFixtures[fid] = { ...meta };
      }
    }
  }
  let teamBoxGamesCount = canReuse ? existing.teamBoxGamesCount || 0 : 0;

  const nowMs = Date.now();
  const isShotRetryDue = (fid: string): boolean => {
    if (processedSet.has(fid)) return false;
    const prov = provisionalFixtures[fid];
    if (!prov) return true;
    if (prov.checks >= PROVISIONAL_MAX_CHECKS) return false;
    const age = nowMs - Date.parse(prov.checkedAt || '');
    return !Number.isFinite(age) || age >= PROVISIONAL_RECHECK_MS;
  };
  const isBoxRetryDue = (fid: string): boolean => {
    if (teamBoxProcessedSet.has(fid)) return false;
    const prov = teamBoxProvisionalFixtures[fid];
    if (!prov) return true;
    if (prov.checks >= PROVISIONAL_MAX_CHECKS) return false;
    const age = nowMs - Date.parse(prov.checkedAt || '');
    return !Number.isFinite(age) || age >= PROVISIONAL_RECHECK_MS;
  };

  const workItems = finishedIds
    .map((fid) => ({
      fid,
      needShots: isShotRetryDue(fid),
      needBox: isBoxRetryDue(fid),
    }))
    .filter((item) => item.needShots || item.needBox);

  let addedGames = 0;
  let addedBoxGames = 0;
  const effectiveBatch = Math.max(
    4,
    workItems.some((w) => w.needShots && w.needBox)
      ? Math.ceil(batchSize * 0.7)
      : batchSize
  );

  for (let i = 0; i < workItems.length; i += effectiveBatch) {
    if (Date.now() - startedAt >= timeBudgetMs) break;
    const chunk = workItems.slice(i, i + effectiveBatch);

    const results = await Promise.all(
      chunk.map(async ({ fid, needShots, needBox }) => {
        const pbpPromise = needShots
          ? fetchSportradarJson<RawFixtureDetail>(
              `${API_BASE}/${websiteId}/fixture_detail?${new URLSearchParams({
                locale: 'de-AT',
                fixtureId: fid,
                sub: 'pbp',
              }).toString()}`,
              4200
            )
          : Promise.resolve(null);

        const statsPromise = needBox
          ? fetchSportradarJson<RawFixtureDetail>(
              `${API_BASE}/${websiteId}/fixture_detail?${new URLSearchParams({
                locale: 'de-AT',
                fixtureId: fid,
                sub: 'statistics',
              }).toString()}`,
              4200
            )
          : Promise.resolve(null);

        const [pbp, stats] = await Promise.all([pbpPromise, statsPromise]);
        return { fid, needShots, needBox, pbp, stats };
      })
    );

    for (const { fid, needShots, needBox, pbp, stats } of results) {
      if (needShots && pbp) {
        // Collect validated shots for this fixture first so partial/empty games stay provisional
        const gameEvents: Array<{
          entityId: string;
          zid: BaselineZoneId;
          madeInc: number;
        }> = [];

        const seenEventIds = new Set<string>();
        for (const period of pbp.periodData || []) {
          for (const ev of period.events || []) {
            if (ev.eventType !== '2pt' && ev.eventType !== '3pt') continue;
            if (!ev.entityId) continue;
            if (ev.eventId) {
              if (seenEventIds.has(ev.eventId)) continue;
              seenEventIds.add(ev.eventId);
            }
            if (
              typeof ev.x !== 'number' ||
              typeof ev.y !== 'number' ||
              !Number.isFinite(ev.x) ||
              !Number.isFinite(ev.y) ||
              ev.x < 0 ||
              ev.x > 100 ||
              ev.y < 0 ||
              ev.y > 100
            ) {
              continue;
            }
            if (typeof ev.success !== 'boolean') continue;

            gameEvents.push({
              entityId: ev.entityId,
              zid: classifyRawShot(ev.x, ev.y, ev.eventType === '3pt'),
              madeInc: ev.success ? 1 : 0,
            });
          }
        }

        if (gameEvents.length < MIN_COMPLETE_GAME_SHOTS) {
          const prev = provisionalFixtures[fid];
          provisionalFixtures[fid] = {
            checkedAt: new Date().toISOString(),
            checks: (prev?.checks || 0) + 1,
            shots: gameEvents.length,
          };
        } else {
          delete provisionalFixtures[fid];
          processedSet.add(fid);
          addedGames += 1;
          gamesCount += 1;

          for (const item of gameEvents) {
            zones[item.zid][0] += 1;
            zones[item.zid][1] += item.madeInc;

            let teamCounts = byTeam[item.entityId];
            if (!teamCounts) {
              teamCounts = createEmptyZoneCounts();
              byTeam[item.entityId] = teamCounts;
            }
            teamCounts[item.zid][0] += 1;
            teamCounts[item.zid][1] += item.madeInc;
            totalShots += 1;
          }
        }
      }

      if (needBox && (stats || pbp)) {
        const parsedBox =
          extractFixtureTeamBox(fid, stats, resolvedSeasonId || existing?.seasonId) ||
          extractFixtureTeamBox(fid, pbp, resolvedSeasonId || existing?.seasonId);

        if (!parsedBox) {
          const prev = teamBoxProvisionalFixtures[fid];
          teamBoxProvisionalFixtures[fid] = {
            checkedAt: new Date().toISOString(),
            checks: (prev?.checks || 0) + 1,
          };
        } else {
          delete teamBoxProvisionalFixtures[fid];
          teamBoxProcessedSet.add(fid);
          addedBoxGames += 1;
          teamBoxGamesCount += 1;

          if (!teamBox[parsedBox.homeId]) {
            teamBox[parsedBox.homeId] = createEmptyTeamBoxTotals();
          }
          if (!teamBox[parsedBox.awayId]) {
            teamBox[parsedBox.awayId] = createEmptyTeamBoxTotals();
          }
          accumulateSideIntoTeamBox(
            teamBox[parsedBox.homeId],
            parsedBox.home,
            parsedBox.away,
            parsedBox.minutes
          );
          accumulateSideIntoTeamBox(
            teamBox[parsedBox.awayId],
            parsedBox.away,
            parsedBox.home,
            parsedBox.minutes
          );
        }
      }
    }
  }

  const remainingGames = finishedIds.filter((fid) => {
    if (processedSet.has(fid)) return false;
    const prov = provisionalFixtures[fid];
    if (!prov) return true;
    return prov.checks < PROVISIONAL_MAX_CHECKS;
  }).length;

  const remainingBoxGames = finishedIds.filter((fid) => {
    if (teamBoxProcessedSet.has(fid)) return false;
    const prov = teamBoxProvisionalFixtures[fid];
    if (!prov) return true;
    return prov.checks < PROVISIONAL_MAX_CHECKS;
  }).length;

  const changed =
    !canReuse ||
    addedGames > 0 ||
    addedBoxGames > 0 ||
    existing?.finishedGamesTotal !== finishedIds.length ||
    Object.keys(provisionalFixtures).length !==
      Object.keys(existing?.provisionalFixtures || {}).length ||
    Object.keys(teamBoxProvisionalFixtures).length !==
      Object.keys(existing?.teamBoxProvisionalFixtures || {}).length;

  const snapshot: LeagueBaselineSnapshot = {
    version: 1,
    leagueKey: league.key,
    leagueSlug: league.slug,
    websiteId,
    seasonId: resolvedSeasonId || existing?.seasonId || '',
    updatedAt: new Date().toISOString(),
    gamesCount,
    finishedGamesTotal: finishedIds.length,
    totalShots,
    processedFixtureIds: Array.from(processedSet),
    provisionalFixtures:
      Object.keys(provisionalFixtures).length > 0
        ? provisionalFixtures
        : undefined,
    zones,
    byTeam,
    teamBoxGamesCount: teamBoxGamesCount > 0 ? teamBoxGamesCount : undefined,
    teamBoxProcessedIds:
      teamBoxProcessedSet.size > 0 ? Array.from(teamBoxProcessedSet) : undefined,
    teamBoxProvisionalFixtures:
      Object.keys(teamBoxProvisionalFixtures).length > 0
        ? teamBoxProvisionalFixtures
        : undefined,
    teamBox: Object.keys(teamBox).length > 0 ? teamBox : undefined,
  };

  return {
    snapshot,
    addedGames,
    remainingGames,
    addedBoxGames,
    remainingBoxGames,
    changed,
  };
}
