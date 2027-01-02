import { getDeployStore, getStore } from '@netlify/blobs';
import type { Config, Context } from '@netlify/functions';
import {
  buildBaselineBlobKey,
  refreshLeagueBaselineSnapshot,
  type LeagueBaselineSnapshot,
} from '../shared/leagueBaselines.ts';
import {
  DEFAULT_EDGE_LEAGUE,
  resolveEdgeLeague,
} from '../shared/sportradar.ts';

export const config: Config = {
  path: '/api/league-baseline',
  method: ['GET'],
};

const STORE_NAME = 'league-baselines';
const STALE_AFTER_MS = 6 * 60 * 60 * 1000; // 6 hours

function openBaselineStore(context: Context) {
  // Isolate Deploy Previews / branch deploys from production site-wide store
  if (context.deploy?.context === 'production') {
    return getStore(STORE_NAME);
  }
  return getDeployStore(STORE_NAME);
}

function buildJsonResponse(
  snapshot: LeagueBaselineSnapshot,
  leagueSlug: string,
  cacheStatus: 'blob-fresh' | 'blob-stale-revalidating' | 'computed',
  isComplete: boolean
): Response {
  const sMaxAge = isComplete ? 3600 : 300;
  const swr = isComplete ? 86400 : 1800;

  return new Response(JSON.stringify(snapshot), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${isComplete ? 300 : 60}, stale-while-revalidate=3600`,
      'Netlify-CDN-Cache-Control': `public, durable, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`,
      'Netlify-Vary': 'query=league|wid|season',
      'Netlify-Cache-Tag': `league-baseline,league-baseline-${leagueSlug}`,
      'X-Baseline-Source': cacheStatus,
    },
  });
}

export default async (req: Request, context: Context): Promise<Response> => {
  const url = new URL(req.url);
  const leagueParam = url.searchParams.get('league');
  const widParam = url.searchParams.get('wid')?.trim() || undefined;
  const seasonParam = url.searchParams.get('season')?.trim() || undefined;

  const league = resolveEdgeLeague(leagueParam) || DEFAULT_EDGE_LEAGUE;
  const websiteId = widParam || league.websiteId;
  const seasonId = seasonParam || league.seasonId;
  const blobKey = buildBaselineBlobKey(websiteId, seasonId);
  const currentKey = buildBaselineBlobKey(websiteId, undefined);

  const isValidSnap = (
    raw: LeagueBaselineSnapshot | null,
    expectedSeason?: string
  ): raw is LeagueBaselineSnapshot => {
    if (!raw || raw.version !== 1 || !raw.zones) return false;
    if (raw.websiteId !== websiteId) return false;
    if (expectedSeason && raw.seasonId && raw.seasonId !== expectedSeason) {
      return false;
    }
    return true;
  };

  const snapProgress = (snap: LeagueBaselineSnapshot) =>
    (snap.processedFixtureIds?.length ?? 0) + (snap.teamBoxProcessedIds?.length ?? 0);

  let store: ReturnType<typeof getStore> | null = null;
  let existing: LeagueBaselineSnapshot | null = null;

  try {
    store = openBaselineStore(context);
    const raw = (await store.get(blobKey, {
      type: 'json',
    })) as LeagueBaselineSnapshot | null;
    if (isValidSnap(raw, seasonId)) {
      existing = raw;
    }
    // Also check v1/<wid>/current.json (populated by nightly cron) when a seasonId was requested
    if (seasonId && blobKey !== currentKey) {
      const currentRaw = (await store.get(currentKey, {
        type: 'json',
      })) as LeagueBaselineSnapshot | null;
      if (
        isValidSnap(currentRaw, seasonId) &&
        (!existing ||
          snapProgress(currentRaw) > snapProgress(existing) ||
          (snapProgress(currentRaw) === snapProgress(existing) &&
            Date.parse(currentRaw.updatedAt || '') >
              Date.parse(existing.updatedAt || '')))
      ) {
        existing = currentRaw;
      }
    }
  } catch (err) {
    console.warn('[league-baseline] Blobs unavailable, computing live:', err);
  }

  const persistSnapshot = async (
    targetStore: ReturnType<typeof getStore>,
    snap: LeagueBaselineSnapshot
  ) => {
    const keys = new Set<string>([blobKey]);
    if (snap.seasonId) {
      keys.add(buildBaselineBlobKey(websiteId, snap.seasonId));
    }
    // Keep current.json in sync when querying without an explicit season, or if it already tracks this season
    if (!seasonParam && !league.seasonId) {
      keys.add(currentKey);
    } else if (blobKey !== currentKey && !league.seasonId) {
      try {
        const cur = (await targetStore.get(currentKey, {
          type: 'json',
        })) as LeagueBaselineSnapshot | null;
        if (!cur || !cur.seasonId || cur.seasonId === snap.seasonId) {
          keys.add(currentKey);
        }
      } catch {
        // Ignore read error when checking current alias
      }
    }
    await Promise.all(
      Array.from(keys).map((k) => targetStore.setJSON(k, snap))
    );
  };

  const hasSnapshotData = (snap: LeagueBaselineSnapshot | null): snap is LeagueBaselineSnapshot =>
    snap != null && (snap.totalShots > 0 || (snap.teamBoxGamesCount ?? 0) > 0);

  // If we already have a stored snapshot, serve immediately and refresh in background if stale/incomplete
  if (hasSnapshotData(existing)) {
    const ageMs = Date.now() - Date.parse(existing.updatedAt || '');
    const isStale = !Number.isFinite(ageMs) || ageMs >= STALE_AFTER_MS;
    const exhaustedProvisional = Object.values(
      existing.provisionalFixtures || {}
    ).filter((p) => p.checks >= 6).length;
    const exhaustedBoxProvisional = Object.values(
      existing.teamBoxProvisionalFixtures || {}
    ).filter((p) => p.checks >= 6).length;
    const isShotsIncomplete =
      existing.finishedGamesTotal > 0 &&
      existing.processedFixtureIds.length + exhaustedProvisional <
        existing.finishedGamesTotal;
    const isBoxIncomplete =
      existing.finishedGamesTotal > 0 &&
      (existing.teamBoxProcessedIds?.length ?? 0) + exhaustedBoxProvisional <
        existing.finishedGamesTotal;
    const isIncomplete = isShotsIncomplete || isBoxIncomplete;

    if ((isStale || isIncomplete) && store) {
      const targetStore = store;
      const currentSnapshot = existing;
      context.waitUntil(
        (async () => {
          try {
            const refreshed = await refreshLeagueBaselineSnapshot({
              league,
              websiteId,
              seasonId,
              existing: currentSnapshot,
              timeBudgetMs: 18000,
              batchSize: 10,
            });
            if (refreshed && refreshed.changed) {
              await persistSnapshot(targetStore, refreshed.snapshot);
            }
          } catch (err) {
            console.error('[league-baseline] Background refresh failed:', err);
          }
        })()
      );
      return buildJsonResponse(
        existing,
        league.slug,
        'blob-stale-revalidating',
        !isIncomplete
      );
    }

    return buildJsonResponse(existing, league.slug, 'blob-fresh', true);
  }

  // Cold miss: compute incrementally on demand (bounded to 18s) and persist to Blobs
  const computed = await refreshLeagueBaselineSnapshot({
    league,
    websiteId,
    seasonId,
    existing,
    timeBudgetMs: 18000,
    batchSize: 12,
  });

  if (!computed) {
    return new Response(
      JSON.stringify({ error: 'Unable to compute league baseline right now' }),
      {
        status: 503,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  if (
    store &&
    (computed.snapshot.totalShots > 0 ||
      (computed.snapshot.teamBoxGamesCount ?? 0) > 0)
  ) {
    const targetStore = store;
    const snapToSave = computed.snapshot;
    context.waitUntil(
      persistSnapshot(targetStore, snapToSave).catch((err) => {
        console.error('[league-baseline] Failed to write blob:', err);
      })
    );
  }

  return buildJsonResponse(
    computed.snapshot,
    league.slug,
    'computed',
    computed.remainingGames === 0 && computed.remainingBoxGames === 0
  );
};
