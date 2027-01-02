import {
  EDGE_LEAGUES,
  decodeZlibBase64Url,
  encodeZlibBase64Url,
  fetchSportradarJson,
  parseFixtureStatus,
  type EdgeLeague,
  type FixtureStatusLike,
} from './sportradar.ts';

const API_BASE = 'https://embed-api.eui.connect.sportradar.com/v1/embed';

export const SEARCH_DIRECTORY_BLOB_KEY = 'v1/directory.json';
export const SEARCH_DIRECTORY_VERSION = 1 as const;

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

interface RawCompetitor {
  entityId?: string;
  name?: string;
  code?: string | null;
  logo?: string | null;
  isHome?: boolean;
  score?: string | number | null;
}

interface RawFixture {
  fixtureId?: string;
  startTimeLocal?: string | null;
  startTimeUTC?: string | null;
  status?: FixtureStatusLike;
  competitors?: RawCompetitor[];
}

interface RawStandingRow {
  position?: number;
  results?: {
    wins?: number;
    losses?: number;
  };
  team?: {
    entityId?: string;
    name?: string;
    logoURL?: string | null;
  };
}

interface RawWidgetLink {
  queryParams?: Record<string, string>;
}

interface RawStatPersonsCategory {
  label?: { key?: string; text?: string };
  headers?: Array<{ key?: string; name?: string; code?: string | null }>;
  statistics?: Array<{
    entity?: {
      entityId?: string;
      name?: string;
      imageURL?: string | null;
      link?: RawWidgetLink;
    };
    person?: {
      id?: string;
      name?: string;
      imageURL?: string | null;
      link?: RawWidgetLink;
    };
    statistics?: Array<number | string | null>;
  }>;
}

async function extractIdFromLink(
  link: RawWidgetLink | undefined,
  field: 'p' | 'e'
): Promise<string | null> {
  const token = link?.queryParams?.['~w'];
  if (!token) return null;
  const decoded = await decodeZlibBase64Url(token);
  const val = decoded?.[field];
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

function parseFiniteScore(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

function parseNumericStat(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw));
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

function extractStatusString(status: FixtureStatusLike): string {
  if (typeof status === 'string') return status;
  return status?.value || status?.label || 'SCHEDULED';
}

function pickPpgColumnIndex(
  headers: Array<{ key?: string; name?: string; code?: string | null }> | undefined
): number {
  if (!headers?.length) return -1;
  const preferredKeys = ['pointsPerGame', 'pointspergame', 'ppg', 'points'];
  for (const target of preferredKeys) {
    const idx = headers.findIndex(
      (h) => (h.key || '').toLowerCase() === target.toLowerCase()
    );
    if (idx >= 0) return idx;
  }
  return headers.findIndex((h) => {
    const label = `${h.code || ''} ${h.name || ''}`.trim().toLowerCase();
    return label === 'pts' || label === 'ppg' || label.includes('punkte');
  });
}

function trimGamesForDirectory(games: IndexedGame[]): IndexedGame[] {
  // Keep every live game, plus the most recent 40 finished games and next 30 upcoming games per league.
  const live: IndexedGame[] = [];
  const finished: IndexedGame[] = [];
  const upcoming: IndexedGame[] = [];

  for (const g of games) {
    const st = parseFixtureStatus(g.status);
    if (st.live) live.push(g);
    else if (st.finished) finished.push(g);
    else upcoming.push(g);
  }

  finished.sort((a, b) => (b.startTime || '').localeCompare(a.startTime || ''));
  upcoming.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));

  return [...live, ...finished.slice(0, 40), ...upcoming.slice(0, 30)];
}

export interface LeagueDirectorySlice {
  leagueKey: string;
  teams: IndexedTeam[];
  players: IndexedPlayer[];
  games: IndexedGame[];
  ok: boolean;
}

export async function fetchLeagueDirectorySlice(
  league: EdgeLeague,
  timeoutMs = 5000
): Promise<LeagueDirectorySlice> {
  const baseQs = new URLSearchParams({ locale: 'de-AT' });
  if (league.seasonId) baseQs.set('seasonId', league.seasonId);

  const [upcomingRes, standingsRes, personsRes] = await Promise.all([
    fetchSportradarJson<{ seasonId?: string; fixtures?: RawFixture[] }>(
      `${API_BASE}/${league.websiteId}/fixtures?${baseQs.toString()}`,
      timeoutMs
    ),
    league.hasStandings === false
      ? Promise.resolve(null)
      : fetchSportradarJson<{ standings?: Array<{ rows?: RawStandingRow[] }> }>(
          `${API_BASE}/${league.websiteId}/standings?${baseQs.toString()}`,
          timeoutMs
        ),
    fetchSportradarJson<{ statistics?: RawStatPersonsCategory[] }>(
      `${API_BASE}/${league.websiteId}/statistics_persons?${baseQs.toString()}`,
      timeoutMs
    ),
  ]);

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
  const standingRows = standingsRes?.standings?.[0]?.rows || [];
  const statCats = personsRes?.statistics || [];

  const anyData =
    upcomingRes !== null ||
    standingsRes !== null ||
    personsRes !== null ||
    resultsFixtures.length > 0;

  if (!anyData) {
    return {
      leagueKey: league.key,
      teams: [],
      players: [],
      games: [],
      ok: false,
    };
  }

  // 1. Merge teams from standings + fixtures + person stats
  const teamMap = new Map<string, IndexedTeam>();

  for (const row of standingRows) {
    const id = row.team?.entityId?.trim();
    const name = row.team?.name?.trim();
    if (!id || !name) continue;
    teamMap.set(id, {
      id,
      name,
      logo: row.team?.logoURL || null,
      leagueKey: league.key,
      leagueShort: league.shortName,
      websiteId: league.websiteId,
      seasonId: league.seasonId,
      pos: row.position,
      wins: row.results?.wins,
      losses: row.results?.losses,
    });
  }

  const fixturesById = new Map<string, RawFixture>();
  for (const fx of [...resultsFixtures, ...upcomingFixtures]) {
    if (fx?.fixtureId) fixturesById.set(fx.fixtureId, fx);
  }

  const rawGames: IndexedGame[] = [];
  for (const fx of fixturesById.values()) {
    const comps = fx.competitors || [];
    for (const c of comps) {
      const id = c?.entityId?.trim();
      const name = c?.name?.trim();
      if (!id || !name) continue;
      const existing = teamMap.get(id);
      if (existing) {
        if (!existing.code && c.code?.trim()) existing.code = c.code.trim();
        if (!existing.logo && c.logo) existing.logo = c.logo;
      } else {
        teamMap.set(id, {
          id,
          name,
          code: c.code?.trim() || undefined,
          logo: c.logo || null,
          leagueKey: league.key,
          leagueShort: league.shortName,
          websiteId: league.websiteId,
          seasonId: league.seasonId,
        });
      }
    }

    const home = comps.find((c) => c.isHome) || comps[0];
    const away = comps.find((c) => !c.isHome) || comps[1];
    if (!fx.fixtureId || !home?.entityId || !away?.entityId) continue;

    rawGames.push({
      id: fx.fixtureId,
      leagueKey: league.key,
      leagueShort: league.shortName,
      websiteId: league.websiteId,
      seasonId: league.seasonId,
      homeId: home.entityId,
      homeName: home.name || home.code || 'Home',
      homeCode: home.code?.trim() || undefined,
      homeLogo: home.logo || null,
      homeScore: parseFiniteScore(home.score),
      awayId: away.entityId,
      awayName: away.name || away.code || 'Away',
      awayCode: away.code?.trim() || undefined,
      awayLogo: away.logo || null,
      awayScore: parseFiniteScore(away.score),
      status: extractStatusString(fx.status),
      startTime: fx.startTimeUTC || fx.startTimeLocal || null,
    });
  }

  // 2. Extract players from statistics_persons (prefer averages category for PPG)
  const avgCat =
    statCats.find((c) => (c.label?.key || '').toLowerCase() === 'averages') ||
    statCats[0];
  const ppgIdx = pickPpgColumnIndex(avgCat?.headers);

  const playerMap = new Map<string, IndexedPlayer>();
  if (avgCat?.statistics?.length) {
    for (const row of avgCat.statistics) {
      const name = row.person?.name?.trim();
      if (!name) continue;
      const personId =
        row.person?.id?.trim() ||
        (await extractIdFromLink(row.person?.link, 'p'));
      if (!personId) continue;

      const teamId =
        row.entity?.entityId?.trim() ||
        (await extractIdFromLink(row.entity?.link, 'e')) ||
        undefined;
      const teamName =
        row.entity?.name?.trim() ||
        (teamId ? teamMap.get(teamId)?.name : undefined) ||
        '';

      if (teamId && teamName && !teamMap.has(teamId)) {
        teamMap.set(teamId, {
          id: teamId,
          name: teamName,
          logo: row.entity?.imageURL || null,
          leagueKey: league.key,
          leagueShort: league.shortName,
          websiteId: league.websiteId,
          seasonId: league.seasonId,
        });
      }

      const ppg =
        ppgIdx >= 0 && Array.isArray(row.statistics)
          ? parseNumericStat(row.statistics[ppgIdx])
          : null;

      const prev = playerMap.get(personId);
      if (!prev || ((ppg ?? -1) > (prev.ppg ?? -1))) {
        playerMap.set(personId, {
          id: personId,
          name,
          image: row.person?.imageURL || null,
          teamId,
          teamName,
          leagueKey: league.key,
          leagueShort: league.shortName,
          websiteId: league.websiteId,
          seasonId: league.seasonId,
          ppg,
        });
      }
    }
  }

  return {
    leagueKey: league.key,
    teams: Array.from(teamMap.values()),
    players: Array.from(playerMap.values()),
    games: trimGamesForDirectory(rawGames),
    ok: true,
  };
}

export function mergeLeagueSlicesIntoDirectory(
  slices: LeagueDirectorySlice[],
  existing?: SearchDirectorySnapshot | null,
  leagues: EdgeLeague[] = EDGE_LEAGUES
): SearchDirectorySnapshot {
  const sliceByKey = new Map(slices.map((s) => [s.leagueKey, s]));

  const teams: IndexedTeam[] = [];
  const players: IndexedPlayer[] = [];
  const games: IndexedGame[] = [];
  const loaded = new Set<string>();

  for (const league of leagues) {
    const fresh = sliceByKey.get(league.key);
    if (fresh && fresh.ok) {
      teams.push(...fresh.teams);
      players.push(...fresh.players);
      games.push(...fresh.games);
      loaded.add(league.key);
    } else if (existing?.leaguesLoaded?.includes(league.key)) {
      teams.push(...existing.teams.filter((t) => t.leagueKey === league.key));
      players.push(...existing.players.filter((p) => p.leagueKey === league.key));
      games.push(...existing.games.filter((g) => g.leagueKey === league.key));
      loaded.add(league.key);
    }
  }

  return {
    version: SEARCH_DIRECTORY_VERSION,
    updatedAt: new Date().toISOString(),
    leaguesLoaded: Array.from(loaded),
    leaguesTotal: leagues.length,
    teams,
    players,
    games,
  };
}

export async function refreshSearchDirectorySnapshot(options?: {
  existing?: SearchDirectorySnapshot | null;
  leagues?: EdgeLeague[];
  concurrency?: number;
  timeBudgetMs?: number;
  perRequestTimeoutMs?: number;
}): Promise<{ snapshot: SearchDirectorySnapshot; refreshedCount: number }> {
  const leagues = options?.leagues || EDGE_LEAGUES;
  const concurrency = Math.max(1, options?.concurrency ?? 4);
  const timeBudgetMs = options?.timeBudgetMs ?? 18000;
  const perRequestTimeoutMs = options?.perRequestTimeoutMs ?? 4500;
  const startedAt = Date.now();

  const slices: LeagueDirectorySlice[] = [];
  let cursor = 0;

  // Prioritize leagues that are missing from the existing snapshot first
  const loadedSet = new Set(options?.existing?.leaguesLoaded || []);
  const ordered = [
    ...leagues.filter((l) => !loadedSet.has(l.key)),
    ...leagues.filter((l) => loadedSet.has(l.key)),
  ];

  const worker = async () => {
    while (cursor < ordered.length) {
      const remaining = timeBudgetMs - (Date.now() - startedAt);
      if (remaining < 1800) break;
      const idx = cursor++;
      const league = ordered[idx];
      if (!league) break;
      const reqTimeout = Math.min(perRequestTimeoutMs, Math.max(1500, remaining - 400));
      try {
        const slice = await fetchLeagueDirectorySlice(league, reqTimeout);
        slices.push(slice);
      } catch {
        slices.push({
          leagueKey: league.key,
          teams: [],
          players: [],
          games: [],
          ok: false,
        });
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, ordered.length) }, () => worker())
  );

  const refreshedCount = slices.filter((s) => s.ok).length;
  const snapshot = mergeLeagueSlicesIntoDirectory(
    slices,
    options?.existing,
    leagues
  );

  return { snapshot, refreshedCount };
}
