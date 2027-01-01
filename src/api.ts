import pako from 'pako';
import type {
  EntityDetailData,
  FixtureDetailData,
  FixtureSummary,
  GameStatus,
  PersonDetailData,
  StandingsData,
  StandingRow,
  StatLeaderCategory,
  StatPersonsCategory,
  WidgetLink,
} from './types';

const API_BASE = 'https://embed-api.eui.connect.sportradar.com/v1/embed';

export interface DecodedWidgetState {
  pageType: string;
  fixtureId?: string;
  seasonId?: string;
  locale?: string;
  sub?: string;
  entityId?: string;
  personId?: string;
}

/**
 * Decode a Sportradar ~w=<type>~<urlsafe-base64-zlib> token or a full basketballaustria.at URL.
 */
export function parseBasketballAustriaInput(input: string): DecodedWidgetState | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Direct UUID match
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (uuidRegex.test(trimmed)) {
    return { pageType: 'f', fixtureId: trimmed };
  }

  let token: string | null = null;

  try {
    const maybeUrl = trimmed.startsWith('http') ? new URL(trimmed) : new URL(`https://basketballaustria.at/${trimmed.replace(/^\?/, '?')}`);
    const wParam = maybeUrl.searchParams.get('~w');
    if (wParam) token = wParam;
    const fParam = maybeUrl.searchParams.get('fixtureId');
    if (!token && fParam && uuidRegex.test(fParam)) {
      return { pageType: 'f', fixtureId: fParam };
    }
  } catch {
    // Fall back to direct token check
  }

  if (!token && trimmed.includes('~')) {
    token = trimmed.replace(/^.*~w=/, '').split('&')[0];
  }

  if (!token || !token.includes('~')) return null;

  const idx = token.indexOf('~');
  const pageType = token.slice(0, idx);
  let b64 = token.slice(idx + 1).replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';

  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const inflated = pako.inflate(bytes, { to: 'string' });
    const parsed = JSON.parse(inflated) as Record<string, string>;
    return {
      pageType,
      fixtureId: parsed.f,
      seasonId: parsed.s,
      locale: parsed.l,
      sub: parsed.z,
      entityId: parsed.e,
      personId: parsed.p,
    };
  } catch {
    return null;
  }
}

export function encodeWidgetState(payload: Record<string, string>): string {
  const json = JSON.stringify(payload);
  const deflated = pako.deflate(json);
  let bin = '';
  for (let i = 0; i < deflated.length; i++) {
    bin += String.fromCharCode(deflated[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function fetchEmbedJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, signal ? { signal } : undefined);
  if (!res.ok) {
    throw new Error(`API returned HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { data?: T; meta?: { code?: number } };
  if (!payload || !payload.data) {
    throw new Error('Unexpected API response shape');
  }
  return payload.data;
}

export interface LeagueFixturesResult {
  seasonId: string;
  upcoming: FixtureSummary[];
  results: FixtureSummary[];
  allGames: FixtureSummary[];
  reportedSeasonId?: string;
}

export async function fetchLeagueFixtures(
  websiteId: string,
  seasonId?: string,
  locale = 'de-AT',
  options?: { strictSeason?: boolean; signal?: AbortSignal }
): Promise<LeagueFixturesResult> {
  const qs = new URLSearchParams({ locale });
  if (seasonId) qs.set('seasonId', seasonId);

  const upcomingData = await fetchEmbedJson<{
    seasonId?: string;
    fixtures?: FixtureSummary[];
  }>(`${API_BASE}/${websiteId}/fixtures?${qs.toString()}`, options?.signal);

  if (options?.strictSeason && seasonId && upcomingData.seasonId && seasonId !== upcomingData.seasonId) {
    throw new Error('The schedule response did not match the requested season.');
  }
  const resolvedSeasonId = seasonId || upcomingData.seasonId || '';
  if (options?.strictSeason && !resolvedSeasonId) throw new Error('The schedule season could not be verified.');
  if (options?.strictSeason && !Array.isArray(upcomingData.fixtures)) throw new Error('The season schedule was unavailable.');
  const upcoming = upcomingData.fixtures || [];

  let results: FixtureSummary[] = [];
  if (resolvedSeasonId) {
    const state = encodeWidgetState({
      s: resolvedSeasonId,
      l: locale,
      z: 'RESULTS',
    });
    const resQs = new URLSearchParams({ locale, state });
    try {
      const resultsData = await fetchEmbedJson<{ seasonId?: string; fixtures?: FixtureSummary[] }>(
        `${API_BASE}/${websiteId}/fixtures?${resQs.toString()}`, options?.signal
      );
      if (options?.strictSeason && resultsData.seasonId && resultsData.seasonId !== resolvedSeasonId) {
        throw new Error('The results response did not match the requested season.');
      }
      if (options?.strictSeason && !Array.isArray(resultsData.fixtures)) throw new Error('The season results were unavailable.');
      results = resultsData.fixtures || [];
    } catch (error) {
      if (options?.strictSeason) throw error;
      results = [];
    }
  }

  const byId = new Map<string, FixtureSummary>();
  for (const fx of [...results, ...upcoming]) {
    if (fx?.fixtureId) byId.set(fx.fixtureId, fx);
  }

  const allGames = Array.from(byId.values()).sort((a, b) => {
    const ta = a.startTimeUTC || a.startTimeLocal || '';
    const tb = b.startTimeUTC || b.startTimeLocal || '';
    return ta.localeCompare(tb);
  });

  return {
    seasonId: resolvedSeasonId,
    upcoming,
    results,
    allGames,
    reportedSeasonId: upcomingData.seasonId,
  };
}

export async function fetchFixtureDetail(
  websiteId: string,
  fixtureId: string,
  sub: 'statistics' | 'pbp' | 'analysis' | 'leaders' = 'statistics',
  locale = 'de-AT',
  signal?: AbortSignal
): Promise<FixtureDetailData> {
  const qs = new URLSearchParams({
    locale,
    fixtureId,
    sub,
  });
  return fetchEmbedJson<FixtureDetailData>(
    `${API_BASE}/${websiteId}/fixture_detail?${qs.toString()}`, signal
  );
}

export async function fetchStandings(
  websiteId: string,
  seasonId?: string,
  locale = 'de-AT'
): Promise<StandingRow[]> {
  const qs = new URLSearchParams({ locale });
  if (seasonId) qs.set('seasonId', seasonId);
  const data = await fetchEmbedJson<StandingsData>(
    `${API_BASE}/${websiteId}/standings?${qs.toString()}`
  );
  return data.standings?.[0]?.rows || [];
}

export async function fetchEntityDetail(
  websiteId: string,
  entityId: string,
  seasonId: string | undefined,
  sub: 'summary' | 'roster' | 'fixtures' | 'statistics' = 'summary',
  locale = 'de-AT'
): Promise<EntityDetailData> {
  const qs = new URLSearchParams({ locale });
  if (seasonId) {
    qs.set(
      'state',
      encodeWidgetState({ s: seasonId, l: locale, e: entityId, z: sub })
    );
  } else {
    qs.set('entityId', entityId);
  }
  return fetchEmbedJson<EntityDetailData>(
    `${API_BASE}/${websiteId}/entity_detail?${qs.toString()}`
  );
}

export async function fetchPersonDetail(
  websiteId: string,
  personId: string,
  seasonId: string | undefined,
  sub: 'statistics' | 'log' = 'log',
  locale = 'de-AT'
): Promise<PersonDetailData> {
  const qs = new URLSearchParams({ locale });
  if (seasonId) {
    qs.set(
      'state',
      encodeWidgetState({ s: seasonId, l: locale, p: personId, z: sub })
    );
  } else {
    qs.set('personId', personId);
  }
  return fetchEmbedJson<PersonDetailData>(
    `${API_BASE}/${websiteId}/person_detail?${qs.toString()}`
  );
}

export async function fetchStatisticsLeaders(
  websiteId: string,
  seasonId?: string,
  locale = 'de-AT'
): Promise<StatLeaderCategory[]> {
  const qs = new URLSearchParams({ locale });
  if (seasonId) qs.set('seasonId', seasonId);
  const data = await fetchEmbedJson<{ statistics?: StatLeaderCategory[] }>(
    `${API_BASE}/${websiteId}/statistics_leaders?${qs.toString()}`
  );
  return data.statistics || [];
}

export async function fetchStatisticsPersons(
  websiteId: string,
  seasonId?: string,
  locale = 'de-AT'
): Promise<StatPersonsCategory[]> {
  const qs = new URLSearchParams({ locale });
  if (seasonId) qs.set('seasonId', seasonId);
  const data = await fetchEmbedJson<{ statistics?: StatPersonsCategory[] }>(
    `${API_BASE}/${websiteId}/statistics_persons?${qs.toString()}`
  );
  return data.statistics || [];
}

export function extractIdFromWidgetLink(
  link: WidgetLink | undefined,
  kind: 'person' | 'entity'
): string | null {
  const w = link?.queryParams?.['~w'];
  if (!w) return null;
  const decoded = parseBasketballAustriaInput(w);
  if (!decoded) return null;
  return kind === 'person' ? decoded.personId || null : decoded.entityId || null;
}

export function toSortableStatValue(val: string | number | null | undefined): number {
  if (val == null || val === '') return -999999;
  if (typeof val === 'number') return Number.isFinite(val) ? val : -999999;
  if (val.startsWith('PT')) return parseMinutesToSeconds(val);
  const parsed = parseFloat(val);
  return Number.isNaN(parsed) ? -999999 : parsed;
}

export function formatTableStatValue(val: string | number | null | undefined): string {
  if (val == null || val === '') return '—';
  if (typeof val === 'string' && val.startsWith('PT')) {
    return formatMinutesExact(val);
  }
  if (typeof val === 'number' && !Number.isInteger(val)) {
    return val.toFixed(1);
  }
  return String(val);
}

export function formatStatCategoryLabel(key: string, fallback?: string): string {
  if (key === 'averages') return 'Averages';
  if (key === 'shootingstatistics') return 'Shooting';
  if (key === 'totals') return 'Totals';
  if (key === 'summarystatistics') return 'Advanced';
  return fallback || key;
}

/** Format ISO duration like PT31M35S -> 32 (compact) or 31:35 (exact) */
export function parseMinutesToSeconds(iso?: string | null): number {
  if (!iso) return 0;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
  if (!match) return 0;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  return Math.round(h * 3600 + m * 60 + s);
}

export function formatMinutesCompact(iso?: string | null): string {
  const sec = parseMinutesToSeconds(iso);
  if (sec <= 0) return '0';
  const rounded = Math.round(sec / 60);
  return String(Math.max(1, rounded));
}

export function formatMinutesExact(iso?: string | null): string {
  const sec = parseMinutesToSeconds(iso);
  if (sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatClock(iso?: string | null): string {
  if (!iso) return '';
  const match = iso.match(/PT(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
  if (!match) return iso;
  const m = Number(match[1] || 0);
  const s = Math.floor(Number(match[2] || 0));
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Format "Coltie Young" -> "C. Young" (like ESPN "A. Sarr") */
export function formatShortPlayerName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 1) return fullName;
  const firstInitial = parts[0].charAt(0).toUpperCase();
  const rest = parts.slice(1).join(' ');
  return `${firstInitial}. ${rest}`;
}

export function isGameFinished(status?: GameStatus): boolean {
  if (!status) return false;
  const norm = String(status).trim().toUpperCase();
  return (
    norm === 'CONFIRMED' ||
    norm === 'FINISHED' ||
    norm === 'ENDED' ||
    norm === 'FINAL' ||
    norm === 'COMPLETE' ||
    norm === 'CLOSED'
  );
}

export function isGameLive(status?: GameStatus): boolean {
  return (
    status === 'IN_PROGRESS' ||
    status === 'WARM_UP' ||
    status === 'ON_PITCH' ||
    status === 'ABOUT_TO_START'
  );
}

export function formatPeriodShort(periodId: number): string {
  if (periodId <= 4) return `Q${periodId}`;
  return `OT${periodId - 4}`;
}

export function formatDateTimeBadge(iso?: string | null): { date: string; time: string } {
  if (!iso) return { date: 'TBD', time: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
  const date = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return { date, time };
}

/** Normalize Sportradar hex color string ("b1edfa") to CSS hex with readable brightness fallback */
export function normalizeTeamGlowColor(raw?: string | null, fallback = '#b91c1c'): string {
  if (!raw) return fallback;
  const clean = raw.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  // Avoid near-black colors turning the header glow invisible
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum < 28) return fallback;
  return `#${clean}`;
}

let countryLookup: Map<string, string> | null = null;

function getCountryLookup(): Map<string, string> {
  if (countryLookup) return countryLookup;
  const map = new Map<string, string>();
  const skip = new Set(['EU', 'EZ', 'UN', 'XA', 'XB', 'QO', 'ZZ', 'CP', 'DG', 'EA', 'IC', 'TA', 'AC']);
  try {
    const formatters = [
      new Intl.DisplayNames(['de-AT'], { type: 'region' }),
      new Intl.DisplayNames(['en'], { type: 'region' }),
    ];
    for (let a = 65; a <= 90; a++) {
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        if (skip.has(code)) continue;
        for (const fmt of formatters) {
          const name = fmt.of(code);
          if (name && name !== code) {
            map.set(name.trim().toLowerCase(), code);
          }
        }
      }
    }
  } catch {
    // Fallback to aliases below if DisplayNames is unavailable
  }

  const aliases: Record<string, string> = {
    usa: 'US',
    'united states of america': 'US',
    'vereinigte staaten von amerika': 'US',
    österreich: 'AT',
    austria: 'AT',
    uk: 'GB',
    großbritannien: 'GB',
    england: 'GB',
    schottland: 'GB',
    'bosnien-herzegowina': 'BA',
    'bosnia and herzegovina': 'BA',
    'tschechische republik': 'CZ',
    mazedonien: 'MK',
    russland: 'RU',
    schweiz: 'CH',
    switzerland: 'CH',
    deutschland: 'DE',
    serbien: 'RS',
    kroatien: 'HR',
    slowenien: 'SI',
    'kap verde': 'CV',
    elfenbeinküste: 'CI',
    'côte d’ivoire': 'CI',
    "cote d'ivoire": 'CI',
    'dr kongo': 'CD',
    'demokratische republik kongo': 'CD',
    südsudan: 'SS',
  };
  for (const [k, v] of Object.entries(aliases)) {
    map.set(k, v);
  }
  countryLookup = map;
  return map;
}

export function getNationalityFlag(nationality?: string | null): string {
  if (!nationality) return '';
  const norm = nationality.trim().toLowerCase();
  if (!norm) return '';
  const code =
    /^[a-z]{2}$/i.test(norm)
      ? norm.toUpperCase()
      : getCountryLookup().get(norm);
  if (!code || code.length !== 2) return '';
  return String.fromCodePoint(
    0x1f1e6 + code.charCodeAt(0) - 65,
    0x1f1e6 + code.charCodeAt(1) - 65
  );
}

export function formatPlayerMetaParts(p?: {
  nationality?: string | null;
  bib?: string | null;
  position?: { code?: string; name?: string } | null;
  height?: number | null;
  age?: number | null;
}): string {
  if (!p) return '';
  const flag = getNationalityFlag(p.nationality);
  const details = [
    p.bib ? `#${p.bib}` : null,
    p.position?.code || p.position?.name || null,
    p.height ? `${p.height} cm` : null,
    p.age ? `${p.age}y` : null,
  ].filter((x): x is string => Boolean(x));

  if (!flag) return details.join(' · ');
  if (!details.length) return flag;
  return `${flag} ${details.join(' · ')}`;
}
