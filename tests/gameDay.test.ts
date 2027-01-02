import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractLiveClockAndScores,
  selectGameDayWindow,
  toViennaDateKey,
  type GameDayFixture as ServerGameDayFixture,
} from '../netlify/shared/gameDay.ts';
import {
  buildMatchdayOptions,
  detectScoreChanges,
  filterGameDayByGroup,
  formatLiveClockBadge,
  groupGameDayFixturesByLeague,
  sortLiveFixtures,
  type GameDayFixture,
} from '../src/gameDay.ts';

function makeFixture(overrides: Partial<GameDayFixture> = {}): GameDayFixture {
  return {
    fixtureId: 'fx-1',
    leagueKey: '260',
    leagueSlug: 'bsl',
    leagueName: 'win2day Basketball Superliga',
    leagueShort: 'BSL',
    leagueGroup: 'Pro & Cup',
    websiteId: '260',
    status: 'SCHEDULED',
    state: 'upcoming',
    startTimeUTC: '2027-01-03T17:00:00Z',
    startTimeLocal: '2027-01-03T18:00:00',
    dateKey: '2027-01-03',
    home: {
      entityId: 'h1',
      name: 'Swans Gmunden',
      code: 'SWG',
      isHome: true,
      score: null,
    },
    away: {
      entityId: 'a1',
      name: 'Flyers Wels',
      code: 'WELS',
      isHome: false,
      score: null,
    },
    liveClock: null,
    ...overrides,
  };
}

test('extractLiveClockAndScores detects Q4 crunch time, OT, halftime, and fresher PBP scores', () => {
  // Q4, 2:14 remaining, 74-71 => Close Game!
  const q4Close = extractLiveClockAndScores(
    {
      fixture: { status: 'IN_PROGRESS', profile: { numberOfPeriods: 4 } },
      periodData: [
        { periodId: 1, started: true, ended: true },
        { periodId: 2, started: true, ended: true },
        { periodId: 3, started: true, ended: true },
        {
          periodId: 4,
          started: true,
          ended: false,
          events: [
            { clock: 'PT2M40S', scores: { h1: 72, a1: 71 } },
            { clock: 'PT2M14S', scores: { h1: 74, a1: 71 } },
          ],
        },
      ],
    },
    'h1',
    'a1',
    'IN_PROGRESS',
    70,
    71
  );
  assert.equal(q4Close.homeScore, 74);
  assert.equal(q4Close.awayScore, 71);
  assert.equal(q4Close.liveClock?.periodLabel, 'Q4');
  assert.equal(q4Close.liveClock?.clock, '2:14');
  assert.equal(q4Close.liveClock?.isCloseGame, true);
  assert.equal(formatLiveClockBadge(q4Close.liveClock), 'Q4 · 2:14');

  // Q4 with 6:30 remaining (> 5:00) is NOT close-game crunch time yet
  const q4Early = extractLiveClockAndScores(
    {
      fixture: { status: 'IN_PROGRESS' },
      periodData: [
        {
          periodId: 4,
          started: true,
          ended: false,
          events: [{ clock: 'PT6M30S', scores: { h1: 66, a1: 65 } }],
        },
      ],
    },
    'h1',
    'a1',
    'IN_PROGRESS',
    66,
    65
  );
  assert.equal(q4Early.liveClock?.isCloseGame, false);

  // Q4 with 1:05 remaining but 12-pt margin is NOT a close game
  const q4Blowout = extractLiveClockAndScores(
    {
      fixture: { status: 'IN_PROGRESS' },
      periodData: [
        {
          periodId: 4,
          started: true,
          ended: false,
          events: [{ clock: 'PT1M05S', scores: { h1: 82, a1: 70 } }],
        },
      ],
    },
    'h1',
    'a1',
    'IN_PROGRESS',
    82,
    70
  );
  assert.equal(q4Blowout.liveClock?.isCloseGame, false);

  // OT1 with 4:50 left and 1-pt margin => Close Game!
  const otClose = extractLiveClockAndScores(
    {
      fixture: { status: 'IN_PROGRESS' },
      periodData: [
        {
          periodId: 5,
          isOvertime: true,
          started: true,
          ended: false,
          events: [{ clock: 'PT4M50S', scores: { h1: 85, a1: 84 } }],
        },
      ],
    },
    'h1',
    'a1',
    'IN_PROGRESS',
    85,
    84
  );
  assert.equal(otClose.liveClock?.periodLabel, 'OT1');
  assert.equal(otClose.liveClock?.isCloseGame, true);

  // Halftime (Q2 ended, Q3 not started)
  const halftime = extractLiveClockAndScores(
    {
      fixture: { status: 'IN_PROGRESS', profile: { numberOfPeriods: 4 } },
      periodData: [
        { periodId: 1, started: true, ended: true },
        { periodId: 2, started: true, ended: true },
        { periodId: 3, started: false, ended: false },
      ],
    },
    'h1',
    'a1',
    'IN_PROGRESS',
    42,
    40
  );
  assert.equal(halftime.liveClock?.isHalftime, true);
  assert.equal(halftime.liveClock?.periodLabel, 'HT');
  assert.equal(halftime.liveClock?.clock, null);
  assert.equal(halftime.liveClock?.isCloseGame, false);
  assert.equal(formatLiveClockBadge(halftime.liveClock), 'HT');

  // Warm-up with empty periodData
  const warmup = extractLiveClockAndScores(
    { fixture: { status: 'WARM_UP' }, periodData: [] },
    'h1',
    'a1',
    'WARM_UP',
    0,
    0
  );
  assert.equal(warmup.liveClock?.periodLabel, 'Warm-up');
  assert.equal(warmup.liveClock?.isCloseGame, false);
});

test('toViennaDateKey converts late UTC timestamps to Austrian calendar day', () => {
  // 23:30 UTC on Jan 2 is 00:30 CET on Jan 3 in Vienna
  assert.equal(toViennaDateKey('2027-01-02T23:30:00Z'), '2027-01-03');
  assert.equal(toViennaDateKey('2027-01-02T18:00:00Z'), '2027-01-02');
});

test('selectGameDayWindow keeps live games, +/-14d fixtures, and nearest boundary matchdays during breaks', () => {
  const today = '2027-01-02';
  const fixtures: ServerGameDayFixture[] = [
    makeFixture({ fixtureId: 'old-1', state: 'finished', dateKey: '2026-12-01' }),
    makeFixture({ fixtureId: 'old-latest', state: 'finished', dateKey: '2026-12-10' }),
    makeFixture({ fixtureId: 'future-next', state: 'upcoming', dateKey: '2027-01-25' }),
    makeFixture({ fixtureId: 'future-far', state: 'upcoming', dateKey: '2027-02-15' }),
  ];

  // Quiet stretch: nothing inside ±14 days, so boundary latest-finished and next-upcoming survive
  const kept = selectGameDayWindow(fixtures, today);
  assert.deepEqual(
    kept.map((f) => f.fixtureId).sort(),
    ['future-next', 'old-latest']
  );

  // When inside-window fixtures exist, far-outside ones are trimmed
  const withNear = selectGameDayWindow(
    [
      ...fixtures,
      makeFixture({ fixtureId: 'near-done', state: 'finished', dateKey: '2026-12-30' }),
      makeFixture({ fixtureId: 'near-next', state: 'upcoming', dateKey: '2027-01-04' }),
    ],
    today
  );
  assert.deepEqual(
    withNear.map((f) => f.fixtureId).sort(),
    ['near-done', 'near-next']
  );
});

test('buildMatchdayOptions selects Today when present and smartly falls back on quiet weekdays', () => {
  const today = '2027-01-02';

  // When Today has games, select Today
  const withToday = buildMatchdayOptions(
    [
      makeFixture({ fixtureId: 'f1', state: 'finished', dateKey: '2027-01-01' }),
      makeFixture({ fixtureId: 'f2', state: 'upcoming', dateKey: '2027-01-02' }),
      makeFixture({ fixtureId: 'f3', state: 'upcoming', dateKey: '2027-01-04' }),
    ],
    today
  );
  assert.equal(withToday.todayHasGames, true);
  assert.equal(withToday.defaultDateKey, '2027-01-02');
  assert.equal(withToday.latestFinishedDateKey, '2027-01-01');
  assert.equal(withToday.nextUpcomingDateKey, '2027-01-04');

  // Quiet day: next slate is 2 days away => picks next slate while exposing last results
  const quietDay = buildMatchdayOptions(
    [
      makeFixture({ fixtureId: 'f1', state: 'finished', dateKey: '2026-12-30' }),
      makeFixture({ fixtureId: 'f3', state: 'upcoming', dateKey: '2027-01-04' }),
    ],
    today
  );
  assert.equal(quietDay.todayHasGames, false);
  assert.equal(quietDay.defaultDateKey, '2027-01-04');
  assert.equal(quietDay.latestFinishedDateKey, '2026-12-30');
  assert.equal(quietDay.nextUpcomingDateKey, '2027-01-04');
});

test('sortLiveFixtures prioritizes close games, groups by canonical league order, and filters tiers', () => {
  const liveBslBlowout = makeFixture({
    fixtureId: 'bsl-blowout',
    leagueKey: '260',
    leagueShort: 'BSL',
    state: 'live',
    liveClock: { periodId: 3, periodLabel: 'Q3', clock: '5:10', isCloseGame: false },
  });
  const liveSl19Close = makeFixture({
    fixtureId: 'sl19-close',
    leagueKey: 'sl19',
    leagueShort: 'SL19',
    leagueName: 'SL19',
    leagueGroup: 'Youth (Nachwuchs)',
    state: 'live',
    liveClock: { periodId: 4, periodLabel: 'Q4', clock: '1:22', isCloseGame: true },
  });
  const liveB2l = makeFixture({
    fixtureId: 'b2l-mid',
    leagueKey: '262',
    leagueShort: 'B2L',
    leagueName: 'Basketball Zweite Liga',
    state: 'live',
    liveClock: { periodId: 2, periodLabel: 'Q2', clock: '3:00', isCloseGame: false },
  });

  const sorted = sortLiveFixtures([liveB2l, liveBslBlowout, liveSl19Close]);
  assert.deepEqual(
    sorted.map((f) => f.fixtureId),
    ['sl19-close', 'bsl-blowout', 'b2l-mid']
  );

  const grouped = groupGameDayFixturesByLeague([liveSl19Close, liveB2l, liveBslBlowout]);
  assert.deepEqual(
    grouped.map((g) => g.leagueKey),
    ['260', '262', 'sl19']
  );

  assert.equal(filterGameDayByGroup([liveSl19Close, liveB2l, liveBslBlowout], 'pro').length, 2);
  assert.equal(filterGameDayByGroup([liveSl19Close, liveB2l, liveBslBlowout], 'youth').length, 1);
});

test('detectScoreChanges flags only updated home or away sides', () => {
  const prev = [
    makeFixture({
      fixtureId: 'g1',
      state: 'live',
      home: { entityId: 'h1', name: 'H1', isHome: true, score: 50 },
      away: { entityId: 'a1', name: 'A1', isHome: false, score: 48 },
    }),
    makeFixture({
      fixtureId: 'g2',
      state: 'live',
      home: { entityId: 'h2', name: 'H2', isHome: true, score: 30 },
      away: { entityId: 'a2', name: 'A2', isHome: false, score: 30 },
    }),
  ];
  const next = [
    makeFixture({
      fixtureId: 'g1',
      state: 'live',
      home: { entityId: 'h1', name: 'H1', isHome: true, score: 53 },
      away: { entityId: 'a1', name: 'A1', isHome: false, score: 48 },
    }),
    makeFixture({
      fixtureId: 'g2',
      state: 'live',
      home: { entityId: 'h2', name: 'H2', isHome: true, score: 30 },
      away: { entityId: 'a2', name: 'A2', isHome: false, score: 30 },
    }),
  ];

  const changes = detectScoreChanges(prev, next);
  assert.deepEqual(changes, {
    g1: { home: true, away: undefined },
  });
});
