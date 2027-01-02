export const MAX_IMAGE_PROXY_BYTES = 2 * 1024 * 1024; // 2 MB cap (well under Netlify 4.5 MB binary payload cap)
const MAX_REDIRECTS = 2;

/**
 * Strict hostname allowlist for external player portraits & club logos.
 * Prevents SSRF while supporting Sportradar Atrium / Connect / Synergy / Basketball Austria CDNs.
 */
const ALLOWED_HOST_SUFFIXES = [
  'sportradar.com',
  'synergysports.com',
  'atriumsports.com',
  'atrium-sports.com',
  'basketballaustria.at',
  'geniussports.com',
  'fiba.basketball',
  'cloudfront.net',
  'amazonaws.com',
  'imgix.net',
];

function isIpLiteral(hostname: string): boolean {
  if (hostname.includes(':')) return true; // IPv6
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
}

export function isAllowedImageUrl(rawUrl: string): URL | null {
  if (!rawUrl || rawUrl.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || !host.includes('.')) return null;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return null;
  }
  if (isIpLiteral(host)) return null;

  const allowed = ALLOWED_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  return allowed ? parsed : null;
}

export function detectRasterImageMime(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }
  return null;
}

export interface ProxiedImageResult {
  ok: true;
  bytes: Uint8Array<ArrayBuffer>;
  contentType: string;
}

export interface ProxiedImageError {
  ok: false;
  status: number;
  message: string;
}

export async function fetchAllowlistedImage(
  rawUrl: string,
  timeoutMs = 4500
): Promise<ProxiedImageResult | ProxiedImageError> {
  let current = isAllowedImageUrl(rawUrl);
  if (!current) {
    return { ok: false, status: 403, message: 'Disallowed image URL' };
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let upstream: Response;
    try {
      upstream = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
        },
      });
    } catch {
      return { ok: false, status: 502, message: 'Upstream image fetch failed' };
    }

    if (
      upstream.status >= 300 &&
      upstream.status < 400 &&
      upstream.headers.has('location')
    ) {
      if (hop === MAX_REDIRECTS) {
        return { ok: false, status: 502, message: 'Too many redirects' };
      }
      const nextLoc = upstream.headers.get('location') || '';
      let resolved: string;
      try {
        resolved = new URL(nextLoc, current).toString();
      } catch {
        return { ok: false, status: 403, message: 'Invalid redirect URL' };
      }
      const validated = isAllowedImageUrl(resolved);
      if (!validated) {
        return { ok: false, status: 403, message: 'Disallowed redirect target' };
      }
      current = validated;
      continue;
    }

    if (!upstream.ok) {
      return { ok: false, status: 404, message: 'Image not available' };
    }

    const declaredLen = Number(upstream.headers.get('content-length') || '0');
    if (declaredLen > MAX_IMAGE_PROXY_BYTES) {
      return { ok: false, status: 413, message: 'Image exceeds size limit' };
    }

    const buf = new Uint8Array(await upstream.arrayBuffer());
    if (buf.length === 0) {
      return { ok: false, status: 404, message: 'Empty image payload' };
    }
    if (buf.length > MAX_IMAGE_PROXY_BYTES) {
      return { ok: false, status: 413, message: 'Image exceeds size limit' };
    }

    const mime = detectRasterImageMime(buf);
    if (!mime) {
      return { ok: false, status: 415, message: 'Unsupported image format' };
    }

    return { ok: true, bytes: buf, contentType: mime };
  }

  return { ok: false, status: 502, message: 'Unable to fetch image' };
}
