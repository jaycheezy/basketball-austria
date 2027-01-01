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

  let store: ReturnType<typeof getStore> | null = null;
  let existing: LeagueBaselineSnapshot | null = null;

  try {
    store = openBaselineStore(context);
    const raw = (await store.get(blobKey, {
      type: 'json',
    })) as LeagueBaselineSnapshot | null;
    if (raw && raw.version === 1 && raw.zones) {
      existing = raw;
    }
  } catch (err) {
    console.warn('[league-baseline] Blobs unavailable, computing live:', err);
  }

  // If we already have a stored snapshot, serve immediately and refresh in background if stale/incomplete
  if (existing && existing.totalShots > 0) {
    const ageMs = Date.now() - Date.parse(existing.updatedAt || '');
    const isStale = !Number.isFinite(ageMs) || ageMs >= STALE_AFTER_MS;
    const exhaustedProvisional = Object.values(
      existing.provisionalFixtures || {}
    ).filter((p) => p.checks >= 6).length;
    const isIncomplete =
      existing.finishedGamesTotal > 0 &&
      existing.processedFixtureIds.length + exhaustedProvisional <
        existing.finishedGamesTotal;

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
              await targetStore.setJSON(blobKey, refreshed.snapshot);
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

  if (store && computed.snapshot.totalShots > 0) {
    const targetStore = store;
    const snapToSave = computed.snapshot;
    context.waitUntil(
      targetStore.setJSON(blobKey, snapToSave).catch((err) => {
        console.error('[league-baseline] Failed to write blob:', err);
      })
    );
  }

  return buildJsonResponse(
    computed.snapshot,
    league.slug,
    'computed',
    computed.remainingGames === 0
  );
};
