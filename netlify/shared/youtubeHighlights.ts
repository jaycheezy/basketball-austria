export type HighlightKind = 'game' | 'extended' | 'top-plays' | 'clip';

export interface YouTubeHighlightVideo {
  videoId: string;
  title: string;
  description: string;
  publishedAt: string;
  updatedAt?: string;
  thumbnailUrl: string;
  watchUrl: string;
  views?: number;
  kind: HighlightKind;
  tags: string[];
  sourceLabel?: string;
}

export interface YouTubeHighlightsSnapshot {
  version: 1;
  channelId: string;
  channelTitle: string;
  channelUrl: string;
  updatedAt: string;
  videos: YouTubeHighlightVideo[];
}

export const BASKETBALL_AUSTRIA_YT_CHANNEL_ID = 'UC0WDEtYSdbAdDS5Q3vt1a7A';
export const BASKETBALL_AUSTRIA_YT_CHANNEL_URL =
  'https://www.youtube.com/@BasketballAustriaTV';

export interface YouTubeFeedSource {
  id: string;
  type: 'channel' | 'playlist';
  tag: string;
  label: string;
  url: string;
}

export const YOUTUBE_FEED_SOURCES: YouTubeFeedSource[] = [
  {
    id: BASKETBALL_AUSTRIA_YT_CHANNEL_ID,
    type: 'channel',
    tag: 'channel',
    label: 'Basketball Austria TV',
    url: `https://www.youtube.com/feeds/videos.xml?channel_id=${BASKETBALL_AUSTRIA_YT_CHANNEL_ID}`,
  },
  {
    id: 'PL-90pwEmIyKRMk0nHONrfFoQCKLv3SJu0',
    type: 'playlist',
    tag: 'bsl',
    label: 'BSL Highlights',
    url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL-90pwEmIyKRMk0nHONrfFoQCKLv3SJu0',
  },
  {
    id: 'PL-90pwEmIyKSkFm0GiSrIxwRSD3Jc8o7f',
    type: 'playlist',
    tag: 'plays-of-the-week',
    label: 'Plays of the Week',
    url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL-90pwEmIyKSkFm0GiSrIxwRSD3Jc8o7f',
  },
  {
    id: 'PL-90pwEmIyKTaHXCrbZjIx9Jtqo4eNMH-',
    type: 'playlist',
    tag: 'bdsl',
    label: 'BDSL Highlights',
    url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL-90pwEmIyKTaHXCrbZjIx9Jtqo4eNMH-',
  },
  {
    id: 'PL-90pwEmIyKStOAwreShzxR3L8gKNrdHY',
    type: 'playlist',
    tag: 'cup',
    label: 'Cup Highlights',
    url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL-90pwEmIyKStOAwreShzxR3L8gKNrdHY',
  },
  {
    id: 'PL-90pwEmIyKSHDHGvLy8dwNX-1-aatX0E',
    type: 'playlist',
    tag: 'general',
    label: 'Basketball Austria',
    url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL-90pwEmIyKSHDHGvLy8dwNX-1-aatX0E',
  },
];

const MAX_ARCHIVE_VIDEOS = 250;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

function extractTagText(block: string, tag: string): string {
  const escaped = tag.replace(/:/g, '\\:');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

function extractAttr(block: string, tag: string, attr: string): string {
  const escaped = tag.replace(/:/g, '\\:');
  const re = new RegExp(`<${escaped}[^>]*\\s${attr}=["']([^"']+)["'][^>]*>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

export function classifyHighlightKind(
  title: string,
  tags: string[]
): HighlightKind {
  const t = title.toLowerCase();
  if (
    /\bextended\b|\bre-?live\b|\bfull\s*(game|match|clip|replay)\b|\bganzes\s*spiel\b/.test(
      t
    )
  ) {
    return 'extended';
  }
  if (
    tags.includes('plays-of-the-week') ||
    /\bplays?\s+of\s+the\s+week\b|\bweekend\s+highlights?\b|\btop\s*\d+\b|\btop\s*plays?\b/.test(
      t
    )
  ) {
    return 'top-plays';
  }
  if (/\s[-–—]\s|\bvs\.?\b/.test(title)) {
    return 'game';
  }
  return 'clip';
}

function inferExtraTags(title: string, description: string, baseTag: string): string[] {
  const set = new Set<string>([baseTag]);
  const text = `${title} ${description}`.toLowerCase();

  if (/\bbd2l\b|damen\s+zweite\s+liga/.test(text)) set.add('bd2l');
  else if (/\bbdsl\b|damen\s+superliga|duchess/.test(text)) set.add('bdsl');

  if (/\bb2l\b|zweite\s+liga/.test(text)) set.add('b2l');
  if (/\bbsl\b|basketball\s+superliga/.test(text)) set.add('bsl');
  if (/\bcup\b|pokal|cup-?finale|cup-?halbfinale|cup-?viertelfinale/.test(text)) {
    set.add('cup');
  }
  if (/\bsupercup\b/.test(text)) set.add('supercup');
  if (/\b3x3\b/.test(text)) set.add('3x3');

  return Array.from(set);
}

/**
 * Parses a YouTube Atom XML feed (`feeds/videos.xml?channel_id=...` or `?playlist_id=...`)
 * into normalized YouTubeHighlightVideo records.
 */
export function parseYouTubeAtomFeed(
  xml: string,
  source: Pick<YouTubeFeedSource, 'tag' | 'label'>
): YouTubeHighlightVideo[] {
  if (!xml || !xml.includes('<entry')) return [];

  const videos: YouTubeHighlightVideo[] = [];
  const entryRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;

  while ((match = entryRe.exec(xml)) !== null) {
    const block = match[1];
    const videoId = extractTagText(block, 'yt:videoId');
    if (!VIDEO_ID_RE.test(videoId)) continue;

    const title =
      extractTagText(block, 'title') || extractTagText(block, 'media:title');
    if (!title) continue;

    const description = extractTagText(block, 'media:description')
      .replace(/\s+/g, ' ')
      .trim();
    const publishedAt = extractTagText(block, 'published');
    const updatedAt = extractTagText(block, 'updated') || undefined;

    const rawThumb = extractAttr(block, 'media:thumbnail', 'url');
    const thumbnailUrl =
      rawThumb && /^https:\/\/i\d?\.ytimg\.com\/vi\//i.test(rawThumb)
        ? rawThumb
        : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    const viewsRaw = extractAttr(block, 'media:statistics', 'views');
    const viewsNum = viewsRaw ? Number(viewsRaw) : NaN;
    const views = Number.isFinite(viewsNum) && viewsNum >= 0 ? viewsNum : undefined;

    const tags = inferExtraTags(title, description, source.tag);
    const kind = classifyHighlightKind(title, tags);

    videos.push({
      videoId,
      title,
      description,
      publishedAt,
      updatedAt,
      thumbnailUrl,
      watchUrl: `https://www.youtube.com/watch?v=${videoId}`,
      views,
      kind,
      tags,
      sourceLabel: source.label,
    });
  }

  return videos;
}

export function mergeHighlightsArchive(
  existing: YouTubeHighlightVideo[] = [],
  incoming: YouTubeHighlightVideo[] = []
): { videos: YouTubeHighlightVideo[]; addedCount: number; changed: boolean } {
  const byId = new Map<string, YouTubeHighlightVideo>();
  for (const v of existing) {
    if (VIDEO_ID_RE.test(v.videoId)) {
      byId.set(v.videoId, { ...v, tags: [...(v.tags || [])] });
    }
  }

  let addedCount = 0;
  let changed = false;

  for (const v of incoming) {
    if (!VIDEO_ID_RE.test(v.videoId)) continue;
    const prev = byId.get(v.videoId);
    if (!prev) {
      byId.set(v.videoId, { ...v, tags: Array.from(new Set(v.tags)) });
      addedCount += 1;
      changed = true;
      continue;
    }

    const mergedTags = Array.from(new Set([...prev.tags, ...v.tags]));
    const nextKind =
      prev.kind === 'extended' || v.kind === 'extended'
        ? 'extended'
        : prev.kind === 'top-plays' || v.kind === 'top-plays'
        ? 'top-plays'
        : prev.kind === 'game' || v.kind === 'game'
        ? 'game'
        : v.kind;
    const nextDesc =
      v.description.length > prev.description.length
        ? v.description
        : prev.description;
    const nextViews =
      v.views != null && (prev.views == null || v.views > prev.views)
        ? v.views
        : prev.views;

    if (
      mergedTags.length !== prev.tags.length ||
      nextKind !== prev.kind ||
      nextDesc !== prev.description ||
      nextViews !== prev.views ||
      v.title !== prev.title
    ) {
      changed = true;
    }

    byId.set(v.videoId, {
      ...prev,
      title: v.title || prev.title,
      description: nextDesc,
      publishedAt: prev.publishedAt || v.publishedAt,
      updatedAt: v.updatedAt || prev.updatedAt,
      thumbnailUrl: v.thumbnailUrl || prev.thumbnailUrl,
      views: nextViews,
      kind: nextKind,
      tags: mergedTags,
      sourceLabel:
        prev.sourceLabel && prev.sourceLabel !== 'Basketball Austria TV'
          ? prev.sourceLabel
          : v.sourceLabel || prev.sourceLabel,
    });
  }

  const videos = Array.from(byId.values())
    .sort((a, b) => {
      const ta = Date.parse(a.publishedAt || '') || 0;
      const tb = Date.parse(b.publishedAt || '') || 0;
      return tb - ta || a.videoId.localeCompare(b.videoId);
    })
    .slice(0, MAX_ARCHIVE_VIDEOS);

  return { videos, addedCount, changed };
}

export interface RefreshHighlightsResult {
  snapshot: YouTubeHighlightsSnapshot;
  addedCount: number;
  fetchedSources: number;
  changed: boolean;
}

export async function refreshYouTubeHighlightsSnapshot(params?: {
  existing?: YouTubeHighlightsSnapshot | null;
  sources?: YouTubeFeedSource[];
  timeoutMs?: number;
}): Promise<RefreshHighlightsResult | null> {
  const existing = params?.existing ?? null;
  const sources = params?.sources ?? YOUTUBE_FEED_SOURCES;
  const timeoutMs = params?.timeoutMs ?? 5500;

  const fetchedLists = await Promise.all(
    sources.map(async (src) => {
      try {
        const res = await fetch(src.url, {
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            accept: 'application/atom+xml, application/xml, text/xml;q=0.9',
            'user-agent': 'BasketballAustriaMobile/1.0',
          },
        });
        if (!res.ok) return null;
        const xml = await res.text();
        return parseYouTubeAtomFeed(xml, src);
      } catch {
        return null;
      }
    })
  );

  let fetchedSources = 0;
  const incoming: YouTubeHighlightVideo[] = [];
  for (const list of fetchedLists) {
    if (list != null) {
      fetchedSources += 1;
      for (const v of list) incoming.push(v);
    }
  }

  if (fetchedSources === 0 && !existing) {
    return null;
  }

  const merged = mergeHighlightsArchive(existing?.videos || [], incoming);
  const snapshot: YouTubeHighlightsSnapshot = {
    version: 1,
    channelId: BASKETBALL_AUSTRIA_YT_CHANNEL_ID,
    channelTitle: 'Basketball Austria TV',
    channelUrl: BASKETBALL_AUSTRIA_YT_CHANNEL_URL,
    updatedAt: new Date().toISOString(),
    videos: merged.videos,
  };

  return {
    snapshot,
    addedCount: merged.addedCount,
    fetchedSources,
    changed: !existing || merged.changed,
  };
}
