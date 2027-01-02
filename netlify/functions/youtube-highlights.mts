import { getDeployStore, getStore } from '@netlify/blobs';
import type { Config, Context } from '@netlify/functions';
import {
  refreshYouTubeHighlightsSnapshot,
  type YouTubeHighlightsSnapshot,
} from '../shared/youtubeHighlights.ts';

export const config: Config = {
  path: '/api/youtube-highlights',
  method: ['GET'],
};

const STORE_NAME = 'youtube-highlights';
const BLOB_KEY = 'v1/basketball-austria-tv.json';
const STALE_AFTER_MS = 30 * 60 * 1000; // 30 minutes

function openHighlightsStore(context: Context) {
  if (context.deploy?.context === 'production') {
    return getStore(STORE_NAME);
  }
  return getDeployStore(STORE_NAME);
}

function jsonResponse(
  snapshot: YouTubeHighlightsSnapshot,
  source: 'blob-fresh' | 'blob-stale-revalidating' | 'computed'
): Response {
  return new Response(JSON.stringify(snapshot), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=1800',
      'Netlify-CDN-Cache-Control':
        'public, durable, s-maxage=900, stale-while-revalidate=3600',
      'Netlify-Cache-Tag': 'youtube-highlights',
      'X-Highlights-Source': source,
    },
  });
}

export default async (_req: Request, context: Context): Promise<Response> => {
  let store: ReturnType<typeof getStore> | null = null;
  let existing: YouTubeHighlightsSnapshot | null = null;

  try {
    store = openHighlightsStore(context);
    const raw = (await store.get(BLOB_KEY, {
      type: 'json',
    })) as YouTubeHighlightsSnapshot | null;
    if (raw && raw.version === 1 && Array.isArray(raw.videos)) {
      existing = raw;
    }
  } catch (err) {
    console.warn('[youtube-highlights] Blobs unavailable, fetching live:', err);
  }

  if (existing && existing.videos.length > 0) {
    const ageMs = Date.now() - Date.parse(existing.updatedAt || '');
    const isStale = !Number.isFinite(ageMs) || ageMs >= STALE_AFTER_MS;

    if (isStale && store) {
      const targetStore = store;
      const currentSnap = existing;
      context.waitUntil(
        (async () => {
          try {
            const refreshed = await refreshYouTubeHighlightsSnapshot({
              existing: currentSnap,
            });
            if (refreshed && refreshed.snapshot.videos.length > 0) {
              await targetStore.setJSON(BLOB_KEY, refreshed.snapshot);
            }
          } catch (err) {
            console.error('[youtube-highlights] Background refresh failed:', err);
          }
        })()
      );
      return jsonResponse(existing, 'blob-stale-revalidating');
    }

    return jsonResponse(existing, 'blob-fresh');
  }

  const computed = await refreshYouTubeHighlightsSnapshot({ existing });
  if (!computed || computed.snapshot.videos.length === 0) {
    return new Response(
      JSON.stringify({ error: 'Unable to load YouTube highlights right now' }),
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
    const snapToSave = computed.snapshot;
    context.waitUntil(
      targetStore.setJSON(BLOB_KEY, snapToSave).catch((err) => {
        console.error('[youtube-highlights] Failed to persist blob:', err);
      })
    );
  }

  return jsonResponse(computed.snapshot, 'computed');
};
