import type { Config, Context } from '@netlify/edge-functions';
import {
  fetchEntityMetaSummary,
  fetchFixtureMetaSummary,
  fetchPersonMetaSummary,
  formatShortDateTime,
  normalizeHexGlow,
  parseEdgeUrl,
  parseFixtureStatus,
} from '../shared/sportradar.ts';

export const config: Config = {
  path: '/*',
  excludedPath: [
    '/assets/*',
    '/api/*',
    '/.netlify/*',
    '/*.js',
    '/*.mjs',
    '/*.css',
    '/*.svg',
    '/*.png',
    '/*.jpg',
    '/*.jpeg',
    '/*.webp',
    '/*.ico',
    '/*.webmanifest',
    '/*.txt',
    '/*.map',
  ],
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function replaceTag(
  html: string,
  pattern: RegExp,
  replacement: string,
  fallbackBeforeHeadEnd = false
): string {
  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }
  if (fallbackBeforeHeadEnd) {
    return html.replace('</head>', `    ${replacement}\n  </head>`);
  }
  return html;
}

function replaceMetaContent(
  html: string,
  attr: 'name' | 'property',
  key: string,
  value: string
): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `<meta\\b[^>]*\\b${attr}=["']${escapedKey}["'][^>]*>`,
    'i'
  );
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`;
  return replaceTag(html, re, tag, true);
}

const MATCH_TAB_LABEL: Record<string, string> = {
  boxscore: 'Box Score',
  gamecast: 'Gamecast',
  pbp: 'Play-by-Play',
  teamstats: 'Team Stats',
  shotchart: 'Shot Chart',
  matchup: 'Matchup Scouting',
};

const TEAM_TAB_LABEL: Record<string, string> = {
  summary: 'Team Overview',
  roster: 'Roster',
  fixtures: 'Schedule',
  statistics: 'Player Stats',
};

const PERSON_TAB_LABEL: Record<string, string> = {
  log: 'Game Log',
  statistics: 'Season Splits',
  shotchart: 'Shooting Efficiency',
};

export default async (request: Request, context: Context) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return context.next();
  }

  const response = await context.next();
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) {
    return response;
  }

  const reqUrl = new URL(request.url);
  const route = await parseEdgeUrl(reqUrl);
  const origin = reqUrl.origin;
  const canonicalUrl = `${origin}${route.canonicalPath}`;

  const ogParams = new URLSearchParams({
    type: route.kind,
    league: route.league.key,
  });
  if (route.websiteId !== route.league.websiteId) {
    ogParams.set('wid', route.websiteId);
  }
  if (route.seasonId && route.seasonId !== route.league.seasonId) {
    ogParams.set('season', route.seasonId);
  }
  if (route.fixtureId) ogParams.set('fixtureId', route.fixtureId);
  if (route.entityId) ogParams.set('entityId', route.entityId);
  if (route.personId) ogParams.set('personId', route.personId);
  if (route.tab) ogParams.set('tab', route.tab);
  if (route.mode) ogParams.set('mode', route.mode);
  if (route.metric) ogParams.set('metric', route.metric);

  const ogImageUrl = `${origin}/api/og?${ogParams.toString()}`;

  let title = `${route.league.shortName} Box Score — Basketball Austria Mobile`;
  let ogTitle = `${route.league.name} — Box Scores & Analytics`;
  let description = `Mobile-first scoreboard, box scores, court shot heatmaps, and Top 5 team scouting for ${route.league.name}.`;
  let ogType = 'website';
  let themeColor = '#0a0a0c';

  if (route.kind === 'games') {
    title = `Games & Schedule · ${route.league.shortName} — Basketball Austria`;
    ogTitle = `${route.league.shortName} Schedule & Scores`;
    description = `Upcoming fixtures, tip-off times, and final scores for ${route.league.name}.`;
  } else if (route.kind === 'standings') {
    title = `Standings Table · ${route.league.shortName} — Basketball Austria`;
    ogTitle = `${route.league.shortName} Standings`;
    description = `Live league table, win-loss records, and points differential for ${route.league.name}.`;
  } else if (route.kind === 'leaders') {
    title = `Stat Leaders · ${route.league.shortName} — Basketball Austria`;
    ogTitle = `${route.league.shortName} Stat Leaders`;
    description = `Season scoring, rebounding, assists, efficiency, and shooting leaders in ${route.league.name}.`;
  } else if (route.kind === 'match' && route.fixtureId) {
    ogType = 'article';
    const data = await fetchFixtureMetaSummary(route.websiteId, route.fixtureId, 3200);
    const fx = data?.fixture;
    if (fx?.competitors?.length) {
      const home = fx.competitors.find((c) => c.isHome) || fx.competitors[0];
      const away = fx.competitors.find((c) => !c.isHome) || fx.competitors[1];
      const { finished, live } = parseFixtureStatus(fx.status);
      const hasScore = (finished || live) && home?.score != null && away?.score != null;
      const hCode = home?.code || home?.name || 'HOME';
      const aCode = away?.code || away?.name || 'AWAY';
      const scoreLine = hasScore ? `${hCode} ${home.score}–${away.score} ${aCode}` : `${hCode} vs ${aCode}`;
      const dateStr = formatShortDateTime(fx.startTimeLocal || fx.startTimeUTC);
      const tabLabel = MATCH_TAB_LABEL[route.tab || 'boxscore'] || 'Box Score';

      title =
        route.tab && route.tab !== 'boxscore'
          ? `${tabLabel} · ${scoreLine} — ${route.league.shortName}`
          : `${scoreLine}${live ? ' · LIVE' : finished ? ' · Final' : dateStr ? ` · ${dateStr}` : ''} — ${route.league.shortName}`;
      ogTitle = `${scoreLine} (${route.league.shortName})`;
      description = route.tab === 'matchup'
        ? `${route.league.name}: ${home?.name || hCode} vs ${away?.name || aCode}. Pre-game scouting: personnel, shot tendencies and areas to review.`
        : `${route.league.name}: ${home?.name || hCode} vs ${away?.name || aCode}${hasScore ? ` (${home.score}–${away.score})` : ''}${fx.venue ? ` · ${fx.venue}` : ''}. Box score, play-by-play & shot charts.`;
    }
  } else if ((route.kind === 'scouting' || route.kind === 'team') && route.entityId) {
    const data = await fetchEntityMetaSummary(route.websiteId, route.entityId, route.seasonId, 3200);
    const banner = data?.team?.banner;
    const teamName = banner?.name || 'Team';
    themeColor = normalizeHexGlow(banner?.color, '#0a0a0c');
    const leaders = data?.team?.summary?.featuredStatLeaders?.card?.items || [];

    if (route.kind === 'scouting') {
      ogType = 'article';
      const leaderList = leaders
        .slice(0, 5)
        .map((l) => `${l.person.name.split(' ').slice(-1)[0]} (${l.value})`)
        .join(', ');
      title = `Shot Scouting: ${teamName} · ${route.league.shortName}`;
      ogTitle = `${teamName} — Top 5 Shot Scouting`;
      description = leaderList
        ? `Court heatmaps & zone efficiency for ${teamName}'s top scorers: ${leaderList} (${route.league.name}).`
        : `Top 5 scoring leaders shot heatmaps and efficiency profiles for ${teamName} in ${route.league.name}.`;
    } else {
      const tabLabel = TEAM_TAB_LABEL[route.tab || 'summary'] || 'Team Overview';
      title =
        route.tab && route.tab !== 'summary'
          ? `${tabLabel} · ${teamName} · ${route.league.shortName}`
          : `${teamName} · ${route.league.shortName}`;
      ogTitle = `${teamName} · ${route.league.shortName}`;
      description = `${route.league.name} team overview, roster, schedule, player stats, and Top 5 shot scouting for ${teamName}.`;
    }
  } else if (route.kind === 'person' && route.personId) {
    ogType = 'article';
    const data = await fetchPersonMetaSummary(route.websiteId, route.personId, route.seasonId, 3200);
    const person = data?.person;
    if (person) {
      themeColor = normalizeHexGlow(person.colors?.primary, '#0a0a0c');
      const sub = [person.bib ? `#${person.bib}` : '', person.teamName || '']
        .filter(Boolean)
        .join(' · ');
      const tabLabel = PERSON_TAB_LABEL[route.tab || 'log'] || 'Game Log';
      const avgOrder = ['pointsPerGame', 'reboundsPerGame', 'assistsPerGame'];
      const avgs = [...(person.averages || [])]
        .sort((a, b) => {
          const ia = avgOrder.indexOf(a.key);
          const ib = avgOrder.indexOf(b.key);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        })
        .slice(0, 3)
        .map((a) => `${typeof a.value === 'number' ? a.value.toFixed(1) : a.value} ${a.name}`)
        .join(' · ');

      title =
        route.tab && route.tab !== 'log'
          ? `${tabLabel} · ${person.name} · ${route.league.shortName}`
          : `${person.name}${sub ? ` (${sub})` : ''} · ${route.league.shortName}`;
      ogTitle = `${person.name}${sub ? ` (${sub})` : ''}`;
      description = avgs
        ? `${person.name} — ${avgs}. Game log, season splits & court shot heatzones (${route.league.shortName}).`
        : `${person.name} stats, game logs & court shot heatzones in ${route.league.name}.`;
    }
  }

  let html = await response.text();
  html = replaceTag(html, /<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = replaceTag(
    html,
    /<link\b[^>]*\brel=["']canonical["'][^>]*>/i,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    true
  );

  html = replaceMetaContent(html, 'name', 'description', description);
  html = replaceMetaContent(html, 'name', 'theme-color', themeColor);
  html = replaceMetaContent(html, 'property', 'og:site_name', 'Basketball Austria Mobile');
  html = replaceMetaContent(html, 'property', 'og:type', ogType);
  html = replaceMetaContent(html, 'property', 'og:title', ogTitle);
  html = replaceMetaContent(html, 'property', 'og:description', description);
  html = replaceMetaContent(html, 'property', 'og:url', canonicalUrl);
  html = replaceMetaContent(html, 'property', 'og:image', ogImageUrl);
  html = replaceMetaContent(html, 'name', 'twitter:card', 'summary_large_image');
  html = replaceMetaContent(html, 'name', 'twitter:title', ogTitle);
  html = replaceMetaContent(html, 'name', 'twitter:description', description);
  html = replaceMetaContent(html, 'name', 'twitter:image', ogImageUrl);

  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.set('content-type', 'text/html; charset=utf-8');
  return new Response(html, { status: response.status, headers });
};
