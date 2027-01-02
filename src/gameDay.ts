import { isGameFinished, isGameLive } from './api';
import { getAppLanguage, getDateLocale, type AppLanguage } from './i18n';
import { LEAGUES, type LeagueConfig } from './leagues';
import type { FixtureSummary } from './types';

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

export type GameDayGroupFilter = 'all' | 'pro' | 'youth';

export interface MatchdayOption {
  dateKey: string;
  label: string;
  shortLabel: string;
  count: number;
  liveCount: number;
  finishedCount: number;
  upcomingCount: number;
  isToday: boolean;
  dayDiff: number;
}

export interface GameDayLeagueSection {
  leagueKey: string;
  leagueSlug: string;
  leagueName: string;
  leagueShort: string;
  leagueGroup: 'Pro & Cup' | 'Youth (Nachwuchs)';
  fixtures: GameDayFixture[];
}

export interface ScoreChangeFlags {
  home?: boolean;
  away?: boolean;
}

const LEAGUE_ORDER = new Map<string, number>(
  LEAGUES.map((l, idx) => [l.key, idx])
);

const viennaDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Vienna',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getViennaDateKey(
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

function diffDays(dateKey: string, todayKey: string): number {
  const d = Date.parse(`${dateKey}T12:00:00Z`);
  const t = Date.parse(`${todayKey}T12:00:00Z`);
  if (!Number.isFinite(d) || !Number.isFinite(t)) return 0;
  return Math.round((d - t) / (24 * 60 * 60 * 1000));
}

export function formatMatchdayChipLabel(
  dateKey: string,
  todayKey: string,
  lang: AppLanguage = getAppLanguage()
): { label: string; shortLabel: string; dayDiff: number } {
  const dayDiff = diffDays(dateKey, todayKey);
  const d = new Date(`${dateKey}T12:00:00Z`);
  const locale = getDateLocale(lang);
  const full = Number.isNaN(d.getTime())
    ? dateKey
    : new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(d);
  const compact = Number.isNaN(d.getTime())
    ? dateKey
    : new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(d);

  const isDe = lang === 'de';
  if (dayDiff === 0) {
    const word = isDe ? 'Heute' : 'Today';
    return { label: `${word} · ${full}`, shortLabel: word, dayDiff };
  }
  if (dayDiff === -1) {
    const word = isDe ? 'Gestern' : 'Yesterday';
    return { label: `${word} · ${full}`, shortLabel: word, dayDiff };
  }
  if (dayDiff === 1) {
    const word = isDe ? 'Morgen' : 'Tomorrow';
    return { label: `${word} · ${full}`, shortLabel: word, dayDiff };
  }
  return { label: full, shortLabel: compact, dayDiff };
}

export function filterGameDayByGroup(
  fixtures: GameDayFixture[],
  groupFilter: GameDayGroupFilter
): GameDayFixture[] {
  if (groupFilter === 'all') return fixtures;
  const target = groupFilter === 'pro' ? 'Pro & Cup' : 'Youth (Nachwuchs)';
  return fixtures.filter((f) => f.leagueGroup === target);
}

export function buildMatchdayOptions(
  fixtures: GameDayFixture[],
  todayKey: string,
  lang: AppLanguage = getAppLanguage()
): {
  options: MatchdayOption[];
  defaultDateKey: string;
  todayHasGames: boolean;
  latestFinishedDateKey: string | null;
  nextUpcomingDateKey: string | null;
} {
  const byDate = new Map<
    string,
    { count: number; liveCount: number; finishedCount: number; upcomingCount: number }
  >();

  for (const fx of fixtures) {
    if (!fx.dateKey) continue;
    const prev = byDate.get(fx.dateKey) || {
      count: 0,
      liveCount: 0,
      finishedCount: 0,
      upcomingCount: 0,
    };
    prev.count += 1;
    if (fx.state === 'live') prev.liveCount += 1;
    else if (fx.state === 'finished') prev.finishedCount += 1;
    else prev.upcomingCount += 1;
    byDate.set(fx.dateKey, prev);
  }

  const sortedKeys = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
  const options: MatchdayOption[] = sortedKeys.map((dateKey) => {
    const counts = byDate.get(dateKey)!;
    const { label, shortLabel, dayDiff } = formatMatchdayChipLabel(
      dateKey,
      todayKey,
      lang
    );
    return {
      dateKey,
      label,
      shortLabel,
      count: counts.count,
      liveCount: counts.liveCount,
      finishedCount: counts.finishedCount,
      upcomingCount: counts.upcomingCount,
      isToday: dayDiff === 0,
      dayDiff,
    };
  });

  const todayOption = options.find((o) => o.isToday);
  const pastFinished = options.filter((o) => o.dayDiff < 0 && o.finishedCount > 0);
  const futureUpcoming = options.filter((o) => o.dayDiff > 0 && o.upcomingCount > 0);

  const latestFinishedDateKey =
    pastFinished.length > 0 ? pastFinished[pastFinished.length - 1].dateKey : null;
  const nextUpcomingDateKey =
    futureUpcoming.length > 0 ? futureUpcoming[0].dateKey : null;

  let defaultDateKey = todayKey;
  if (todayOption) {
    defaultDateKey = todayOption.dateKey;
  } else if (options.length > 0) {
    // Prefer an imminent upcoming matchday (<= 3 days away), else recent finished (<= 2 days ago),
    // else nearest available matchday so quiet weekdays always open on useful games.
    const nextOpt = futureUpcoming[0];
    const prevOpt = pastFinished[pastFinished.length - 1];
    if (nextOpt && nextOpt.dayDiff <= 3) {
      defaultDateKey = nextOpt.dateKey;
    } else if (prevOpt && Math.abs(prevOpt.dayDiff) <= 2) {
      defaultDateKey = prevOpt.dateKey;
    } else if (nextOpt && prevOpt) {
      defaultDateKey =
        nextOpt.dayDiff <= Math.abs(prevOpt.dayDiff)
          ? nextOpt.dateKey
          : prevOpt.dateKey;
    } else {
      defaultDateKey = (nextOpt || prevOpt || options[options.length - 1]).dateKey;
    }
  }

  return {
    options,
    defaultDateKey,
    todayHasGames: Boolean(todayOption),
    latestFinishedDateKey,
    nextUpcomingDateKey,
  };
}

export function sortLiveFixtures(fixtures: GameDayFixture[]): GameDayFixture[] {
  return [...fixtures].sort((a, b) => {
    const closeDiff =
      Number(Boolean(b.liveClock?.isCloseGame)) -
      Number(Boolean(a.liveClock?.isCloseGame));
    if (closeDiff !== 0) return closeDiff;

    const orderA = LEAGUE_ORDER.get(a.leagueKey) ?? 99;
    const orderB = LEAGUE_ORDER.get(b.leagueKey) ?? 99;
    if (orderA !== orderB) return orderA - orderB;

    return (a.startTimeUTC || a.startTimeLocal || '').localeCompare(
      b.startTimeUTC || b.startTimeLocal || ''
    );
  });
}

export function groupGameDayFixturesByLeague(
  fixtures: GameDayFixture[]
): GameDayLeagueSection[] {
  const byLeague = new Map<string, GameDayLeagueSection>();

  for (const fx of fixtures) {
    let sec = byLeague.get(fx.leagueKey);
    if (!sec) {
      sec = {
        leagueKey: fx.leagueKey,
        leagueSlug: fx.leagueSlug,
        leagueName: fx.leagueName,
        leagueShort: fx.leagueShort,
        leagueGroup: fx.leagueGroup,
        fixtures: [],
      };
      byLeague.set(fx.leagueKey, sec);
    }
    sec.fixtures.push(fx);
  }

  const sections = Array.from(byLeague.values());
  sections.sort(
    (a, b) =>
      (LEAGUE_ORDER.get(a.leagueKey) ?? 99) -
      (LEAGUE_ORDER.get(b.leagueKey) ?? 99)
  );

  for (const sec of sections) {
    sec.fixtures.sort((a, b) => {
      // Live -> Upcoming -> Finished (or chronological)
      const rank = (s: GameDayFixture['state']) =>
        s === 'live' ? 0 : s === 'upcoming' ? 1 : 2;
      const rDiff = rank(a.state) - rank(b.state);
      if (rDiff !== 0) return rDiff;
      return (a.startTimeUTC || a.startTimeLocal || '').localeCompare(
        b.startTimeUTC || b.startTimeLocal || ''
      );
    });
  }

  return sections;
}

export function detectScoreChanges(
  prevFixtures: GameDayFixture[],
  nextFixtures: GameDayFixture[]
): Record<string, ScoreChangeFlags> {
  if (!prevFixtures.length || !nextFixtures.length) return {};
  const prevById = new Map(prevFixtures.map((f) => [f.fixtureId, f]));
  const changes: Record<string, ScoreChangeFlags> = {};

  for (const next of nextFixtures) {
    const prev = prevById.get(next.fixtureId);
    if (!prev) continue;
    const homeChanged =
      next.home.score != null &&
      prev.home.score != null &&
      next.home.score !== prev.home.score;
    const awayChanged =
      next.away.score != null &&
      prev.away.score != null &&
      next.away.score !== prev.away.score;
    if (homeChanged || awayChanged) {
      changes[next.fixtureId] = {
        home: homeChanged || undefined,
        away: awayChanged || undefined,
      };
    }
  }

  return changes;
}

export function formatLiveClockBadge(
  liveClock: GameDayLiveClock | null | undefined,
  lang: AppLanguage = getAppLanguage()
): string {
  if (!liveClock) return 'LIVE';
  const isDe = lang === 'de';
  if (liveClock.isHalftime) return isDe ? 'HZ' : 'HT';
  let label = liveClock.periodLabel || 'LIVE';
  if (isDe) {
    if (label === 'Warm-up') label = 'Aufwärmen';
    else if (label === 'HT') label = 'HZ';
    else if (label.startsWith('End ')) label = `Ende ${label.slice(4)}`;
  }
  if (liveClock.clock) return `${label} · ${liveClock.clock}`;
  return label;
}

export function buildLocalGameDayFallback(options: {
  league: LeagueConfig;
  games: FixtureSummary[];
  nowMs?: number;
}): GameDaySnapshot {
  const { league, games } = options;
  const nowMs = options.nowMs ?? Date.now();
  const todayKey = getViennaDateKey(nowMs);

  const fixtures: GameDayFixture[] = [];
  for (const g of games) {
    const home = g.competitors.find((c) => c.isHome) || g.competitors[0];
    const away = g.competitors.find((c) => !c.isHome) || g.competitors[1];
    if (!g.fixtureId || !home?.entityId || !away?.entityId) continue;

    const status = g.status?.value || 'SCHEDULED';
    const state: GameDayFixture['state'] = isGameLive(status)
      ? 'live'
      : isGameFinished(status)
      ? 'finished'
      : 'upcoming';

    const dateKey =
      getViennaDateKey(g.startTimeUTC || g.startTimeLocal, g.startTimeLocal) ||
      todayKey;

    const broadcast =
      state !== 'finished'
        ? (g.broadcasts || []).find((b) => b?.broadcaster && b.broadcaster.trim()) ||
          null
        : null;

    fixtures.push({
      fixtureId: g.fixtureId,
      leagueKey: league.key,
      leagueSlug: league.slug,
      leagueName: league.name,
      leagueShort: league.shortName,
      leagueGroup: league.group,
      websiteId: league.websiteId,
      seasonId: league.seasonId,
      status,
      state,
      startTimeUTC: g.startTimeUTC || null,
      startTimeLocal: g.startTimeLocal || null,
      dateKey,
      round: g.round != null ? String(g.round) : null,
      venue: g.venue || null,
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
      broadcast: broadcast?.broadcaster
        ? {
            broadcaster: broadcast.broadcaster.trim(),
            broadcastURL: broadcast.broadcastURL || null,
          }
        : null,
      liveClock: null,
    });
  }

  return {
    version: 1,
    generatedAt: new Date(nowMs).toISOString(),
    todayKey,
    liveCount: fixtures.filter((f) => f.state === 'live').length,
    leaguesLoaded: fixtures.length > 0 ? 1 : 0,
    leaguesTotal: LEAGUES.length,
    fixtures,
  };
}

let inflightGameDay: Promise<GameDaySnapshot | null> | null = null;

function isValidGameDaySnapshot(raw: unknown): raw is GameDaySnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<GameDaySnapshot>;
  return (
    s.version === 1 &&
    typeof s.todayKey === 'string' &&
    Array.isArray(s.fixtures)
  );
}

export async function fetchGameDaySnapshot(options?: {
  fresh?: boolean;
}): Promise<GameDaySnapshot | null> {
  if (!options?.fresh && inflightGameDay) return inflightGameDay;

  const url = options?.fresh ? '/api/gameday?fresh=1' : '/api/gameday';
  const req = fetch(url, {
    headers: { accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json()) as unknown;
      return isValidGameDaySnapshot(json) ? json : null;
    })
    .catch(() => null)
    .finally(() => {
      if (inflightGameDay === req) inflightGameDay = null;
    });

  if (!options?.fresh) inflightGameDay = req;
  return req;
}
