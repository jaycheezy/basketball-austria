import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeHighlightsArchive,
  parseYouTubeAtomFeed,
  refreshYouTubeHighlightsSnapshot,
} from '../netlify/shared/youtubeHighlights.ts';
import {
  extractClubIdentityTokens,
  filterVideosForLeague,
  matchVideosForFixture,
  matchVideosForTeam,
  type YouTubeHighlightVideo,
} from '../src/youtubeHighlights.ts';

const SAMPLE_CHANNEL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <entry>
  <yt:videoId>bkbEGBCz4Mg</yt:videoId>
  <title>UNGER STEEL Gunners Oberwart - SKN St. Pölten Basketball</title>
  <published>2026-12-30T20:15:51+00:00</published>
  <media:group>
   <media:thumbnail url="https://i3.ytimg.com/vi/bkbEGBCz4Mg/hqdefault.jpg" width="480" height="360"/>
   <media:description>Die Gunners feierten dank 19 Dreier &amp; Larry Wise (36 Punkte) ihren Sieg.</media:description>
   <media:community>
    <media:statistics views="162"/>
   </media:community>
  </media:group>
 </entry>
 <entry>
  <yt:videoId>cVPfw11exgk</yt:videoId>
  <title>EXTENDED HIGHLIGHTS | Kapfenbergs Defense entscheidet | win2day BSL Highlights</title>
  <published>2026-06-11T12:04:54+00:00</published>
  <media:group>
   <media:thumbnail url="https://i4.ytimg.com/vi/cVPfw11exgk/hqdefault.jpg"/>
   <media:description>Hefte Helfen Bulls Kapfenberg gegen Raiffeisen Swans Gmunden.</media:description>
   <media:community>
    <media:statistics views="1420"/>
   </media:community>
  </media:group>
 </entry>
 <entry>
  <yt:videoId>dUchEss1234</yt:videoId>
  <title>WIN2DAY BDSL: DUCHESS KRÖNEN SICH ZU MEISTERINNEN</title>
  <published>2026-04-18T07:49:13+00:00</published>
  <media:group>
   <media:description>BK Raiffeisen Duchess holen den Damen-Superliga-Titel.</media:description>
  </media:group>
 </entry>
</feed>`;

test('parseYouTubeAtomFeed extracts metadata, decodes entities, and classifies highlight kinds', () => {
  const videos = parseYouTubeAtomFeed(SAMPLE_CHANNEL_XML, {
    tag: 'channel',
    label: 'Basketball Austria TV',
  });

  assert.equal(videos.length, 3);
  assert.equal(videos[0].videoId, 'bkbEGBCz4Mg');
  assert.equal(videos[0].kind, 'game');
  assert.equal(videos[0].views, 162);
  assert.match(videos[0].description, /19 Dreier & Larry Wise/);
  assert.equal(videos[0].watchUrl, 'https://www.youtube.com/watch?v=bkbEGBCz4Mg');

  assert.equal(videos[1].kind, 'extended');
  assert.ok(videos[1].tags.includes('bsl'));

  assert.equal(videos[2].kind, 'clip');
  assert.ok(videos[2].tags.includes('bdsl'));
});

test('mergeHighlightsArchive deduplicates videos, merges tags, and preserves older clips', () => {
  const older: YouTubeHighlightVideo = {
    videoId: 'OldClip0001',
    title: 'Raiffeisen Swans Gmunden - BC Vienna',
    description: 'Older round clip',
    publishedAt: '2026-10-15T19:00:00Z',
    thumbnailUrl: 'https://i.ytimg.com/vi/OldClip0001/hqdefault.jpg',
    watchUrl: 'https://www.youtube.com/watch?v=OldClip0001',
    views: 500,
    kind: 'game',
    tags: ['channel'],
  };

  const incoming1 = parseYouTubeAtomFeed(SAMPLE_CHANNEL_XML, {
    tag: 'channel',
    label: 'Basketball Austria TV',
  });
  const incoming2 = parseYouTubeAtomFeed(SAMPLE_CHANNEL_XML, {
    tag: 'bsl',
    label: 'BSL Highlights',
  });

  const merged = mergeHighlightsArchive([older], [...incoming1, ...incoming2]);
  assert.equal(merged.addedCount, 3);
  assert.equal(merged.videos.length, 4);
  assert.deepEqual(
    merged.videos.map((v) => v.videoId),
    ['bkbEGBCz4Mg', 'OldClip0001', 'cVPfw11exgk', 'dUchEss1234']
  );

  const gunners = merged.videos.find((v) => v.videoId === 'bkbEGBCz4Mg');
  assert.ok(gunners?.tags.includes('channel'));
  assert.ok(gunners?.tags.includes('bsl'));
});

test('matchVideosForFixture matches sponsor-prefixed Austrian clubs within date window only', () => {
  const videos = parseYouTubeAtomFeed(SAMPLE_CHANNEL_XML, {
    tag: 'channel',
    label: 'Basketball Austria TV',
  });

  // Same matchup on Dec 30 -> matches
  const decMatch = matchVideosForFixture(videos, {
    startTimeUTC: '2026-12-30T18:00:00Z',
    competitors: [
      { entityId: 'obe', name: 'UNGER STEEL Gunners Oberwart', isHome: true },
      { entityId: 'stp', name: 'SKN St. Pölten Basketball', isHome: false },
    ],
  });
  assert.equal(decMatch.length, 1);
  assert.equal(decMatch[0].videoId, 'bkbEGBCz4Mg');

  // Earlier meeting between the same two teams in October -> rejected by date window
  const octMatch = matchVideosForFixture(videos, {
    startTimeUTC: '2026-10-12T18:00:00Z',
    competitors: [
      { entityId: 'obe', name: 'UNGER STEEL Gunners Oberwart', isHome: true },
      { entityId: 'stp', name: 'SKN St. Pölten Basketball', isHome: false },
    ],
  });
  assert.equal(octMatch.length, 0);

  // Disambiguate BC Vienna vs Vienna Timberwolves and Dukes vs Duchess
  assert.ok(extractClubIdentityTokens('Vienna D.C. Timberwolves').includes('timberwolves'));
  assert.ok(!extractClubIdentityTokens('Vienna D.C. Timberwolves').includes('vienna'));
  assert.ok(extractClubIdentityTokens('BC Vienna').includes('vienna'));
  assert.ok(!extractClubIdentityTokens('BK Raiffeisen Duchess').includes('dukes'));
});

test('matchVideosForTeam and filterVideosForLeague filter accurately', () => {
  const videos = parseYouTubeAtomFeed(SAMPLE_CHANNEL_XML, {
    tag: 'channel',
    label: 'Basketball Austria TV',
  });

  const gunnersClips = matchVideosForTeam(videos, 'UNGER STEEL Gunners Oberwart');
  assert.equal(gunnersClips.length, 1);
  assert.equal(gunnersClips[0].videoId, 'bkbEGBCz4Mg');

  const bdsl = filterVideosForLeague(videos, 'bdsl', ['BK Raiffeisen Duchess']);
  assert.equal(bdsl.isLeagueSpecific, true);
  assert.equal(bdsl.videos.length, 1);
  assert.equal(bdsl.videos[0].videoId, 'dUchEss1234');

  const bsl = filterVideosForLeague(videos, 'bsl');
  assert.equal(bsl.isLeagueSpecific, true);
  assert.ok(bsl.videos.some((v) => v.videoId === 'bkbEGBCz4Mg'));
  assert.ok(!bsl.videos.some((v) => v.videoId === 'dUchEss1234'));
});

test('refreshYouTubeHighlightsSnapshot tolerates partial playlist failure and merges results', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
        ? input.toString()
        : input.url;
    if (url.includes('channel_id=')) {
      return new Response(SAMPLE_CHANNEL_XML, {
        status: 200,
        headers: { 'content-type': 'application/atom+xml' },
      });
    }
    return new Response('upstream error', { status: 500 });
  }) as typeof fetch;

  try {
    const res = await refreshYouTubeHighlightsSnapshot({ timeoutMs: 2000 });
    assert.ok(res);
    assert.equal(res.fetchedSources, 1);
    assert.equal(res.snapshot.videos.length, 3);
    assert.equal(res.addedCount, 3);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
