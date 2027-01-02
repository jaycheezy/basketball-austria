export interface InstagramLink {
  platform: 'instagram';
  href: string;
  label: string;
}

const INSTAGRAM_ORIGIN = 'https://www.instagram.com';
const HANDLE_RE = /^[A-Za-z0-9._]{1,30}$/;
const RESERVED_PATHS = new Set([
  'about',
  'accounts',
  'ads',
  'api',
  'blog',
  'business',
  'challenge',
  'developer',
  'direct',
  'emails',
  'explore',
  'legal',
  'locations',
  'p',
  'privacy',
  'reel',
  'reels',
  'stories',
  'terms',
  'tv',
  'web',
]);

function isInstagramHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'instagram.com' || host === 'www.instagram.com' || host.endsWith('.instagram.com');
}

function extractHandle(pathname: string): string | null {
  const segment = pathname.split('/').filter(Boolean)[0];
  if (!segment) return null;
  let handle: string;
  try {
    handle = decodeURIComponent(segment);
  } catch {
    return null;
  }
  if (!HANDLE_RE.test(handle) || RESERVED_PATHS.has(handle.toLowerCase())) return null;
  return handle;
}

function parseInstagramUrl(value: string): URL | null {
  let candidate = value;
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  } else if (/^(?:www\.)?instagram\.com(?:\/|$)/i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!isInstagramHost(url.hostname)) return null;
  return url;
}

/**
 * Normalize the feed's `person.social.instagram` value into a safe profile link.
 * Accepts full URLs, host-only URLs, `@handles`, and bare handles.
 * Returns null when the value is not a usable Instagram link.
 */
export function normalizeInstagram(raw: string | null | undefined): InstagramLink | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;

  const looksLikeUrl =
    /^https?:\/\//i.test(value) ||
    value.startsWith('//') ||
    /^(?:www\.)?instagram\.com(?:\/|$)/i.test(value);

  if (looksLikeUrl) {
    const url = parseInstagramUrl(value);
    if (!url) return null;
    const handle = extractHandle(url.pathname);
    if (handle) {
      return {
        platform: 'instagram',
        href: `${INSTAGRAM_ORIGIN}/${handle}`,
        label: `@${handle}`,
      };
    }
    // Non-profile Instagram links (posts, reels, …) are kept but not given a handle label.
    const pathname = url.pathname.replace(/\/+$/, '');
    if (!pathname) return null;
    return {
      platform: 'instagram',
      href: `${INSTAGRAM_ORIGIN}${pathname}`,
      label: 'Instagram',
    };
  }

  const handle = value.replace(/^@/, '').replace(/\/+$/, '');
  if (!HANDLE_RE.test(handle) || RESERVED_PATHS.has(handle.toLowerCase())) return null;
  return {
    platform: 'instagram',
    href: `${INSTAGRAM_ORIGIN}/${handle}`,
    label: `@${handle}`,
  };
}
