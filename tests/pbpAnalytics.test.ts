import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyTeamBoxTotals } from '../netlify/shared/leagueBaselines.ts';
import {
  computeAssistCreation,
  computeClutchStats,
  computeGameAssistSummary,
  computePlayerGameAdvanced,
  computePlayerPbpContext,
  computePlayerSeasonAdvanced,
  computeShotTypeBreakdown,
  detectScoringRuns,
  normalizeShotSubType,
} from '../src/pbpAnalytics.ts';
import { extractNormalizedShots } from '../src/seasonShots.ts';
import type { FixtureDetailData, PlayByPlayEvent } from '../src/types.ts';

function makePbpFixture(
  periods: Array<{
    periodId: number;
    isOvertime?: boolean;
    durationMinutes?: number;
    events: PlayByPlayEvent[];
  }>
): FixtureDetailData {
  return {
    fixture: {
      fixtureId: 'fx-pbp',
      status: 'CONFIRMED',
      competitors: [
        { entityId: 'home', name: 'Swans Gmunden', code: 'GMD', isHome: true },
        { entityId: 'away', name: 'Gunners Oberwart', code: 'OBE', isHome: false },
      ],
      profile: { numberOfPeriods: 4, periodLength: 10, overtimeLength: 5 },
    },
    periodData: periods.map((p) => ({
      periodId: p.periodId,
      isOvertime: p.isOvertime,
      started: true,
      ended: true,
      durationMinutes: p.durationMinutes ?? (p.isOvertime ? 5 : 10),
      events: p.events,
    })),
  };
}

test('normalizeShotSubType and computeShotTypeBreakdown classify Sportradar subtypes accurately', () => {
  assert.equal(normalizeShotSubType('drivingLayup')?.key, 'layup');
  assert.equal(normalizeShotSubType('alleyOopDunk')?.key, 'dunk');
  assert.equal(normalizeShotSubType('pullUpJumpShot')?.key, 'pullup_fade');
  assert.equal(normalizeShotSubType('floatingJumpShot')?.key, 'floater_hook');
  assert.equal(normalizeShotSubType('tipIn')?.key, 'tipin');
  assert.equal(normalizeShotSubType(null, '2PT Korbleger')?.key, 'layup');
  assert.equal(normalizeShotSubType('2pt', '2pt made'), null);

  const bd = computeShotTypeBreakdown([
    { made: true, isThree: false, subType: 'drivingLayup' },
    { made: false, isThree: false, subType: 'layup' },
    { made: true, isThree: true, subType: 'jumpShot' },
    { made: true, isThree: false, subType: 'dunk' },
    { made: false, isThree: false, subType: '2pt' }, // generic -> unclassified
  ]);

  assert.equal(bd.totalAttempts, 5);
  assert.equal(bd.classifiedAttempts, 4);
  assert.equal(bd.rows.length, 3);
  assert.equal(bd.rows[0].key, 'layup');
  assert.equal(bd.rows[0].made, 1);
  assert.equal(bd.rows[0].attempts, 2);
  assert.equal(bd.rows[0].fgPct, 50);
  assert.equal(bd.rows[0].sharePct, 50);
  const threeJs = bd.rows.find((r) => r.key === 'jumpshot');
  assert.equal(threeJs?.pps, 3);
});

test('extractNormalizedShots preserves eventSubType on normalized shots', () => {
  const detail = makePbpFixture([
    {
      periodId: 1,
      events: [
        {
          eventId: 'e1',
          periodId: 1,
          entityId: 'home',
          personId: 'p1',
          name: 'L. Friedrich',
          eventType: '2pt',
          eventSubType: 'drivingLayup',
          success: true,
          x: 8,
          y: 50,
        },
      ],
    },
  ]);

  const shots = extractNormalizedShots(detail);
  assert.equal(shots.length, 1);
  assert.equal(shots[0].subType, 'drivingLayup');
});

test('computeAssistCreation pairs same-clock teammate assists, splits 2PT/3PT, and builds duos', () => {
  const detail = makePbpFixture([
    {
      periodId: 1,
      events: [
        {
          eventId: 's1',
          periodId: 1,
          clock: 'PT09M10S',
          entityId: 'home',
          personId: 'shooter-1',
          name: 'Toni Blazan',
          eventType: '3pt',
          eventSubType: 'jumpShot',
          success: true,
        },
        {
          eventId: 'a1',
          periodId: 1,
          clock: 'PT09M10S',
          entityId: 'home',
          personId: 'pg-1',
          name: 'Daniel Friedrich',
          eventType: 'assist',
        },
        {
          eventId: 's2',
          periodId: 1,
          clock: 'PT08M20S',
          entityId: 'home',
          personId: 'shooter-1',
          name: 'Toni Blazan',
          eventType: '2pt',
          eventSubType: 'layup',
          success: true,
        },
        {
          eventId: 'a2',
          periodId: 1,
          clock: 'PT08M20S',
          entityId: 'home',
          personId: 'pg-1',
          name: 'Daniel Friedrich',
          eventType: 'assist',
        },
        // Unassisted 2pt make
        {
          eventId: 's3',
          periodId: 1,
          clock: 'PT07M05S',
          entityId: 'home',
          personId: 'pg-1',
          name: 'Daniel Friedrich',
          eventType: '2pt',
          eventSubType: 'pullUpJumpShot',
          success: true,
        },
        // Away unassisted 3pt make
        {
          eventId: 's4',
          periodId: 1,
          clock: 'PT06M40S',
          entityId: 'away',
          personId: 'away-1',
          name: 'Sebastian Käferle',
          eventType: '3pt',
          success: true,
        },
      ],
    },
  ]);

  const gameAst = computeGameAssistSummary(detail);
  assert.ok(gameAst);
  assert.equal(gameAst.home.totalMadeFg, 3);
  assert.equal(gameAst.home.assistedFg, 2);
  assert.equal(gameAst.home.unassistedFg, 1);
  assert.equal(Number(gameAst.home.assistedPct!.toFixed(1)), 66.7);
  assert.equal(gameAst.home.threeAssistedPct, 100);
  assert.equal(gameAst.home.twoAssistedPct, 50);
  assert.equal(gameAst.home.topPairs[0].passerName, 'Daniel Friedrich');
  assert.equal(gameAst.home.topPairs[0].shooterName, 'Toni Blazan');
  assert.equal(gameAst.home.topPairs[0].count, 2);
  assert.equal(gameAst.home.topPairs[0].points, 5);

  assert.equal(gameAst.away.totalMadeFg, 1);
  assert.equal(gameAst.away.assistedFg, 0);
  assert.equal(gameAst.away.assistedPct, 0);

  const pgCtx = computePlayerPbpContext(detail, 'pg-1', 'home');
  assert.ok(pgCtx);
  assert.equal(pgCtx.pairedAssists, 2);
  assert.equal(pgCtx.assistedPoints, 5);
  assert.equal(pgCtx.madeFg, 1);
  assert.equal(pgCtx.unassistedFg, 1);

  const filtered = computeAssistCreation(detail, {
    entityId: 'home',
    personId: 'shooter-1',
  });
  assert.equal(filtered.assistedPct, 100);
});

test('detectScoringRuns finds unanswered >=7-0 bursts including across quarters', () => {
  const detail = makePbpFixture([
    {
      periodId: 1,
      events: [
        { eventId: '1', periodId: 1, clock: 'PT09M00S', scores: { home: 2, away: 0 } },
        { eventId: '2', periodId: 1, clock: 'PT08M00S', scores: { home: 2, away: 3 } },
        // Home starts 9-0 run spanning end of Q1 into start of Q2
        { eventId: '3', periodId: 1, clock: 'PT01M00S', scores: { home: 5, away: 3 } },
        { eventId: '4', periodId: 1, clock: 'PT00M20S', scores: { home: 7, away: 3 } },
      ],
    },
    {
      periodId: 2,
      events: [
        { eventId: '5', periodId: 2, clock: 'PT09M30S', scores: { home: 9, away: 3 } },
        { eventId: '6', periodId: 2, clock: 'PT08M40S', scores: { home: 11, away: 3 } },
        // Away stops run and reels off 8-0
        { eventId: '7', periodId: 2, clock: 'PT08M00S', scores: { home: 11, away: 6 } },
        { eventId: '8', periodId: 2, clock: 'PT07M10S', scores: { home: 11, away: 9 } },
        { eventId: '9', periodId: 2, clock: 'PT06M30S', scores: { home: 11, away: 11 } },
      ],
    },
  ]);

  const runs = detectScoringRuns(detail, 'home', 'away', 7);
  assert.equal(runs.length, 2);
  assert.equal(runs[0].side, 'home');
  assert.equal(runs[0].points, 9);
  assert.equal(runs[0].startPeriodId, 1);
  assert.equal(runs[0].endPeriodId, 2);
  assert.equal(runs[0].startHomeScore, 2);
  assert.equal(runs[0].endHomeScore, 11);

  assert.equal(runs[1].side, 'away');
  assert.equal(runs[1].points, 8);
  assert.equal(runs[1].startAwayScore, 3);
  assert.equal(runs[1].endAwayScore, 11);
});

test('computeClutchStats checks margin-before-play in last 5:00 Q4 and OT only', () => {
  const detail = makePbpFixture([
    {
      periodId: 4,
      events: [
        // 6:30 remaining in Q4 -> NOT clutch (clock > 5:00)
        {
          eventId: 'pre',
          periodId: 4,
          clock: 'PT06M30S',
          entityId: 'home',
          personId: 'h1',
          name: 'Home Guard',
          eventType: '2pt',
          success: true,
          scores: { home: 70, away: 66 },
        },
        // 4:20 remaining, entering margin is 4 (70-66 <= 5) -> CLUTCH even though 3pt pushes lead to 7!
        {
          eventId: 'c1',
          periodId: 4,
          clock: 'PT04M20S',
          entityId: 'home',
          personId: 'h1',
          name: 'Home Guard',
          eventType: '3pt',
          success: true,
          scores: { home: 73, away: 66 },
        },
        // 3:50 remaining, entering margin is 7 (73-66 > 5) -> NOT clutch
        {
          eventId: 'nc1',
          periodId: 4,
          clock: 'PT03M50S',
          entityId: 'away',
          personId: 'a1',
          name: 'Away Wing',
          eventType: '3pt',
          success: true,
          scores: { home: 73, away: 69 },
        },
        // 1:15 remaining, entering margin is 4 (73-69 <= 5) -> CLUTCH miss + turnover
        {
          eventId: 'c2',
          periodId: 4,
          clock: 'PT01M15S',
          entityId: 'home',
          personId: 'h1',
          name: 'Home Guard',
          eventType: 'turnover',
          scores: { home: 73, away: 69 },
        },
        {
          eventId: 'c3',
          periodId: 4,
          clock: 'PT00M40S',
          entityId: 'away',
          personId: 'a1',
          name: 'Away Wing',
          eventType: 'freeThrow',
          success: true,
          scores: { home: 73, away: 70 },
        },
      ],
    },
    {
      periodId: 5,
      isOvertime: true,
      events: [
        // OT with entering margin 3 (<=5) -> CLUTCH
        {
          eventId: 'ot1',
          periodId: 5,
          clock: 'PT04M50S',
          entityId: 'away',
          personId: 'a1',
          name: 'Away Wing',
          eventType: '3pt',
          success: true,
          scores: { home: 73, away: 73 },
        },
      ],
    },
  ]);

  const clutch = computeClutchStats(detail);
  assert.ok(clutch);
  assert.equal(clutch.hasClutchTime, true);
  // Home clutch: 1 made 3PT (3 pts, 1-1 FG) + 1 TO
  assert.equal(clutch.home.pts, 3);
  assert.equal(clutch.home.fgm, 1);
  assert.equal(clutch.home.fga, 1);
  assert.equal(clutch.home.tov, 1);
  // Away clutch: 1 FT + 1 OT 3PT = 4 pts (the 73-66 3PT was NOT clutch)
  assert.equal(clutch.away.pts, 4);
  assert.equal(clutch.away.ftm, 1);
  assert.equal(clutch.away.fg3m, 1);
  assert.equal(clutch.topPlayers[0].name, 'Away Wing');
  assert.equal(clutch.topPlayers[0].pts, 4);
});

test('computePlayerGameAdvanced and computePlayerSeasonAdvanced match hand calculations', () => {
  // Player: 20 min, 22 PTS (5/8 2PT, 3/6 3PT, 3/4 FT), 10 REB, 4 AST, 2 TOV, EFF 26
  // FGA=14, FGM=8, 3PM=3, FTA=4 -> TS% = 22 / (2*(14 + 1.76)) = 22 / 31.52 = 69.80%
  // eFG% = (8 + 1.5)/14 = 67.86%
  // Team: 64 FGA, 20 FTA, 12 TOV, 40 min -> teamPossUsed = 64 + 8.8 + 12 = 84.8
  // playerPossUsed = 14 + 1.76 + 2 = 17.76
  // USG% = 100 * 17.76 * 40 / (20 * 84.8) = 41.89%
  const gameAdv = computePlayerGameAdvanced(
    {
      minutes: 'PT20M00S',
      points: 22,
      pointsTwoMade: 5,
      pointsTwoAttempted: 8,
      pointsThreeMade: 3,
      pointsThreeAttempted: 6,
      freeThrowsMade: 3,
      freeThrowsAttempted: 4,
      rebounds: 10,
      assists: 4,
      turnovers: 2,
      efficiency: 26,
    },
    {
      teamEntity: {
        pointsTwoAttempted: 40,
        pointsThreeAttempted: 24,
        freeThrowsAttempted: 20,
        turnovers: 12,
      },
      gameMinutes: 40,
    }
  );

  assert.equal(Number(gameAdv.tsPct!.toFixed(2)), 69.8);
  assert.equal(Number(gameAdv.efgPct!.toFixed(2)), 67.86);
  assert.equal(Number(gameAdv.usgPct!.toFixed(2)), 41.89);
  assert.equal(gameAdv.astToRatio, 2);
  assert.equal(gameAdv.doubleDouble, true);
  assert.equal(gameAdv.tripleDouble, false);
  assert.equal(gameAdv.per40?.pts, 44);
  assert.equal(gameAdv.per40?.reb, 20);
  assert.equal(gameAdv.per40?.ast, 8);

  // Sub-5-min cameo must suppress Per-40 scaling
  const cameo = computePlayerGameAdvanced({
    minutes: 'PT02M00S',
    points: 4,
    pointsTwoMade: 2,
    pointsTwoAttempted: 2,
  });
  assert.equal(cameo.per40, null);

  // Season advanced stats with matching teamBox for USG%
  const teamBox = {
    ...createEmptyTeamBoxTotals(),
    games: 10,
    minutes: 400,
    fg2a: 400,
    fg3a: 250,
    fta: 180,
    tov: 120,
  };
  const seasonAdv = computePlayerSeasonAdvanced(
    {
      minutesPerGame: 'PT30M00S',
      pointsPerGame: 18,
      pointsTwoMade: 45,
      pointsTwoAttempted: 80,
      pointsThreeMade: 20,
      pointsThreeAttempted: 55,
      freeThrowsMade: 30,
      freeThrowsAttempted: 36,
      rebounds: 60,
      assists: 45,
      steals: 15,
      blocks: 5,
      turnovers: 20,
      efficiency: 190,
    },
    10,
    teamBox
  );

  // totalPts = 90 + 60 + 30 = 180; fga = 135; fta = 36 -> TS% = 180 / (2*(135 + 15.84)) = 59.67%
  assert.equal(Number(seasonAdv.tsPct!.toFixed(2)), 59.67);
  // USG%: playerPossUsed = 135 + 15.84 + 20 = 170.84; totalMin = 300; teamPossUsed = 650 + 79.2 + 120 = 849.2
  // USG% = 100 * 170.84 * 400 / (300 * 849.2) = 26.82%
  assert.equal(Number(seasonAdv.usgPct!.toFixed(2)), 26.82);
  assert.equal(Number(seasonAdv.per40!.pts.toFixed(1)), 24.0);
  assert.equal(Number(seasonAdv.per40!.reb.toFixed(1)), 8.0);
  assert.equal(Number(seasonAdv.per40!.ast.toFixed(1)), 6.0);
});
