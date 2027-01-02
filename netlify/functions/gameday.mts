import type { Config, Context } from '@netlify/functions';
import { fetchGameDaySnapshotServer } from '../shared/gameDay.ts';

export const config: Config = {
  path: '/api/gameday',
  method: ['GET'],
};

export default async (_req: Request, _context: Context): Promise<Response> => {
  try {
    const snapshot = await fetchGameDaySnapshotServer({
      concurrency: 6,
      perRequestTimeoutMs: 4000,
    });

    if (snapshot.leaguesLoaded === 0) {
      return new Response(
        JSON.stringify({ error: 'Unable to load Game Day fixtures right now' }),
        {
          status: 503,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    const hasLive = snapshot.liveCount > 0;
    const browserMaxAge = hasLive ? 10 : 30;
    const browserSwr = hasLive ? 20 : 60;
    const cdnMaxAge = hasLive ? 15 : 60;
    const cdnSwr = hasLive ? 30 : 180;

    return new Response(JSON.stringify(snapshot), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${browserMaxAge}, stale-while-revalidate=${browserSwr}`,
        'Netlify-CDN-Cache-Control': `public, durable, s-maxage=${cdnMaxAge}, stale-while-revalidate=${cdnSwr}`,
        'Netlify-Cache-Tag': 'gameday',
        'X-GameDay-Live-Count': String(snapshot.liveCount),
      },
    });
  } catch (err) {
    console.error('[gameday] Failed to assemble Game Day snapshot:', err);
    return new Response(
      JSON.stringify({ error: 'Game Day service error' }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }
};
