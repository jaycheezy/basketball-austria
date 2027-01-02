import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlayerGameCardData,
  computeAssistedPointsFromPbp,
  recommendGameCard,
  resolvePlayerGameCard,
  selectBoxScoreCardRecommendations,
  selectShotCastArcShots,
} from '../src/gameCardMetrics.ts';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  renderPlayerGameCard,
} from '../src/gameCardRenderer.ts';
import {
  ANIMATED_CARD_DURATION_MS,
  createAnimatedCardSession,
  renderAnimatedGameCardFrame,
  supportsCardAnimation,
} from '../src/gameCardAnimator.ts';
import {
  detectRasterImageMime,
  isAllowedImageUrl,
} from '../netlify/shared/imageProxy.ts';
import type {
  Competitor,
  FixtureDetailData,
  PlayByPlayEvent,
  PlayerBoxRow,
} from '../src/types.ts';

function makeCompetitor(overrides: Partial<Competitor> = {}): Competitor {
  return {
    entityId: 'team-home',
    name: 'Raiffeisen Flyers Wels',
    code: 'WELS',
    isHome: true,
    score: 90,
    colors: { primary: '#e13b2d' },
    ...overrides,
  };
}

function makePlayer(overrides: Partial<PlayerBoxRow> = {}): PlayerBoxRow {
  return {
    personId: 'p-star',
    personName: 'Zach Laput',
    bib: '3',
    position: 'G',
    entityId: 'team-home',
    starter: true,
    participated: true,
    statistics: {
      minutes: '33:12',
      points: 28,
      rebounds: 7,
      assists: 5,
      steals: 2,
      blocks: 0,
      plusMinus: 14,
      efficiency: 31,
      pointsTwoMade: 6,
      pointsTwoAttempted: 9,
      pointsThreeMade: 4,
      pointsThreeAttempted: 7,
      freeThrowsMade: 4,
      freeThrowsAttempted: 5,
    },
    ...overrides,
  };
}

function makePbp(events: PlayByPlayEvent[]): FixtureDetailData {
  const home = makeCompetitor();
  const away = makeCompetitor({
    entityId: 'team-away',
    name: 'Swans Gmunden',
    code: 'GMU',
    isHome: false,
    score: 79,
    colors: { primary: '#1d4ed8' },
  });
  return {
    fixture: {
      fixtureId: 'fx-card-1',
      status: 'CONFIRMED',
      startTimeLocal: '2026-12-20T17:30:00+01:00',
      competitors: [home, away],
    },
    periodData: [
      {
        periodId: 1,
        events,
      },
    ],
  };
}

test('computeAssistedPointsFromPbp pairs adjacent same-clock 2PT and 3PT teammate makes without double counting', () => {
  const pbp = makePbp([
    // Assist directly after a teammate 3PT make at 08:42
    {
      eventId: 'e1',
      periodId: 1,
      clock: '08:42',
      entityId: 'team-home',
      personId: 'p-wing',
      eventType: '3pt',
      success: true,
      x: 28,
      y: 12,
    },
    {
      eventId: 'e2',
      periodId: 1,
      clock: '08:42',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: 'assist',
      desc: 'Assist',
    },
    // Assist directly before a teammate 2PT make at 06:15
    {
      eventId: 'e3',
      periodId: 1,
      clock: '06:15',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: 'assist',
      desc: 'Assist',
    },
    {
      eventId: 'e4',
      periodId: 1,
      clock: '06:15',
      entityId: 'team-home',
      personId: 'p-big',
      eventType: '2pt',
      success: true,
      x: 8,
      y: 50,
    },
    // Duplicate assist at same clock should NOT double-count the already paired 2PT shot
    {
      eventId: 'e5',
      periodId: 1,
      clock: '06:15',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: 'assist',
      desc: 'Assist',
    },
    // Opponent make at 04:00 must never pair with home player's assist
    {
      eventId: 'e6',
      periodId: 1,
      clock: '04:00',
      entityId: 'team-away',
      personId: 'p-opp',
      eventType: '3pt',
      success: true,
    },
    {
      eventId: 'e7',
      periodId: 1,
      clock: '04:00',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: 'assist',
      desc: 'Assist',
    },
    // Own shot must never pair as an assist to self
    {
      eventId: 'e8',
      periodId: 1,
      clock: '02:10',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: '2pt',
      success: true,
    },
    {
      eventId: 'e9',
      periodId: 1,
      clock: '02:10',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: 'assist',
      desc: 'Assist',
    },
  ]);

  const res = computeAssistedPointsFromPbp(pbp, 'p-star', 'team-home');
  assert.equal(res.pairedAssists, 2);
  assert.equal(res.assistedThreeCount, 1);
  assert.equal(res.assistedTwoCount, 1);
  assert.equal(res.assistedPoints, 5);
});

test('buildPlayerGameCardData computes Win badge, partial assist flag, contribution shares, and gates vsExp on >=3 shots', () => {
  const home = makeCompetitor({ score: 90 });
  const player = makePlayer();
  const pbp = makePbp([
    // 3 tracked shots for p-star (2 makes, 1 miss)
    {
      eventId: 's1',
      periodId: 1,
      clock: '09:10',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: '3pt',
      success: true,
      x: 27,
      y: 22,
    },
    {
      eventId: 's2',
      periodId: 1,
      clock: '08:05',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: '2pt',
      success: true,
      x: 8,
      y: 50,
    },
    {
      eventId: 's3',
      periodId: 1,
      clock: '07:20',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: '3pt',
      success: false,
      x: 27,
      y: 78,
    },
    // Only 2 of his 5 box-score assists paired in PBP (3 + 2 = 5 assisted pts)
    {
      eventId: 'a1-shot',
      periodId: 1,
      clock: '05:00',
      entityId: 'team-home',
      personId: 'p-mate',
      eventType: '3pt',
      success: true,
      x: 26,
      y: 15,
    },
    {
      eventId: 'a1',
      periodId: 1,
      clock: '05:00',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: 'assist',
    },
    {
      eventId: 'a2-shot',
      periodId: 1,
      clock: '04:00',
      entityId: 'team-home',
      personId: 'p-mate',
      eventType: '2pt',
      success: true,
      x: 9,
      y: 50,
    },
    {
      eventId: 'a2',
      periodId: 1,
      clock: '04:00',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: 'assist',
    },
  ]);

  const card = buildPlayerGameCardData({
    player,
    team: home,
    fixtureDetail: pbp,
    pbpDetail: pbp,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
  });

  assert.equal(card.isWin, true);
  assert.equal(card.statusBadge, 'FINAL');
  assert.equal(card.points, 28);
  assert.equal(card.assistedPoints, 5);
  assert.equal(card.pairedAssists, 2);
  assert.equal(card.isPartialAssistPair, true);
  assert.equal(card.totalCreatedPoints, 33);
  assert.equal(card.restOfTeamPoints, 57);
  assert.equal(
    Math.round(card.scoredSharePct + card.assistedSharePct + card.restSharePct),
    100
  );
  assert.equal(card.trackedThreeMade, 1);
  assert.equal(card.trackedTwoMade, 1);
  assert.notEqual(card.pointsOverExpected, null);

  // With fewer than 3 tracked shots and no assists paired, vsExp is null and assistedPoints is 0
  const smallPbp = makePbp([
    {
      eventId: 'only-1',
      periodId: 1,
      clock: '09:00',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: '2pt',
      success: true,
      x: 8,
      y: 50,
    },
  ]);
  const smallCard = buildPlayerGameCardData({
    player: makePlayer({ statistics: { points: 10, assists: 0, pointsTwoMade: 5, pointsTwoAttempted: 8 } }),
    team: home,
    fixtureDetail: smallPbp,
    pbpDetail: smallPbp,
  });
  assert.equal(smallCard.pointsOverExpected, null);
  assert.equal(smallCard.assistedPoints, 0);
  assert.equal(smallCard.isPartialAssistPair, false);
  assert.equal(smallCard.restOfTeamPoints, 80);
});

test('imageProxy URL allowlist and raster magic-byte verification reject unsafe targets', () => {
  assert.ok(
    isAllowedImageUrl('https://images.connect.sportradar.com/abc/portrait.jpg')
  );
  assert.ok(
    isAllowedImageUrl('https://cdn.basketballaustria.at/players/laput.png')
  );
  assert.equal(isAllowedImageUrl('http://images.connect.sportradar.com/a.jpg'), null);
  assert.equal(isAllowedImageUrl('https://localhost/a.jpg'), null);
  assert.equal(isAllowedImageUrl('https://127.0.0.1/a.jpg'), null);
  assert.equal(isAllowedImageUrl('https://169.254.169.254/latest/meta-data'), null);
  assert.equal(isAllowedImageUrl('https://evil.example.com/a.jpg'), null);
  assert.equal(
    isAllowedImageUrl('https://user:pass@images.connect.sportradar.com/a.jpg'),
    null
  );

  // PNG / JPEG / WebP accepted; HTML/SVG rejected
  assert.equal(
    detectRasterImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])),
    'image/png'
  );
  assert.equal(
    detectRasterImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])),
    'image/jpeg'
  );
  assert.equal(
    detectRasterImageMime(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')),
    null
  );
  assert.equal(
    detectRasterImageMime(new TextEncoder().encode('<!doctype html>')),
    null
  );
});

test('renderPlayerGameCard keeps all 3D court vertices, corner-3 arcs, and text cleanly inside 1080x1350 bounds', () => {
  const texts: Array<{ text: string; x: number; y: number }> = [];
  const pathPoints: Array<{ x: number; y: number }> = [];

  const noopGrad = { addColorStop: () => {} };
  const mockCtx = {
    font: '600 20px Inter',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => {},
    restore: () => {},
    clip: () => {},
    beginPath: () => {},
    closePath: () => {},
    fill: () => {},
    stroke: () => {},
    setLineDash: () => {},
    fillRect: () => {},
    drawImage: () => {},
    arc: () => {},
    arcTo: () => {},
    moveTo: (x: number, y: number) => {
      pathPoints.push({ x, y });
    },
    lineTo: (x: number, y: number) => {
      pathPoints.push({ x, y });
    },
    createLinearGradient: () => noopGrad,
    createRadialGradient: () => noopGrad,
    measureText: (t: string) => ({ width: t.length * 11 }),
    fillText: (text: string, x: number, y: number) => {
      texts.push({ text, x, y });
    },
  };

  const mockCanvas = {
    width: 0,
    height: 0,
    getContext: () => mockCtx,
  } as unknown as HTMLCanvasElement;

  const home = makeCompetitor({ score: 90 });
  const pbp = makePbp([
    // Extreme left corner 3, right corner 3, top-of-key 3, paint 2, and a miss
    {
      eventId: 'c-left',
      periodId: 1,
      clock: '09:30',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: '3pt',
      success: true,
      x: 5,
      y: 3,
    },
    {
      eventId: 'c-right',
      periodId: 1,
      clock: '08:30',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: '3pt',
      success: true,
      x: 5,
      y: 97,
    },
    {
      eventId: 'c-top',
      periodId: 1,
      clock: '07:30',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: '3pt',
      success: true,
      x: 31,
      y: 50,
    },
    {
      eventId: 'c-rim',
      periodId: 1,
      clock: '06:30',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: '2pt',
      success: true,
      x: 7,
      y: 50,
    },
    {
      eventId: 'c-miss',
      periodId: 1,
      clock: '05:30',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: '3pt',
      success: false,
      x: 27,
      y: 22,
    },
    {
      eventId: 'mate-3',
      periodId: 1,
      clock: '04:10',
      entityId: 'team-home',
      personId: 'p-mate',
      eventType: '3pt',
      success: true,
      x: 26,
      y: 14,
    },
    {
      eventId: 'ast-1',
      periodId: 1,
      clock: '04:10',
      entityId: 'team-home',
      personId: 'p-star',
      eventType: 'assist',
    },
  ]);

  const card = buildPlayerGameCardData({
    player: makePlayer(),
    team: home,
    fixtureDetail: pbp,
    pbpDetail: pbp,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
  });

  renderPlayerGameCard(mockCanvas, card, { variant: 'arcs' });

  assert.equal(mockCanvas.width, CARD_WIDTH);
  assert.equal(mockCanvas.height, CARD_HEIGHT);
  assert.ok(texts.some((t) => t.text.includes('ZACH LAPUT')));
  assert.ok(texts.some((t) => t.text.includes('SHARE OF')));
  assert.ok(texts.some((t) => t.text.includes('Assisted')));

  // Every rendered text anchor stays inside the 1080x1350 frame
  for (const t of texts) {
    assert.ok(
      t.x >= 0 && t.x <= CARD_WIDTH && t.y >= 0 && t.y <= CARD_HEIGHT,
      `Text "${t.text}" out of bounds at (${t.x}, ${t.y})`
    );
  }

  // Every non-grid court/arc vertex stays inside 0..1080 horizontally and cleanly below the player stat row (y > 325)
  const courtAndArcPts = pathPoints.filter(
    (p) => !(p.x === 0 || p.x === CARD_WIDTH || p.y === 0 || p.y === CARD_HEIGHT)
  );
  assert.ok(courtAndArcPts.length > 100);
  for (const p of courtAndArcPts) {
    assert.ok(
      p.x >= 40 && p.x <= CARD_WIDTH - 40,
      `Court/arc X=${p.x} too close to canvas edge`
    );
    assert.ok(
      p.y >= 330 || p.y < 120, // Allow top pills (<120) while ensuring court/arcs stay >= 330 (below statY=304)
      `Court/arc vertex Y=${p.y} collided with player header band`
    );
  }

  // Also ensure zero-shots card renders cleanly without throwing
  const emptyCard = buildPlayerGameCardData({
    player: makePlayer({ statistics: { points: 0, assists: 0 } }),
    team: home,
    fixtureDetail: pbp,
    pbpDetail: null,
  });
  renderPlayerGameCard(mockCanvas, emptyCard, { variant: 'arcs' });
});

test('selectShotCastArcShots smartly displays 2PT arcs when applicable without a manual toggle', () => {
  const mkShot = (
    id: string,
    svgX: number,
    svgY: number,
    isThree: boolean,
    made = true
  ) => ({
    eventId: id,
    entityId: 'team-home',
    personId: 'p-1',
    name: 'Test Player',
    bib: '7',
    made,
    isThree,
    svgX,
    svgY,
    periodId: 1,
    clock: '05:00',
  });

  // 1) 3+ made 3PT -> golden 3PT arcs only; 2PT makes stay as glowing floor rings
  const threeBarrage = selectShotCastArcShots([
    mkShot('t1', 10, 14, true),
    mkShot('t2', 32, 74, true),
    mkShot('t3', 120, 72, true),
    mkShot('p1', 75, 18, false),
    mkShot('p2', 78, 20, false),
    mkShot('m1', 75, 86, true, false),
  ]);
  assert.equal(threeBarrage.strategy, 'threes');
  assert.equal(threeBarrage.arcShots.length, 3);
  assert.equal(threeBarrage.ringShots.length, 2);

  // 2) 2 made 3PT + 3 made 2PT (5 total makes) -> smartly arcs ALL 5 made shots
  const mixedFive = selectShotCastArcShots([
    mkShot('t1', 28, 72, true),
    mkShot('t2', 122, 70, true),
    mkShot('p1', 75, 19, false),
    mkShot('p2', 78, 22, false),
    mkShot('p3', 98, 45, false),
  ]);
  assert.equal(mixedFive.strategy, 'all');
  assert.equal(mixedFive.arcThreeCount, 2);
  assert.equal(mixedFive.arcTwoCount, 3);
  assert.equal(mixedFive.ringShots.length, 0);

  // 3) 2 made 3PT + 2 mid-range 2PT + 4 rim finishes (8 total makes) -> arcs 3PT & mid-range, rings rim finishes
  const twoLevelEight = selectShotCastArcShots([
    mkShot('t1', 28, 72, true),
    mkShot('t2', 122, 70, true),
    mkShot('mid1', 104, 48, false),
    mkShot('mid2', 44, 52, false),
    mkShot('rim1', 75, 17, false),
    mkShot('rim2', 73, 19, false),
    mkShot('rim3', 77, 18, false),
    mkShot('rim4', 75, 22, false),
  ]);
  assert.equal(twoLevelEight.strategy, 'jumpers');
  assert.equal(twoLevelEight.arcThreeCount, 2);
  assert.equal(twoLevelEight.arcTwoCount, 2);
  assert.equal(twoLevelEight.ringTwoCount, 4);

  // 4) 0 made 3PT + 4 mid-range 2PT + 3 rim finishes (7 total makes) -> arcs mid-range jumpers, rings rim
  const midRangeZeroThree = selectShotCastArcShots([
    mkShot('mid1', 104, 48, false),
    mkShot('mid2', 44, 52, false),
    mkShot('mid3', 75, 56, false),
    mkShot('mid4', 96, 38, false),
    mkShot('rim1', 75, 17, false),
    mkShot('rim2', 73, 19, false),
    mkShot('rim3', 77, 18, false),
  ]);
  assert.equal(midRangeZeroThree.strategy, 'jumpers');
  assert.equal(midRangeZeroThree.arcTwoCount, 4);
  assert.equal(midRangeZeroThree.ringTwoCount, 3);

  // 5) 0 made 3PT + 5 pure rim finishes -> arcs all 5 so the Shot Cast court always has arcs
  const pureSlasher = selectShotCastArcShots([
    mkShot('rim1', 75, 17, false),
    mkShot('rim2', 73, 19, false),
    mkShot('rim3', 77, 18, false),
    mkShot('rim4', 72, 22, false),
    mkShot('rim5', 79, 21, false),
  ]);
  assert.equal(pureSlasher.strategy, 'all');
  assert.equal(pureSlasher.arcTwoCount, 5);
  assert.equal(pureSlasher.ringShots.length, 0);
});

test('Game Takeover builds perspective-oriented game flow, collapses same-clock FTs, identifies hot quarter, and selects clutch spotlight shot', () => {
  const home = makeCompetitor({ entityId: 'team-home', code: 'WELS', score: 85, isHome: true });
  const away = makeCompetitor({
    entityId: 'team-away',
    name: 'Swans Gmunden',
    code: 'GMU',
    score: 92,
    isHome: false,
    colors: { primary: '#ef4444' },
  });

  // Test from AWAY player's perspective to verify margin flips upward when player's team leads!
  const awayPlayer = makePlayer({
    personId: 'p-away-star',
    personName: 'Zach Laput',
    entityId: 'team-away',
    statistics: {
      minutes: 'PT32M15S',
      points: 16,
      rebounds: 7,
      assists: 5,
      plusMinus: 14,
      pointsTwoMade: 4,
      pointsTwoAttempted: 6,
      pointsThreeMade: 2,
      pointsThreeAttempted: 4,
      freeThrowsMade: 2,
      freeThrowsAttempted: 2,
    },
  });

  const fixture: FixtureDetailData = {
    fixture: {
      fixtureId: 'fx-takeover-1',
      status: 'CONFIRMED',
      startTimeLocal: '2027-01-01T17:30:00+01:00',
      competitors: [home, away],
    },
    periodData: [
      {
        periodId: 1,
        started: true,
        durationMinutes: 10,
        elapsedMinutesBeforePeriod: 0,
        events: [
          {
            eventId: 'q1-opp',
            periodId: 1,
            clock: 'PT8M00S',
            entityId: 'team-home',
            personId: 'p-h1',
            eventType: '2pt',
            success: true,
            scores: { 'team-home': 4, 'team-away': 0 },
          },
          {
            eventId: 'q1-ft1',
            periodId: 1,
            clock: 'PT5M30S',
            entityId: 'team-away',
            personId: 'p-away-star',
            eventType: 'freeThrow',
            success: true,
            scores: { 'team-home': 4, 'team-away': 1 },
          },
          {
            eventId: 'q1-ft2',
            periodId: 1,
            clock: 'PT5M30S',
            entityId: 'team-away',
            personId: 'p-away-star',
            eventType: 'freeThrow',
            success: true,
            scores: { 'team-home': 4, 'team-away': 2 },
          },
        ],
      },
      {
        periodId: 2,
        started: true,
        durationMinutes: 10,
        elapsedMinutesBeforePeriod: 10,
        events: [
          {
            eventId: 'q2-2pt',
            periodId: 2,
            clock: 'PT4M10S',
            entityId: 'team-away',
            personId: 'p-away-star',
            eventType: '2pt',
            eventSubType: 'drivingLayup',
            success: true,
            x: 8,
            y: 50,
            scores: { 'team-home': 20, 'team-away': 24 },
          },
        ],
      },
      {
        periodId: 3,
        started: true,
        durationMinutes: 10,
        elapsedMinutesBeforePeriod: 20,
        events: [
          {
            eventId: 'q3-1',
            periodId: 3,
            clock: 'PT7M00S',
            entityId: 'team-away',
            personId: 'p-away-star',
            eventType: '3pt',
            eventSubType: 'jumpShot',
            success: true,
            x: 28,
            y: 22,
            scores: { 'team-home': 50, 'team-away': 58 },
          },
          {
            eventId: 'q3-2',
            periodId: 3,
            clock: 'PT4M00S',
            entityId: 'team-away',
            personId: 'p-away-star',
            eventType: '2pt',
            success: true,
            x: 10,
            y: 48,
            scores: { 'team-home': 56, 'team-away': 64 },
          },
          {
            eventId: 'q3-3',
            periodId: 3,
            clock: 'PT1M20S',
            entityId: 'team-away',
            personId: 'p-away-star',
            eventType: '2pt',
            success: true,
            x: 11,
            y: 54,
            scores: { 'team-home': 62, 'team-away': 68 },
          },
          {
            eventId: 'q3-4',
            periodId: 3,
            clock: 'PT0M30S',
            entityId: 'team-away',
            personId: 'p-away-star',
            eventType: '2pt',
            success: true,
            x: 9,
            y: 45,
            scores: { 'team-home': 64, 'team-away': 72 },
          },
        ],
      },
      {
        periodId: 4,
        started: true,
        durationMinutes: 10,
        elapsedMinutesBeforePeriod: 30,
        events: [
          {
            eventId: 'q4-close',
            periodId: 4,
            clock: 'PT1M30S',
            entityId: 'team-home',
            personId: 'p-h1',
            eventType: '2pt',
            success: true,
            scores: { 'team-home': 83, 'team-away': 82 },
          },
          {
            eventId: 'q4-dagger',
            periodId: 4,
            clock: 'PT1M12S',
            entityId: 'team-away',
            personId: 'p-away-star',
            eventType: '3pt',
            eventSubType: 'stepBackJumpShot',
            success: true,
            x: 27,
            y: 78,
            scores: { 'team-home': 83, 'team-away': 85 },
          },
        ],
      },
    ],
  };

  const card = buildPlayerGameCardData({
    player: awayPlayer,
    team: away,
    fixtureDetail: fixture,
    pbpDetail: fixture,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
  });

  // Away team won 92-85 -> positive maxTeamLead (+8 in Q3), negative maxOppLead (4 in Q1)
  assert.equal(card.isWin, true);
  assert.equal(card.minutesCompact, '32 MIN');
  assert.equal(card.gameFlow.maxTeamLead, 8);
  assert.equal(card.gameFlow.maxOppLead, 4);

  // Two Q1 FTs at exact same clock collapsed into 1 pin (total pins = 7 instead of 8)
  assert.equal(card.gameFlow.scoringPins.length, 7);
  assert.equal(card.gameFlow.scoringPins[0].kind, 'ft');
  assert.equal(card.gameFlow.scoringPins[0].points, 2);
  assert.equal(card.gameFlow.scoringPins[card.gameFlow.scoringPins.length - 1].isClutch, true);

  // Quarter splits sum to 16 (2, 2, 9, 3) and Q3 (9 pts >= 8) is marked hot
  assert.deepEqual(
    card.quarterPoints.map((q) => [q.label, q.points, q.isHot]),
    [
      ['Q1', 2, false],
      ['Q2', 2, false],
      ['Q3', 9, true],
      ['Q4', 3, false],
    ]
  );

  // Go-ahead Q4 1:12 Step-Back 3PT must be selected as spotlight shot
  assert.ok(card.spotlightShot);
  assert.equal(card.spotlightShot.eventId, 'q4-dagger');
  assert.equal(card.spotlightShot.isClutch, true);
  assert.equal(card.spotlightShot.calloutText, 'Q4 1:12 · Step-Back 3PT · 83–85');

  // Render Option A onto mock Canvas2D and verify all text/geometry stays strictly inside 1080x1350
  const texts: Array<{ text: string; x: number; y: number }> = [];
  const noopGrad = { addColorStop: () => {} };
  const mockCtx = {
    font: '600 20px Inter',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => {},
    restore: () => {},
    clip: () => {},
    beginPath: () => {},
    closePath: () => {},
    fill: () => {},
    stroke: () => {},
    setLineDash: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    rect: () => {},
    drawImage: () => {},
    arc: () => {},
    arcTo: () => {},
    bezierCurveTo: () => {},
    moveTo: () => {},
    lineTo: () => {},
    createLinearGradient: () => noopGrad,
    createRadialGradient: () => noopGrad,
    measureText: (t: string) => ({ width: t.length * 10 }),
    fillText: (text: string, x: number, y: number) => {
      texts.push({ text, x, y });
    },
  };
  const mockCanvas = {
    width: 0,
    height: 0,
    getContext: () => mockCtx,
  } as unknown as HTMLCanvasElement;

  renderPlayerGameCard(mockCanvas, card, { variant: 'takeover' });
  assert.equal(mockCanvas.width, CARD_WIDTH);
  assert.equal(mockCanvas.height, CARD_HEIGHT);
  assert.ok(texts.some((t) => t.text.includes('ZACH LAPUT')));
  assert.ok(texts.some((t) => t.text.includes('Q4 1:12 · Step-Back 3PT · 83–85')));
  assert.ok(texts.some((t) => t.text.includes('Q3:')));
  assert.ok(texts.some((t) => t.text.includes('basketball-austria')));

  for (const t of texts) {
    assert.ok(
      t.x >= 0 && t.x <= CARD_WIDTH && t.y >= 0 && t.y <= CARD_HEIGHT,
      `Takeover text "${t.text}" out of bounds at (${t.x}, ${t.y})`
    );
  }

  // Empty PBP fallback renders cleanly without throwing
  const noPbpCard = buildPlayerGameCardData({
    player: awayPlayer,
    team: away,
    fixtureDetail: fixture,
    pbpDetail: null,
  });
  assert.equal(noPbpCard.quarterPoints.length, 0);
  assert.equal(noPbpCard.spotlightShot, null);
  renderPlayerGameCard(mockCanvas, noPbpCard, { variant: 'takeover' });
});

test('recommendGameCard filters quiet bench lines, favors winning team for Takeover, and routes shooters/losers to Shot Cast', () => {
  const winTeam = makeCompetitor({ entityId: 'team-home', score: 88, isHome: true });
  const loseTeam = makeCompetitor({ entityId: 'team-away', score: 78, isHome: false });
  const closeLoseTeam = makeCompetitor({ entityId: 'team-away', score: 84, isHome: false });

  // Quiet bench cameo & DNP return null (no Box Score clutter)
  const quietBench = makePlayer({
    personId: 'p-bench',
    statistics: { points: 4, assists: 1, rebounds: 1, pointsTwoMade: 2, pointsTwoAttempted: 4, efficiency: 3 },
  });
  assert.equal(
    recommendGameCard({ player: quietBench, team: winTeam, opp: loseTeam, teamTopPoints: 24 }),
    null
  );
  const dnp = makePlayer({ personId: 'p-dnp', participated: false });
  assert.equal(
    recommendGameCard({ player: dnp, team: winTeam, opp: loseTeam, teamTopPoints: 24 }),
    null
  );

  // Low-FG free-throw merchant (18 PTS on 2-7 FG, 13-14 FT) -> rejected from Shot Cast & Takeover
  const ftMerchant = makePlayer({
    personId: 'p-ft',
    statistics: {
      points: 18,
      assists: 1,
      rebounds: 2,
      pointsTwoMade: 1,
      pointsTwoAttempted: 4,
      pointsThreeMade: 1,
      pointsThreeAttempted: 3,
      freeThrowsMade: 13,
      freeThrowsAttempted: 14,
      efficiency: 16,
    },
  });
  assert.equal(
    recommendGameCard({ player: ftMerchant, team: winTeam, opp: loseTeam, teamTopPoints: 24 }),
    null
  );

  // Low-efficiency 12-pt losing team leader (4-13 FG) -> no unearned badge
  const coldLeader = makePlayer({
    personId: 'p-cold-leader',
    entityId: 'team-away',
    statistics: {
      points: 12,
      assists: 2,
      rebounds: 3,
      pointsTwoMade: 3,
      pointsTwoAttempted: 8,
      pointsThreeMade: 1,
      pointsThreeAttempted: 5,
      freeThrowsMade: 3,
      freeThrowsAttempted: 4,
      efficiency: 5,
    },
  });
  assert.equal(
    recommendGameCard({ player: coldLeader, team: loseTeam, opp: winTeam, teamTopPoints: 12 }),
    null
  );

  // Sloppy 6 AST / 4 TO line -> does not earn Floor General
  const sloppyPg = makePlayer({
    personId: 'p-sloppy-pg',
    statistics: {
      points: 9,
      assists: 6,
      turnovers: 4,
      rebounds: 2,
      pointsTwoMade: 3,
      pointsTwoAttempted: 6,
      pointsThreeMade: 1,
      pointsThreeAttempted: 4,
      efficiency: 8,
    },
  });
  assert.equal(
    recommendGameCard({ player: sloppyPg, team: winTeam, opp: loseTeam, teamTopPoints: 24 }),
    null
  );

  // Hot 3PT shooter (15 PTS, 3-4 3PT) -> Shot Cast ('threes', earned: true)
  const hotThree = makePlayer({
    personId: 'p-bjeletic',
    statistics: {
      points: 15,
      rebounds: 7,
      assists: 2,
      pointsTwoMade: 2,
      pointsTwoAttempted: 3,
      pointsThreeMade: 3,
      pointsThreeAttempted: 4,
      freeThrowsMade: 2,
      freeThrowsAttempted: 3,
      plusMinus: 5,
      efficiency: 20,
    },
  });
  const hotThreeRec = recommendGameCard({
    player: hotThree,
    team: winTeam,
    opp: loseTeam,
    teamTopPoints: 24,
  });
  assert.ok(hotThreeRec);
  assert.equal(hotThreeRec.variant, 'arcs');
  assert.equal(hotThreeRec.earned, true);
  assert.match(hotThreeRec.reason, /3-4 3PT/);

  // Winning team leader whose scoring is overwhelmingly a 3PT barrage (23 PTS, 6-9 3PT) -> Shot Cast
  const rainmakerLeader = makePlayer({
    personId: 'p-rainmaker',
    statistics: {
      points: 23,
      rebounds: 3,
      assists: 2,
      pointsTwoMade: 2,
      pointsTwoAttempted: 3,
      pointsThreeMade: 6,
      pointsThreeAttempted: 9,
      freeThrowsMade: 1,
      freeThrowsAttempted: 1,
      plusMinus: 14,
      efficiency: 24,
    },
  });
  const rainmakerRec = recommendGameCard({
    player: rainmakerLeader,
    team: winTeam,
    opp: loseTeam,
    teamTopPoints: 23,
  });
  assert.ok(rainmakerRec);
  assert.equal(rainmakerRec.variant, 'arcs');
  assert.equal(rainmakerRec.earned, true);

  // Perimeter sharpshooter on winning team (5-8 3PT) -> Shot Cast ('threes')
  const shooter = makePlayer({
    personId: 'p-shooter',
    statistics: {
      points: 17,
      assists: 2,
      rebounds: 3,
      pointsTwoMade: 1,
      pointsTwoAttempted: 2,
      pointsThreeMade: 5,
      pointsThreeAttempted: 8,
      plusMinus: 6,
      efficiency: 18,
    },
  });
  const shooterRec = recommendGameCard({
    player: shooter,
    team: winTeam,
    opp: loseTeam,
    teamTopPoints: 24,
  });
  assert.ok(shooterRec);
  assert.equal(shooterRec.variant, 'arcs');
  assert.equal(shooterRec.badgeLabel, 'Shot Cast');
  assert.match(shooterRec.reason, /5-8 3PT/);

  // Routine 15-pt secondary scorer on winning team (below 18 pts, <4 3PM, <7 AST, <22 EFF) -> filtered out for cleaner box score
  const wingRole = makePlayer({
    personId: 'p-wing',
    statistics: {
      points: 15,
      assists: 2,
      rebounds: 4,
      pointsTwoMade: 4,
      pointsTwoAttempted: 7,
      pointsThreeMade: 2,
      pointsThreeAttempted: 5,
      freeThrowsMade: 1,
      freeThrowsAttempted: 2,
      plusMinus: 7,
      efficiency: 14,
    },
  });
  assert.equal(
    recommendGameCard({
      player: wingRole,
      team: winTeam,
      opp: loseTeam,
      teamTopPoints: 24,
    }),
    null
  );

  // Secondary 18-pt wing scorer on winning team (below 20 pts, not team leader) -> Shot Cast
  const strongWing = makePlayer({
    personId: 'p-strong-wing',
    statistics: {
      points: 18,
      assists: 3,
      rebounds: 4,
      pointsTwoMade: 5,
      pointsTwoAttempted: 8,
      pointsThreeMade: 2,
      pointsThreeAttempted: 5,
      freeThrowsMade: 2,
      freeThrowsAttempted: 2,
      plusMinus: 9,
      efficiency: 19,
    },
  });
  const strongWingRec = recommendGameCard({
    player: strongWing,
    team: winTeam,
    opp: loseTeam,
    teamTopPoints: 24,
  });
  assert.ok(strongWingRec);
  assert.equal(strongWingRec.variant, 'arcs');
  assert.equal(strongWingRec.badgeLabel, 'Shot Cast');

  // Blowout team cap: 5 eligible players on a 112-pt winner -> capped to top 3, and max 1 Takeover unless 2nd has 25+ pts
  const blowoutWinner = makeCompetitor({ entityId: 'team-home', score: 112, isHome: true });
  const blowoutLoser = makeCompetitor({ entityId: 'team-away', score: 72, isHome: false });
  const blowoutRows: PlayerBoxRow[] = [
    makePlayer({
      personId: 'b1',
      statistics: { points: 24, rebounds: 8, assists: 3, pointsTwoMade: 9, pointsTwoAttempted: 13, pointsThreeMade: 1, pointsThreeAttempted: 3, plusMinus: 26, efficiency: 27 },
    }),
    makePlayer({
      personId: 'b2',
      statistics: { points: 22, rebounds: 6, assists: 2, pointsTwoMade: 8, pointsTwoAttempted: 12, pointsThreeMade: 1, pointsThreeAttempted: 2, plusMinus: 22, efficiency: 24 },
    }),
    makePlayer({
      personId: 'b3',
      statistics: { points: 19, rebounds: 3, assists: 5, pointsTwoMade: 2, pointsTwoAttempted: 4, pointsThreeMade: 5, pointsThreeAttempted: 8, plusMinus: 19, efficiency: 22 },
    }),
    makePlayer({
      personId: 'b4',
      statistics: { points: 18, rebounds: 4, assists: 3, pointsTwoMade: 5, pointsTwoAttempted: 8, pointsThreeMade: 2, pointsThreeAttempted: 5, plusMinus: 18, efficiency: 19 },
    }),
    makePlayer({
      personId: 'b5',
      statistics: { points: 12, rebounds: 2, assists: 8, turnovers: 1, pointsTwoMade: 4, pointsTwoAttempted: 6, pointsThreeMade: 1, pointsThreeAttempted: 2, plusMinus: 15, efficiency: 18 },
    }),
  ];
  const curated = selectBoxScoreCardRecommendations({
    rows: blowoutRows,
    team: blowoutWinner,
    opp: blowoutLoser,
  });
  assert.equal(curated.size, 3);
  const takeoverCount = Array.from(curated.values()).filter((r) => r.variant === 'takeover').length;
  assert.equal(takeoverCount, 1);
  assert.equal(curated.get('b1')?.variant, 'takeover');
  assert.equal(curated.get('b2')?.variant, 'arcs');
  assert.equal(curated.get('b3')?.variant, 'arcs');

  // resolvePlayerGameCard keeps PlayerSheet 100% consistent with Box Score and prevents duplicate Takeover
  const resolvedB2 = resolvePlayerGameCard({
    player: blowoutRows[1],
    team: blowoutWinner,
    opp: blowoutLoser,
    teamRows: blowoutRows,
  });
  assert.equal(resolvedB2?.variant, 'arcs');
  assert.equal(resolvedB2?.earned, true);

  // Non-earned backup PG and backup C get tailored best-fit cards (never Takeover) in PlayerSheet
  const backupPg = makePlayer({
    personId: 'p-backup-pg',
    statistics: { points: 4, assists: 5, turnovers: 1, rebounds: 2, pointsTwoMade: 2, pointsTwoAttempted: 4 },
  });
  const backupPgCard = resolvePlayerGameCard({
    player: backupPg,
    team: blowoutWinner,
    opp: blowoutLoser,
    teamRows: [...blowoutRows, backupPg],
  });
  assert.equal(backupPgCard?.variant, 'floorGeneral');
  assert.equal(backupPgCard?.earned, false);

  const backupC = makePlayer({
    personId: 'p-backup-c',
    statistics: { points: 6, rebounds: 8, blocks: 2, assists: 0, pointsTwoMade: 3, pointsTwoAttempted: 5 },
  });
  const backupCCard = resolvePlayerGameCard({
    player: backupC,
    team: blowoutWinner,
    opp: blowoutLoser,
    teamRows: [...blowoutRows, backupC],
  });
  assert.equal(backupCCard?.variant, 'paintGlass');
  assert.equal(backupCCard?.earned, false);

  // Big loss (>= 12 pts) caps losing team's Box Score badges to 2
  const bigLossRows: PlayerBoxRow[] = [
    makePlayer({
      personId: 'l1',
      entityId: 'team-away',
      statistics: { points: 22, rebounds: 4, assists: 2, pointsTwoMade: 7, pointsTwoAttempted: 12, pointsThreeMade: 2, pointsThreeAttempted: 5, efficiency: 20 },
    }),
    makePlayer({
      personId: 'l2',
      entityId: 'team-away',
      statistics: { points: 18, rebounds: 3, assists: 2, pointsTwoMade: 3, pointsTwoAttempted: 5, pointsThreeMade: 4, pointsThreeAttempted: 7, efficiency: 18 },
    }),
    makePlayer({
      personId: 'l3',
      entityId: 'team-away',
      statistics: { points: 10, rebounds: 13, blocks: 4, assists: 1, pointsTwoMade: 5, pointsTwoAttempted: 8, efficiency: 22 },
    }),
  ];
  const bigLossCurated = selectBoxScoreCardRecommendations({
    rows: bigLossRows,
    team: blowoutLoser,
    opp: blowoutWinner,
  });
  assert.equal(bigLossCurated.size, 2);

  // Specialist preservation: Floor General specialist displaces redundant generic 18-pt Shot Cast wing
  const specialistRows: PlayerBoxRow[] = [
    makePlayer({
      personId: 's1',
      statistics: { points: 24, rebounds: 7, assists: 3, pointsTwoMade: 9, pointsTwoAttempted: 14, pointsThreeMade: 1, pointsThreeAttempted: 3, plusMinus: 18, efficiency: 26 },
    }),
    makePlayer({
      personId: 's2',
      statistics: { points: 19, rebounds: 4, assists: 2, pointsTwoMade: 5, pointsTwoAttempted: 8, pointsThreeMade: 3, pointsThreeAttempted: 6, plusMinus: 14, efficiency: 20 },
    }),
    makePlayer({
      personId: 's3',
      statistics: { points: 18, rebounds: 5, assists: 2, pointsTwoMade: 6, pointsTwoAttempted: 10, pointsThreeMade: 2, pointsThreeAttempted: 4, plusMinus: 12, efficiency: 19 },
    }),
    makePlayer({
      personId: 's4',
      statistics: { points: 6, rebounds: 2, assists: 9, turnovers: 1, pointsTwoMade: 2, pointsTwoAttempted: 4, pointsThreeMade: 0, pointsThreeAttempted: 1, plusMinus: 10, efficiency: 14 },
    }),
  ];
  const specCurated = selectBoxScoreCardRecommendations({
    rows: specialistRows,
    team: winTeam,
    opp: loseTeam,
  });
  assert.equal(specCurated.size, 3);
  assert.equal(specCurated.get('s1')?.variant, 'takeover');
  assert.equal(specCurated.get('s2')?.variant, 'arcs');
  assert.equal(specCurated.get('s4')?.variant, 'floorGeneral');

  // Floor general (12 PTS, 8 AST, 1 TO, 0-1 3PT, 5-8 2PT) -> Floor General
  const playmaker = makePlayer({
    personId: 'p-pg',
    statistics: {
      points: 12,
      assists: 8,
      turnovers: 1,
      rebounds: 3,
      pointsTwoMade: 5,
      pointsTwoAttempted: 8,
      pointsThreeMade: 0,
      pointsThreeAttempted: 1,
      freeThrowsMade: 2,
      freeThrowsAttempted: 2,
      efficiency: 18,
    },
  });
  const pgRec = recommendGameCard({
    player: playmaker,
    team: winTeam,
    opp: loseTeam,
    teamTopPoints: 24,
  });
  assert.ok(pgRec);
  assert.equal(pgRec.variant, 'floorGeneral');
  assert.equal(pgRec.badgeLabel, 'Floor General');
  assert.match(pgRec.reason, /8 AST/);

  // Pass-first floor general (6 PTS, 9 AST, 0 TO) qualifies cleanly for Floor General
  const passFirstPg = makePlayer({
    personId: 'p-pass-pg',
    statistics: {
      points: 6,
      assists: 9,
      turnovers: 0,
      rebounds: 2,
      pointsTwoMade: 2,
      pointsTwoAttempted: 4,
      pointsThreeMade: 0,
      pointsThreeAttempted: 1,
      freeThrowsMade: 2,
      freeThrowsAttempted: 2,
      efficiency: 15,
    },
  });
  const passFirstRec = recommendGameCard({
    player: passFirstPg,
    team: winTeam,
    opp: loseTeam,
    teamTopPoints: 24,
  });
  assert.ok(passFirstRec);
  assert.equal(passFirstRec.variant, 'floorGeneral');
  assert.equal(passFirstRec.reason, '9 AST · 0 TO');

  // Dominant paint/all-around scorer on WINNING team (24 PTS, 10-14 2PT, 11 REB, +15) -> Game Takeover
  const paintStar = makePlayer({
    personId: 'p-big',
    statistics: {
      points: 24,
      rebounds: 11,
      assists: 2,
      pointsTwoMade: 10,
      pointsTwoAttempted: 14,
      pointsThreeMade: 0,
      pointsThreeAttempted: 1,
      freeThrowsMade: 4,
      freeThrowsAttempted: 5,
      plusMinus: 15,
      efficiency: 30,
    },
  });
  const bigRec = recommendGameCard({
    player: paintStar,
    team: winTeam,
    opp: loseTeam,
    teamTopPoints: 24,
  });
  assert.ok(bigRec);
  assert.equal(bigRec.variant, 'takeover');
  assert.equal(bigRec.badgeLabel, 'Takeover');

  // Losing-team 27-pt scorer in a 10-pt loss -> Shot Cast (outside 6-pt close-loss exception)
  const losingStar = makePlayer({
    personId: 'p-lose-star',
    entityId: 'team-away',
    statistics: {
      points: 27,
      rebounds: 6,
      assists: 3,
      pointsTwoMade: 9,
      pointsTwoAttempted: 14,
      pointsThreeMade: 2,
      pointsThreeAttempted: 6,
      freeThrowsMade: 3,
      freeThrowsAttempted: 4,
      plusMinus: -4,
      efficiency: 26,
    },
  });
  const loseBlowoutRec = recommendGameCard({
    player: losingStar,
    team: loseTeam,
    opp: winTeam,
    teamTopPoints: 27,
  });
  assert.ok(loseBlowoutRec);
  assert.equal(loseBlowoutRec.variant, 'arcs');
  assert.equal(loseBlowoutRec.badgeLabel, 'Shot Cast');

  // Same 27-pt scorer in a tight 4-pt loss (<= 6 pts, >= 25 pts) -> eligible for Game Takeover
  const closeLossRec = recommendGameCard({
    player: losingStar,
    team: closeLoseTeam,
    opp: winTeam,
    teamTopPoints: 27,
  });
  assert.ok(closeLossRec);
  assert.equal(closeLossRec.variant, 'takeover');
  assert.equal(closeLossRec.badgeLabel, 'Takeover');

  // 21-pt scorer in a tight 4-pt loss (under 25 pts) -> still Shot Cast
  const closeLossSub25 = makePlayer({
    personId: 'p-lose-21',
    entityId: 'team-away',
    statistics: {
      points: 21,
      rebounds: 5,
      assists: 2,
      pointsTwoMade: 7,
      pointsTwoAttempted: 12,
      pointsThreeMade: 2,
      pointsThreeAttempted: 5,
      freeThrowsMade: 1,
      freeThrowsAttempted: 2,
    },
  });
  const closeLossSub25Rec = recommendGameCard({
    player: closeLossSub25,
    team: closeLoseTeam,
    opp: winTeam,
    teamTopPoints: 21,
  });
  assert.ok(closeLossSub25Rec);
  assert.equal(closeLossSub25Rec.variant, 'arcs');
  assert.equal(closeLossSub25Rec.badgeLabel, 'Shot Cast');
});

test('Floor General extracts recipient network, spotlight assist, and renders Broadcast Dime Map cleanly inside 1080x1350', () => {
  const home = makeCompetitor({
    entityId: 'team-home',
    name: 'Swans Gmunden',
    code: 'SWANS',
    score: 94,
    isHome: true,
  });
  const away = makeCompetitor({
    entityId: 'team-away',
    name: 'Flyers Wels',
    code: 'WELS',
    score: 82,
    isHome: false,
  });

  const pg = makePlayer({
    personId: 'p-pg',
    personName: 'Benedikt Güttl',
    bib: '5',
    position: 'PG',
    statistics: {
      minutes: 'PT31M10S',
      points: 11,
      rebounds: 3,
      assists: 7,
      turnovers: 1,
      pointsTwoMade: 2,
      pointsTwoAttempted: 4,
      pointsThreeMade: 2,
      pointsThreeAttempted: 4,
      freeThrowsMade: 1,
      freeThrowsAttempted: 1,
      plusMinus: 16,
      efficiency: 21,
    },
  });

  // 6 distinct teammate recipients (7 assists total) to test Top Connections + Sankey "Others (2)" rollup
  const pbp: FixtureDetailData = {
    fixture: {
      fixtureId: 'fx-fg-1',
      status: 'CONFIRMED',
      startTimeLocal: '2026-12-26T17:30:00+01:00',
      competitors: [home, away],
    },
    periodData: [
      {
        periodId: 1,
        started: true,
        events: [
          { eventId: 'sh1', periodId: 1, clock: 'PT8M10S', entityId: 'team-home', personId: 'p-15', name: 'Erik Dietz', bib: '15', eventType: '2pt', success: true, x: 9, y: 48, scores: { 'team-home': 8, 'team-away': 6 } },
          { eventId: 'as1', periodId: 1, clock: 'PT8M10S', entityId: 'team-home', personId: 'p-pg', eventType: 'assist' },
          { eventId: 'sh2', periodId: 1, clock: 'PT5M00S', entityId: 'team-home', personId: 'p-15', name: 'Erik Dietz', bib: '15', eventType: '3pt', success: true, x: 28, y: 20, scores: { 'team-home': 18, 'team-away': 14 } },
          { eventId: 'as2', periodId: 1, clock: 'PT5M00S', entityId: 'team-home', personId: 'p-pg', eventType: 'assist' },
        ],
      },
      {
        periodId: 3,
        started: true,
        events: [
          { eventId: 'sh3', periodId: 3, clock: 'PT6M20S', entityId: 'team-home', personId: 'p-21', name: 'Luka Novak', bib: '21', eventType: '2pt', success: true, x: 11, y: 55, scores: { 'team-home': 62, 'team-away': 54 } },
          { eventId: 'as3', periodId: 3, clock: 'PT6M20S', entityId: 'team-home', personId: 'p-pg', eventType: 'assist' },
          { eventId: 'sh4', periodId: 3, clock: 'PT4M10S', entityId: 'team-home', personId: 'p-11', name: 'Jan Bauer', bib: '11', eventType: '2pt', success: true, x: 10, y: 42, scores: { 'team-home': 68, 'team-away': 60 } },
          { eventId: 'as4', periodId: 3, clock: 'PT4M10S', entityId: 'team-home', personId: 'p-pg', eventType: 'assist' },
          { eventId: 'sh5', periodId: 3, clock: 'PT2M05S', entityId: 'team-home', personId: 'p-9', name: 'Max Huber', bib: '9', eventType: '2pt', success: true, x: 12, y: 52, scores: { 'team-home': 72, 'team-away': 64 } },
          { eventId: 'as5', periodId: 3, clock: 'PT2M05S', entityId: 'team-home', personId: 'p-pg', eventType: 'assist' },
          { eventId: 'sh6', periodId: 3, clock: 'PT0M40S', entityId: 'team-home', personId: 'p-4', name: 'Tim Mayer', bib: '4', eventType: '2pt', success: true, x: 8, y: 51, scores: { 'team-home': 76, 'team-away': 66 } },
          { eventId: 'as6', periodId: 3, clock: 'PT0M40S', entityId: 'team-home', personId: 'p-pg', eventType: 'assist' },
        ],
      },
      {
        periodId: 4,
        started: true,
        events: [
          { eventId: 'sh7', periodId: 4, clock: 'PT2M14S', entityId: 'team-home', personId: 'p-7', name: 'Marko Kostic', bib: '7', eventType: '3pt', success: true, x: 7, y: 95, scores: { 'team-home': 89, 'team-away': 79 } },
          { eventId: 'as7', periodId: 4, clock: 'PT2M14S', entityId: 'team-home', personId: 'p-pg', eventType: 'assist' },
        ],
      },
    ],
  };

  const card = buildPlayerGameCardData({
    player: pg,
    team: home,
    fixtureDetail: pbp,
    pbpDetail: pbp,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
  });

  assert.equal(card.pairedAssists, 7);
  assert.equal(card.assistedTwoCount, 5);
  assert.equal(card.assistedThreeCount, 2);
  assert.equal(card.assistedPoints, 16);
  assert.equal(card.astToRatioLabel, '7.0 A/TO');
  assert.equal(card.assistRecipients.length, 6);
  assert.equal(card.assistRecipients[0].lastName, 'Dietz');
  assert.equal(card.assistRecipients[0].points, 5);
  assert.ok(card.spotlightAssist);
  assert.equal(card.spotlightAssist.eventId, 'sh7');
  assert.equal(card.spotlightAssist.calloutText, 'Q4 2:14 · Assist to #7 Kostic · 3PT');

  const texts: Array<{ text: string; x: number; y: number }> = [];
  const noopGrad = { addColorStop: () => {} };
  const mockCtx = {
    font: '600 20px Inter',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => {},
    restore: () => {},
    clip: () => {},
    beginPath: () => {},
    closePath: () => {},
    fill: () => {},
    stroke: () => {},
    setLineDash: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    rect: () => {},
    drawImage: () => {},
    arc: () => {},
    arcTo: () => {},
    bezierCurveTo: () => {},
    quadraticCurveTo: () => {},
    moveTo: () => {},
    lineTo: () => {},
    createLinearGradient: () => noopGrad,
    createRadialGradient: () => noopGrad,
    measureText: (t: string) => ({ width: t.length * 10 }),
    fillText: (text: string, x: number, y: number) => {
      texts.push({ text, x, y });
    },
  };
  const mockCanvas = {
    width: 0,
    height: 0,
    getContext: () => mockCtx,
  } as unknown as HTMLCanvasElement;

  // Render Broadcast Dime Map
  renderPlayerGameCard(mockCanvas, card, { variant: 'floorGeneral' });
  assert.ok(texts.some((t) => t.text.includes('TOP CONNECTIONS')));
  assert.ok(texts.some((t) => t.text.includes('Q4 2:14 · Assist to #7 Kostic · 3PT')));
  for (const t of texts) {
    assert.ok(
      t.x >= 0 && t.x <= CARD_WIDTH && t.y >= 0 && t.y <= CARD_HEIGHT,
      `Dime Map text "${t.text}" out of bounds at (${t.x}, ${t.y})`
    );
  }

  // Empty PBP fallback renders cleanly
  const noPbpCard = buildPlayerGameCardData({
    player: pg,
    team: home,
    fixtureDetail: pbp,
    pbpDetail: null,
  });
  renderPlayerGameCard(mockCanvas, noPbpCard, { variant: 'floorGeneral' });
});

test('Paint & Glass recommends interior anchors, computes rebound share & quarter pulse, and renders 2.5D Rim Pulse cleanly inside 1080x1350', () => {
  const home = makeCompetitor({
    entityId: 'team-home',
    name: 'Traiskirchen Lions',
    code: 'LIONS',
    score: 92,
    isHome: true,
  });
  const away = makeCompetitor({
    entityId: 'team-away',
    name: 'Swans Gmunden',
    code: 'SWANS',
    score: 81,
    isHome: false,
  });

  const center = makePlayer({
    personId: 'p-15',
    personName: 'Erik Dietz',
    bib: '15',
    position: 'C',
    statistics: {
      minutes: 'PT30M12S',
      points: 16,
      rebounds: 14,
      reboundsOffensive: 5,
      reboundsDefensive: 9,
      assists: 2,
      steals: 2,
      blocks: 4,
      foulsDrawn: 5,
      pointsInThePaint: 14,
      pointsTwoMade: 7,
      pointsTwoAttempted: 9,
      pointsThreeMade: 0,
      pointsThreeAttempted: 0,
      freeThrowsMade: 2,
      freeThrowsAttempted: 2,
      plusMinus: 18,
      efficiency: 29,
    },
  });

  // Interior double-double + 4 BLK should recommend Paint & Glass
  const rec = recommendGameCard({
    player: center,
    team: home,
    opp: away,
    teamTopPoints: 22,
  });
  assert.ok(rec);
  assert.equal(rec.variant, 'paintGlass');
  assert.equal(rec.badgeLabel, 'Paint & Glass');
  assert.match(rec.reason, /14 REB.*4 BLK/);

  const fixture: FixtureDetailData = {
    fixture: {
      fixtureId: 'fx-pg-1',
      status: 'CONFIRMED',
      startTimeLocal: '2026-12-26T17:30:00+01:00',
      competitors: [home, away],
    },
    statistics: {
      data: {
        advanced: {
          home: {
            entity: { rebounds: 42 },
            persons: [{ headers: [], rows: [center] }],
          },
          away: {
            entity: { rebounds: 34 },
            persons: [{ headers: [], rows: [] }],
          },
        },
      },
    },
    periodData: [
      {
        periodId: 1,
        started: true,
        events: [
          { eventId: 'p1-r1', periodId: 1, clock: 'PT8M00S', entityId: 'team-home', personId: 'p-15', eventType: 'rebound' },
          { eventId: 'p1-r2', periodId: 1, clock: 'PT5M00S', entityId: 'team-home', personId: 'p-15', eventType: 'rebound' },
          { eventId: 'p1-s1', periodId: 1, clock: 'PT4M30S', entityId: 'team-home', personId: 'p-15', eventType: '2pt', eventSubType: 'layup', success: true, x: 8, y: 49, scores: { 'team-home': 14, 'team-away': 10 } },
        ],
      },
      {
        periodId: 2,
        started: true,
        events: [
          { eventId: 'p2-b1', periodId: 2, clock: 'PT6M10S', entityId: 'team-home', personId: 'p-15', eventType: 'block' },
          { eventId: 'p2-s1', periodId: 2, clock: 'PT3M10S', entityId: 'team-home', personId: 'p-15', eventType: '2pt', success: false, x: 11, y: 55 },
        ],
      },
      {
        periodId: 3,
        started: true,
        events: [
          { eventId: 'p3-r1', periodId: 3, clock: 'PT8M10S', entityId: 'team-home', personId: 'p-15', eventType: 'rebound' },
          { eventId: 'p3-r2', periodId: 3, clock: 'PT7M00S', entityId: 'team-home', personId: 'p-15', eventType: 'rebound' },
          { eventId: 'p3-r3', periodId: 3, clock: 'PT5M30S', entityId: 'team-home', personId: 'p-15', eventType: 'rebound' },
          { eventId: 'p3-s1', periodId: 3, clock: 'PT4M18S', entityId: 'team-home', personId: 'p-15', eventType: '2pt', eventSubType: 'dunk', success: true, x: 7, y: 51, scores: { 'team-home': 68, 'team-away': 59 } },
          { eventId: 'p3-s2', periodId: 3, clock: 'PT2M05S', entityId: 'team-home', personId: 'p-15', eventType: '2pt', eventSubType: 'hookShot', success: true, x: 12, y: 45, scores: { 'team-home': 72, 'team-away': 62 } },
        ],
      },
      {
        periodId: 4,
        started: true,
        events: [
          { eventId: 'p4-b1', periodId: 4, clock: 'PT2M00S', entityId: 'team-home', personId: 'p-15', eventType: 'block' },
          { eventId: 'p4-r1', periodId: 4, clock: 'PT1M10S', entityId: 'team-home', personId: 'p-15', eventType: 'rebound' },
        ],
      },
    ],
  };

  const card = buildPlayerGameCardData({
    player: center,
    team: home,
    fixtureDetail: fixture,
    pbpDetail: fixture,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
  });

  assert.equal(card.teamRebounds, 42);
  assert.equal(Math.round(card.reboundSharePct), 33);
  assert.equal(card.reboundsOffensive, 5);
  assert.equal(card.reboundsDefensive, 9);
  assert.equal(card.stocks, 6);
  assert.equal(card.isDoubleDouble, true);
  assert.equal(card.paintShotsMade, 3);
  assert.equal(card.paintShotsAtt, 4);
  assert.ok(card.spotlightPaintShot);
  assert.equal(card.spotlightPaintShot.eventId, 'p3-s1');
  assert.equal(card.spotlightPaintShot.calloutText, 'Q3 4:18 · Dunk · 68–59');
  assert.equal(card.quarterPaintPulse.length, 4);
  assert.equal(card.quarterPaintPulse[2].isPeak, true);

  const texts: Array<{ text: string; x: number; y: number }> = [];
  const noopGrad = { addColorStop: () => {} };
  const mockCtx = {
    font: '600 20px Inter',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => {},
    restore: () => {},
    clip: () => {},
    beginPath: () => {},
    closePath: () => {},
    fill: () => {},
    stroke: () => {},
    setLineDash: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    rect: () => {},
    drawImage: () => {},
    arc: () => {},
    arcTo: () => {},
    bezierCurveTo: () => {},
    quadraticCurveTo: () => {},
    moveTo: () => {},
    lineTo: () => {},
    createLinearGradient: () => noopGrad,
    createRadialGradient: () => noopGrad,
    measureText: (t: string) => ({ width: t.length * 10 }),
    fillText: (text: string, x: number, y: number) => {
      texts.push({ text, x, y });
    },
  };
  const mockCanvas = {
    width: 0,
    height: 0,
    getContext: () => mockCtx,
  } as unknown as HTMLCanvasElement;

  // Render 2.5D Rim Pulse (Studio portrait header + 2.5D hardwood BLK pillars & OREB ripples + Quarter Pulse)
  renderPlayerGameCard(mockCanvas, card, { variant: 'paintGlass' });
  assert.ok(texts.some((t) => t.text.includes('ERIK DIETZ')));
  assert.ok(texts.some((t) => t.text.includes('4 BLK')));
  assert.ok(texts.some((t) => t.text.includes('5 OREB')));
  assert.ok(texts.some((t) => t.text.includes('QUARTER GLASS & PAINT PULSE')));
  for (const t of texts) {
    assert.ok(
      t.x >= 0 && t.x <= CARD_WIDTH && t.y >= 0 && t.y <= CARD_HEIGHT,
      `Rim Pulse text "${t.text}" out of bounds at (${t.x}, ${t.y})`
    );
  }

  // Empty PBP fallback renders cleanly
  const noPbpCard = buildPlayerGameCardData({
    player: center,
    team: home,
    fixtureDetail: fixture,
    pbpDetail: null,
  });
  renderPlayerGameCard(mockCanvas, noPbpCard, { variant: 'paintGlass' });
});

test('animated Takeover, Shot Cast, Floor General, and Paint & Glass render cleanly across timeline, clutch highlights, OT, and empty PBP', () => {
  assert.equal(supportsCardAnimation('takeover'), true);
  assert.equal(supportsCardAnimation('arcs'), true);
  assert.equal(supportsCardAnimation('floorGeneral'), true);
  assert.equal(supportsCardAnimation('paintGlass'), true);

  const home = makeCompetitor({ score: 90 });
  const away = makeCompetitor({
    entityId: 'team-away',
    name: 'Swans Gmunden',
    code: 'GMU',
    isHome: false,
    score: 84,
    colors: { primary: '#1d4ed8' },
  });
  const star = makePlayer();
  const fixture: FixtureDetailData = {
    fixture: {
      fixtureId: 'fx-anim-1',
      status: 'CONFIRMED',
      startTimeLocal: '2026-12-20T17:30:00+01:00',
      competitors: [home, away],
    },
    periodData: [
      {
        periodId: 1,
        durationMinutes: 10,
        elapsedMinutesBeforePeriod: 0,
        events: [
          {
            eventId: 'a1',
            periodId: 1,
            clock: '08:00',
            entityId: 'team-home',
            personId: 'p-star',
            eventType: '2pt',
            success: true,
            x: 10,
            y: 45,
            scores: { 'team-home': 2, 'team-away': 0 },
          },
          {
            eventId: 'a2',
            periodId: 1,
            clock: '05:00',
            entityId: 'team-home',
            personId: 'p-star',
            eventType: '3pt',
            success: false,
            x: 24,
            y: 16,
            scores: { 'team-home': 2, 'team-away': 4 },
          },
          {
            eventId: 'a-reb1',
            periodId: 1,
            clock: '04:00',
            entityId: 'team-home',
            personId: 'p-star',
            eventType: 'rebound',
            eventSubType: 'offensive',
          },
          {
            eventId: 'a-blk1',
            periodId: 1,
            clock: '02:30',
            entityId: 'team-home',
            personId: 'p-star',
            eventType: 'block',
          },
          {
            eventId: 'a-ast-shot1',
            periodId: 1,
            clock: '01:20',
            entityId: 'team-home',
            personId: 'p-wing',
            name: 'Daniel Friedrich',
            bib: '11',
            eventType: '3pt',
            success: true,
            x: 28,
            y: 12,
            scores: { 'team-home': 12, 'team-away': 10 },
          },
          {
            eventId: 'a-ast1',
            periodId: 1,
            clock: '01:20',
            entityId: 'team-home',
            personId: 'p-star',
            eventType: 'assist',
            desc: 'Assist',
          },
        ],
      },
      {
        periodId: 4,
        durationMinutes: 10,
        elapsedMinutesBeforePeriod: 30,
        events: [
          {
            eventId: 'a3',
            periodId: 4,
            clock: '01:30',
            entityId: 'team-home',
            personId: 'p-star',
            eventType: '3pt',
            eventSubType: 'stepBack',
            success: true,
            x: 26,
            y: 18,
            scores: { 'team-home': 86, 'team-away': 84 },
          },
          {
            eventId: 'a-ast-shot2',
            periodId: 4,
            clock: '00:55',
            entityId: 'team-home',
            personId: 'p-big',
            name: 'Erik Dietz',
            bib: '14',
            eventType: '2pt',
            success: true,
            x: 9,
            y: 50,
            scores: { 'team-home': 88, 'team-away': 84 },
          },
          {
            eventId: 'a-ast2',
            periodId: 4,
            clock: '00:55',
            entityId: 'team-home',
            personId: 'p-star',
            eventType: 'assist',
            desc: 'Assist',
          },
        ],
      },
      {
        periodId: 5,
        isOvertime: true,
        durationMinutes: 5,
        elapsedMinutesBeforePeriod: 40,
        events: [
          {
            eventId: 'a4',
            periodId: 5,
            clock: '00:45',
            entityId: 'team-home',
            personId: 'p-star',
            eventType: '2pt',
            eventSubType: 'drivingLayup',
            success: true,
            x: 8,
            y: 49,
            scores: { 'team-home': 90, 'team-away': 84 },
          },
        ],
      },
    ],
  };

  const card = buildPlayerGameCardData({
    player: star,
    team: home,
    fixtureDetail: fixture,
    pbpDetail: fixture,
  });

  // Chronological elapsed timestamps recorded for both makes & misses (including OT)
  assert.equal(card.shotElapsedSec?.['a1'], 120);
  assert.equal(card.shotElapsedSec?.['a2'], 300);
  assert.equal(card.shotElapsedSec?.['a3'], 2310);
  assert.equal(card.shotElapsedSec?.['a4'], 2655);
  assert.ok(card.spotlightShot && typeof card.spotlightShot.t === 'number');
  assert.equal(card.assistedShots.length, 2);
  assert.equal(card.assistedShots[0].t, 520);
  assert.equal(card.assistedShots[1].t, 2345);
  assert.ok(card.paintTimelineEvents && card.paintTimelineEvents.some((e) => e.kind === 'oreb' && e.t === 360));
  assert.ok(card.paintTimelineEvents && card.paintTimelineEvents.some((e) => e.kind === 'block' && e.t === 450));

  const noopGrad = { addColorStop: () => {} };
  const makeMockCanvas = () => {
    const texts: string[] = [];
    const mockCtx = {
      save: () => {},
      restore: () => {},
      clip: () => {},
      translate: () => {},
      scale: () => {},
      clearRect: () => {},
      beginPath: () => {},
      closePath: () => {},
      fill: () => {},
      stroke: () => {},
      setLineDash: () => {},
      fillRect: () => {},
      strokeRect: () => {},
      rect: () => {},
      drawImage: () => {},
      arc: () => {},
      arcTo: () => {},
      bezierCurveTo: () => {},
      quadraticCurveTo: () => {},
      moveTo: () => {},
      lineTo: () => {},
      createLinearGradient: () => noopGrad,
      createRadialGradient: () => noopGrad,
      measureText: (t: string) => ({ width: t.length * 10 }),
      fillText: (text: string) => {
        texts.push(text);
      },
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => mockCtx,
    } as unknown as HTMLCanvasElement;
    return { canvas, texts };
  };

  // Takeover session renders smoothly from 0ms through final poster hold
  const takeoverSession = createAnimatedCardSession(card, { variant: 'takeover' });
  const tStart = makeMockCanvas();
  takeoverSession.renderFrame(tStart.canvas, 0);
  assert.ok(tStart.texts.includes('0'));

  const tEnd = makeMockCanvas();
  takeoverSession.renderFrame(tEnd.canvas, ANIMATED_CARD_DURATION_MS);
  assert.ok(tEnd.texts.includes(String(card.points)));
  assert.ok(
    card.spotlightShot?.calloutText
      ? tEnd.texts.includes(card.spotlightShot.calloutText)
      : true
  );
  takeoverSession.dispose();

  // Shot Cast session renders chronologically with smart automatic 2PT arc selection
  const sStart = makeMockCanvas();
  renderAnimatedGameCardFrame(sStart.canvas, card, { variant: 'arcs' }, 0);
  assert.ok(sStart.texts.includes('0 PTS'));

  const sMid = makeMockCanvas();
  renderAnimatedGameCardFrame(sMid.canvas, card, { variant: 'arcs' }, 3200);
  assert.ok(sMid.texts.some((t) => t.includes('PTS')));

  const sEnd = makeMockCanvas();
  renderAnimatedGameCardFrame(
    sEnd.canvas,
    card,
    { variant: 'arcs' },
    ANIMATED_CARD_DURATION_MS
  );
  assert.ok(sEnd.texts.includes(`${card.points} PTS`));
  assert.ok(sEnd.texts.includes('OT1'));

  // Floor General session renders chronological dimes, live AST counter & Top Connections
  const fgStart = makeMockCanvas();
  renderAnimatedGameCardFrame(fgStart.canvas, card, { variant: 'floorGeneral' }, 0);
  assert.ok(fgStart.texts.includes('0'));
  assert.ok(fgStart.texts.includes('TOP CONNECTIONS'));

  const fgMid = makeMockCanvas();
  renderAnimatedGameCardFrame(fgMid.canvas, card, { variant: 'floorGeneral' }, 2600);
  assert.ok(fgMid.texts.includes('AST'));

  const fgEnd = makeMockCanvas();
  renderAnimatedGameCardFrame(
    fgEnd.canvas,
    card,
    { variant: 'floorGeneral' },
    ANIMATED_CARD_DURATION_MS
  );
  assert.ok(fgEnd.texts.includes(String(card.assists)));
  assert.ok(fgEnd.texts.includes('OT1'));
  if (card.spotlightAssist?.calloutText) {
    assert.ok(fgEnd.texts.includes(card.spotlightAssist.calloutText));
  }

  // Paint & Glass session renders rising BLK pillars, OREB shockwaves & growing Quarter Pulse bars
  const pgPlayer = makePlayer({
    statistics: {
      minutes: '32:00',
      points: 18,
      rebounds: 14,
      reboundsOffensive: 5,
      reboundsDefensive: 9,
      pointsInThePaint: 16,
      assists: 2,
      steals: 1,
      blocks: 4,
      plusMinus: 11,
      efficiency: 29,
      pointsTwoMade: 8,
      pointsTwoAttempted: 11,
      pointsThreeMade: 0,
      pointsThreeAttempted: 0,
      freeThrowsMade: 2,
      freeThrowsAttempted: 3,
    },
  });
  const pgCard = buildPlayerGameCardData({
    player: pgPlayer,
    team: home,
    fixtureDetail: fixture,
    pbpDetail: fixture,
  });

  const pgStart = makeMockCanvas();
  renderAnimatedGameCardFrame(pgStart.canvas, pgCard, { variant: 'paintGlass' }, 0);
  assert.ok(pgStart.texts.includes('0 PTS'));
  assert.ok(pgStart.texts.includes('0 REB'));
  assert.ok(pgStart.texts.includes('0 BLK'));

  const pgMid = makeMockCanvas();
  renderAnimatedGameCardFrame(pgMid.canvas, pgCard, { variant: 'paintGlass' }, 2800);
  assert.ok(pgMid.texts.includes('QUARTER GLASS & PAINT PULSE'));

  const pgEnd = makeMockCanvas();
  renderAnimatedGameCardFrame(
    pgEnd.canvas,
    pgCard,
    { variant: 'paintGlass' },
    ANIMATED_CARD_DURATION_MS
  );
  assert.ok(pgEnd.texts.includes('18 PTS'));
  assert.ok(pgEnd.texts.includes('14 REB'));
  assert.ok(pgEnd.texts.includes('4 BLK'));
  assert.ok(pgEnd.texts.includes('5 OREB'));
  assert.ok(pgEnd.texts.includes('5 OFF REB'));
  assert.ok(pgEnd.texts.includes('16 PAINT PTS'));

  // Empty PBP fallback renders cleanly across all 4 animated variants without throwing
  const noPbpCard = buildPlayerGameCardData({
    player: star,
    team: home,
    fixtureDetail: fixture,
    pbpDetail: null,
  });
  const emptyMock = makeMockCanvas();
  renderAnimatedGameCardFrame(emptyMock.canvas, noPbpCard, { variant: 'takeover' }, 4800);
  renderAnimatedGameCardFrame(emptyMock.canvas, noPbpCard, { variant: 'arcs' }, 4800);
  renderAnimatedGameCardFrame(emptyMock.canvas, noPbpCard, { variant: 'floorGeneral' }, 4800);
  renderAnimatedGameCardFrame(emptyMock.canvas, noPbpCard, { variant: 'paintGlass' }, 4800);
});
