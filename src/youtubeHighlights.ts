import { getAppLanguage, getDateLocale, type AppLanguage } from './i18n';
import type { FixtureSummary } from './types';

export type HighlightKind = 'game' | 'extended' | 'top-plays' | 'clip';

export interface YouTubeHighlightVideo {
  videoId: string;
  title: string;
  description: string;
  publishedAt: string;
  updatedAt?: string;
  thumbnailUrl: string;
  watchUrl: string;
  views?: number;
  kind: HighlightKind;
  tags: string[];
  sourceLabel?: string;
}

export interface YouTubeHighlightsSnapshot {
  version: 1;
  channelId: string;
  channelTitle: string;
  channelUrl: string;
  updatedAt: string;
  videos: YouTubeHighlightVideo[];
}

export const BASKETBALL_AUSTRIA_YT_URL =
  'https://www.youtube.com/@BasketballAustriaTV';

const CACHE_KEY = 'ba_youtube_highlights_v1';
const CLIENT_TTL_MS = 15 * 60 * 1000; // 15 minutes

let memoryCache: { snapshot: YouTubeHighlightsSnapshot; fetchedAt: number } | null =
  null;
let inflightRequest: Promise<YouTubeHighlightsSnapshot | null> | null = null;

function isValidSnapshot(
  raw: unknown
): raw is YouTubeHighlightsSnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<YouTubeHighlightsSnapshot>;
  return s.version === 1 && Array.isArray(s.videos);
}

export function readCachedYouTubeHighlights(): YouTubeHighlightsSnapshot | null {
  if (memoryCache && Date.now() - memoryCache.fetchedAt < CLIENT_TTL_MS) {
    return memoryCache.snapshot;
  }
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      snapshot?: YouTubeHighlightsSnapshot;
      fetchedAt?: number;
    };
    if (
      parsed?.fetchedAt &&
      Date.now() - parsed.fetchedAt < CLIENT_TTL_MS &&
      isValidSnapshot(parsed.snapshot)
    ) {
      memoryCache = { snapshot: parsed.snapshot, fetchedAt: parsed.fetchedAt };
      return parsed.snapshot;
    }
  } catch {
    // Ignore storage read issues
  }
  return null;
}

export async function fetchYouTubeHighlights(
  options?: { force?: boolean }
): Promise<YouTubeHighlightsSnapshot | null> {
  if (!options?.force) {
    const cached = readCachedYouTubeHighlights();
    if (cached) return cached;
  }
  if (inflightRequest) return inflightRequest;

  inflightRequest = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch('/api/youtube-highlights', {
        signal: controller.signal,
        headers: { accept: 'application/json' },
      });
      if (!res.ok) return memoryCache?.snapshot || null;
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) return memoryCache?.snapshot || null;
      const data = (await res.json()) as unknown;
      if (!isValidSnapshot(data)) return memoryCache?.snapshot || null;
      const entry = { snapshot: data, fetchedAt: Date.now() };
      memoryCache = entry;
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
      } catch {
        // Ignore quota errors
      }
      return data;
    } catch {
      return memoryCache?.snapshot || null;
    } finally {
      clearTimeout(timer);
      inflightRequest = null;
    }
  })();

  return inflightRequest;
}

export function clearYouTubeHighlightsCacheForTest(): void {
  memoryCache = null;
  inflightRequest = null;
}

// Common sponsor/generic prefixes that appear across multiple Austrian clubs and should never match alone
const GENERIC_CLUB_WORDS = new Set([
  'raiffeisen',
  'win2day',
  'unger',
  'steel',
  'coldamaris',
  'hefte',
  'helfen',
  'pirlo',
  'karbon',
  'druck',
  'arkadia',
  'allianz',
  'immounited',
  'immmo',
  'bosco',
  'bk',
  'bc',
  'ubsc',
  'ubbc',
  'skn',
  'sv',
  'fc',
  'bbc',
  'ukj',
  'udc',
  'dbbc',
  'kos',
  'basketball',
  'club',
  'team',
  'austria',
  'at',
  'de',
  'x',
  'st',
  'union',
  'sport',
  'damen',
  'herren',
  'women',
  'men',
  'young',
  'future',
  'academy',
  'next',
  'gen',
  'u19',
  'u16',
  'u14',
  'sl19',
  'sl16',
  'bsl',
  'bdsl',
  'b2l',
  'bd2l',
  'cup',
  'eagles',
]);

// Known club aliases (city <-> nickname) so "Klosterneuburg" also matches "BK Karbon-X Dukes", "Wien" <-> "Vienna", etc.
const CLUB_ALIAS_GROUPS: string[][] = [
  ['dukes', 'klosterneuburg'],
  ['duchess', 'klosterneuburg'],
  ['bulls', 'kapfenberg'],
  ['dragonz', 'eisenstadt'],
  ['lions', 'traiskirchen'],
  ['swans', 'gmunden'],
  ['towers', 'kufstein'],
  ['gunners', 'oberwart'],
  ['polten', 'stpolten', 'skn'],
  ['vienna', 'wien'],
  ['flyers', 'wels'],
  ['graz', 'ubsc'],
  ['panthers', 'furstenfeld'],
  ['flames', 'wien'],
  ['timberwolves', 'vienna'],
  ['blackbirds', 'gussing', 'jennersdorf'],
  ['alligators', 'deutschwagram', 'wagram'],
  ['mustangs', 'mistelbach'],
  ['rocks', 'mattersburg'],
  ['pirates', 'worthersee', 'klagenfurt'],
  ['raiders', 'innsbruck', 'tirol'],
  ['baskets', 'salzburg'],
  ['celovec', 'kosh', 'klagenfurt'],
];

export function normalizeSearchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Extracts distinctive identity tokens for an Austrian basketball club name
 * (e.g. "BK Karbon-X Dukes" -> ["dukes", "klosterneuburg"], "SKN St. Pölten Basketball" -> ["polten", "stpolten"]).
 */
export function extractClubIdentityTokens(teamName: string): string[] {
  const norm = normalizeSearchText(teamName);
  if (!norm) return [];
  const words = norm.split(' ').filter(Boolean);
  const tokens = new Set<string>();

  for (const w of words) {
    if (w.length >= 3 && !GENERIC_CLUB_WORDS.has(w)) {
      tokens.add(w);
    }
  }

  // Handle "St. Pölten" -> "polten" + "stpolten"
  if (norm.includes('st polten') || norm.includes('st p')) {
    tokens.add('polten');
  }

  // Special disambiguation: "BC Vienna" vs "Vienna Timberwolves" / "Vienna United"
  // Keep "timberwolves" or "united" as primary token instead of generic "vienna" alone
  if (tokens.has('timberwolves') || tokens.has('united') || tokens.has('flames')) {
    tokens.delete('vienna');
    tokens.delete('wien');
  }
  if (tokens.has('duchess')) {
    tokens.delete('klosterneuburg');
  }

  // Add distinctive city/nickname alias when an exact club nickname appears
  for (const group of CLUB_ALIAS_GROUPS) {
    const primary = group[0];
    if (tokens.has(primary)) {
      for (const alias of group) {
        if (alias !== 'wien' && alias !== 'vienna' && alias !== 'klagenfurt' && alias !== 'klosterneuburg') {
          tokens.add(alias);
        }
      }
    }
  }

  // Special case: plain "BC Vienna" (no timberwolves/united/flames)
  if (tokens.size === 0 && (norm.includes('vienna') || norm.includes('wien'))) {
    tokens.add('vienna');
  }

  // Fallback if all words were filtered (e.g. short sponsor/club code)
  if (tokens.size === 0) {
    for (const w of words) {
      if (w.length >= 2) tokens.add(w);
    }
  }

  return Array.from(tokens);
}

function hasTokenMatch(haystackWords: Set<string>, haystackStr: string, tokens: string[]): boolean {
  for (const tok of tokens) {
    if (haystackWords.has(tok)) return true;
    if (tok.length >= 5 && haystackStr.includes(tok)) return true;
  }
  return false;
}

function parseFixtureTimestamp(
  fixture: Pick<FixtureSummary, 'startTimeUTC' | 'startTimeLocal'>
): number | null {
  const raw = fixture.startTimeUTC || fixture.startTimeLocal;
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

const MATCH_BEFORE_MS = 18 * 60 * 60 * 1000; // 18 hours before tipoff (timezone buffer)
const MATCH_AFTER_MS = 10 * 24 * 60 * 60 * 1000; // up to 10 days after tipoff (extended highlights / weekend recaps)

/**
 * Finds YouTube highlight videos matching a specific fixture by checking that BOTH
 * competitors' club identity tokens appear in the video title (or title+description
 * for extended/cup videos) within a tight date window around the game tipoff.
 */
export function matchVideosForFixture(
  videos: YouTubeHighlightVideo[],
  fixture: Pick<FixtureSummary, 'competitors' | 'startTimeUTC' | 'startTimeLocal'>
): YouTubeHighlightVideo[] {
  if (!videos.length || !fixture.competitors || fixture.competitors.length < 2) {
    return [];
  }

  const home =
    fixture.competitors.find((c) => c.isHome) || fixture.competitors[0];
  const away =
    fixture.competitors.find((c) => !c.isHome && c.entityId !== home.entityId) ||
    fixture.competitors[1];
  if (!home || !away) return [];

  const homeTokens = extractClubIdentityTokens(home.name);
  const awayTokens = extractClubIdentityTokens(away.name);
  if (!homeTokens.length || !awayTokens.length) return [];

  const tipoffMs = parseFixtureTimestamp(fixture);

  const scored: Array<{ video: YouTubeHighlightVideo; score: number }> = [];

  for (const video of videos) {
    const pubMs = Date.parse(video.publishedAt || '');
    if (tipoffMs != null && Number.isFinite(pubMs)) {
      const delta = pubMs - tipoffMs;
      if (delta < -MATCH_BEFORE_MS || delta > MATCH_AFTER_MS) continue;
    }

    const titleNorm = normalizeSearchText(video.title);
    const titleWords = new Set(titleNorm.split(' ').filter(Boolean));
    const titleHasHome = hasTokenMatch(titleWords, titleNorm, homeTokens);
    const titleHasAway = hasTokenMatch(titleWords, titleNorm, awayTokens);

    let matchedInTitle = titleHasHome && titleHasAway;
    let matchedWithDesc = false;

    if (!matchedInTitle && video.description) {
      const fullNorm = normalizeSearchText(`${video.title} ${video.description}`);
      const fullWords = new Set(fullNorm.split(' ').filter(Boolean));
      matchedWithDesc =
        hasTokenMatch(fullWords, fullNorm, homeTokens) &&
        hasTokenMatch(fullWords, fullNorm, awayTokens) &&
        (titleHasHome || titleHasAway);
    }

    if (!matchedInTitle && !matchedWithDesc) continue;

    // Score prefers exact title matches, same home-first order, and closest publish time
    let score = matchedInTitle ? 100 : 60;
    if (video.kind === 'game' || video.kind === 'extended') score += 15;

    if (matchedInTitle) {
      const hIdx = homeTokens
        .map((t) => titleNorm.indexOf(t))
        .filter((i) => i >= 0)
        .sort((a, b) => a - b)[0];
      const aIdx = awayTokens
        .map((t) => titleNorm.indexOf(t))
        .filter((i) => i >= 0)
        .sort((a, b) => a - b)[0];
      if (hIdx != null && aIdx != null && hIdx < aIdx) {
        score += 12; // Home - Away order matches fixture hosting
      }
    }

    if (tipoffMs != null && Number.isFinite(pubMs)) {
      const absDays = Math.abs(pubMs - tipoffMs) / (24 * 60 * 60 * 1000);
      score -= absDays * 3;
    }

    scored.push({ video, score });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .map((x) => x.video);
}

/**
 * Matches all highlight/clip videos featuring a specific team, newest first.
 */
export function matchVideosForTeam(
  videos: YouTubeHighlightVideo[],
  teamName: string,
  limit = 10
): YouTubeHighlightVideo[] {
  const tokens = extractClubIdentityTokens(teamName);
  if (!tokens.length || !videos.length) return [];

  const matched: YouTubeHighlightVideo[] = [];
  for (const video of videos) {
    const titleNorm = normalizeSearchText(video.title);
    const titleWords = new Set(titleNorm.split(' ').filter(Boolean));
    if (hasTokenMatch(titleWords, titleNorm, tokens)) {
      matched.push(video);
      continue;
    }
    if (video.kind !== 'game' && video.description) {
      const descNorm = normalizeSearchText(video.description);
      const descWords = new Set(descNorm.split(' ').filter(Boolean));
      if (hasTokenMatch(descWords, descNorm, tokens)) {
        matched.push(video);
      }
    }
  }

  return matched.slice(0, limit);
}

/**
 * Filters archived YouTube highlights relevant to a league slug, falling back cleanly
 * when a league shares general channel highlights.
 */
export function filterVideosForLeague(
  videos: YouTubeHighlightVideo[],
  leagueSlug: string,
  leagueTeamNames: string[] = [],
  limit = 15
): { videos: YouTubeHighlightVideo[]; isLeagueSpecific: boolean } {
  if (!videos.length) return { videos: [], isLeagueSpecific: false };
  const slug = leagueSlug.toLowerCase();

  const teamTokenLists = leagueTeamNames
    .map(extractClubIdentityTokens)
    .filter((t) => t.length > 0);

  const matchesAnyLeagueTeam = (video: YouTubeHighlightVideo): boolean => {
    if (!teamTokenLists.length) return false;
    const titleNorm = normalizeSearchText(video.title);
    const titleWords = new Set(titleNorm.split(' ').filter(Boolean));
    return teamTokenLists.some((tokens) =>
      hasTokenMatch(titleWords, titleNorm, tokens)
    );
  };

  let filtered: YouTubeHighlightVideo[] = [];

  if (slug === 'bsl') {
    filtered = videos.filter(
      (v) =>
        v.tags.includes('bsl') ||
        v.tags.includes('plays-of-the-week') ||
        (v.tags.includes('channel') &&
          !v.tags.includes('bdsl') &&
          !v.tags.includes('bd2l') &&
          !v.tags.includes('b2l')) ||
        matchesAnyLeagueTeam(v)
    );
  } else if (slug === 'bdsl') {
    filtered = videos.filter(
      (v) => v.tags.includes('bdsl') || matchesAnyLeagueTeam(v)
    );
  } else if (slug === 'cup' || slug === 'damen-cup') {
    filtered = videos.filter((v) => v.tags.includes('cup'));
  } else {
    filtered = videos.filter(
      (v) => v.tags.includes(slug) || matchesAnyLeagueTeam(v)
    );
  }

  if (filtered.length > 0) {
    return { videos: filtered.slice(0, limit), isLeagueSpecific: true };
  }

  // Fallback to latest general Basketball Austria TV uploads if league has no dedicated clips yet
  return { videos: videos.slice(0, Math.min(limit, 8)), isLeagueSpecific: false };
}

export function formatHighlightDate(
  iso?: string,
  lang: AppLanguage = getAppLanguage()
): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(getDateLocale(lang), {
    month: 'short',
    day: 'numeric',
  }).format(d);
}

export function highlightKindBadge(
  video: YouTubeHighlightVideo,
  lang: AppLanguage = getAppLanguage()
): string {
  const isDe = lang === 'de';
  if (video.kind === 'extended') return isDe ? 'Langfassung' : 'Extended';
  if (video.kind === 'top-plays') return isDe ? 'Top-Spielzüge' : 'Top Plays';
  if (video.tags.includes('cup')) return 'Cup';
  if (video.tags.includes('bdsl')) return 'BDSL';
  if (video.kind === 'game') return 'Highlights';
  return isDe ? 'Video' : 'Clip';
}
