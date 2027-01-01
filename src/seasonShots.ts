import { fetchEntityDetail, fetchFixtureDetail, isGameFinished } from './api';
import type { FixtureDetailData, FixtureSummary, PlayByPlayEvent } from './types';
import type { NormalizedShot } from './shotZones';

const CACHE_PREFIX = 'ba_pbp_shots_v1:';
const memoryShotCache = new Map<string, NormalizedShot[]>();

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

export interface SeasonShotsResult {
  shots: NormalizedShot[];
  trackedGames: number;
  totalGames: number;
}

export async function loadPlayerSeasonShots(params: {
  websiteId: string;
  personId: string;
  teamId?: string | null;
  seasonId?: string;
  leagueGames: FixtureSummary[];
  onProgress?: (loaded: number, total: number) => void;
  signal?: { cancelled: boolean };
}): Promise<SeasonShotsResult> {
  const { websiteId, personId, teamId, seasonId, leagueGames, onProgress, signal } =
    params;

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
    return { shots: [], trackedGames: 0, totalGames: 0 };
  }

  const allPlayerShots: NormalizedShot[] = [];
  let trackedGames = 0;
  let completed = 0;

  const missingIds: string[] = [];
  for (const fx of finishedFixtures) {
    const cached = readCachedShots(fx.fixtureId);
    if (cached) {
      completed += 1;
      if (cached.length > 0) trackedGames += 1;
      for (const s of cached) {
        if (s.personId === personId) allPlayerShots.push(s);
      }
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
          for (const s of shots) {
            if (s.personId === personId) allPlayerShots.push(s);
          }
        } catch {
          // Skip transient game fetch failure without caching empty
        } finally {
          completed += 1;
          onProgress?.(completed, total);
        }
      })
    );
  }

  return {
    shots: allPlayerShots,
    trackedGames,
    totalGames: total,
  };
}
