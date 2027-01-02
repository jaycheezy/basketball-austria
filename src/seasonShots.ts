import { fetchEntityDetail, fetchFixtureDetail, isGameFinished } from './api';
import type { FixtureDetailData, FixtureSummary, PlayByPlayEvent } from './types';
import {
  buildLeagueBaseline,
  buildLeagueBaselineFromSnapshot,
  DEFAULT_LEAGUE_BASELINE,
  type BaselineSource,
  type LeagueBaseline,
  type LeagueBaselineSnapshot,
  type NormalizedShot,
} from './shotZones';

const CACHE_PREFIX = 'ba_pbp_shots_v1:';
const BASELINE_CACHE_PREFIX = 'ba_league_baseline_v2:';
const BASELINE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours in localStorage
const BASELINE_BACKFILL_TTL_MS = 90 * 1000; // 90s when server is still backfilling teamBox
const MIN_COMPLETE_GAME_SHOTS = 20;
const PROVISIONAL_SHOT_TTL_MS = 10 * 60 * 1000; // Retry empty/partial PBP after 10 minutes

interface CachedShotsEntry {
  shots: NormalizedShot[];
  fetchedAt: number;
  provisional: boolean;
}

const memoryShotCache = new Map<string, CachedShotsEntry>();
const memoryBaselineCache = new Map<
  string,
  { snapshot: LeagueBaselineSnapshot; fetchedAt: number }
>();
const inflightBaselineFetches = new Map<
  string,
  Promise<LeagueBaselineSnapshot | null>
>();

export function extractNormalizedShots(
  pbpDetail: FixtureDetailData | null
): NormalizedShot[] {
  if (!pbpDetail) return [];
  const out: NormalizedShot[] = [];
  const seenEventIds = new Set<string>();
  for (const period of pbpDetail.periodData || []) {
    for (const ev of (period.events || []) as PlayByPlayEvent[]) {
      if (ev.eventType !== '2pt' && ev.eventType !== '3pt') continue;
      if (!ev.entityId) continue;
      if (ev.eventId) {
        if (seenEventIds.has(ev.eventId)) continue;
        seenEventIds.add(ev.eventId);
      }
      // Validate finite coordinates within Sportradar's 0..100 court grid
      if (
        typeof ev.x !== 'number' ||
        typeof ev.y !== 'number' ||
        !Number.isFinite(ev.x) ||
        !Number.isFinite(ev.y) ||
        ev.x < 0 ||
        ev.x > 100 ||
        ev.y < 0 ||
        ev.y > 100
      ) {
        continue;
      }
      // Never treat omitted/null outcome as a miss
      if (typeof ev.success !== 'boolean') continue;

      // Fold full-court x (0..100) into half-court (0..50) mapped onto 150x140 FIBA SVG
      const fold = ev.x > 50;
      const normX = fold ? 100 - ev.x : ev.x;
      const normY = fold ? 100 - ev.y : ev.y;

      out.push({
        eventId: ev.eventId,
        entityId: ev.entityId,
        personId: ev.personId || '',
        name: ev.name || 'Player',
        bib: ev.bib,
        made: ev.success,
        isThree: ev.eventType === '3pt',
        periodId: ev.periodId,
        clock: ev.clock,
        desc: ev.desc,
        subType: ev.eventSubType ?? null,
        scores: ev.scores,
        svgX: Math.max(4, Math.min(146, normY * 1.5)),
        svgY: Math.max(4, Math.min(136, normX * 2.8)),
      });
    }
  }
  return out;
}

function isShotCacheEntryFresh(entry: CachedShotsEntry): boolean {
  if (!entry.provisional) return true;
  return Date.now() - entry.fetchedAt < PROVISIONAL_SHOT_TTL_MS;
}

export function readCachedShots(fixtureId: string): NormalizedShot[] | null {
  const mem = memoryShotCache.get(fixtureId);
  if (mem) {
    if (isShotCacheEntryFresh(mem)) return mem.shots;
    memoryShotCache.delete(fixtureId);
  }
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${fixtureId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NormalizedShot[] | CachedShotsEntry;
    if (Array.isArray(parsed)) {
      // Legacy bare-array entry: never freeze empty/partial arrays permanently
      if (parsed.length < MIN_COMPLETE_GAME_SHOTS) {
        return null;
      }
      const entry: CachedShotsEntry = {
        shots: parsed,
        fetchedAt: Date.now(),
        provisional: false,
      };
      memoryShotCache.set(fixtureId, entry);
      return entry.shots;
    }
    if (parsed && Array.isArray(parsed.shots)) {
      const entry: CachedShotsEntry = {
        shots: parsed.shots,
        fetchedAt: typeof parsed.fetchedAt === 'number' ? parsed.fetchedAt : 0,
        provisional:
          parsed.provisional === true ||
          parsed.shots.length < MIN_COMPLETE_GAME_SHOTS,
      };
      if (!isShotCacheEntryFresh(entry)) return null;
      memoryShotCache.set(fixtureId, entry);
      return entry.shots;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function writeCachedShots(fixtureId: string, shots: NormalizedShot[]): void {
  const entry: CachedShotsEntry = {
    shots,
    fetchedAt: Date.now(),
    provisional: shots.length < MIN_COMPLETE_GAME_SHOTS,
  };
  memoryShotCache.set(fixtureId, entry);
  try {
    localStorage.setItem(`${CACHE_PREFIX}${fixtureId}`, JSON.stringify(entry));
  } catch {
    // Ignore quota exceeded
  }
}

export function clearMemoryShotCachesForTest(): void {
  memoryShotCache.clear();
  memoryBaselineCache.clear();
  inflightBaselineFetches.clear();
}

function baselineCacheKey(websiteId: string, seasonId?: string): string {
  return `${websiteId}:${seasonId || 'current'}`;
}

export function isSnapshotMatching(
  snapshot: LeagueBaselineSnapshot | null | undefined,
  websiteId: string,
  seasonId?: string
): snapshot is LeagueBaselineSnapshot {
  const hasUsableData =
    Boolean(snapshot) &&
    ((snapshot?.totalShots ?? 0) > 0 || (snapshot?.teamBoxGamesCount ?? 0) > 0);
  if (!snapshot || snapshot.version !== 1 || !snapshot.zones || !hasUsableData) {
    return false;
  }
  if (snapshot.websiteId !== websiteId) return false;
  if (seasonId && snapshot.seasonId && snapshot.seasonId !== seasonId) {
    return false;
  }
  return true;
}

function getClientBaselineTtl(snapshot: LeagueBaselineSnapshot): number {
  if (
    snapshot.finishedGamesTotal > 0 &&
    (snapshot.teamBoxGamesCount ?? 0) === 0 &&
    Object.keys(snapshot.teamBoxProvisionalFixtures || {}).length <
      snapshot.finishedGamesTotal
  ) {
    return BASELINE_BACKFILL_TTL_MS;
  }
  return BASELINE_TTL_MS;
}

export function readCachedBaselineSnapshot(
  websiteId: string,
  seasonId?: string
): LeagueBaselineSnapshot | null {
  const key = baselineCacheKey(websiteId, seasonId);
  const mem = memoryBaselineCache.get(key);
  if (
    mem &&
    isSnapshotMatching(mem.snapshot, websiteId, seasonId) &&
    Date.now() - mem.fetchedAt < getClientBaselineTtl(mem.snapshot)
  ) {
    return mem.snapshot;
  }
  try {
    const raw = localStorage.getItem(`${BASELINE_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      snapshot?: LeagueBaselineSnapshot;
      fetchedAt?: number;
    };
    if (
      parsed?.snapshot &&
      parsed.fetchedAt &&
      isSnapshotMatching(parsed.snapshot, websiteId, seasonId) &&
      Date.now() - parsed.fetchedAt < getClientBaselineTtl(parsed.snapshot)
    ) {
      memoryBaselineCache.set(key, {
        snapshot: parsed.snapshot,
        fetchedAt: parsed.fetchedAt,
      });
      return parsed.snapshot;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writeCachedBaselineSnapshot(
  websiteId: string,
  seasonId: string | undefined,
  snapshot: LeagueBaselineSnapshot
): void {
  const now = Date.now();
  const keys = new Set<string>([baselineCacheKey(websiteId, seasonId)]);
  if (snapshot.seasonId) {
    keys.add(baselineCacheKey(websiteId, snapshot.seasonId));
  }
  for (const key of keys) {
    memoryBaselineCache.set(key, { snapshot, fetchedAt: now });
    try {
      localStorage.setItem(
        `${BASELINE_CACHE_PREFIX}${key}`,
        JSON.stringify({ snapshot, fetchedAt: now })
      );
    } catch {
      // Ignore quota exceeded
    }
  }
}

/**
 * Fetches the pre-aggregated full-league shot baseline snapshot from /api/league-baseline
 * (Netlify Function + Blobs + Durable Edge Cache in production; Vite dev middleware locally).
 * Deduplicates concurrent callers, verifies (websiteId, seasonId) identity, and caches in memory + localStorage.
 */
export async function fetchServerLeagueBaselineSnapshot(params: {
  leagueKey?: string;
  websiteId: string;
  seasonId?: string;
}): Promise<LeagueBaselineSnapshot | null> {
  const { leagueKey, websiteId, seasonId } = params;

  const cached =
    readCachedBaselineSnapshot(websiteId, seasonId) ||
    (seasonId ? readCachedBaselineSnapshot(websiteId, undefined) : null);
  if (isSnapshotMatching(cached, websiteId, seasonId)) {
    return cached;
  }

  const key = baselineCacheKey(websiteId, seasonId);
  const existingPromise = inflightBaselineFetches.get(key);
  if (existingPromise) return existingPromise;

  const promise = (async () => {
    try {
      const qs = new URLSearchParams();
      if (leagueKey) qs.set('league', leagueKey);
      qs.set('wid', websiteId);
      if (seasonId) qs.set('season', seasonId);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      try {
        const res = await fetch(`/api/league-baseline?${qs.toString()}`, {
          signal: controller.signal,
          headers: { accept: 'application/json' },
        });
        if (!res.ok) return null;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return null;
        const data = (await res.json()) as LeagueBaselineSnapshot;
        if (!isSnapshotMatching(data, websiteId, seasonId)) {
          return null;
        }
        writeCachedBaselineSnapshot(websiteId, seasonId, data);
        return data;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return null;
    } finally {
      inflightBaselineFetches.delete(key);
    }
  })();

  inflightBaselineFetches.set(key, promise);
  return promise;
}

export function resolveBaselineWithFixtures(params: {
  websiteId: string;
  seasonId?: string;
  serverSnapshot?: LeagueBaselineSnapshot | null;
  shotsByFixture: Map<string, NormalizedShot[]>;
  excludeEntityId?: string;
}): LeagueBaseline {
  const { websiteId, seasonId, serverSnapshot, shotsByFixture, excludeEntityId } =
    params;

  if (isSnapshotMatching(serverSnapshot, websiteId, seasonId) && serverSnapshot.totalShots > 0) {
    const knownIds = new Set(serverSnapshot.processedFixtureIds || []);
    const extraShots: NormalizedShot[] = [];
    for (const [fid, list] of shotsByFixture.entries()) {
      if (knownIds.has(fid)) continue;
      for (const s of list) extraShots.push(s);
    }
    return buildLeagueBaselineFromSnapshot(serverSnapshot, {
      excludeEntityId,
      extraShots,
    });
  }

  const allLocalShots: NormalizedShot[] = [];
  let neutralLeagueGames = 0;
  let totalGamesWithShots = 0;

  for (const list of shotsByFixture.values()) {
    if (!list.length) continue;
    totalGamesWithShots += 1;
    const involvesExcluded =
      Boolean(excludeEntityId) && list.some((s) => s.entityId === excludeEntityId);
    if (!involvesExcluded) neutralLeagueGames += 1;
    for (const s of list) allLocalShots.push(s);
  }

  if (!allLocalShots.length) return DEFAULT_LEAGUE_BASELINE;

  const sourceHint: BaselineSource =
    neutralLeagueGames >= 8
      ? 'league'
      : excludeEntityId
      ? 'opponents'
      : totalGamesWithShots >= 10
      ? 'league'
      : 'opponents';

  return buildLeagueBaseline(allLocalShots, {
    excludeEntityId,
    sourceHint,
    gamesCount: totalGamesWithShots,
  });
}

/**
 * Build the best available league shooting baseline by preferring a verified server-aggregated
 * full-league snapshot (plus any newer locally cached games not yet in the snapshot)
 * and falling back cleanly to locally cached PBP shots when offline.
 */
export function getCachedLeagueBaseline(
  leagueGames: FixtureSummary[] = [],
  options?: {
    websiteId?: string;
    seasonId?: string;
    serverSnapshot?: LeagueBaselineSnapshot | null;
    excludeEntityId?: string;
  }
): LeagueBaseline {
  const wid = options?.websiteId || '';
  const candidateSnap =
    options?.serverSnapshot ??
    (wid
      ? readCachedBaselineSnapshot(wid, options?.seasonId) ||
        readCachedBaselineSnapshot(wid, undefined)
      : null);

  const validSnap = wid
    ? isSnapshotMatching(candidateSnap, wid, options?.seasonId)
      ? candidateSnap
      : null
    : candidateSnap && candidateSnap.version === 1 && candidateSnap.totalShots > 0
    ? candidateSnap
    : null;

  const shotsByFixture = new Map<string, NormalizedShot[]>();
  for (const fx of leagueGames) {
    if (!fx?.fixtureId || shotsByFixture.has(fx.fixtureId)) continue;
    const cached = readCachedShots(fx.fixtureId);
    if (cached && cached.length) {
      shotsByFixture.set(fx.fixtureId, cached);
    }
  }

  if (validSnap) {
    const knownIds = new Set(validSnap.processedFixtureIds || []);
    const extraShots: NormalizedShot[] = [];
    for (const [fid, list] of shotsByFixture.entries()) {
      if (knownIds.has(fid)) continue;
      for (const s of list) extraShots.push(s);
    }
    return buildLeagueBaselineFromSnapshot(validSnap, {
      excludeEntityId: options?.excludeEntityId,
      extraShots,
    });
  }

  return resolveBaselineWithFixtures({
    websiteId: wid,
    seasonId: options?.seasonId,
    serverSnapshot: null,
    shotsByFixture,
    excludeEntityId: options?.excludeEntityId,
  });
}

export interface SeasonShotsResult {
  shots: NormalizedShot[];
  trackedGames: number;
  playerTrackedGames: number;
  totalGames: number;
  leagueBaseline: LeagueBaseline;
  shotsByFixture: Map<string, NormalizedShot[]>;
}

export interface TeamSeasonShotsResult {
  shotsByPlayer: Record<string, NormalizedShot[]>;
  playerTrackedGames: Record<string, number>;
  teamShots: NormalizedShot[];
  opponentShots: NormalizedShot[];
  trackedGames: number;
  totalGames: number;
  leagueBaseline: LeagueBaseline;
  shotsByFixture: Map<string, NormalizedShot[]>;
}

export async function loadTeamSeasonShots(params: {
  leagueKey?: string;
  websiteId: string;
  teamId?: string | null;
  seasonId?: string;
  leagueGames: FixtureSummary[];
  leagueGamesSeasonId?: string;
  serverBaselineSnapshot?: LeagueBaselineSnapshot | null;
  onProgress?: (loaded: number, total: number) => void;
  signal?: { cancelled: boolean };
}): Promise<TeamSeasonShotsResult> {
  const {
    leagueKey,
    websiteId,
    teamId,
    seasonId,
    leagueGames,
    leagueGamesSeasonId,
    serverBaselineSnapshot,
    onProgress,
    signal,
  } = params;

  // Verify supplied server snapshot belongs to this exact (websiteId, seasonId) before trusting it
  const validInitialSnap = isSnapshotMatching(
    serverBaselineSnapshot,
    websiteId,
    seasonId
  )
    ? serverBaselineSnapshot
    : null;

  const baselinePromise = validInitialSnap
    ? Promise.resolve(validInitialSnap)
    : fetchServerLeagueBaselineSnapshot({ leagueKey, websiteId, seasonId });

  // Only trust caller's leagueGames if they match the requested seasonId
  const leagueGamesMatchSeason =
    !seasonId || !leagueGamesSeasonId || leagueGamesSeasonId === seasonId;
  const scopedLeagueGames = leagueGamesMatchSeason ? leagueGames : [];

  let finishedFixtures: FixtureSummary[] = [];
  if (teamId) {
    finishedFixtures = scopedLeagueGames.filter(
      (g) =>
        isGameFinished(g.status?.value) &&
        g.competitors.some((c) => c.entityId === teamId)
    );
    if (!finishedFixtures.length) {
      try {
        const entityFx = await fetchEntityDetail(websiteId, teamId, seasonId, 'fixtures');
        finishedFixtures = (entityFx.team?.fixtures || []).filter((g) =>
          isGameFinished(g.status?.value)
        );
      } catch {
        finishedFixtures = [];
      }
    }
  }

  const total = finishedFixtures.length;
  const shotsByFixture = new Map<string, NormalizedShot[]>();

  if (total === 0) {
    const resolvedSnap = await baselinePromise;
    return {
      shotsByPlayer: {},
      playerTrackedGames: {},
      teamShots: [],
      opponentShots: [],
      trackedGames: 0,
      totalGames: 0,
      leagueBaseline: getCachedLeagueBaseline(scopedLeagueGames, {
        websiteId,
        seasonId,
        serverSnapshot: resolvedSnap,
        excludeEntityId: teamId || undefined,
      }),
      shotsByFixture,
    };
  }

  const shotsByPlayer: Record<string, NormalizedShot[]> = {};
  const playerFixtureSets: Record<string, Set<string>> = {};
  const teamShots: NormalizedShot[] = [];
  const opponentShots: NormalizedShot[] = [];
  let trackedGames = 0;
  let completed = 0;

  const collectShots = (fixtureId: string, shots: NormalizedShot[]) => {
    for (const s of shots) {
      if (teamId && s.entityId !== teamId) {
        opponentShots.push(s);
        continue;
      }
      teamShots.push(s);
      if (s.personId) {
        if (!shotsByPlayer[s.personId]) shotsByPlayer[s.personId] = [];
        shotsByPlayer[s.personId].push(s);
        if (!playerFixtureSets[s.personId]) playerFixtureSets[s.personId] = new Set();
        playerFixtureSets[s.personId].add(fixtureId);
      }
    }
  };

  // Pool any already-cached games from the matching season for fallback/delta merging
  for (const fx of scopedLeagueGames) {
    if (!fx?.fixtureId || shotsByFixture.has(fx.fixtureId)) continue;
    const cached = readCachedShots(fx.fixtureId);
    if (cached && cached.length > 0) {
      shotsByFixture.set(fx.fixtureId, cached);
    }
  }

  const missingIds: string[] = [];
  for (const fx of finishedFixtures) {
    const cached = readCachedShots(fx.fixtureId);
    if (cached !== null) {
      completed += 1;
      if (cached.length > 0) trackedGames += 1;
      if (!shotsByFixture.has(fx.fixtureId)) {
        shotsByFixture.set(fx.fixtureId, cached);
      }
      collectShots(fx.fixtureId, cached);
    } else {
      missingIds.push(fx.fixtureId);
    }
  }
  onProgress?.(completed, total);

  // Fetch missing (or expired provisional) games in batches of 4
  const BATCH_SIZE = 4;
  for (let i = 0; i < missingIds.length; i += BATCH_SIZE) {
    if (signal?.cancelled) break;
    const chunk = missingIds.slice(i, i + BATCH_SIZE);
    await Promise.all(
      chunk.map(async (fid) => {
        try {
          const pbp = await fetchFixtureDetail(websiteId, fid, 'pbp');
          const shots = extractNormalizedShots(pbp);
          writeCachedShots(fid, shots);
          if (shots.length > 0) trackedGames += 1;
          shotsByFixture.set(fid, shots);
          collectShots(fid, shots);
        } catch {
          // Skip transient game fetch failure without caching empty
        } finally {
          completed += 1;
          onProgress?.(completed, total);
        }
      })
    );
  }

  const resolvedSnap = await baselinePromise;
  const leagueBaseline = resolveBaselineWithFixtures({
    websiteId,
    seasonId,
    serverSnapshot: resolvedSnap,
    shotsByFixture,
    excludeEntityId: teamId || undefined,
  });

  const playerTrackedGames: Record<string, number> = {};
  for (const [pid, fset] of Object.entries(playerFixtureSets)) {
    playerTrackedGames[pid] = fset.size;
  }

  return {
    shotsByPlayer,
    playerTrackedGames,
    teamShots,
    opponentShots,
    trackedGames,
    totalGames: total,
    leagueBaseline,
    shotsByFixture,
  };
}

export async function loadPlayerSeasonShots(params: {
  leagueKey?: string;
  websiteId: string;
  personId: string;
  teamId?: string | null;
  seasonId?: string;
  leagueGames: FixtureSummary[];
  leagueGamesSeasonId?: string;
  serverBaselineSnapshot?: LeagueBaselineSnapshot | null;
  onProgress?: (loaded: number, total: number) => void;
  signal?: { cancelled: boolean };
}): Promise<SeasonShotsResult> {
  const res = await loadTeamSeasonShots(params);
  return {
    shots: res.shotsByPlayer[params.personId] || [],
    trackedGames: res.trackedGames,
    playerTrackedGames: res.playerTrackedGames[params.personId] || 0,
    totalGames: res.totalGames,
    leagueBaseline: res.leagueBaseline,
    shotsByFixture: res.shotsByFixture,
  };
}
