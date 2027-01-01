import { formatDateTimeBadge, isGameFinished, isGameLive } from './api';
import type { LeagueConfig } from './leagues';
import type { AppRouteState, MatchTab, PersonTab, TeamTab } from './routing';
import type { FixtureDetailData, StandingRow } from './types';

export interface ViewMetaOverride {
  entityName?: string;
  personName?: string;
  subtitle?: string;
  description?: string;
  accentColor?: string;
}

export interface PageMetaPayload {
  title: string;
  description: string;
  shareTitle: string;
  shareText: string;
  canonicalUrl: string;
  ogImageUrl: string;
  ogType: 'website' | 'article';
  themeColor: string;
}

const MATCH_TAB_LABEL: Record<MatchTab, string> = {
  boxscore: 'Box Score',
  gamecast: 'Gamecast',
  pbp: 'Play-by-Play',
  teamstats: 'Team Stats',
  shotchart: 'Shot Chart',
};

const TEAM_TAB_LABEL: Record<TeamTab, string> = {
  summary: 'Team Overview',
  roster: 'Roster',
  fixtures: 'Schedule',
  statistics: 'Player Stats',
};

const PERSON_TAB_LABEL: Record<PersonTab, string> = {
  log: 'Game Log',
  statistics: 'Season Splits',
  shotchart: 'Shooting Efficiency',
};

export function buildOgImagePath(route: AppRouteState): string {
  const params = new URLSearchParams();
  params.set('type', route.screen === 'matchup' ? 'match' : route.screen);
  params.set('league', route.leagueKey);
  if (route.websiteOverride) params.set('wid', route.websiteOverride);
  if (route.seasonOverride) params.set('season', route.seasonOverride);

  if ((route.screen === 'match' || route.screen === 'matchup') && route.fixtureId) {
    params.set('fixtureId', route.fixtureId);
    if (route.screen === 'matchup') params.set('tab', 'matchup');
    else if (route.matchTab !== 'boxscore') params.set('tab', route.matchTab);
  } else if ((route.screen === 'team' || route.screen === 'scouting') && route.entityId) {
    params.set('entityId', route.entityId);
    if (route.screen === 'team' && route.teamTab !== 'summary') {
      params.set('tab', route.teamTab);
    }
    if (route.screen === 'scouting') {
      params.set('mode', route.scoutingMode);
      params.set('metric', route.scoutingMetric);
    }
  } else if (route.screen === 'person' && route.personId) {
    params.set('personId', route.personId);
    if (route.personTab !== 'log') params.set('tab', route.personTab);
  }

  return `/api/og?${params.toString()}`;
}

export function buildPageMetadata(args: {
  origin: string;
  canonicalPath: string;
  route: AppRouteState;
  league: LeagueConfig;
  detail?: FixtureDetailData | null;
  standingRow?: StandingRow;
  override?: ViewMetaOverride;
}): PageMetaPayload {
  const { origin, canonicalPath, route, league, detail, standingRow, override } = args;
  const canonicalUrl = `${origin}${canonicalPath}`;
  const ogImageUrl = `${origin}${buildOgImagePath(route)}`;
  const defaultTheme = '#0a0a0c';

  if (route.screen === 'games') {
    const title = `Games & Schedule · ${league.shortName} — Basketball Austria`;
    const description = `Upcoming fixtures, tip-off times, and final scores for ${league.name} (${league.shortName}).`;
    return {
      title,
      description,
      shareTitle: `${league.shortName} Schedule & Scores`,
      shareText: `Follow ${league.name} fixtures and results`,
      canonicalUrl,
      ogImageUrl,
      ogType: 'website',
      themeColor: defaultTheme,
    };
  }

  if (route.screen === 'standings') {
    const title = `Standings Table · ${league.shortName} — Basketball Austria`;
    const description = `Live league table, win-loss records, points differential, and team links for ${league.name}.`;
    return {
      title,
      description,
      shareTitle: `${league.shortName} Standings`,
      shareText: `${league.name} league standings table`,
      canonicalUrl,
      ogImageUrl,
      ogType: 'website',
      themeColor: defaultTheme,
    };
  }

  if (route.screen === 'leaders') {
    const title = `Stat Leaders · ${league.shortName} — Basketball Austria`;
    const description = `Season scoring, rebounding, assists, efficiency, and shooting leaders in ${league.name}.`;
    return {
      title,
      description,
      shareTitle: `${league.shortName} Stat Leaders`,
      shareText: `League statistical leaders for ${league.name}`,
      canonicalUrl,
      ogImageUrl,
      ogType: 'website',
      themeColor: defaultTheme,
    };
  }

  if (route.screen === 'matchup' && route.fixtureId) {
    const label = override?.entityName || league.shortName;
    return {
      title: `Matchup Scouting · ${label}`,
      description: override?.description || `Pre-game matchup scouting using prior games in ${league.name}.`,
      shareTitle: `${label} — Matchup Scouting`,
      shareText: 'Pre-game scouting: personnel, shot tendencies and areas to review.',
      canonicalUrl, ogImageUrl, ogType: 'article', themeColor: defaultTheme,
    };
  }

  if (route.screen === 'scouting' && route.entityId) {
    const teamName = override?.entityName || standingRow?.team.name || 'Team';
    const record = standingRow
      ? `#${standingRow.position} (${standingRow.results.wins}-${standingRow.results.losses})`
      : '';
    const title = `Shot Scouting: ${teamName} · ${league.shortName}`;
    const description =
      override?.description ||
      `Top 5 scoring leaders shot heatmaps, zone splits, and efficiency profiles for ${teamName}${record ? ` (${record})` : ''} in ${league.name}.`;
    return {
      title,
      description,
      shareTitle: `${teamName} — Top 5 Shot Scouting`,
      shareText: `${teamName} Top 5 scoring heatmaps (${league.shortName})`,
      canonicalUrl,
      ogImageUrl,
      ogType: 'article',
      themeColor: override?.accentColor || defaultTheme,
    };
  }

  if (route.screen === 'team' && route.entityId) {
    const teamName = override?.entityName || standingRow?.team.name || 'Team';
    const tabLabel = TEAM_TAB_LABEL[route.teamTab];
    const record = standingRow
      ? `#${standingRow.position} · ${standingRow.results.wins}-${standingRow.results.losses}`
      : '';
    const title =
      route.teamTab === 'summary'
        ? `${teamName}${record ? ` (${record})` : ''} · ${league.shortName}`
        : `${tabLabel} · ${teamName} · ${league.shortName}`;
    const description =
      override?.description ||
      `${league.name} team profile, roster, schedule, player stats, and Top 5 shot scouting for ${teamName}${record ? ` (${record})` : ''}.`;
    return {
      title,
      description,
      shareTitle: `${teamName}${record ? ` (${record})` : ''} · ${league.shortName}`,
      shareText: `${teamName} ${tabLabel.toLowerCase()} in ${league.name}`,
      canonicalUrl,
      ogImageUrl,
      ogType: 'website',
      themeColor: override?.accentColor || defaultTheme,
    };
  }

  if (route.screen === 'person' && route.personId) {
    const playerName = override?.personName || 'Player Profile';
    const tabLabel = PERSON_TAB_LABEL[route.personTab];
    const subtitle = override?.subtitle ? ` (${override.subtitle})` : '';
    const title =
      route.personTab === 'log'
        ? `${playerName}${subtitle} · ${league.shortName}`
        : `${tabLabel} · ${playerName} · ${league.shortName}`;
    const description =
      override?.description ||
      `${playerName}${subtitle} game log, season splits, and court shot heatzone analytics in ${league.name}.`;
    return {
      title,
      description,
      shareTitle: `${playerName}${subtitle} · ${league.shortName}`,
      shareText: `${playerName} ${tabLabel.toLowerCase()} (${league.shortName})`,
      canonicalUrl,
      ogImageUrl,
      ogType: 'article',
      themeColor: override?.accentColor || defaultTheme,
    };
  }

  // Match view
  if (detail?.fixture && detail.fixture.fixtureId === route.fixtureId) {
    const home =
      detail.fixture.competitors.find((c) => c.isHome) || detail.fixture.competitors[0];
    const away =
      detail.fixture.competitors.find((c) => !c.isHome) || detail.fixture.competitors[1];
    const finished = isGameFinished(detail.fixture.status);
    const live = isGameLive(detail.fixture.status);
    const hasScore =
      (finished || live) && home?.score != null && away?.score != null;
    const hCode = home?.code || home?.name || 'HOME';
    const aCode = away?.code || away?.name || 'AWAY';
    const scoreLine = hasScore
      ? `${hCode} ${home.score}–${away.score} ${aCode}`
      : `${hCode} vs ${aCode}`;
    const { date, time } = formatDateTimeBadge(
      detail.fixture.startTimeLocal || detail.fixture.startTimeUTC
    );
    const statusLabel = live
      ? 'LIVE'
      : finished
        ? date
          ? `Final · ${date}`
          : 'Final'
        : [date, time].filter(Boolean).join(' · ');
    const tabLabel = MATCH_TAB_LABEL[route.matchTab];
    const title =
      route.matchTab === 'boxscore'
        ? `${scoreLine}${statusLabel ? ` · ${statusLabel}` : ''} — ${league.shortName}`
        : `${tabLabel} · ${scoreLine} — ${league.shortName}`;

    const hFull = home?.name || hCode;
    const aFull = away?.name || aCode;
    const venue = detail.fixture.venue ? ` · ${detail.fixture.venue}` : '';
    const description = `${league.name}: ${hFull} vs ${aFull}${hasScore ? ` (${home.score}–${away.score})` : ''}${venue}. Box score, play-by-play, team stats, and shot chart.`;

    return {
      title,
      description,
      shareTitle: `${scoreLine} (${league.shortName})`,
      shareText: `${hFull} vs ${aFull} — ${tabLabel}`,
      canonicalUrl,
      ogImageUrl,
      ogType: 'article',
      themeColor: defaultTheme,
    };
  }

  return {
    title: `${league.shortName} Box Score — Basketball Austria Mobile`,
    description: `Mobile-first scoreboard, box scores, shot heatmaps, team scouting, standings, and player stats for ${league.name}.`,
    shareTitle: `${league.shortName} — Basketball Austria Mobile`,
    shareText: `${league.name} live scores, box scores & shot analytics`,
    canonicalUrl,
    ogImageUrl,
    ogType: 'website',
    themeColor: defaultTheme,
  };
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function applyDocumentMetadata(meta: PageMetaPayload) {
  if (typeof document === 'undefined') return;
  document.title = meta.title;
  upsertCanonical(meta.canonicalUrl);
  upsertMeta('name', 'description', meta.description);
  upsertMeta('name', 'theme-color', meta.themeColor);

  upsertMeta('property', 'og:site_name', 'Basketball Austria Mobile');
  upsertMeta('property', 'og:type', meta.ogType);
  upsertMeta('property', 'og:title', meta.shareTitle);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:url', meta.canonicalUrl);
  upsertMeta('property', 'og:image', meta.ogImageUrl);

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', meta.shareTitle);
  upsertMeta('name', 'twitter:description', meta.description);
  upsertMeta('name', 'twitter:image', meta.ogImageUrl);
}

export async function shareOrCopyPage(meta?: {
  shareTitle?: string;
  shareText?: string;
  url?: string;
}): Promise<'shared' | 'copied' | 'failed'> {
  const url = meta?.url || window.location.href;
  const title = meta?.shareTitle || document.title;
  const text = meta?.shareText || title;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({ title, text, url });
      return 'shared';
    }
  } catch (err) {
    // If user explicitly cancelled native share sheet on mobile, do not overwrite clipboard silently
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'failed';
    }
  }

  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}
