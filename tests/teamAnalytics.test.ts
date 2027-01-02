import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyTeamBoxTotals,
  createEmptyZoneCounts,
  refreshLeagueBaselineSnapshot,
} from '../netlify/shared/leagueBaselines.ts';
import type { LeagueBaselineSnapshot, TeamSeasonBoxTotals } from '../src/shotZones.ts';
import {
  computeGameAdvancedStats,
  computeLeagueTeamAnalytics,
  computeTeamEfficiencyMetrics,
  estimateRawPossessions,
  extractAnalysisPeriods,
  formatSignedDecimal,
  formatStreak,
} from '../src/teamAnalytics.ts';
import type { FixtureDetailData } from '../src/types.ts';

function makeTeamBox(
  overrides: Partial<TeamSeasonBoxTotals> = {}
): TeamSeasonBoxTotals {
  return {
    ...createEmptyTeamBoxTotals(),
    games: 2,
    minutes: 80,
    pts: 170,
    fg2m: 44,
    fg2a: 80,
    fg3m: 18,
    fg3a: 50,
    ftm: 28,
    fta: 35,
    orb: 20,
    drb: 54,
    ast: 36,
    stl: 14,
    blk: 6,
    tov: 24,
    pf: 36,
    oppPts: 150,
    oppFg2m: 40,
    oppFg2a: 78,
    oppFg3m: 14,
    oppFg3a: 48,
    oppFtm: 28,
    oppFta: 36,
    oppOrb: 18,
    oppDrb: 50,
    oppTov: 28,
    ...overrides,
  };
}

function makeSnapshot(
  teamBox: Record<string, TeamSeasonBoxTotals>,
  overrides: Partial<LeagueBaselineSnapshot> = {}
): LeagueBaselineSnapshot {
  return {
    version: 1,
    leagueKey: '260',
    leagueSlug: 'bsl',
    websiteId: '260',
    seasonId: 'season-2026',
    updatedAt: new Date().toISOString(),
    gamesCount: 6,
    finishedGamesTotal: 6,
    totalShots: 400,
    processedFixtureIds: [],
    zones: createEmptyZoneCounts(),
    byTeam: {},
    teamBoxGamesCount: 6,
    teamBoxProcessedIds: [],
    teamBox,
    ...overrides,
  };
}

test('Team Four Factors, Pace (40m FIBA), ORtg, DRtg and NetRtg match hand calculations', () => {
  const t = makeTeamBox();
  // Own FGA = 130, FGM = 62, 3PM = 18, ORB = 20, TOV = 24, FTA = 35
  // ownPoss = 130 - 20 + 24 + 0.44 * 35 = 149.4
  // Opp FGA = 126, FGM = 54, 3PM = 14, ORB = 18, TOV = 28, FTA = 36
  // oppPoss = 126 - 18 + 28 + 0.44 * 36 = 151.84
  // avgPoss = (149.4 + 151.84) / 2 = 150.62
  const expectedOwnPoss = 130 - 20 + 24 + 0.44 * 35;
  const expectedOppPoss = 126 - 18 + 28 + 0.44 * 36;
  const expectedPoss = (expectedOwnPoss + expectedOppPoss) / 2;

  assert.equal(
    Number(estimateRawPossessions(130, 20, 24, 35).toFixed(2)),
    Number(expectedOwnPoss.toFixed(2))
  );

  const m = computeTeamEfficiencyMetrics(t);
  assert.equal(Number(m.possessions!.toFixed(2)), Number(expectedPoss.toFixed(2)));
  assert.equal(
    Number(m.pace!.toFixed(2)),
    Number(((40 * expectedPoss) / 80).toFixed(2))
  );
  assert.equal(
    Number(m.ortg!.toFixed(2)),
    Number(((100 * 170) / expectedPoss).toFixed(2))
  );
  assert.equal(
    Number(m.drtg!.toFixed(2)),
    Number(((100 * 150) / expectedPoss).toFixed(2))
  );
  assert.equal(
    Number(m.netRtg!.toFixed(2)),
    Number((m.ortg! - m.drtg!).toFixed(2))
  );
  // eFG% = (62 + 0.5*18)/130 * 100 = 71/130 * 100 = 54.62%
  assert.equal(Number(m.efgPct!.toFixed(2)), 54.62);
  // TS% = 170 / (2 * (130 + 0.44*35)) * 100 = 170 / 290.8 * 100 = 58.46%
  assert.equal(Number(m.tsPct!.toFixed(2)), 58.46);
  // TOV% = 24 / (130 + 0.44*35 + 24) * 100 = 24 / 169.4 * 100 = 14.17%
  assert.equal(Number(m.tovPct!.toFixed(2)), 14.17);
  // ORB% = 20 / (20 + 50) * 100 = 28.57%
  assert.equal(Number(m.orbPct!.toFixed(2)), 28.57);
  // DRB% = 54 / (54 + 18) * 100 = 75.00%
  assert.equal(Number(m.drbPct!.toFixed(2)), 75.0);
  // FT/FGA = 28 / 130 * 100 = 21.54%
  assert.equal(Number(m.ftRate!.toFixed(2)), 21.54);
  // AST/FGM = 36 / 62 * 100 = 58.06%
  assert.equal(Number(m.astPct!.toFixed(2)), 58.06);
});

test('zero denominators return null instead of NaN or Infinity', () => {
  const empty = createEmptyTeamBoxTotals();
  const m = computeTeamEfficiencyMetrics(empty);
  assert.equal(m.possessions, null);
  assert.equal(m.pace, null);
  assert.equal(m.ortg, null);
  assert.equal(m.drtg, null);
  assert.equal(m.netRtg, null);
  assert.equal(m.efgPct, null);
  assert.equal(m.tsPct, null);
  assert.equal(m.tovPct, null);
  assert.equal(m.orbPct, null);
  assert.equal(m.ftRate, null);
  assert.equal(formatSignedDecimal(-0.01, 1), '0.0');
});

test('league team analytics ranks higher/lower metrics, handles ties, and enforces scope', () => {
  const elite = makeTeamBox({ pts: 190, oppPts: 140, tov: 16, fg3m: 24, fg3a: 50 });
  const midA = makeTeamBox({ pts: 160, oppPts: 160, tov: 24 });
  const midB = makeTeamBox({ pts: 160, oppPts: 160, tov: 24 });
  const low = makeTeamBox({ pts: 135, oppPts: 185, tov: 34, fg2m: 32, fg2a: 80 });

  const snap = makeSnapshot({ elite, midA, midB, low });

  // Scope verification rejects mismatched websiteId or seasonId
  assert.equal(
    computeLeagueTeamAnalytics(snap, { websiteId: '236', seasonId: 'season-2026' }),
    null
  );
  assert.equal(
    computeLeagueTeamAnalytics(snap, { websiteId: '260', seasonId: 'season-other' }),
    null
  );

  const summary = computeLeagueTeamAnalytics(snap, {
    websiteId: '260',
    seasonId: 'season-2026',
  });
  assert.ok(summary);
  assert.equal(summary.teamCount, 4);

  // Elite is #1 (100th pct) in ORtg, DRtg (lower is better), NetRtg, and TOV% (lower is better)
  assert.equal(summary.teams.elite.ranks.ortg?.rank, 1);
  assert.equal(summary.teams.elite.ranks.ortg?.percentile, 100);
  assert.equal(summary.teams.elite.ranks.drtg?.rank, 1);
  assert.equal(summary.teams.elite.ranks.drtg?.percentile, 100);
  assert.equal(summary.teams.elite.ranks.tovPct?.rank, 1);
  assert.equal(summary.teams.elite.ranks.tovPct?.percentile, 100);

  // midA and midB tie at rank #2 (50th pct), leaving low at #4 (0th pct)
  assert.equal(summary.teams.midA.ranks.netRtg?.rank, 2);
  assert.equal(summary.teams.midB.ranks.netRtg?.rank, 2);
  assert.equal(summary.teams.midA.ranks.netRtg?.percentile, 50);
  assert.equal(summary.teams.low.ranks.netRtg?.rank, 4);
  assert.equal(summary.teams.low.ranks.netRtg?.percentile, 0);
});

test('computeGameAdvancedStats accounts for overtime duration in Pace (45 min)', () => {
  const detail: FixtureDetailData = {
    fixture: {
      fixtureId: 'fx-ot',
      status: 'CONFIRMED',
      competitors: [
        { entityId: 'home', name: 'Home', isHome: true, score: 92 },
        { entityId: 'away', name: 'Away', isHome: false, score: 88 },
      ],
      profile: { numberOfPeriods: 4, periodLength: 10, overtimeLength: 5 },
    },
    periodData: [
      { periodId: 1, started: true, ended: true, durationMinutes: 10 },
      { periodId: 2, started: true, ended: true, durationMinutes: 10 },
      { periodId: 3, started: true, ended: true, durationMinutes: 10 },
      { periodId: 4, started: true, ended: true, durationMinutes: 10 },
      { periodId: 5, isOvertime: true, started: true, ended: true, durationMinutes: 5 },
    ],
    statistics: {
      data: {
        advanced: {
          home: {
            entity: {
              points: 92,
              pointsTwoMade: 24,
              pointsTwoAttempted: 45,
              pointsThreeMade: 10,
              pointsThreeAttempted: 27,
              freeThrowsMade: 14,
              freeThrowsAttempted: 18,
              reboundsOffensive: 11,
              reboundsDefensive: 29,
              assists: 21,
              turnovers: 13,
            },
            persons: [],
          },
          away: {
            entity: {
              points: 88,
              pointsTwoMade: 22,
              pointsTwoAttempted: 42,
              pointsThreeMade: 10,
              pointsThreeAttempted: 28,
              freeThrowsMade: 14,
              freeThrowsAttempted: 20,
              reboundsOffensive: 9,
              reboundsDefensive: 27,
              assists: 18,
              turnovers: 15,
            },
            persons: [],
          },
        },
      },
    },
  };

  const adv = computeGameAdvancedStats(detail);
  assert.ok(adv);
  assert.equal(adv.minutes, 45);
  // homePoss = 72 - 11 + 13 + 0.44*18 = 81.92; awayPoss = 70 - 9 + 15 + 0.44*20 = 84.8; avg = 83.36
  assert.equal(Number(adv.possessions!.toFixed(2)), 83.36);
  // Pace per 40m = 40 * 83.36 / 45 = 74.10
  assert.equal(Number(adv.pace!.toFixed(2)), 74.1);
  assert.ok(adv.home.ortg! > adv.away.ortg!);
  assert.equal(Number(adv.home.orbPct!.toFixed(2)), Number(((11 / (11 + 27)) * 100).toFixed(2)));
});

test('extractAnalysisPeriods combines periodData points with analysis.periods metrics', () => {
  const detail: FixtureDetailData = {
    fixture: {
      fixtureId: 'fx-q',
      status: 'CONFIRMED',
      competitors: [
        { entityId: 'h', name: 'Swans', code: 'GMD', isHome: true, score: 84 },
        { entityId: 'a', name: 'Gunners', code: 'OBE', isHome: false, score: 78 },
      ],
    },
    periodData: [
      { periodId: 1, started: true, teamScore: { h: 22, a: 18 } },
      { periodId: 2, started: true, teamScore: { h: 20, a: 21 } },
      { periodId: 3, started: true, teamScore: { h: 24, a: 19 } },
      { periodId: 4, started: true, teamScore: { h: 18, a: 20 } },
    ],
  };

  const analysisDetail: FixtureDetailData = {
    ...detail,
    analysis: {
      home: {
        periods: [
          { pointsInThePaint: 10, fieldGoalsEffectivePercentage: 55.0, pointsFastBreak: 4 },
          { pointsInThePaint: 8, fieldGoalsEffectivePercentage: 48.0, pointsFastBreak: 2 },
          { pointsInThePaint: 12, fieldGoalsEffectivePercentage: 60.0, pointsFastBreak: 6 },
          { pointsInThePaint: 6, fieldGoalsEffectivePercentage: 44.0, pointsFastBreak: 0 },
        ],
        total: { pointsInThePaint: 36, fieldGoalsEffectivePercentage: 52.1, pointsFastBreak: 12 },
      },
      away: {
        periods: [
          { pointsInThePaint: 8, fieldGoalsEffectivePercentage: 46.0, pointsFastBreak: 2 },
          { pointsInThePaint: 10, fieldGoalsEffectivePercentage: 52.0, pointsFastBreak: 4 },
          { pointsInThePaint: 6, fieldGoalsEffectivePercentage: 43.0, pointsFastBreak: 0 },
          { pointsInThePaint: 8, fieldGoalsEffectivePercentage: 50.0, pointsFastBreak: 2 },
        ],
        total: { pointsInThePaint: 32, fieldGoalsEffectivePercentage: 47.8, pointsFastBreak: 8 },
      },
    },
  };

  const breakdown = extractAnalysisPeriods(detail, analysisDetail);
  assert.ok(breakdown);
  assert.deepEqual(
    breakdown.periods.map((p) => p.label),
    ['Q1', 'Q2', 'Q3', 'Q4']
  );

  const pts = breakdown.metrics.find((m) => m.key === 'points');
  assert.ok(pts);
  assert.deepEqual(pts.homeValues, [22, 20, 24, 18]);
  assert.deepEqual(pts.awayValues, [18, 21, 19, 20]);
  assert.equal(pts.homeTotal, 84);
  assert.equal(pts.awayTotal, 78);

  const paint = breakdown.metrics.find((m) => m.key === 'pointsInThePaint');
  assert.ok(paint);
  assert.deepEqual(paint.homeValues, [10, 8, 12, 6]);
  assert.equal(paint.homeTotal, 36);

  const efg = breakdown.metrics.find((m) => m.key === 'fieldGoalsEffectivePercentage');
  assert.ok(efg);
  assert.equal(efg.isPct, true);
  assert.equal(efg.homeTotal, 52.1);
});

test('formatStreak formats streak integers and falls back to resultString', () => {
  assert.deepEqual(formatStreak(4, 'LWWWW'), { text: 'W4', type: 'w' });
  assert.deepEqual(formatStreak(-3, 'WWLLL'), { text: 'L3', type: 'l' });
  assert.deepEqual(formatStreak(null, 'WLWWW'), { text: 'W3', type: 'w' });
  assert.deepEqual(formatStreak(0, 'WWLL'), { text: 'L2', type: 'l' });
  assert.deepEqual(formatStreak(null, ''), { text: '—', type: 'none' });
});

test('refreshLeagueBaselineSnapshot backfills teamBox without double-counting existing shots', async () => {
  const prevFetch = globalThis.fetch;
  let fx2BoxReady = false;

  const makeStatsPayload = (
    fixtureId: string,
    homePts: number,
    awayPts: number,
    overtime = false
  ) => ({
    seasonId: 'season-box',
    fixture: {
      fixtureId,
      seasonId: 'season-box',
      status: 'CONFIRMED',
      competitors: [
        { entityId: 'team-a', isHome: true, score: homePts },
        { entityId: 'team-b', isHome: false, score: awayPts },
      ],
      profile: { numberOfPeriods: 4, periodLength: 10, overtimeLength: 5 },
    },
    periodData: [
      { periodId: 1, started: true, durationMinutes: 10 },
      { periodId: 2, started: true, durationMinutes: 10 },
      { periodId: 3, started: true, durationMinutes: 10 },
      { periodId: 4, started: true, durationMinutes: 10 },
      ...(overtime ? [{ periodId: 5, isOvertime: true, started: true, durationMinutes: 5 }] : []),
    ],
    statistics: {
      data: {
        advanced: {
          home: {
            entity: {
              points: homePts,
              pointsTwoMade: 20,
              pointsTwoAttempted: 40,
              pointsThreeMade: 10,
              pointsThreeAttempted: 25,
              freeThrowsMade: homePts - 70,
              freeThrowsAttempted: Math.max(homePts - 70, 12),
              reboundsOffensive: 10,
              reboundsDefensive: 26,
              assists: 19,
              steals: 7,
              blocks: 3,
              turnovers: 12,
              foulsTotal: 18,
            },
          },
          away: {
            entity: {
              points: awayPts,
              pointsTwoMade: 18,
              pointsTwoAttempted: 38,
              pointsThreeMade: 8,
              pointsThreeAttempted: 24,
              freeThrowsMade: awayPts - 60,
              freeThrowsAttempted: Math.max(awayPts - 60, 12),
              reboundsOffensive: 9,
              reboundsDefensive: 24,
              assists: 15,
              steals: 6,
              blocks: 2,
              turnovers: 14,
              foulsTotal: 20,
            },
          },
        },
      },
    },
  });

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
        ? input.toString()
        : input.url;

    if (url.includes('/fixtures?')) {
      return new Response(
        JSON.stringify({
          data: {
            seasonId: 'season-box',
            fixtures: [
              { fixtureId: 'fx-1', status: { value: 'CONFIRMED' } },
              { fixtureId: 'fx-2', status: { value: 'FINISHED' } },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url.includes('fixtureId=fx-1') && url.includes('sub=statistics')) {
      return new Response(
        JSON.stringify({ data: makeStatsPayload('fx-1', 84, 76, false) }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url.includes('fixtureId=fx-2') && url.includes('sub=statistics')) {
      const payload = fx2BoxReady
        ? makeStatsPayload('fx-2', 95, 90, true)
        : {
            seasonId: 'season-box',
            fixture: {
              fixtureId: 'fx-2',
              status: 'FINISHED',
              competitors: [
                { entityId: 'team-a', isHome: true },
                { entityId: 'team-b', isHome: false },
              ],
            },
            statistics: { data: {} },
          };
      return new Response(JSON.stringify({ data: payload }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ data: { periodData: [] } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const league = {
      key: '260',
      slug: 'bsl',
      name: 'BSL',
      shortName: 'BSL',
      websiteId: '260',
    };

    // Start from an existing shot-only v1 snapshot (as found in Netlify Blobs pre-upgrade)
    const legacySnapshot: LeagueBaselineSnapshot = {
      version: 1,
      leagueKey: '260',
      leagueSlug: 'bsl',
      websiteId: '260',
      seasonId: 'season-box',
      updatedAt: new Date().toISOString(),
      gamesCount: 2,
      finishedGamesTotal: 2,
      totalShots: 120,
      processedFixtureIds: ['fx-1', 'fx-2'],
      zones: { ...createEmptyZoneCounts(), rim: [120, 72] },
      byTeam: {},
    };

    const run1 = await refreshLeagueBaselineSnapshot({
      league,
      seasonId: 'season-box',
      existing: legacySnapshot,
    });
    assert.ok(run1);
    assert.equal(run1.addedGames, 0); // shots untouched
    assert.equal(run1.snapshot.totalShots, 120);
    assert.equal(run1.addedBoxGames, 1);
    assert.equal(run1.remainingBoxGames, 1);
    assert.equal(run1.snapshot.teamBoxGamesCount, 1);
    assert.equal(run1.snapshot.teamBox?.['team-a']?.pts, 84);
    assert.equal(run1.snapshot.teamBox?.['team-a']?.oppPts, 76);
    assert.equal(run1.snapshot.teamBox?.['team-a']?.minutes, 40);
    assert.ok(run1.snapshot.teamBoxProvisionalFixtures?.['fx-2']);

    // Simulate fx-2 box score arriving after provisional cooldown
    fx2BoxReady = true;
    run1.snapshot.teamBoxProvisionalFixtures!['fx-2'].checkedAt = new Date(
      Date.now() - 4 * 60 * 60 * 1000
    ).toISOString();

    const run2 = await refreshLeagueBaselineSnapshot({
      league,
      seasonId: 'season-box',
      existing: run1.snapshot,
    });
    assert.ok(run2);
    assert.equal(run2.addedBoxGames, 1);
    assert.equal(run2.remainingBoxGames, 0);
    assert.equal(run2.snapshot.teamBoxGamesCount, 2);
    assert.equal(run2.snapshot.teamBox?.['team-a']?.games, 2);
    assert.equal(run2.snapshot.teamBox?.['team-a']?.minutes, 85); // 40 + 45 OT
    assert.equal(run2.snapshot.teamBox?.['team-a']?.pts, 179);
    assert.equal(run2.snapshot.teamBox?.['team-b']?.pts, 166);
    assert.equal(run2.snapshot.teamBoxProvisionalFixtures, undefined);

    // Re-running must never double-count
    const run3 = await refreshLeagueBaselineSnapshot({
      league,
      seasonId: 'season-box',
      existing: run2.snapshot,
    });
    assert.ok(run3);
    assert.equal(run3.addedBoxGames, 0);
    assert.equal(run3.snapshot.teamBox?.['team-a']?.pts, 179);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
