export interface EdgeLeague {
  key: string;
  slug: string;
  name: string;
  shortName: string;
  websiteId: string;
  seasonId?: string;
  hasStandings?: boolean;
  group: 'Pro & Cup' | 'Youth (Nachwuchs)';
}

export const EDGE_LEAGUES: EdgeLeague[] = [
  { key: '260', slug: 'bsl', name: 'win2day Basketball Superliga', shortName: 'BSL', websiteId: '260', hasStandings: true, group: 'Pro & Cup' },
  { key: '261', slug: 'bdsl', name: 'win2day Damen Superliga', shortName: 'BDSL', websiteId: '261', hasStandings: true, group: 'Pro & Cup' },
  { key: '262', slug: 'b2l', name: 'Basketball Zweite Liga', shortName: 'B2L', websiteId: '262', hasStandings: true, group: 'Pro & Cup' },
  { key: '263', slug: 'bd2l', name: 'Damen Zweite Liga', shortName: 'BD2L', websiteId: '263', hasStandings: true, group: 'Pro & Cup' },
  { key: '265', slug: 'dnl', name: 'Damen National League', shortName: 'DNL', websiteId: '265', seasonId: '057a40a3-8a92-11f1-85cf-c169ebe51eff', hasStandings: true, group: 'Pro & Cup' },
  { key: '267', slug: 'cup', name: 'Cup Herren', shortName: 'Cup', websiteId: '267', hasStandings: false, group: 'Pro & Cup' },
  { key: '266', slug: 'damen-cup', name: 'Cup Damen', shortName: 'Damen Cup', websiteId: '266', hasStandings: false, group: 'Pro & Cup' },
  { key: '264', slug: 'supercup', name: 'Supercup', shortName: 'Supercup', websiteId: '264', hasStandings: false, group: 'Pro & Cup' },
  { key: '329', slug: 'rbb', name: 'Rollstuhl Bundesliga', shortName: 'RBB', websiteId: '329', hasStandings: true, group: 'Pro & Cup' },
  { key: 'sl19', slug: 'sl19', name: 'SL19', shortName: 'SL19', websiteId: '236', seasonId: '1ed78108-8cbc-11f1-ae30-3dff869fae94', hasStandings: true, group: 'Youth (Nachwuchs)' },
  { key: 'sl19w', slug: 'sl19w', name: 'SL19 weiblich', shortName: 'SL19w', websiteId: '236', seasonId: '8fe863f9-8cbc-11f1-bb41-fb9daef400ae', hasStandings: true, group: 'Youth (Nachwuchs)' },
  { key: 'sl16', slug: 'sl16', name: 'SL16', shortName: 'SL16', websiteId: '236', seasonId: '25c55ee6-8cba-11f1-a02e-f7aacb9bd9f0', hasStandings: true, group: 'Youth (Nachwuchs)' },
  { key: 'sl16w', slug: 'sl16w', name: 'SL16 weiblich', shortName: 'SL16w', websiteId: '236', seasonId: '90455c99-8cbb-11f1-a355-152e9543e28e', hasStandings: true, group: 'Youth (Nachwuchs)' },
];

export const DEFAULT_EDGE_LEAGUE = EDGE_LEAGUES[0];
const API_BASE = 'https://embed-api.eui.connect.sportradar.com/v1/embed';

export type RouteKind = 'match' | 'team' | 'scouting' | 'person' | 'games' | 'standings' | 'leaders';

export interface ParsedEdgeRoute {
  kind: RouteKind;
  league: EdgeLeague;
  websiteId: string;
  seasonId?: string;
  fixtureId?: string;
  entityId?: string;
  personId?: string;
  tab?: string;
  mode?: string;
  metric?: string;
  canonicalPath: string;
}

export function resolveEdgeLeague(param: string | null | undefined): EdgeLeague | undefined {
  if (!param) return undefined;
  const norm = param.trim().toLowerCase();
  return EDGE_LEAGUES.find(
    (l) => l.key.toLowerCase() === norm || l.slug.toLowerCase() === norm
  );
}

export async function decodeZlibBase64Url(token: string): Promise<Record<string, string> | null> {
  const idx = token.indexOf('~');
  if (idx < 0) return null;
  let b64 = token.slice(idx + 1).replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';

  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    await writer.write(bytes);
    await writer.close();
    const out = await new Response(ds.readable).text();
    return JSON.parse(out) as Record<string, string>;
  } catch {
    return null;
  }
}

export async function encodeZlibBase64Url(payload: Record<string, string>): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  await writer.write(bytes);
  await writer.close();
  const ab = await new Response(cs.readable).arrayBuffer();
  const arr = new Uint8Array(ab);
  let bin = '';
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function parseEdgeUrl(url: URL): Promise<ParsedEdgeRoute> {
  const qs = url.searchParams;
  const queryLeague = resolveEdgeLeague(qs.get('league'));
  const widParam = qs.get('wid') || undefined;
  const seasonParam = qs.get('season') || undefined;

  const wToken = qs.get('~w');
  if (wToken) {
    const decoded = await decodeZlibBase64Url(wToken);
    if (decoded) {
      const seasonLeague = decoded.s
        ? EDGE_LEAGUES.find((l) => l.seasonId === decoded.s)
        : undefined;
      const league = queryLeague || seasonLeague || DEFAULT_EDGE_LEAGUE;
      const websiteId = widParam || (decoded.s && !seasonLeague ? '236' : league.websiteId);
      const seasonId = seasonParam || (decoded.s && !seasonLeague ? decoded.s : league.seasonId);

      if (decoded.f) {
        const tab =
          decoded.z === 'pbp'
            ? 'pbp'
            : decoded.z === 'analysis'
              ? 'teamstats'
              : decoded.z === 'shot_chart'
                ? 'shotchart'
                : 'boxscore';
        const suffix = tab !== 'boxscore' ? `/${tab}` : '';
        return {
          kind: 'match',
          league,
          websiteId,
          seasonId,
          fixtureId: decoded.f,
          tab,
          canonicalPath: `/${league.slug}/game/${decoded.f}${suffix}`,
        };
      }
      if (decoded.e) {
        const tab = decoded.z || 'summary';
        const slugMap: Record<string, string> = {
          roster: '/roster',
          fixtures: '/schedule',
          statistics: '/stats',
        };
        return {
          kind: 'team',
          league,
          websiteId,
          seasonId,
          entityId: decoded.e,
          tab,
          canonicalPath: `/${league.slug}/team/${decoded.e}${slugMap[tab] || ''}`,
        };
      }
      if (decoded.p) {
        const tab = decoded.z === 'statistics' ? 'statistics' : 'log';
        return {
          kind: 'person',
          league,
          websiteId,
          seasonId,
          personId: decoded.p,
          tab,
          canonicalPath: `/${league.slug}/player/${decoded.p}${tab === 'statistics' ? '/splits' : ''}`,
        };
      }
    }
  }

  const segs = url.pathname
    .split('/')
    .map((s) => decodeURIComponent(s).trim())
    .filter(Boolean);

  let idx = 0;
  const pathLeague = segs[0] ? resolveEdgeLeague(segs[0]) : undefined;
  const league = pathLeague || queryLeague || DEFAULT_EDGE_LEAGUE;
  if (pathLeague) idx = 1;

  const section = (segs[idx] || '').toLowerCase();
  const arg1 = segs[idx + 1] || '';
  const arg2 = (segs[idx + 2] || '').toLowerCase();
  const websiteId = widParam || league.websiteId;
  const seasonId = seasonParam || league.seasonId;

  const extraParams = new URLSearchParams();
  if (websiteId !== league.websiteId) extraParams.set('wid', websiteId);
  if (seasonId && seasonId !== league.seasonId) extraParams.set('season', seasonId);
  const extraQs = extraParams.toString() ? `?${extraParams.toString()}` : '';

  if (section === 'games' || section === 'schedule') {
    return {
      kind: 'games',
      league,
      websiteId,
      seasonId,
      canonicalPath: `/${league.slug}/games${extraQs}`,
    };
  }
  if (section === 'standings' || section === 'table') {
    return {
      kind: 'standings',
      league,
      websiteId,
      seasonId,
      canonicalPath: `/${league.slug}/standings${extraQs}`,
    };
  }
  if (section === 'leaders') {
    return {
      kind: 'leaders',
      league,
      websiteId,
      seasonId,
      canonicalPath: `/${league.slug}/leaders${extraQs}`,
    };
  }
  if ((section === 'game' || section === 'match') && arg1) {
    const validTabs = new Set(['gamecast', 'boxscore', 'pbp', 'teamstats', 'shotchart', 'matchup']);
    const candidate = validTabs.has(arg2) ? arg2 : (qs.get('tab') || '').toLowerCase();
    const tab = validTabs.has(candidate) ? candidate : 'boxscore';
    const suffix = tab !== 'boxscore' ? `/${tab}` : '';
    const matchParams = new URLSearchParams(extraParams);
    if (tab === 'matchup' && qs.get('team')) matchParams.set('team', qs.get('team')!);
    const matchQs = matchParams.toString() ? `?${matchParams.toString()}` : '';
    return {
      kind: 'match',
      league,
      websiteId,
      seasonId,
      fixtureId: arg1,
      tab,
      canonicalPath: `/${league.slug}/game/${arg1}${suffix}${matchQs}`,
    };
  }
  if (section === 'team' && arg1) {
    if (arg2 === 'scouting') {
      const mode = qs.get('mode') || 'hex';
      const metric = qs.get('metric') || 'vsAvg';
      const sp = new URLSearchParams(extraParams);
      if (mode !== 'hex') sp.set('mode', mode);
      if (metric !== 'vsAvg') sp.set('metric', metric);
      const sq = sp.toString() ? `?${sp.toString()}` : '';
      return {
        kind: 'scouting',
        league,
        websiteId,
        seasonId,
        entityId: arg1,
        mode,
        metric,
        canonicalPath: `/${league.slug}/team/${arg1}/scouting${sq}`,
      };
    }
    const tabMap: Record<string, string> = {
      roster: 'roster',
      schedule: 'fixtures',
      fixtures: 'fixtures',
      stats: 'statistics',
      statistics: 'statistics',
    };
    const slugMap: Record<string, string> = {
      roster: '/roster',
      fixtures: '/schedule',
      statistics: '/stats',
    };
    const tab = tabMap[arg2] || tabMap[(qs.get('tab') || '').toLowerCase()] || 'summary';
    return {
      kind: 'team',
      league,
      websiteId,
      seasonId,
      entityId: arg1,
      tab,
      canonicalPath: `/${league.slug}/team/${arg1}${slugMap[tab] || ''}${extraQs}`,
    };
  }
  if ((section === 'player' || section === 'person') && arg1) {
    const tabMap: Record<string, string> = {
      splits: 'statistics',
      statistics: 'statistics',
      stats: 'statistics',
      shotchart: 'shotchart',
      shots: 'shotchart',
    };
    const slugMap: Record<string, string> = {
      statistics: '/splits',
      shotchart: '/shotchart',
    };
    const tab = tabMap[arg2] || tabMap[(qs.get('tab') || '').toLowerCase()] || 'log';
    return {
      kind: 'person',
      league,
      websiteId,
      seasonId,
      personId: arg1,
      tab,
      canonicalPath: `/${league.slug}/player/${arg1}${slugMap[tab] || ''}${extraQs}`,
    };
  }

  const legacyFx = qs.get('fixtureId');
  if (legacyFx) {
    return {
      kind: 'match',
      league,
      websiteId,
      seasonId,
      fixtureId: legacyFx,
      tab: (qs.get('tab') || 'boxscore').toLowerCase(),
      canonicalPath: `/${league.slug}/game/${legacyFx}${extraQs}`,
    };
  }

  return {
    kind: 'games',
    league,
    websiteId,
    seasonId,
    canonicalPath: pathLeague ? `/${league.slug}${extraQs}` : `/${extraQs}`,
  };
}

export async function fetchSportradarJson<T>(
  url: string,
  timeoutMs = 1800
): Promise<T | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: T };
    return json?.data ?? null;
  } catch {
    return null;
  }
}

export type FixtureStatusLike = { label?: string; value?: string } | string | null | undefined;

export function parseFixtureStatus(status: FixtureStatusLike): {
  finished: boolean;
  live: boolean;
} {
  const raw = typeof status === 'string' ? status : status?.value || status?.label || '';
  const st = String(raw).trim().toUpperCase();
  const finished =
    st === 'CONFIRMED' ||
    st === 'FINISHED' ||
    st === 'ENDED' ||
    st === 'FINAL' ||
    st === 'COMPLETE' ||
    st === 'CLOSED';
  const live =
    st === 'IN_PROGRESS' ||
    st === 'LIVE' ||
    st === 'STARTED' ||
    st === 'PLAYING' ||
    st === 'WARM_UP' ||
    st === 'ON_PITCH' ||
    st === 'ABOUT_TO_START' ||
    st === 'Q1' ||
    st === 'Q2' ||
    st === 'Q3' ||
    st === 'Q4' ||
    st === 'OT' ||
    st === 'HALFTIME';
  return { finished, live };
}

export async function fetchFixtureMetaSummary(
  websiteId: string,
  fixtureId: string,
  timeoutMs = 1800
) {
  const qs = new URLSearchParams({ locale: 'de-AT', fixtureId, sub: 'statistics' });
  return fetchSportradarJson<{
    fixture?: {
      fixtureId: string;
      status?: FixtureStatusLike;
      startTimeLocal?: string | null;
      startTimeUTC?: string | null;
      venue?: string | null;
      competitors?: Array<{
        code?: string;
        name: string;
        score?: string | number | null;
        isHome?: boolean;
        logo?: string;
        colors?: { primary?: string };
      }>;
      scores?: Array<{
        period: string;
        scores: Record<string, number>;
      }>;
    };
    summary?: {
      banner?: {
        competition?: { name?: string };
      };
    };
  }>(`${API_BASE}/${websiteId}/fixture_detail?${qs.toString()}`, timeoutMs);
}

export async function fetchEntityMetaSummary(
  websiteId: string,
  entityId: string,
  seasonId?: string,
  timeoutMs = 1800
) {
  const qs = new URLSearchParams({ locale: 'de-AT' });
  if (seasonId) {
    qs.set('state', await encodeZlibBase64Url({ s: seasonId, l: 'de-AT', e: entityId, z: 'summary' }));
  } else {
    qs.set('entityId', entityId);
  }
  return fetchSportradarJson<{
    team?: {
      banner?: {
        name?: string;
        logoURL?: string | null;
        color?: string | null;
      };
      summary?: {
        featuredStatLeaders?: {
          card?: {
            items?: Array<{
              person: { id: string; name: string; imageURL?: string | null };
              value: string | number;
            }>;
          };
        };
      };
    };
  }>(`${API_BASE}/${websiteId}/entity_detail?${qs.toString()}`, timeoutMs);
}

export async function fetchPersonMetaSummary(
  websiteId: string,
  personId: string,
  seasonId?: string,
  timeoutMs = 1800
) {
  const qs = new URLSearchParams({ locale: 'de-AT' });
  if (seasonId) {
    qs.set('state', await encodeZlibBase64Url({ s: seasonId, l: 'de-AT', p: personId, z: 'log' }));
  } else {
    qs.set('personId', personId);
  }
  return fetchSportradarJson<{
    person?: {
      name: string;
      bib?: string | null;
      teamName?: string | null;
      teamImage?: string | null;
      imageURL?: string | null;
      colors?: { primary?: string | null };
      info?: Array<{ key: string; value?: string | number | null }>;
      averages?: Array<{ key: string; name: string; value: number | string }>;
    };
  }>(`${API_BASE}/${websiteId}/person_detail?${qs.toString()}`, timeoutMs);
}

export function normalizeHexGlow(raw?: string | null, fallback = '#0a0a0c'): string {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  // Brighten near-black team primary colors slightly so dark-mode glow stays visible
  if (r < 28 && g < 28 && b < 28) return '#dc2626';
  return `#${cleaned}`;
}

export function formatShortDateTime(iso?: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'Europe/Vienna',
    });
  } catch {
    return '';
  }
}
