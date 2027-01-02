import {
  EDGE_LEAGUES,
  encodeZlibBase64Url,
  fetchSportradarJson,
  parseFixtureStatus,
  type EdgeLeague,
  type FixtureStatusLike,
} from './sportradar.ts';

const API_BASE = 'https://embed-api.eui.connect.sportradar.com/v1/embed';

export const GAMEDAY_VERSION = 1 as const;
const WINDOW_DAYS_BACK = 14;
const WINDOW_DAYS_FORWARD = 14;
const MAX_LIVE_ENRICH = 12;

export interface GameDayCompetitor {
  entityId: string;
  name: string;
  code?: string;
  logo?: string | null;
  isHome: boolean;
  score: number | null;
}

export interface GameDayBroadcast {
  broadcaster: string;
  broadcastURL?: string | null;
}

export interface GameDayLiveClock {
  periodId: number;
  periodLabel: string;
  clock?: string | null;
  clockSeconds?: number | null;
  isHalftime?: boolean;
  isCloseGame: boolean;
}

export interface GameDayFixture {
  fixtureId: string;
  leagueKey: string;
  leagueSlug: string;
  leagueName: string;
  leagueShort: string;
  leagueGroup: 'Pro & Cup' | 'Youth (Nachwuchs)';
  websiteId: string;
  seasonId?: string;
  status: string;
  state: 'live' | 'finished' | 'upcoming';
  startTimeUTC?: string | null;
  startTimeLocal?: string | null;
  dateKey: string; // YYYY-MM-DD in Europe/Vienna
  round?: string | null;
  venue?: string | null;
  home: GameDayCompetitor;
  away: GameDayCompetitor;
  broadcast?: GameDayBroadcast | null;
  liveClock?: GameDayLiveClock | null;
}

export interface GameDaySnapshot {
  version: 1;
  generatedAt: string;
  todayKey: string;
  liveCount: number;
  leaguesLoaded: number;
  leaguesTotal: number;
  fixtures: GameDayFixture[];
}

interface RawCompetitor {
  entityId?: string;
  name?: string;
  code?: string | null;
  logo?: string | null;
  isHome?: boolean;
  score?: string | number | null;
}

interface RawBroadcast {
  broadcaster?: string | null;
  broadcastURL?: string | null;
}

interface RawFixture {
  fixtureId?: string;
  round?: string | number | null;
  startTimeLocal?: string | null;
  startTimeUTC?: string | null;
  status?: FixtureStatusLike;
  venue?: string | null;
  competitors?: RawCompetitor[];
  broadcasts?: RawBroadcast[];
}

export interface RawLivePeriod {
  periodId: number;
  isOvertime?: boolean;
  started?: boolean;
  ended?: boolean;
  teamScore?: Record<string, number>;
  events?: Array<{
    clock?: string | null;
    scores?: Record<string, number>;
  }>;
}

export interface RawLivePbpPayload {
  fixture?: {
    status?: FixtureStatusLike;
    competitors?: RawCompetitor[];
    profile?: {
      numberOfPeriods?: number;
    };
  };
  periodData?: RawLivePeriod[];
}

const viennaDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Vienna',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function toViennaDateKey(
  isoOrMs: string | number | null | undefined,
  fallbackLocal?: string | null
): string {
  if (typeof isoOrMs === 'number' && Number.isFinite(isoOrMs)) {
    return viennaDateFmt.format(new Date(isoOrMs));
  }
  if (typeof isoOrMs === 'string' && isoOrMs.trim()) {
    const parsed = Date.parse(isoOrMs);
    if (Number.isFinite(parsed)) {
      return viennaDateFmt.format(new Date(parsed));
    }
    const prefix = isoOrMs.trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(prefix)) return prefix;
  }
  if (fallbackLocal) {
    const prefix = fallbackLocal.trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(prefix)) return prefix;
  }
  return '';
}

function parseFiniteScore(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

function extractStatusString(status: FixtureStatusLike): string {
  if (typeof status === 'string') return status;
  return status?.value || status?.label || 'SCHEDULED';
}

function formatPeriodShort(periodId: number): string {
  if (periodId <= 4) return `Q${periodId}`;
  return `OT${periodId - 4}`;
}

export function parseClockIsoSeconds(iso?: string | null): number | null {
  if (!iso) return null;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
  if (!match) return null;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  return Math.round(h * 3600 + m * 60 + s);
}

function formatClockFromSeconds(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function pickPrimaryBroadcast(broadcasts?: RawBroadcast[]): GameDayBroadcast | null {
  if (!broadcasts?.length) return null;
  const found = broadcasts.find((b) => b?.broadcaster && b.broadcaster.trim());
  if (!found || !found.broadcaster) return null;
  return {
    broadcaster: found.broadcaster.trim(),
    broadcastURL: found.broadcastURL || null,
  };
}

/**
 * Extract exact live period, remaining game clock, halftime/intermission state,
 * updated live scores, and clutch "close game" status from a Sportradar PBP payload.
 */
export function extractLiveClockAndScores(
  payload: RawLivePbpPayload | null | undefined,
  homeId: string,
  awayId: string,
  fallbackStatus: string,
  fallbackHomeScore: number | null,
  fallbackAwayScore: number | null
): {
  liveClock: GameDayLiveClock | null;
  homeScore: number | null;
  awayScore: number | null;
  resolvedStatus: string;
} {
  const resolvedStatus = payload?.fixture?.status
    ? extractStatusString(payload.fixture.status)
    : fallbackStatus;

  let homeScore = fallbackHomeScore;
  let awayScore = fallbackAwayScore;

  // Prefer fresher fixture_detail competitor scores if available
  const comps = payload?.fixture?.competitors || [];
  for (const c of comps) {
    if (c.entityId === homeId) {
      const s = parseFiniteScore(c.score);
      if (s != null) homeScore = s;
    } else if (c.entityId === awayId) {
      const s = parseFiniteScore(c.score);
      if (s != null) awayScore = s;
    }
  }

  const periods = (payload?.periodData || [])
    .slice()
    .sort((a, b) => a.periodId - b.periodId);

  const normStatus = resolvedStatus.trim().toUpperCase();
  if (periods.length === 0) {
    if (normStatus === 'WARM_UP' || normStatus === 'ABOUT_TO_START') {
      return {
        liveClock: {
          periodId: 0,
          periodLabel: 'Warm-up',
          clock: null,
          clockSeconds: null,
          isCloseGame: false,
        },
        homeScore,
        awayScore,
        resolvedStatus,
      };
    }
    return { liveClock: null, homeScore, awayScore, resolvedStatus };
  }

  const regPeriods = payload?.fixture?.profile?.numberOfPeriods || 4;
  const startedPeriods = periods.filter(
    (p) => p.started === true || (p.events && p.events.length > 0) || p.ended === true
  );

  if (startedPeriods.length === 0) {
    return {
      liveClock: {
        periodId: 0,
        periodLabel: normStatus === 'WARM_UP' || normStatus === 'ABOUT_TO_START' ? 'Warm-up' : 'Tip-off',
        clock: null,
        clockSeconds: null,
        isCloseGame: false,
      },
      homeScore,
      awayScore,
      resolvedStatus,
    };
  }

  // Pull freshest score from latest PBP scoring event if present
  for (let pIdx = startedPeriods.length - 1; pIdx >= 0; pIdx--) {
    const evs = startedPeriods[pIdx].events || [];
    let foundScore = false;
    for (let eIdx = evs.length - 1; eIdx >= 0; eIdx--) {
      const sc = evs[eIdx].scores;
      if (sc && sc[homeId] != null && sc[awayId] != null) {
        const hs = parseFiniteScore(sc[homeId]);
        const as = parseFiniteScore(sc[awayId]);
        if (hs != null && as != null) {
          homeScore = Math.max(homeScore ?? 0, hs);
          awayScore = Math.max(awayScore ?? 0, as);
          foundScore = true;
          break;
        }
      }
    }
    if (foundScore) break;
  }

  const activePeriod = startedPeriods.find((p) => p.started && !p.ended);
  const lastStarted = startedPeriods[startedPeriods.length - 1];
  const current = activePeriod || lastStarted;

  const isIntermission = !activePeriod && current.ended === true;
  const isHalftime =
    isIntermission && current.periodId === 2 && regPeriods === 4;

  let clockSeconds: number | null = null;
  let clockStr: string | null = null;

  if (!isIntermission && current.events?.length) {
    for (let i = current.events.length - 1; i >= 0; i--) {
      const sec = parseClockIsoSeconds(current.events[i].clock);
      if (sec != null) {
        clockSeconds = sec;
        clockStr = formatClockFromSeconds(sec);
        break;
      }
    }
  }

  const periodLabel = isHalftime
    ? 'HT'
    : isIntermission
    ? `End ${formatPeriodShort(current.periodId)}`
    : formatPeriodShort(current.periodId);

  // Close-game (crunch time): Q4/OT, not halftime, within ±5 pts, and <= 5:00 remaining in Q4 (or any time in OT)
  const margin =
    homeScore != null && awayScore != null ? Math.abs(homeScore - awayScore) : null;
  const isClutchPeriod =
    Boolean(current.isOvertime) || current.periodId >= regPeriods;
  const isClutchClock =
    Boolean(current.isOvertime) ||
    current.periodId > regPeriods ||
    (clockSeconds != null && clockSeconds <= 300) ||
    (isIntermission && current.periodId >= regPeriods);

  const isCloseGame =
    !isHalftime &&
    isClutchPeriod &&
    isClutchClock &&
    margin != null &&
    margin <= 5;

  return {
    liveClock: {
      periodId: current.periodId,
      periodLabel,
      clock: clockStr,
      clockSeconds,
      isHalftime,
      isCloseGame,
    },
    homeScore,
    awayScore,
    resolvedStatus,
  };
}

function dayDiffFromKey(dateKey: string, todayKey: string): number | null {
  if (!dateKey || !todayKey) return null;
  const d = Date.parse(`${dateKey}T12:00:00Z`);
  const t = Date.parse(`${todayKey}T12:00:00Z`);
  if (!Number.isFinite(d) || !Number.isFinite(t)) return null;
  return Math.round((d - t) / (24 * 60 * 60 * 1000));
}

export function selectGameDayWindow(
  allFixtures: GameDayFixture[],
  todayKey: string
): GameDayFixture[] {
  const kept = new Map<string, GameDayFixture>();
  const pastOutside: GameDayFixture[] = [];
  const futureOutside: GameDayFixture[] = [];

  for (const fx of allFixtures) {
    if (fx.state === 'live') {
      kept.set(`${fx.leagueKey}:${fx.fixtureId}`, fx);
      continue;
    }
    const diff = dayDiffFromKey(fx.dateKey, todayKey);
    if (diff == null) continue;
    if (diff >= -WINDOW_DAYS_BACK && diff <= WINDOW_DAYS_FORWARD) {
      kept.set(`${fx.leagueKey}:${fx.fixtureId}`, fx);
    } else if (diff < -WINDOW_DAYS_BACK && fx.state === 'finished') {
      pastOutside.push(fx);
    } else if (diff > WINDOW_DAYS_FORWARD && fx.state === 'upcoming') {
      futureOutside.push(fx);
    }
  }

  // Ensure quiet offseason / holiday stretches still include the latest completed matchday
  // and next upcoming matchday across Austria so Game Day is never empty.
  const hasAnyFinished = Array.from(kept.values()).some((f) => f.state === 'finished');
  if (!hasAnyFinished && pastOutside.length > 0) {
    pastOutside.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    const latestPastDate = pastOutside[0].dateKey;
    for (const fx of pastOutside) {
      if (fx.dateKey === latestPastDate) {
        kept.set(`${fx.leagueKey}:${fx.fixtureId}`, fx);
      }
    }
  }

  const hasAnyUpcoming = Array.from(kept.values()).some((f) => f.state === 'upcoming');
  if (!hasAnyUpcoming && futureOutside.length > 0) {
    futureOutside.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    const nextFutureDate = futureOutside[0].dateKey;
    for (const fx of futureOutside) {
      if (fx.dateKey === nextFutureDate) {
        kept.set(`${fx.leagueKey}:${fx.fixtureId}`, fx);
      }
    }
  }

  return Array.from(kept.values()).sort((a, b) => {
    const ta = a.startTimeUTC || a.startTimeLocal || a.dateKey;
    const tb = b.startTimeUTC || b.startTimeLocal || b.dateKey;
    return ta.localeCompare(tb);
  });
}

async function fetchLeagueFixturesForGameDay(
  league: EdgeLeague,
  timeoutMs: number
): Promise<{ ok: boolean; fixtures: GameDayFixture[] }> {
  const qs = new URLSearchParams({ locale: 'de-AT' });
  if (league.seasonId) qs.set('seasonId', league.seasonId);

  const upcomingRes = await fetchSportradarJson<{
    seasonId?: string;
    fixtures?: RawFixture[];
  }>(`${API_BASE}/${league.websiteId}/fixtures?${qs.toString()}`, timeoutMs);

  const resolvedSeasonId = league.seasonId || upcomingRes?.seasonId || undefined;
  let resultsFixtures: RawFixture[] = [];

  if (resolvedSeasonId) {
    const state = await encodeZlibBase64Url({
      s: resolvedSeasonId,
      l: 'de-AT',
      z: 'RESULTS',
    });
    const resQs = new URLSearchParams({ locale: 'de-AT', state });
    const resultsRes = await fetchSportradarJson<{ fixtures?: RawFixture[] }>(
      `${API_BASE}/${league.websiteId}/fixtures?${resQs.toString()}`,
      timeoutMs
    );
    resultsFixtures = resultsRes?.fixtures || [];
  }

  const upcomingFixtures = upcomingRes?.fixtures || [];
  if (!upcomingRes && resultsFixtures.length === 0) {
    return { ok: false, fixtures: [] };
  }

  const byId = new Map<string, RawFixture>();
  for (const fx of [...resultsFixtures, ...upcomingFixtures]) {
    if (fx?.fixtureId) byId.set(fx.fixtureId, fx);
  }

  const out: GameDayFixture[] = [];
  for (const fx of byId.values()) {
    const comps = fx.competitors || [];
    const home = comps.find((c) => c.isHome) || comps[0];
    const away = comps.find((c) => !c.isHome) || comps[1];
    if (!fx.fixtureId || !home?.entityId || !away?.entityId) continue;

    const status = extractStatusString(fx.status);
    const parsed = parseFixtureStatus(status);
    const state: GameDayFixture['state'] = parsed.live
      ? 'live'
      : parsed.finished
      ? 'finished'
      : 'upcoming';

    const dateKey = toViennaDateKey(
      fx.startTimeUTC || fx.startTimeLocal,
      fx.startTimeLocal
    );
    if (!dateKey && state !== 'live') continue;

    out.push({
      fixtureId: fx.fixtureId,
      leagueKey: league.key,
      leagueSlug: league.slug,
      leagueName: league.name,
      leagueShort: league.shortName,
      leagueGroup: league.group,
      websiteId: league.websiteId,
      seasonId: league.seasonId,
      status,
      state,
      startTimeUTC: fx.startTimeUTC || null,
      startTimeLocal: fx.startTimeLocal || null,
      dateKey: dateKey || toViennaDateKey(Date.now()),
      round: fx.round != null ? String(fx.round) : null,
      venue: fx.venue || null,
      home: {
        entityId: home.entityId,
        name: home.name || home.code || 'Home',
        code: home.code?.trim() || undefined,
        logo: home.logo || null,
        isHome: true,
        score: parseFiniteScore(home.score),
      },
      away: {
        entityId: away.entityId,
        name: away.name || away.code || 'Away',
        code: away.code?.trim() || undefined,
        logo: away.logo || null,
        isHome: false,
        score: parseFiniteScore(away.score),
      },
      broadcast: state !== 'finished' ? pickPrimaryBroadcast(fx.broadcasts) : null,
      liveClock: null,
    });
  }

  return { ok: true, fixtures: out };
}

export async function fetchGameDaySnapshotServer(options?: {
  leagues?: EdgeLeague[];
  nowMs?: number;
  concurrency?: number;
  perRequestTimeoutMs?: number;
}): Promise<GameDaySnapshot> {
  const leagues = options?.leagues || EDGE_LEAGUES;
  const nowMs = options?.nowMs ?? Date.now();
  const todayKey = toViennaDateKey(nowMs);
  const concurrency = Math.max(1, options?.concurrency ?? 6);
  const timeoutMs = options?.perRequestTimeoutMs ?? 4000;

  let cursor = 0;
  let leaguesLoaded = 0;
  const rawAll: GameDayFixture[] = [];

  const worker = async () => {
    while (cursor < leagues.length) {
      const league = leagues[cursor++];
      if (!league) break;
      try {
        const res = await fetchLeagueFixturesForGameDay(league, timeoutMs);
        if (res.ok) {
          leaguesLoaded += 1;
          rawAll.push(...res.fixtures);
        }
      } catch {
        // Ignore single-league failure
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, leagues.length) }, () => worker())
  );

  const windowed = selectGameDayWindow(rawAll, todayKey);
  const liveFixtures = windowed.filter((f) => f.state === 'live').slice(0, MAX_LIVE_ENRICH);

  // Enrich active live games with period, clock, fresher scores, and close-game flag
  if (liveFixtures.length > 0) {
    await Promise.all(
      liveFixtures.map(async (fx) => {
        try {
          const qs = new URLSearchParams({
            locale: 'de-AT',
            fixtureId: fx.fixtureId,
            sub: 'pbp',
          });
          const pbp = await fetchSportradarJson<RawLivePbpPayload>(
            `${API_BASE}/${fx.websiteId}/fixture_detail?${qs.toString()}`,
            3000
          );
          if (!pbp) return;
          const enriched = extractLiveClockAndScores(
            pbp,
            fx.home.entityId,
            fx.away.entityId,
            fx.status,
            fx.home.score,
            fx.away.score
          );
          fx.status = enriched.resolvedStatus;
          fx.home.score = enriched.homeScore;
          fx.away.score = enriched.awayScore;
          fx.liveClock = enriched.liveClock;

          // If fixture_detail already reports the game finished, reflect it cleanly
          const parsed = parseFixtureStatus(enriched.resolvedStatus);
          if (parsed.finished) {
            fx.state = 'finished';
            fx.liveClock = null;
          }
        } catch {
          // Keep summary score & generic LIVE status on timeout
        }
      })
    );
  }

  const liveCount = windowed.filter((f) => f.state === 'live').length;

  return {
    version: GAMEDAY_VERSION,
    generatedAt: new Date(nowMs).toISOString(),
    todayKey,
    liveCount,
    leaguesLoaded,
    leaguesTotal: leagues.length,
    fixtures: windowed,
  };
}
