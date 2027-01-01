import { parseBasketballAustriaInput } from './api';
import type { MainScreen } from './components/BottomNav';
import type { ShotMetric, ShotPlotMode } from './components/CourtShotPlot';
import { DEFAULT_LEAGUE, LEAGUES, resolveLeagueByParam } from './leagues';

export type MatchTab = 'gamecast' | 'boxscore' | 'pbp' | 'teamstats' | 'shotchart';
export type TeamTab = 'summary' | 'roster' | 'fixtures' | 'statistics';
export type PersonTab = 'log' | 'statistics' | 'shotchart';

export interface AppRouteState {
  leagueKey: string;
  screen: MainScreen;
  fixtureId: string | null;
  entityId: string | null;
  personId: string | null;
  matchTab: MatchTab;
  teamTab: TeamTab;
  personTab: PersonTab;
  scoutingMode: ShotPlotMode;
  scoutingMetric: ShotMetric;
  websiteOverride: string | null;
  seasonOverride: string | null;
}

const MATCH_TABS = new Set<MatchTab>([
  'gamecast',
  'boxscore',
  'pbp',
  'teamstats',
  'shotchart',
]);

const TEAM_TAB_FROM_SLUG: Record<string, TeamTab> = {
  overview: 'summary',
  summary: 'summary',
  roster: 'roster',
  schedule: 'fixtures',
  fixtures: 'fixtures',
  stats: 'statistics',
  statistics: 'statistics',
};

const TEAM_TAB_TO_SLUG: Record<TeamTab, string> = {
  summary: '',
  roster: 'roster',
  fixtures: 'schedule',
  statistics: 'stats',
};

const PERSON_TAB_FROM_SLUG: Record<string, PersonTab> = {
  log: 'log',
  gamelog: 'log',
  splits: 'statistics',
  statistics: 'statistics',
  stats: 'statistics',
  shotchart: 'shotchart',
  shots: 'shotchart',
};

const PERSON_TAB_TO_SLUG: Record<PersonTab, string> = {
  log: '',
  statistics: 'splits',
  shotchart: 'shotchart',
};

const SCOUT_MODES = new Set<ShotPlotMode>(['heat', 'hex', 'zones', 'dots']);
const SCOUT_METRICS = new Set<ShotMetric>(['volume', 'vsAvg', 'pps']);

function normalizeMatchTab(raw: string | null | undefined): MatchTab | null {
  if (!raw) return null;
  const lower = raw.toLowerCase() as MatchTab;
  return MATCH_TABS.has(lower) ? lower : null;
}

function normalizeScoutingMode(raw: string | null | undefined): ShotPlotMode {
  if (raw && SCOUT_MODES.has(raw as ShotPlotMode)) return raw as ShotPlotMode;
  return 'hex';
}

function normalizeScoutingMetric(raw: string | null | undefined): ShotMetric {
  if (raw === 'scoring') return 'volume';
  if (raw && SCOUT_METRICS.has(raw as ShotMetric)) return raw as ShotMetric;
  return 'vsAvg';
}

export function parseAppRoute(pathname: string, search: string): AppRouteState {
  const qs = new URLSearchParams(search);
  const queryLeague = resolveLeagueByParam(qs.get('league'));
  const websiteOverride = qs.get('wid') || null;
  const seasonOverride = qs.get('season') || null;
  const scoutingMode = normalizeScoutingMode(qs.get('mode'));
  const scoutingMetric = normalizeScoutingMetric(qs.get('metric'));

  const base: AppRouteState = {
    leagueKey: queryLeague?.key || DEFAULT_LEAGUE.key,
    screen: 'games',
    fixtureId: null,
    entityId: null,
    personId: null,
    matchTab: 'boxscore',
    teamTab: 'summary',
    personTab: 'log',
    scoutingMode,
    scoutingMetric,
    websiteOverride,
    seasonOverride,
  };

  // Legacy Sportradar encoded ~w= URL
  const wToken = qs.get('~w');
  const decoded = wToken ? parseBasketballAustriaInput(wToken) : null;
  const decodedSeasonLeague = decoded?.seasonId
    ? LEAGUES.find((l) => l.seasonId === decoded.seasonId)
    : undefined;
  const resolvedDecodedLeague = queryLeague || decodedSeasonLeague;
  const decodedWebsiteOverride =
    websiteOverride ||
    (decoded?.seasonId && !decodedSeasonLeague ? '236' : null);
  const decodedSeasonOverride =
    seasonOverride ||
    (decoded?.seasonId && !decodedSeasonLeague ? decoded.seasonId : null);

  if (decoded?.fixtureId) {
    let tab: MatchTab = normalizeMatchTab(qs.get('tab')) || 'boxscore';
    if (decoded.sub === 'pbp') tab = 'pbp';
    else if (decoded.sub === 'analysis') tab = 'teamstats';
    else if (decoded.sub === 'shot_chart') tab = 'shotchart';
    return {
      ...base,
      leagueKey: resolvedDecodedLeague?.key || base.leagueKey,
      screen: 'match',
      fixtureId: decoded.fixtureId,
      matchTab: tab,
      websiteOverride: decodedWebsiteOverride,
      seasonOverride: decodedSeasonOverride,
    };
  }
  if (decoded?.entityId) {
    let teamTab: TeamTab = 'summary';
    if (decoded.sub === 'roster' || decoded.sub === 'fixtures' || decoded.sub === 'statistics') {
      teamTab = decoded.sub;
    }
    return {
      ...base,
      leagueKey: resolvedDecodedLeague?.key || base.leagueKey,
      screen: 'team',
      entityId: decoded.entityId,
      teamTab,
      websiteOverride: decodedWebsiteOverride,
      seasonOverride: decodedSeasonOverride,
    };
  }
  if (decoded?.personId) {
    const personTab: PersonTab =
      decoded.sub === 'statistics' ? 'statistics' : 'log';
    return {
      ...base,
      leagueKey: resolvedDecodedLeague?.key || base.leagueKey,
      screen: 'person',
      personId: decoded.personId,
      personTab,
      websiteOverride: decodedWebsiteOverride,
      seasonOverride: decodedSeasonOverride,
    };
  }

  const segments = pathname
    .split('/')
    .map((s) => decodeURIComponent(s).trim())
    .filter(Boolean);

  if (segments.length > 0) {
    let idx = 0;
    let leagueKey = base.leagueKey;
    const maybeLeague = resolveLeagueByParam(segments[0]);
    if (maybeLeague) {
      leagueKey = maybeLeague.key;
      idx = 1;
    }

    const section = (segments[idx] || '').toLowerCase();
    const arg1 = segments[idx + 1] || '';
    const arg2 = (segments[idx + 2] || '').toLowerCase();

    if (section === 'games' || section === 'schedule') {
      return { ...base, leagueKey, screen: 'games' };
    }
    if (section === 'standings' || section === 'table') {
      return { ...base, leagueKey, screen: 'standings' };
    }
    if (section === 'leaders') {
      return { ...base, leagueKey, screen: 'leaders' };
    }
    if ((section === 'game' || section === 'match') && arg1) {
      if (arg2 === 'matchup') {
        return {
          ...base, leagueKey, screen: 'matchup', fixtureId: arg1,
          entityId: qs.get('team'), matchTab: 'gamecast',
        };
      }
      const tab = normalizeMatchTab(arg2) || normalizeMatchTab(qs.get('tab')) || 'boxscore';
      return {
        ...base,
        leagueKey,
        screen: 'match',
        fixtureId: arg1,
        matchTab: tab,
      };
    }
    if (section === 'team' && arg1) {
      if (arg2 === 'scouting') {
        return {
          ...base,
          leagueKey,
          screen: 'scouting',
          entityId: arg1,
        };
      }
      const tabSlug = arg2 || (qs.get('tab') || '').toLowerCase();
      return {
        ...base,
        leagueKey,
        screen: 'team',
        entityId: arg1,
        teamTab: TEAM_TAB_FROM_SLUG[tabSlug] || 'summary',
      };
    }
    if ((section === 'player' || section === 'person') && arg1) {
      const tabSlug = arg2 || (qs.get('tab') || '').toLowerCase();
      return {
        ...base,
        leagueKey,
        screen: 'person',
        personId: arg1,
        personTab: PERSON_TAB_FROM_SLUG[tabSlug] || 'log',
      };
    }

    // Just /:leagueSlug with no section
    if (maybeLeague && idx === segments.length) {
      const fixtureFromQs = qs.get('fixtureId');
      if (fixtureFromQs) {
        return {
          ...base,
          leagueKey,
          fixtureId: fixtureFromQs,
          matchTab: normalizeMatchTab(qs.get('tab')) || 'boxscore',
          screen: 'match',
        };
      }
      return {
        ...base,
        leagueKey,
        screen: 'games',
      };
    }
  }

  // Legacy ?league=260&fixtureId=... (without path segments)
  const legacyFixture = qs.get('fixtureId');
  if (legacyFixture) {
    return {
      ...base,
      screen: 'match',
      fixtureId: legacyFixture,
      matchTab: normalizeMatchTab(qs.get('tab')) || 'boxscore',
    };
  }

  return {
    ...base,
    screen: 'games',
  };
}

export function buildAppPath(route: AppRouteState): string {
  const league = LEAGUES.find((l) => l.key === route.leagueKey) || DEFAULT_LEAGUE;
  const prefix = `/${league.slug}`;
  const params = new URLSearchParams();

  if (route.websiteOverride && route.websiteOverride !== league.websiteId) {
    params.set('wid', route.websiteOverride);
  }
  if (route.seasonOverride && route.seasonOverride !== league.seasonId) {
    params.set('season', route.seasonOverride);
  }

  let path = prefix;

  if (route.screen === 'games') {
    path = `${prefix}/games`;
  } else if (route.screen === 'standings') {
    path = `${prefix}/standings`;
  } else if (route.screen === 'leaders') {
    path = `${prefix}/leaders`;
  } else if (route.screen === 'team' && route.entityId) {
    const tabSlug = TEAM_TAB_TO_SLUG[route.teamTab];
    path = tabSlug
      ? `${prefix}/team/${encodeURIComponent(route.entityId)}/${tabSlug}`
      : `${prefix}/team/${encodeURIComponent(route.entityId)}`;
  } else if (route.screen === 'scouting' && route.entityId) {
    path = `${prefix}/team/${encodeURIComponent(route.entityId)}/scouting`;
    if (route.scoutingMode !== 'hex') params.set('mode', route.scoutingMode);
    if (route.scoutingMetric !== 'vsAvg') params.set('metric', route.scoutingMetric);
  } else if (route.screen === 'person' && route.personId) {
    const tabSlug = PERSON_TAB_TO_SLUG[route.personTab];
    path = tabSlug
      ? `${prefix}/player/${encodeURIComponent(route.personId)}/${tabSlug}`
      : `${prefix}/player/${encodeURIComponent(route.personId)}`;
  } else if (route.screen === 'matchup' && route.fixtureId) {
    path = `${prefix}/game/${encodeURIComponent(route.fixtureId)}/matchup`;
    if (route.entityId) params.set('team', route.entityId);
  } else if (route.screen === 'match' && route.fixtureId) {
    path =
      route.matchTab !== 'boxscore'
        ? `${prefix}/game/${encodeURIComponent(route.fixtureId)}/${route.matchTab}`
        : `${prefix}/game/${encodeURIComponent(route.fixtureId)}`;
  } else if (route.screen === 'match') {
    path = prefix;
  }

  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
