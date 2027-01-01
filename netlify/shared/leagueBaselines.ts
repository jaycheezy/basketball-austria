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
}

const MIN_COMPLETE_GAME_SHOTS = 20;
const PROVISIONAL_RECHECK_MS = 3 * 60 * 60 * 1000; // 3 hours
const PROVISIONAL_MAX_CHECKS = 6;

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

  if (svgY <= 29.9) {
    return svgX < 75 ? 'three_corner_l' : 'three_corner_r';
  }
  if (angle < -24) return 'three_wing_l';
  if (angle > 24) return 'three_wing_r';
  return 'three_top';
}

interface RawFixtureItem {
  fixtureId?: string;
  status?: FixtureStatusLike;
}

interface RawPbpEvent {
  eventType?: string | null;
  entityId?: string | null;
  success?: boolean | null;
  x?: number | null;
  y?: number | null;
}

interface RawPbpDetail {
  periodData?: Array<{
    events?: RawPbpEvent[];
  }>;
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
      ? { snapshot: existing, addedGames: 0, remainingGames: 0, changed: false }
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

  const nowMs = Date.now();
  const missingIds = finishedIds.filter((fid) => {
    if (processedSet.has(fid)) return false;
    const prov = provisionalFixtures[fid];
    if (!prov) return true;
    if (prov.checks >= PROVISIONAL_MAX_CHECKS) return false;
    const age = nowMs - Date.parse(prov.checkedAt || '');
    return !Number.isFinite(age) || age >= PROVISIONAL_RECHECK_MS;
  });
  let addedGames = 0;

  for (let i = 0; i < missingIds.length; i += batchSize) {
    if (Date.now() - startedAt >= timeBudgetMs) break;
    const chunk = missingIds.slice(i, i + batchSize);

    const results = await Promise.all(
      chunk.map(async (fid) => {
        const qs = new URLSearchParams({
          locale: 'de-AT',
          fixtureId: fid,
          sub: 'pbp',
        });
        const pbp = await fetchSportradarJson<RawPbpDetail>(
          `${API_BASE}/${websiteId}/fixture_detail?${qs.toString()}`,
          4200
        );
        return { fid, pbp };
      })
    );

    for (const { fid, pbp } of results) {
      if (!pbp) continue; // Skip transient failures so they retry next refresh

      // Collect validated shots for this fixture first so partial/empty games stay provisional
      const gameEvents: Array<{
        entityId: string;
        zid: BaselineZoneId;
        madeInc: number;
      }> = [];

      for (const period of pbp.periodData || []) {
        for (const ev of period.events || []) {
          if (ev.eventType !== '2pt' && ev.eventType !== '3pt') continue;
          if (ev.x == null || ev.y == null || !ev.entityId) continue;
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
        continue;
      }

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

  const remainingGames = finishedIds.filter((fid) => {
    if (processedSet.has(fid)) return false;
    const prov = provisionalFixtures[fid];
    if (!prov) return true;
    return prov.checks < PROVISIONAL_MAX_CHECKS;
  }).length;
  const changed =
    !canReuse ||
    addedGames > 0 ||
    existing?.finishedGamesTotal !== finishedIds.length ||
    Object.keys(provisionalFixtures).length !==
      Object.keys(existing?.provisionalFixtures || {}).length;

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
  };

  return {
    snapshot,
    addedGames,
    remainingGames,
    changed,
  };
}
