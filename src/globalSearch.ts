import {
  extractIdFromWidgetLink,
  isGameFinished,
  isGameLive,
  parseBasketballAustriaInput,
} from './api';
import { DEFAULT_LEAGUE, LEAGUES, resolveLeagueByParam, type LeagueConfig } from './leagues';
import {
  parseAppRoute,
  type AppRouteState,
  type MatchTab,
  type PersonTab,
  type TeamTab,
} from './routing';
import type {
  FixtureSummary,
  StandingRow,
  StatPersonsCategory,
} from './types';

export interface IndexedTeam {
  id: string;
  name: string;
  code?: string;
  logo?: string | null;
  leagueKey: string;
  leagueShort: string;
  websiteId: string;
  seasonId?: string;
  pos?: number;
  wins?: number;
  losses?: number;
}

export interface IndexedPlayer {
  id: string;
  name: string;
  image?: string | null;
  teamId?: string;
  teamName: string;
  leagueKey: string;
  leagueShort: string;
  websiteId: string;
  seasonId?: string;
  ppg?: number | null;
}

export interface IndexedGame {
  id: string;
  leagueKey: string;
  leagueShort: string;
  websiteId: string;
  seasonId?: string;
  homeId: string;
  homeName: string;
  homeCode?: string;
  homeLogo?: string | null;
  homeScore?: number | null;
  awayId: string;
  awayName: string;
  awayCode?: string;
  awayLogo?: string | null;
  awayScore?: number | null;
  status: string;
  startTime?: string | null;
}

export interface SearchDirectorySnapshot {
  version: 1;
  updatedAt: string;
  leaguesLoaded: string[];
  leaguesTotal: number;
  teams: IndexedTeam[];
  players: IndexedPlayer[];
  games: IndexedGame[];
}

export type SearchFilterKind = 'all' | 'players' | 'teams' | 'games';
export type SearchScope = 'all' | 'league';

export interface TeamSearchResult {
  kind: 'team';
  score: number;
  team: IndexedTeam;
}

export interface PlayerSearchResult {
  kind: 'player';
  score: number;
  player: IndexedPlayer;
}

export interface GameSearchResult {
  kind: 'game';
  score: number;
  game: IndexedGame;
}

export type SearchResultItem =
  | TeamSearchResult
  | PlayerSearchResult
  | GameSearchResult;

export interface GlobalSearchResults {
  teams: TeamSearchResult[];
  players: PlayerSearchResult[];
  games: GameSearchResult[];
  totalTeams: number;
  totalPlayers: number;
  totalGames: number;
}

export interface DirectLinkTarget {
  kind: 'match' | 'team' | 'person' | 'scouting' | 'matchup';
  label: string;
  subtitle: string;
  route: Partial<AppRouteState>;
}

export type RecentSearchEntry =
  | {
      kind: 'team';
      key: string;
      team: IndexedTeam;
      visitedAt: number;
    }
  | {
      kind: 'player';
      key: string;
      player: IndexedPlayer;
      visitedAt: number;
    }
  | {
      kind: 'game';
      key: string;
      game: IndexedGame;
      visitedAt: number;
    };

export interface HighlightSegment {
  text: string;
  match: boolean;
}

const DIRECTORY_CACHE_KEY = 'ba_search_directory_v1';
const DIRECTORY_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours (matches server STALE_AFTER_MS)
const DIRECTORY_CLIENT_FRESH_MS = 15 * 60 * 1000; // 15 min client-side freshness after a successful fetch
const DIRECTORY_RETRY_COOLDOWN_MS = 60 * 1000; // Never hammer /api/search-index more than once per minute
const RECENT_STORAGE_KEY = 'ba_recent_searches_v1';
const MAX_RECENT_ITEMS = 8;

const CUP_LEAGUE_KEYS = new Set(['267', '266', '264']);

const LEAGUE_TIER_BOOST: Record<string, number> = {
  '260': 4, // BSL
  '261': 3.5, // BDSL
  '262': 3, // B2L
  '263': 2.5, // BD2L
  '265': 2, // DNL
  '267': 1.8, // Cup Herren
  '266': 1.6, // Cup Damen
  '264': 1.5, // Supercup
  '329': 1.5, // RBB
  sl19: 1.4,
  sl19w: 1.3,
  sl16: 1.2,
  sl16w: 1.1,
};

const LEAGUE_LOOKUP = new Map<string, LeagueConfig>(
  LEAGUES.map((l) => [l.key, l])
);

const STOP_MATCH_TOKENS = new Set(['vs', 'v', 'at', 'gegen']);

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted environments
  }
  return null;
}

/**
 * Normalize text for Austrian / Central European basketball search:
 * strips diacritics (ö->o, ü->u, ä->a, ć->c, č->c, š->s, ž->z),
 * folds ß->ss, đ->d, ø->o, ł->l, lowercases, and normalizes separators.
 */
export function normalizeSearchText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/ß/g, 'ss')
    .replace(/[đĐ]/g, 'd')
    .replace(/[øØ]/g, 'o')
    .replace(/[łŁ]/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Secondary German umlaut transliteration fold (ae->a, oe->o, ue->u)
 * so "koehler" matches "Köhler" and "mueller" matches "Müller".
 */
export function foldGermanDigraphs(normalized: string): string {
  return normalized
    .replace(/ae/g, 'a')
    .replace(/oe/g, 'o')
    .replace(/ue/g, 'u');
}

export function tokenizeSearchQuery(query: string): string[] {
  const norm = normalizeSearchText(query);
  if (!norm) return [];
  return norm.split(' ').filter(Boolean);
}

/**
 * Split `text` into matched / unmatched segments for visual highlighting,
 * remaining accurate across diacritics (e.g. "koh" highlights "Köh" in "Köhler")
 * and German digraphs (e.g. "koehler" highlights "Köhler").
 */
export function findHighlightSegments(
  text: string,
  query: string
): HighlightSegment[] {
  if (!text) return [];
  const rawTokens = tokenizeSearchQuery(query).filter(
    (t) => t.length >= 1 && !STOP_MATCH_TOKENS.has(t)
  );
  if (rawTokens.length === 0) return [{ text, match: false }];

  // Build normalized char stream while tracking original index span for every normalized char
  const normChars: string[] = [];
  const origStarts: number[] = [];
  const origEnds: number[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    let folded: string;
    if (ch === 'ß') folded = 'ss';
    else if (ch === 'đ' || ch === 'Đ') folded = 'd';
    else if (ch === 'ø' || ch === 'Ø') folded = 'o';
    else if (ch === 'ł' || ch === 'Ł') folded = 'l';
    else {
      folded = ch
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    }

    if (!folded) continue;
    for (let k = 0; k < folded.length; k++) {
      const c = folded[k];
      normChars.push(/[a-z0-9]/.test(c) ? c : ' ');
      origStarts.push(i);
      origEnds.push(i + 1);
    }
  }

  const normStr = normChars.join('');

  // Also build a German-digraph-folded stream (ae->a, oe->o, ue->u) mapped to original spans
  const foldedChars: string[] = [];
  const foldedStarts: number[] = [];
  const foldedEnds: number[] = [];
  for (let i = 0; i < normChars.length; i++) {
    const cur = normChars[i];
    const next = normChars[i + 1];
    if ((cur === 'a' || cur === 'o' || cur === 'u') && next === 'e') {
      foldedChars.push(cur);
      foldedStarts.push(origStarts[i]);
      foldedEnds.push(origEnds[i + 1]);
      i += 1;
    } else {
      foldedChars.push(cur);
      foldedStarts.push(origStarts[i]);
      foldedEnds.push(origEnds[i]);
    }
  }
  const foldedStr = foldedChars.join('');

  const ranges: Array<[number, number]> = [];

  const collectMatches = (
    haystack: string,
    needle: string,
    mapStart: number[],
    mapEnd: number[]
  ) => {
    if (!needle) return false;
    let found = false;
    let pos = 0;
    while (pos <= haystack.length - needle.length) {
      const idx = haystack.indexOf(needle, pos);
      if (idx === -1) break;
      const start = mapStart[idx];
      const end = mapEnd[idx + needle.length - 1];
      if (start != null && end != null && end > start) {
        ranges.push([start, end]);
        found = true;
      }
      pos = idx + needle.length;
    }
    return found;
  };

  for (const token of rawTokens) {
    const hit = collectMatches(normStr, token, origStarts, origEnds);
    if (!hit) {
      const foldedToken = foldGermanDigraphs(token);
      collectMatches(foldedStr, foldedToken, foldedStarts, foldedEnds);
    }
  }

  if (ranges.length === 0) return [{ text, match: false }];

  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const [s, e] of ranges) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) {
      last[1] = Math.max(last[1], e);
    } else {
      merged.push([s, e]);
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [s, e] of merged) {
    if (s > cursor) {
      segments.push({ text: text.slice(cursor, s), match: false });
    }
    segments.push({ text: text.slice(s, e), match: true });
    cursor = e;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), match: false });
  }
  return segments;
}

function inferLeagueFromUrlPath(raw: string): LeagueConfig | undefined {
  try {
    const parsed = raw.startsWith('http')
      ? new URL(raw)
      : new URL(`https://basketballaustria.at/${raw.replace(/^\/+/, '')}`);
    const segs = parsed.pathname
      .split('/')
      .map((s) => decodeURIComponent(s).trim().toLowerCase())
      .filter(Boolean);

    for (const seg of segs) {
      const direct = resolveLeagueByParam(seg);
      if (direct) return direct;
      if (seg === 'win2day-bsl' || seg === 'superliga') return resolveLeagueByParam('bsl');
      if (seg === 'win2day-bdsl' || seg === 'damen-superliga') return resolveLeagueByParam('bdsl');
      if (seg === 'zweite-liga') return resolveLeagueByParam('b2l');
      if (seg === 'cup-herren') return resolveLeagueByParam('cup');
      if (seg === 'cup-damen') return resolveLeagueByParam('damen-cup');
    }
  } catch {
    // Ignore malformed URL
  }
  return undefined;
}

/**
 * Detect when the user pastes a basketballaustria.at URL, Sportradar ~w= token,
 * raw fixture UUID, or an internal app URL, and return a direct jump target.
 */
export function parseDirectSearchTarget(
  input: string,
  currentLeagueKey: string
): DirectLinkTarget | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. Check Sportradar ~w= token, basketballaustria.at URL, or raw UUID
  const looksLikeSportradar =
    trimmed.includes('~w=') ||
    trimmed.includes('~') ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed) ||
    /basketballaustria\.at/i.test(trimmed) ||
    /[?&]fixtureId=/i.test(trimmed);

  if (looksLikeSportradar) {
    const decoded = parseBasketballAustriaInput(trimmed);
    if (decoded) {
      const bySeason = decoded.seasonId
        ? LEAGUES.find((l) => l.seasonId === decoded.seasonId)
        : undefined;
      const byPath = inferLeagueFromUrlPath(trimmed);
      const targetLeague =
        bySeason ||
        byPath ||
        LEAGUE_LOOKUP.get(currentLeagueKey) ||
        DEFAULT_LEAGUE;

      const websiteOverride =
        decoded.seasonId && !bySeason ? '236' : null;
      const seasonOverride =
        decoded.seasonId && !bySeason ? decoded.seasonId : null;

      if (decoded.fixtureId) {
        let matchTab: MatchTab = 'boxscore';
        if (decoded.sub === 'pbp') matchTab = 'pbp';
        else if (decoded.sub === 'analysis') matchTab = 'teamstats';
        else if (decoded.sub === 'shot_chart') matchTab = 'shotchart';
        return {
          kind: 'match',
          label: 'Open Game from Link',
          subtitle: `${targetLeague.shortName} · ${decoded.fixtureId.slice(0, 8)}…`,
          route: {
            leagueKey: targetLeague.key,
            screen: 'match',
            fixtureId: decoded.fixtureId,
            matchTab,
            websiteOverride,
            seasonOverride,
          },
        };
      }
      if (decoded.entityId) {
        let teamTab: TeamTab = 'summary';
        if (
          decoded.sub === 'roster' ||
          decoded.sub === 'fixtures' ||
          decoded.sub === 'statistics'
        ) {
          teamTab = decoded.sub;
        }
        return {
          kind: 'team',
          label: 'Open Team from Link',
          subtitle: `${targetLeague.shortName} · Team Hub`,
          route: {
            leagueKey: targetLeague.key,
            screen: 'team',
            entityId: decoded.entityId,
            teamTab,
            websiteOverride,
            seasonOverride,
          },
        };
      }
      if (decoded.personId) {
        const personTab: PersonTab =
          decoded.sub === 'statistics' ? 'statistics' : 'log';
        return {
          kind: 'person',
          label: 'Open Player from Link',
          subtitle: `${targetLeague.shortName} · Player Profile`,
          route: {
            leagueKey: targetLeague.key,
            screen: 'person',
            personId: decoded.personId,
            personTab,
            websiteOverride,
            seasonOverride,
          },
        };
      }
    }
  }

  // 2. Check internal app routes (e.g. https://.../b2l/player/123 or /bsl/team/456/scouting)
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    try {
      const parsedUrl = trimmed.startsWith('/')
        ? new URL(`https://app.local${trimmed}`)
        : new URL(trimmed);
      const route = parseAppRoute(parsedUrl.pathname, parsedUrl.search);
      const league = LEAGUE_LOOKUP.get(route.leagueKey) || DEFAULT_LEAGUE;

      if (route.screen === 'match' && route.fixtureId) {
        return {
          kind: 'match',
          label: 'Open Game Link',
          subtitle: `${league.shortName} · ${route.fixtureId.slice(0, 8)}…`,
          route,
        };
      }
      if (route.screen === 'matchup' && route.fixtureId) {
        return {
          kind: 'matchup',
          label: 'Open Matchup Scouting Link',
          subtitle: `${league.shortName} · Matchup Report`,
          route,
        };
      }
      if (route.screen === 'scouting' && route.entityId) {
        return {
          kind: 'scouting',
          label: 'Open Team Scouting Link',
          subtitle: `${league.shortName} · Shot Scouting`,
          route,
        };
      }
      if (route.screen === 'team' && route.entityId) {
        return {
          kind: 'team',
          label: 'Open Team Link',
          subtitle: `${league.shortName} · Team Hub`,
          route,
        };
      }
      if (route.screen === 'person' && route.personId) {
        return {
          kind: 'person',
          label: 'Open Player Link',
          subtitle: `${league.shortName} · Player Profile`,
          route,
        };
      }
    } catch {
      // Ignore malformed URL
    }
  }

  return null;
}

// --- Client Directory Caching & Fetching ---

interface StoredDirectoryEnvelope {
  snapshot: SearchDirectorySnapshot;
  fetchedAt: number;
}

let memDirectory: SearchDirectorySnapshot | null = null;
let memFetchedAt = 0;
let lastFetchAttemptAt = 0;
let inflightDirectory: Promise<SearchDirectorySnapshot | null> | null = null;

function isValidSnapshot(raw: unknown): raw is SearchDirectorySnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<SearchDirectorySnapshot>;
  return (
    s.version === 1 &&
    Array.isArray(s.teams) &&
    Array.isArray(s.players) &&
    Array.isArray(s.games) &&
    (s.teams.length > 0 || s.players.length > 0 || s.games.length > 0)
  );
}

function isSameSnapshot(
  a: SearchDirectorySnapshot | null,
  b: SearchDirectorySnapshot
): boolean {
  if (!a) return false;
  return (
    a.updatedAt === b.updatedAt &&
    a.leaguesLoaded.length === b.leaguesLoaded.length &&
    a.teams.length === b.teams.length &&
    a.players.length === b.players.length &&
    a.games.length === b.games.length
  );
}

export function resetSearchDirectoryClientCache(): void {
  memDirectory = null;
  memFetchedAt = 0;
  lastFetchAttemptAt = 0;
  inflightDirectory = null;
}

export function readCachedSearchDirectory(): SearchDirectorySnapshot | null {
  if (memDirectory) return memDirectory;
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(DIRECTORY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    // Support both new { snapshot, fetchedAt } envelope and legacy bare snapshot
    if (
      parsed &&
      typeof parsed === 'object' &&
      'snapshot' in parsed &&
      isValidSnapshot((parsed as StoredDirectoryEnvelope).snapshot)
    ) {
      const env = parsed as StoredDirectoryEnvelope;
      memDirectory = env.snapshot;
      memFetchedAt = Number.isFinite(env.fetchedAt) ? env.fetchedAt : 0;
      return env.snapshot;
    }
    if (isValidSnapshot(parsed)) {
      memDirectory = parsed;
      return parsed;
    }
  } catch {
    // Ignore corrupt cache
  }
  return null;
}

function writeCachedSearchDirectory(
  snap: SearchDirectorySnapshot,
  fetchedAt = Date.now()
): void {
  memDirectory = snap;
  memFetchedAt = fetchedAt;
  const storage = getStorage();
  if (!storage) return;
  try {
    const envelope: StoredDirectoryEnvelope = { snapshot: snap, fetchedAt };
    storage.setItem(DIRECTORY_CACHE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota errors
  }
}

export function isDirectoryFresh(
  snap: SearchDirectorySnapshot | null,
  nowMs = Date.now()
): boolean {
  if (!snap) return false;
  const isComplete = (snap.leaguesLoaded?.length ?? 0) >= snap.leaguesTotal;
  if (!isComplete) return false;

  const serverAge = nowMs - Date.parse(snap.updatedAt || '');
  if (Number.isFinite(serverAge) && serverAge >= 0 && serverAge < DIRECTORY_TTL_MS) {
    return true;
  }
  if (memFetchedAt > 0 && nowMs - memFetchedAt < DIRECTORY_CLIENT_FRESH_MS) {
    return true;
  }
  return false;
}

export function shouldFetchServerSearchDirectory(
  snap: SearchDirectorySnapshot | null,
  nowMs = Date.now()
): boolean {
  if (isDirectoryFresh(snap, nowMs)) return false;
  if (lastFetchAttemptAt > 0 && nowMs - lastFetchAttemptAt < DIRECTORY_RETRY_COOLDOWN_MS) {
    return false;
  }
  return true;
}

export async function fetchServerSearchDirectory(options?: {
  force?: boolean;
}): Promise<SearchDirectorySnapshot | null> {
  const cached = readCachedSearchDirectory();
  if (!options?.force && !shouldFetchServerSearchDirectory(cached)) {
    return cached;
  }

  if (inflightDirectory) return inflightDirectory;

  lastFetchAttemptAt = Date.now();
  inflightDirectory = fetch('/api/search-index', {
    headers: { accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return cached;
      const json = (await res.json()) as unknown;
      if (isValidSnapshot(json)) {
        const stable = isSameSnapshot(cached, json) && cached ? cached : json;
        writeCachedSearchDirectory(stable, Date.now());
        return stable;
      }
      return cached;
    })
    .catch(() => cached)
    .finally(() => {
      inflightDirectory = null;
    });

  return inflightDirectory;
}

// --- Local Active-League Index Builder & Merger ---

function parseScore(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

function parsePpg(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw));
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

export interface LocalLeagueDirectoryInput {
  league: LeagueConfig;
  games: FixtureSummary[];
  standings: StandingRow[];
  personsCats?: StatPersonsCategory[];
  seasonId?: string;
}

export function buildLocalLeagueDirectorySlice(
  input: LocalLeagueDirectoryInput
): {
  leagueKey: string;
  teams: IndexedTeam[];
  players: IndexedPlayer[];
  games: IndexedGame[];
} {
  const { league, games, standings, personsCats = [] } = input;
  const effectiveSeasonId = league.seasonId || input.seasonId;
  const teamMap = new Map<string, IndexedTeam>();

  for (const r of standings) {
    if (!r.team?.entityId || !r.team?.name) continue;
    teamMap.set(r.team.entityId, {
      id: r.team.entityId,
      name: r.team.name,
      logo: r.team.logoURL || null,
      leagueKey: league.key,
      leagueShort: league.shortName,
      websiteId: league.websiteId,
      seasonId: effectiveSeasonId,
      pos: r.position,
      wins: r.results.wins,
      losses: r.results.losses,
    });
  }

  const indexedGames: IndexedGame[] = [];
  for (const g of games) {
    for (const c of g.competitors || []) {
      if (!c?.entityId || !c?.name) continue;
      const existing = teamMap.get(c.entityId);
      if (existing) {
        if (!existing.code && c.code?.trim()) existing.code = c.code.trim();
        if (!existing.logo && c.logo) existing.logo = c.logo;
      } else {
        teamMap.set(c.entityId, {
          id: c.entityId,
          name: c.name,
          code: c.code?.trim() || undefined,
          logo: c.logo || null,
          leagueKey: league.key,
          leagueShort: league.shortName,
          websiteId: league.websiteId,
          seasonId: effectiveSeasonId,
        });
      }
    }

    const home = g.competitors.find((c) => c.isHome) || g.competitors[0];
    const away = g.competitors.find((c) => !c.isHome) || g.competitors[1];
    if (!g.fixtureId || !home?.entityId || !away?.entityId) continue;

    indexedGames.push({
      id: g.fixtureId,
      leagueKey: league.key,
      leagueShort: league.shortName,
      websiteId: league.websiteId,
      seasonId: effectiveSeasonId,
      homeId: home.entityId,
      homeName: home.name || home.code || 'Home',
      homeCode: home.code?.trim() || undefined,
      homeLogo: home.logo || null,
      homeScore: parseScore(home.score),
      awayId: away.entityId,
      awayName: away.name || away.code || 'Away',
      awayCode: away.code?.trim() || undefined,
      awayLogo: away.logo || null,
      awayScore: parseScore(away.score),
      status: g.status?.value || 'SCHEDULED',
      startTime: g.startTimeUTC || g.startTimeLocal || null,
    });
  }

  const avgCat =
    personsCats.find((c) => (c.label?.key || '').toLowerCase() === 'averages') ||
    personsCats[0];
  const ppgIdx = avgCat
    ? avgCat.headers.findIndex((h) => {
        const key = (h.key || '').toLowerCase();
        const label = `${h.code || ''} ${h.name || ''}`.toLowerCase();
        return (
          key === 'pointspergame' ||
          key === 'ppg' ||
          key === 'points' ||
          label.includes('punkte')
        );
      })
    : -1;

  const playerMap = new Map<string, IndexedPlayer>();
  if (avgCat?.statistics?.length) {
    for (const row of avgCat.statistics) {
      const pid =
        row.person.id || extractIdFromWidgetLink(row.person.link, 'person');
      const name = row.person.name?.trim();
      if (!pid || !name) continue;
      const teamId =
        row.entity.entityId ||
        extractIdFromWidgetLink(row.entity.link, 'entity') ||
        undefined;
      const ppg = ppgIdx >= 0 ? parsePpg(row.statistics[ppgIdx]) : null;
      const prev = playerMap.get(pid);
      if (!prev || (ppg ?? -1) > (prev.ppg ?? -1)) {
        playerMap.set(pid, {
          id: pid,
          name,
          image: row.person.imageURL || null,
          teamId,
          teamName: row.entity.name || (teamId ? teamMap.get(teamId)?.name || '' : ''),
          leagueKey: league.key,
          leagueShort: league.shortName,
          websiteId: league.websiteId,
          seasonId: effectiveSeasonId,
          ppg,
        });
      }
    }
  }

  return {
    leagueKey: league.key,
    teams: Array.from(teamMap.values()),
    players: Array.from(playerMap.values()),
    games: indexedGames,
  };
}

export function mergeSearchDirectory(
  serverDirectory: SearchDirectorySnapshot | null,
  localSlice: {
    leagueKey: string;
    teams: IndexedTeam[];
    players: IndexedPlayer[];
    games: IndexedGame[];
  }
): SearchDirectorySnapshot {
  const teamMap = new Map<string, IndexedTeam>();
  const playerMap = new Map<string, IndexedPlayer>();
  const gameMap = new Map<string, IndexedGame>();
  const loaded = new Set<string>(serverDirectory?.leaguesLoaded || []);

  if (serverDirectory) {
    for (const t of serverDirectory.teams) {
      teamMap.set(`${t.leagueKey}:${t.id}`, t);
    }
    for (const p of serverDirectory.players) {
      playerMap.set(`${p.leagueKey}:${p.id}`, p);
    }
    for (const g of serverDirectory.games) {
      gameMap.set(`${g.leagueKey}:${g.id}`, g);
    }
  }

  // Merge fresh local active-league data on top (preserves live scores & standings)
  for (const t of localSlice.teams) {
    const key = `${t.leagueKey}:${t.id}`;
    const prev = teamMap.get(key);
    teamMap.set(key, {
      ...prev,
      ...t,
      code: t.code || prev?.code,
      logo: t.logo || prev?.logo || null,
    });
  }
  for (const p of localSlice.players) {
    const key = `${p.leagueKey}:${p.id}`;
    const prev = playerMap.get(key);
    playerMap.set(key, {
      ...prev,
      ...p,
      image: p.image || prev?.image || null,
      ppg: p.ppg ?? prev?.ppg ?? null,
    });
  }
  for (const g of localSlice.games) {
    gameMap.set(`${g.leagueKey}:${g.id}`, g);
  }

  if (localSlice.teams.length > 0 || localSlice.games.length > 0) {
    loaded.add(localSlice.leagueKey);
  }

  return {
    version: 1,
    updatedAt: serverDirectory?.updatedAt || new Date().toISOString(),
    leaguesLoaded: Array.from(loaded),
    leaguesTotal: serverDirectory?.leaguesTotal || LEAGUES.length,
    teams: Array.from(teamMap.values()),
    players: Array.from(playerMap.values()),
    games: Array.from(gameMap.values()),
  };
}

// --- Scoring & Query Engine ---

function matchTokenAgainstField(
  token: string,
  foldedToken: string,
  fieldNorm: string,
  fieldFolded: string,
  words: string[],
  foldedWords: string[]
): number {
  if (!fieldNorm) return 0;
  if (fieldNorm === token || fieldFolded === foldedToken) return 4;
  if (
    words.some((w) => w.startsWith(token)) ||
    foldedWords.some((w) => w.startsWith(foldedToken))
  ) {
    return 3;
  }
  if (fieldNorm.includes(token) || fieldFolded.includes(foldedToken)) {
    return 2;
  }
  return 0;
}

function buildFieldCache(raw: string) {
  const norm = normalizeSearchText(raw);
  const folded = foldGermanDigraphs(norm);
  const words = norm ? norm.split(' ') : [];
  const foldedWords = folded ? folded.split(' ') : [];
  return { norm, folded, words, foldedWords };
}

function scoreTeam(
  team: IndexedTeam,
  tokens: string[],
  foldedTokens: string[],
  fullNorm: string,
  fullFolded: string,
  activeLeagueKey: string
): number {
  const league = LEAGUE_LOOKUP.get(team.leagueKey);
  const nameF = buildFieldCache(team.name);
  const codeF = buildFieldCache(team.code || '');
  const leagueF = buildFieldCache(
    `${team.leagueShort} ${league?.slug || ''} ${league?.name || ''}`
  );

  let primaryStrength = 0;
  let primaryMatchedTokens = 0;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const ft = foldedTokens[i];
    const nameHit = matchTokenAgainstField(
      t,
      ft,
      nameF.norm,
      nameF.folded,
      nameF.words,
      nameF.foldedWords
    );
    const codeHit = matchTokenAgainstField(
      t,
      ft,
      codeF.norm,
      codeF.folded,
      codeF.words,
      codeF.foldedWords
    );
    const leagueHit = matchTokenAgainstField(
      t,
      ft,
      leagueF.norm,
      leagueF.folded,
      leagueF.words,
      leagueF.foldedWords
    );

    const bestPrimary = Math.max(nameHit, codeHit);
    if (bestPrimary === 0 && leagueHit === 0) return 0;
    if (bestPrimary > 0) {
      primaryMatchedTokens += 1;
      primaryStrength += bestPrimary;
    }
  }

  let score = 0;
  if (codeF.norm && (codeF.norm === fullNorm || codeF.folded === fullFolded)) {
    score = 122;
  } else if (nameF.norm === fullNorm || nameF.folded === fullFolded) {
    score = 120;
  } else if (
    nameF.norm.startsWith(fullNorm) ||
    nameF.folded.startsWith(fullFolded)
  ) {
    score = 104;
  } else if (primaryMatchedTokens > 0) {
    const avg = primaryStrength / primaryMatchedTokens;
    score = avg >= 3 ? 86 : 64;
    if (primaryMatchedTokens === tokens.length) score += 6;
  } else {
    // Pure league-name query (e.g. "bsl" or "sl19")
    score = 45 - Math.min(15, (team.pos ?? 16) * 0.5);
  }

  if (team.leagueKey === activeLeagueKey) score += 6;
  score += LEAGUE_TIER_BOOST[team.leagueKey] ?? 1;
  return score;
}

function scorePlayer(
  player: IndexedPlayer,
  tokens: string[],
  foldedTokens: string[],
  fullNorm: string,
  fullFolded: string,
  activeLeagueKey: string
): number {
  const league = LEAGUE_LOOKUP.get(player.leagueKey);
  const nameF = buildFieldCache(player.name);
  const teamF = buildFieldCache(player.teamName || '');
  const leagueF = buildFieldCache(
    `${player.leagueShort} ${league?.slug || ''} ${league?.name || ''}`
  );

  let nameMatchedTokens = 0;
  let nameStrength = 0;
  let teamMatchedTokens = 0;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const ft = foldedTokens[i];
    const nameHit = matchTokenAgainstField(
      t,
      ft,
      nameF.norm,
      nameF.folded,
      nameF.words,
      nameF.foldedWords
    );
    const teamHit = matchTokenAgainstField(
      t,
      ft,
      teamF.norm,
      teamF.folded,
      teamF.words,
      teamF.foldedWords
    );
    const leagueHit = matchTokenAgainstField(
      t,
      ft,
      leagueF.norm,
      leagueF.folded,
      leagueF.words,
      leagueF.foldedWords
    );

    if (nameHit === 0 && teamHit === 0 && leagueHit === 0) return 0;
    if (nameHit > 0) {
      nameMatchedTokens += 1;
      nameStrength += nameHit;
    } else if (teamHit > 0) {
      teamMatchedTokens += 1;
    }
  }

  let score = 0;
  if (nameF.norm === fullNorm || nameF.folded === fullFolded) {
    score = 122;
  } else if (
    nameF.norm.startsWith(fullNorm) ||
    nameF.folded.startsWith(fullFolded)
  ) {
    score = 104;
  } else if (nameMatchedTokens > 0) {
    const avg = nameStrength / nameMatchedTokens;
    score = avg >= 3 ? 88 : 64;
    if (nameMatchedTokens === tokens.length) score += 6;
  } else if (teamMatchedTokens > 0) {
    // Searching a team name surfaces its leading scorers too
    score = 44;
  } else {
    // Pure league query
    score = 32;
  }

  if (player.leagueKey === activeLeagueKey) score += 5;
  score += LEAGUE_TIER_BOOST[player.leagueKey] ?? 1;
  if (player.ppg != null && player.ppg > 0) {
    score += Math.min(12, player.ppg * 0.45);
  }
  return score;
}

function scoreGame(
  game: IndexedGame,
  tokens: string[],
  foldedTokens: string[],
  activeLeagueKey: string,
  nowMs: number
): number {
  const effectiveTokens: string[] = [];
  const effectiveFolded: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (STOP_MATCH_TOKENS.has(tokens[i])) continue;
    effectiveTokens.push(tokens[i]);
    effectiveFolded.push(foldedTokens[i]);
  }
  if (effectiveTokens.length === 0) return 0;

  const league = LEAGUE_LOOKUP.get(game.leagueKey);
  const homeF = buildFieldCache(`${game.homeName} ${game.homeCode || ''}`);
  const awayF = buildFieldCache(`${game.awayName} ${game.awayCode || ''}`);
  const leagueF = buildFieldCache(
    `${game.leagueShort} ${league?.slug || ''} ${league?.name || ''}`
  );

  let homeMatched = false;
  let awayMatched = false;
  let teamTokenStrength = 0;
  let teamTokenHits = 0;

  for (let i = 0; i < effectiveTokens.length; i++) {
    const t = effectiveTokens[i];
    const ft = effectiveFolded[i];
    const hHit = matchTokenAgainstField(
      t,
      ft,
      homeF.norm,
      homeF.folded,
      homeF.words,
      homeF.foldedWords
    );
    const aHit = matchTokenAgainstField(
      t,
      ft,
      awayF.norm,
      awayF.folded,
      awayF.words,
      awayF.foldedWords
    );
    const lHit = matchTokenAgainstField(
      t,
      ft,
      leagueF.norm,
      leagueF.folded,
      leagueF.words,
      leagueF.foldedWords
    );

    if (hHit === 0 && aHit === 0 && lHit === 0) return 0;
    if (hHit > 0) homeMatched = true;
    if (aHit > 0) awayMatched = true;
    if (hHit > 0 || aHit > 0) {
      teamTokenHits += 1;
      teamTokenStrength += Math.max(hHit, aHit);
    }
  }

  let score = teamTokenHits > 0 ? 52 + (teamTokenStrength / teamTokenHits) * 8 : 34;

  // Big boost when a multi-word query hits BOTH teams (e.g. "Swans Flyers")
  if (effectiveTokens.length >= 2 && homeMatched && awayMatched) {
    score += 36;
  }

  if (isGameLive(game.status)) {
    score += 22;
  } else if (game.startTime) {
    const ts = Date.parse(game.startTime);
    if (Number.isFinite(ts)) {
      const daysDiff = Math.abs(nowMs - ts) / (24 * 60 * 60 * 1000);
      if (daysDiff <= 7) score += 12;
      else if (daysDiff <= 21) score += 7;
      else if (daysDiff <= 60) score += 3;
      // Slightly prefer finished/recent or imminent upcoming over far past
      if (!isGameFinished(game.status) && ts >= nowMs && daysDiff <= 14) {
        score += 3;
      }
    }
  }

  if (game.leagueKey === activeLeagueKey) score += 4;
  score += (LEAGUE_TIER_BOOST[game.leagueKey] ?? 1) * 0.5;
  return score;
}

export interface ExecuteGlobalSearchOptions {
  directory: SearchDirectorySnapshot;
  query: string;
  activeLeagueKey: string;
  filter?: SearchFilterKind;
  scope?: SearchScope;
  limits?: {
    teams?: number;
    players?: number;
    games?: number;
  };
  nowMs?: number;
}

export function executeGlobalSearch(
  options: ExecuteGlobalSearchOptions
): GlobalSearchResults {
  const {
    directory,
    query,
    activeLeagueKey,
    filter = 'all',
    scope = 'all',
    nowMs = Date.now(),
  } = options;

  const tokens = tokenizeSearchQuery(query);
  if (tokens.length === 0) {
    return {
      teams: [],
      players: [],
      games: [],
      totalTeams: 0,
      totalPlayers: 0,
      totalGames: 0,
    };
  }

  const foldedTokens = tokens.map(foldGermanDigraphs);
  const fullNorm = tokens.join(' ');
  const fullFolded = foldedTokens.join(' ');
  const mentionsCup =
    CUP_LEAGUE_KEYS.has(activeLeagueKey) ||
    tokens.some((t) => t === 'cup' || t === 'supercup' || t === 'pokal');

  const defaultLimits =
    filter === 'all'
      ? { teams: 5, players: 8, games: 5 }
      : { teams: 24, players: 32, games: 24 };
  const limits = { ...defaultLimits, ...options.limits };

  // Precompute which personIds exist in regular-season leagues so knockout Cup duplicates stay tidy
  const regularLeaguePersonIds = new Set<string>();
  if (!mentionsCup && scope === 'all') {
    for (const p of directory.players) {
      if (!CUP_LEAGUE_KEYS.has(p.leagueKey)) {
        regularLeaguePersonIds.add(p.id);
      }
    }
  }

  const teamsMatched: TeamSearchResult[] = [];
  if (filter === 'all' || filter === 'teams') {
    for (const team of directory.teams) {
      if (scope === 'league' && team.leagueKey !== activeLeagueKey) continue;
      const score = scoreTeam(
        team,
        tokens,
        foldedTokens,
        fullNorm,
        fullFolded,
        activeLeagueKey
      );
      if (score > 0) {
        teamsMatched.push({ kind: 'team', score, team });
      }
    }
    teamsMatched.sort(
      (a, b) =>
        b.score - a.score || a.team.name.localeCompare(b.team.name)
    );
  }

  const playersMatched: PlayerSearchResult[] = [];
  if (filter === 'all' || filter === 'players') {
    for (const player of directory.players) {
      if (scope === 'league' && player.leagueKey !== activeLeagueKey) continue;
      if (
        !mentionsCup &&
        scope === 'all' &&
        CUP_LEAGUE_KEYS.has(player.leagueKey) &&
        regularLeaguePersonIds.has(player.id)
      ) {
        continue;
      }
      const score = scorePlayer(
        player,
        tokens,
        foldedTokens,
        fullNorm,
        fullFolded,
        activeLeagueKey
      );
      if (score > 0) {
        playersMatched.push({ kind: 'player', score, player });
      }
    }
    playersMatched.sort(
      (a, b) =>
        b.score - a.score ||
        (b.player.ppg ?? -1) - (a.player.ppg ?? -1) ||
        a.player.name.localeCompare(b.player.name)
    );
  }

  const gamesMatched: GameSearchResult[] = [];
  if (filter === 'all' || filter === 'games') {
    for (const game of directory.games) {
      if (scope === 'league' && game.leagueKey !== activeLeagueKey) continue;
      const score = scoreGame(
        game,
        tokens,
        foldedTokens,
        activeLeagueKey,
        nowMs
      );
      if (score > 0) {
        gamesMatched.push({ kind: 'game', score, game });
      }
    }
    gamesMatched.sort(
      (a, b) =>
        b.score - a.score ||
        (b.game.startTime || '').localeCompare(a.game.startTime || '')
    );
  }

  return {
    teams: teamsMatched.slice(0, limits.teams),
    players: playersMatched.slice(0, limits.players),
    games: gamesMatched.slice(0, limits.games),
    totalTeams: teamsMatched.length,
    totalPlayers: playersMatched.length,
    totalGames: gamesMatched.length,
  };
}

// --- Recent Search History ---

export function readRecentSearches(): RecentSearchEntry[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentSearchEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as RecentSearchEntry).key === 'string' &&
          ((item as RecentSearchEntry).kind === 'team' ||
            (item as RecentSearchEntry).kind === 'player' ||
            (item as RecentSearchEntry).kind === 'game')
      )
      .slice(0, MAX_RECENT_ITEMS);
  } catch {
    return [];
  }
}

export function saveRecentSearch(
  entry:
    | { kind: 'team'; team: IndexedTeam }
    | { kind: 'player'; player: IndexedPlayer }
    | { kind: 'game'; game: IndexedGame }
): RecentSearchEntry[] {
  const key =
    entry.kind === 'team'
      ? `team:${entry.team.leagueKey}:${entry.team.id}`
      : entry.kind === 'player'
      ? `player:${entry.player.leagueKey}:${entry.player.id}`
      : `game:${entry.game.leagueKey}:${entry.game.id}`;

  const nextEntry: RecentSearchEntry =
    entry.kind === 'team'
      ? { kind: 'team', key, team: entry.team, visitedAt: Date.now() }
      : entry.kind === 'player'
      ? { kind: 'player', key, player: entry.player, visitedAt: Date.now() }
      : { kind: 'game', key, game: entry.game, visitedAt: Date.now() };

  const prev = readRecentSearches().filter((item) => item.key !== key);
  const updated = [nextEntry, ...prev].slice(0, MAX_RECENT_ITEMS);

  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(RECENT_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors
    }
  }
  return updated;
}

export function removeRecentSearch(key: string): RecentSearchEntry[] {
  const updated = readRecentSearches().filter((item) => item.key !== key);
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(RECENT_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore
    }
  }
  return updated;
}

export function clearRecentSearches(): RecentSearchEntry[] {
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(RECENT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
  return [];
}
