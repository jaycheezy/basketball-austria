import type { Config } from '@netlify/functions';
import { fetchAllowlistedImage } from '../shared/imageProxy.ts';

export const config: Config = {
  path: '/api/img-proxy',
  method: ['GET'],
};

const BASE_VARY = 'query=url';

export default async (req: Request) => {
  const reqUrl = new URL(req.url);
  const target = reqUrl.searchParams.get('url')?.trim() || '';

  if (!target) {
    return new Response('Missing url parameter', {
      status: 400,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'Netlify-Vary': BASE_VARY,
      },
    });
  }

  const result = await fetchAllowlistedImage(target);
  if (!result.ok) {
    return new Response(result.message, {
      status: result.status,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'Netlify-Vary': BASE_VARY,
      },
    });
  }

  return new Response(result.bytes, {
    status: 200,
    headers: {
      'Content-Type': result.contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=86400',
      'Netlify-CDN-Cache-Control':
        'public, durable, s-maxage=86400, stale-while-revalidate=604800',
      'Netlify-Vary': BASE_VARY,
      'Netlify-Cache-Tag': 'img-proxy',
    },
  });
};
