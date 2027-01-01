import { fetchEntityDetail, fetchFixtureDetail, isGameFinished } from './api';
import type { FixtureDetailData, FixtureSummary, PlayByPlayEvent } from './types';
import {
  buildLeagueBaseline,
  buildLeagueBaselineFromSnapshot,
  DEFAULT_LEAGUE_BASELINE,
  type LeagueBaseline,
  type LeagueBaselineSnapshot,
  type NormalizedShot,
} from './shotZones';

const CACHE_PREFIX = 'ba_pbp_shots_v1:';
const BASELINE_CACHE_PREFIX = 'ba_league_baseline_v1:';
const BASELINE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours in localStorage

const memoryShotCache = new Map<string, NormalizedShot[]>();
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
  for (const period of pbpDetail.periodData || []) {
    for (const ev of (period.events || []) as PlayByPlayEvent[]) {
      if (ev.eventType !== '2pt' && ev.eventType !== '3pt') continue;
      if (ev.x == null || ev.y == null || !ev.entityId) continue;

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
        made: ev.success === true,
        isThree: ev.eventType === '3pt',
        periodId: ev.periodId,
        clock: ev.clock,
        desc: ev.desc,
        scores: ev.scores,
        svgX: Math.max(4, Math.min(146, normY * 1.5)),
        svgY: Math.max(4, Math.min(136, normX * 2.8)),
      });
    }
  }
  return out;
}

function readCachedShots(fixtureId: string): NormalizedShot[] | null {
  const mem = memoryShotCache.get(fixtureId);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${fixtureId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NormalizedShot[];
    if (Array.isArray(parsed)) {
      memoryShotCache.set(fixtureId, parsed);
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeCachedShots(fixtureId: string, shots: NormalizedShot[]): void {
  memoryShotCache.set(fixtureId, shots);
  try {
    localStorage.setItem(`${CACHE_PREFIX}${fixtureId}`, JSON.stringify(shots));
  } catch {
    // Ignore quota exceeded
  }
}

function baselineCacheKey(websiteId: string, seasonId?: string): string {
  return `${websiteId}:${seasonId || 'current'}`;
}

export function readCachedBaselineSnapshot(
  websiteId: string,
  seasonId?: string
): LeagueBaselineSnapshot | null {
  const key = baselineCacheKey(websiteId, seasonId);
  const mem = memoryBaselineCache.get(key);
  if (mem && Date.now() - mem.fetchedAt < BASELINE_TTL_MS) {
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
      parsed?.snapshot?.version === 1 &&
      parsed.snapshot.zones &&
      parsed.fetchedAt &&
      Date.now() - parsed.fetchedAt < BASELINE_TTL_MS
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
 * Deduplicates concurrent callers and caches cleanly in memory + localStorage.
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
  if (cached && (!seasonId || !cached.seasonId || cached.seasonId === seasonId)) {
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
      const timer = window.setTimeout(() => controller.abort(), 14000);
      try {
        const res = await fetch(`/api/league-baseline?${qs.toString()}`, {
          signal: controller.signal,
          headers: { accept: 'application/json' },
        });
        if (!res.ok) return null;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return null;
        const data = (await res.json()) as LeagueBaselineSnapshot;
        if (data?.version !== 1 || !data.zones || data.totalShots <= 0) {
          return null;
        }
        writeCachedBaselineSnapshot(websiteId, seasonId, data);
        return data;
      } finally {
        window.clearTimeout(timer);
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

/**
 * Build the best available league shooting baseline by preferring the server-aggregated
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
  const snapshot =
    options?.serverSnapshot ??
    (options?.websiteId
      ? readCachedBaselineSnapshot(options.websiteId, options.seasonId) ||
        readCachedBaselineSnapshot(options.websiteId, undefined)
      : null);

  if (snapshot && snapshot.totalShots > 0) {
    const knownIds = new Set(snapshot.processedFixtureIds || []);
    const extraShots: NormalizedShot[] = [];
    const seenExtra = new Set<string>();

    for (const fx of leagueGames) {
      if (!fx?.fixtureId || knownIds.has(fx.fixtureId) || seenExtra.has(fx.fixtureId)) {
        continue;
      }
      const cached = readCachedShots(fx.fixtureId);
      if (cached && cached.length) {
        seenExtra.add(fx.fixtureId);
        for (const s of cached) extraShots.push(s);
      }
    }

    return buildLeagueBaselineFromSnapshot(snapshot, {
      excludeEntityId: options?.excludeEntityId,
      extraShots,
    });
  }

  const pooled: NormalizedShot[] = [];
  const seenFixtures = new Set<string>();

  for (const fx of leagueGames) {
    if (!fx?.fixtureId || seenFixtures.has(fx.fixtureId)) continue;
    const cached = readCachedShots(fx.fixtureId);
    if (cached && cached.length) {
      seenFixtures.add(fx.fixtureId);
      for (const s of cached) pooled.push(s);
    }
  }

  if (!pooled.length) return DEFAULT_LEAGUE_BASELINE;
  return buildLeagueBaseline(pooled, {
    excludeEntityId: options?.excludeEntityId,
  });
}

export interface SeasonShotsResult {
  shots: NormalizedShot[];
  trackedGames: number;
  totalGames: number;
  leagueBaseline: LeagueBaseline;
}

export interface TeamSeasonShotsResult {
  shotsByPlayer: Record<string, NormalizedShot[]>;
  teamShots: NormalizedShot[];
  opponentShots: NormalizedShot[];
  trackedGames: number;
  totalGames: number;
  leagueBaseline: LeagueBaseline;
}

export async function loadTeamSeasonShots(params: {
  leagueKey?: string;
  websiteId: string;
  teamId?: string | null;
  seasonId?: string;
  leagueGames: FixtureSummary[];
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
    serverBaselineSnapshot,
    onProgress,
    signal,
  } = params;

  // Start fetching the full-league baseline from /api/league-baseline in parallel with team games
  const baselinePromise = serverBaselineSnapshot
    ? Promise.resolve(serverBaselineSnapshot)
    : fetchServerLeagueBaselineSnapshot({ leagueKey, websiteId, seasonId });

  let finishedFixtures: FixtureSummary[] = [];
  if (teamId) {
    finishedFixtures = leagueGames.filter(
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
  if (total === 0) {
    const resolvedSnap = await baselinePromise;
    return {
      shotsByPlayer: {},
      teamShots: [],
      opponentShots: [],
      trackedGames: 0,
      totalGames: 0,
      leagueBaseline: getCachedLeagueBaseline(leagueGames, {
        websiteId,
        seasonId,
        serverSnapshot: resolvedSnap,
        excludeEntityId: teamId || undefined,
      }),
    };
  }

  const shotsByPlayer: Record<string, NormalizedShot[]> = {};
  const teamShots: NormalizedShot[] = [];
  const opponentShots: NormalizedShot[] = [];
  const shotsByFixture = new Map<string, NormalizedShot[]>();
  let trackedGames = 0;
  let completed = 0;

  const collectShots = (shots: NormalizedShot[]) => {
    for (const s of shots) {
      if (teamId && s.entityId !== teamId) {
        opponentShots.push(s);
        continue;
      }
      teamShots.push(s);
      if (s.personId) {
        if (!shotsByPlayer[s.personId]) shotsByPlayer[s.personId] = [];
        shotsByPlayer[s.personId].push(s);
      }
    }
  };

  // Pool any already-cached league games first (zero network cost) for fallback/delta merging
  for (const fx of leagueGames) {
    if (!fx?.fixtureId || shotsByFixture.has(fx.fixtureId)) continue;
    const cached = readCachedShots(fx.fixtureId);
    if (cached && cached.length > 0) {
      shotsByFixture.set(fx.fixtureId, cached);
    }
  }

  const missingIds: string[] = [];
  for (const fx of finishedFixtures) {
    const cached = readCachedShots(fx.fixtureId);
    if (cached) {
      completed += 1;
      if (cached.length > 0) trackedGames += 1;
      if (!shotsByFixture.has(fx.fixtureId)) {
        shotsByFixture.set(fx.fixtureId, cached);
      }
      collectShots(cached);
    } else {
      missingIds.push(fx.fixtureId);
    }
  }
  onProgress?.(completed, total);

  // Fetch missing games in batches of 4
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
          collectShots(shots);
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
  let leagueBaseline: LeagueBaseline;
  if (resolvedSnap && resolvedSnap.totalShots > 0) {
    const knownIds = new Set(resolvedSnap.processedFixtureIds || []);
    const extraShots: NormalizedShot[] = [];
    for (const [fid, list] of shotsByFixture.entries()) {
      if (knownIds.has(fid)) continue;
      for (const s of list) extraShots.push(s);
    }
    leagueBaseline = buildLeagueBaselineFromSnapshot(resolvedSnap, {
      excludeEntityId: teamId || undefined,
      extraShots,
    });
  } else {
    const allLocalShots: NormalizedShot[] = [];
    for (const list of shotsByFixture.values()) {
      for (const s of list) allLocalShots.push(s);
    }
    leagueBaseline = buildLeagueBaseline(allLocalShots, {
      excludeEntityId: teamId || undefined,
    });
  }

  return {
    shotsByPlayer,
    teamShots,
    opponentShots,
    trackedGames,
    totalGames: total,
    leagueBaseline,
  };
}

export async function loadPlayerSeasonShots(params: {
  leagueKey?: string;
  websiteId: string;
  personId: string;
  teamId?: string | null;
  seasonId?: string;
  leagueGames: FixtureSummary[];
  serverBaselineSnapshot?: LeagueBaselineSnapshot | null;
  onProgress?: (loaded: number, total: number) => void;
  signal?: { cancelled: boolean };
}): Promise<SeasonShotsResult> {
  const res = await loadTeamSeasonShots(params);
  return {
    shots: res.shotsByPlayer[params.personId] || [],
    trackedGames: res.trackedGames,
    totalGames: res.totalGames,
    leagueBaseline: res.leagueBaseline,
  };
}
