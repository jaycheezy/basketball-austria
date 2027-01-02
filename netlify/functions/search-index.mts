import { getDeployStore, getStore } from '@netlify/blobs';
import type { Config, Context } from '@netlify/functions';
import {
  SEARCH_DIRECTORY_BLOB_KEY,
  SEARCH_DIRECTORY_VERSION,
  refreshSearchDirectorySnapshot,
  type SearchDirectorySnapshot,
} from '../shared/searchDirectory.ts';

export const config: Config = {
  path: '/api/search-index',
  method: ['GET'],
};

const STORE_NAME = 'search-directory';
const STALE_AFTER_MS = 6 * 60 * 60 * 1000; // 6 hours

function openDirectoryStore(context: Context) {
  if (context.deploy?.context === 'production') {
    return getStore(STORE_NAME);
  }
  return getDeployStore(STORE_NAME);
}

function isValidDirectory(
  raw: SearchDirectorySnapshot | null
): raw is SearchDirectorySnapshot {
  return (
    raw != null &&
    raw.version === SEARCH_DIRECTORY_VERSION &&
    Array.isArray(raw.teams) &&
    Array.isArray(raw.players) &&
    Array.isArray(raw.games) &&
    (raw.teams.length > 0 || raw.players.length > 0 || raw.games.length > 0)
  );
}

function buildResponse(
  snapshot: SearchDirectorySnapshot,
  source: 'blob-fresh' | 'blob-stale-revalidating' | 'computed',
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
      'Netlify-Cache-Tag': 'search-index',
      'X-Search-Index-Source': source,
    },
  });
}

export default async (_req: Request, context: Context): Promise<Response> => {
  let store: ReturnType<typeof getStore> | null = null;
  let existing: SearchDirectorySnapshot | null = null;

  try {
    store = openDirectoryStore(context);
    const raw = (await store.get(SEARCH_DIRECTORY_BLOB_KEY, {
      type: 'json',
    })) as SearchDirectorySnapshot | null;
    if (isValidDirectory(raw)) {
      existing = raw;
    }
  } catch (err) {
    console.warn('[search-index] Blobs unavailable, computing live:', err);
  }

  if (existing) {
    const ageMs = Date.now() - Date.parse(existing.updatedAt || '');
    const isStale = !Number.isFinite(ageMs) || ageMs >= STALE_AFTER_MS;
    const isIncomplete =
      (existing.leaguesLoaded?.length ?? 0) < existing.leaguesTotal;

    if ((isStale || isIncomplete) && store) {
      const targetStore = store;
      const currentSnapshot = existing;
      context.waitUntil(
        (async () => {
          try {
            const refreshed = await refreshSearchDirectorySnapshot({
              existing: currentSnapshot,
              timeBudgetMs: 18000,
              concurrency: 4,
            });
            if (refreshed.refreshedCount > 0 && isValidDirectory(refreshed.snapshot)) {
              await targetStore.setJSON(
                SEARCH_DIRECTORY_BLOB_KEY,
                refreshed.snapshot
              );
            }
          } catch (err) {
            console.error('[search-index] Background refresh failed:', err);
          }
        })()
      );

      return buildResponse(
        existing,
        'blob-stale-revalidating',
        !isIncomplete
      );
    }

    return buildResponse(existing, 'blob-fresh', true);
  }

  // Cold miss: build across all leagues within time budget and persist to Blobs
  const computed = await refreshSearchDirectorySnapshot({
    timeBudgetMs: 18000,
    concurrency: 5,
  });

  if (!isValidDirectory(computed.snapshot)) {
    return new Response(
      JSON.stringify({ error: 'Unable to build search directory right now' }),
      {
        status: 503,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  if (store) {
    const targetStore = store;
    const snap = computed.snapshot;
    context.waitUntil(
      targetStore.setJSON(SEARCH_DIRECTORY_BLOB_KEY, snap).catch((err) => {
        console.error('[search-index] Failed to persist blob:', err);
      })
    );
  }

  const isComplete =
    computed.snapshot.leaguesLoaded.length >= computed.snapshot.leaguesTotal;
  return buildResponse(computed.snapshot, 'computed', isComplete);
};
