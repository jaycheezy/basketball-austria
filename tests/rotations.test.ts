import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeGameRotations,
  classifySubstitutionEvent,
  formatDurationMmSs,
  formatSignedPlusMinus,
} from '../src/rotations.ts';
import type {
  FixtureDetailData,
  PlayByPlayEvent,
  PlayerBoxRow,
} from '../src/types.ts';

function makeBoxRow(
  personId: string,
  personName: string,
  entityId: string,
  starter: boolean,
  bib: string,
  minutes = 'PT20M00S'
): PlayerBoxRow {
  return {
    personId,
    personName,
    entityId,
    starter,
    bib,
    statistics: {
      minutes,
      points: 0,
    },
  };
}

function makeFixtures(params: {
  homeRows: PlayerBoxRow[];
  awayRows: PlayerBoxRow[];
  periods: Array<{
    periodId: number;
    isOvertime?: boolean;
    durationMinutes?: number;
    ended?: boolean;
    events: PlayByPlayEvent[];
  }>;
}): { detail: FixtureDetailData; pbpDetail: FixtureDetailData } {
  const fixture = {
    fixtureId: 'fx-rot-1',
    status: 'CONFIRMED',
    competitors: [
      {
        entityId: 'home',
        name: 'Swans Gmunden',
        code: 'GMD',
        isHome: true,
        colors: { primary: 'facc15' },
      },
      {
        entityId: 'away',
        name: 'Gunners Oberwart',
        code: 'OBE',
        isHome: false,
        colors: { primary: '3b82f6' },
      },
    ],
    profile: { numberOfPeriods: 4, periodLength: 10, overtimeLength: 5 },
  };

  const detail: FixtureDetailData = {
    fixture,
    statistics: {
      data: {
        base: {
          home: {
            entity: { points: 80 },
            persons: [{ headers: [], rows: params.homeRows }],
          },
          away: {
            entity: { points: 75 },
            persons: [{ headers: [], rows: params.awayRows }],
          },
        },
      },
    },
  };

  const pbpDetail: FixtureDetailData = {
    fixture,
    periodData: params.periods.map((p) => ({
      periodId: p.periodId,
      isOvertime: p.isOvertime,
      started: true,
      ended: p.ended ?? true,
      durationMinutes: p.durationMinutes ?? (p.isOvertime ? 5 : 10),
      events: p.events,
    })),
  };

  return { detail, pbpDetail };
}

function standardRosters(markStarters = true) {
  const homeRows = [
    makeBoxRow('h1', 'Daniel Friedrich', 'home', markStarters, '7'),
    makeBoxRow('h2', 'Toni Blazan', 'home', markStarters, '11'),
    makeBoxRow('h3', 'Lukas Schartmüller', 'home', markStarters, '14'),
    makeBoxRow('h4', 'Benedikt Güttl', 'home', markStarters, '5'),
    makeBoxRow('h5', 'Jakob Lohr', 'home', markStarters, '23'),
    makeBoxRow('h6', 'Emil Moser', 'home', false, '9'),
    makeBoxRow('h7', 'Jonas Gstrein', 'home', false, '15'),
  ];
  const awayRows = [
    makeBoxRow('a1', 'Sebastian Käferle', 'away', markStarters, '4'),
    makeBoxRow('a2', 'Jonathan Knessl', 'away', markStarters, '8'),
    makeBoxRow('a3', 'Renato Poljak', 'away', markStarters, '12'),
    makeBoxRow('a4', 'Edi Patekar', 'away', markStarters, '13'),
    makeBoxRow('a5', 'Magdy Abou-Ahmed', 'away', markStarters, '20'),
    makeBoxRow('a6', 'Florian Köppel', 'away', false, '6'),
  ];
  return { homeRows, awayRows };
}

test('classifySubstitutionEvent recognizes English and German Sportradar substitution formats cleanly', () => {
  assert.equal(
    classifySubstitutionEvent({
      eventId: '1',
      periodId: 1,
      eventType: 'substitution',
      eventSubType: 'in',
    }),
    'in'
  );
  assert.equal(
    classifySubstitutionEvent({
      eventId: '2',
      periodId: 1,
      eventType: 'substitution',
      eventSubType: 'out',
    }),
    'out'
  );
  assert.equal(
    classifySubstitutionEvent({
      eventId: '3',
      periodId: 1,
      eventType: 'substitutionIn',
    }),
    'in'
  );
  assert.equal(
    classifySubstitutionEvent({
      eventId: '4',
      periodId: 1,
      eventType: 'substitutionOut',
    }),
    'out'
  );
  assert.equal(
    classifySubstitutionEvent({
      eventId: '5',
      periodId: 1,
      eventType: 'sub',
      desc: 'Player enters game',
    }),
    'in'
  );
  assert.equal(
    classifySubstitutionEvent({
      eventId: '6',
      periodId: 1,
      eventType: 'sub',
      desc: 'Player leaves court',
    }),
    'out'
  );
  // German Sportradar Connect variants
  assert.equal(
    classifySubstitutionEvent({
      eventId: '7',
      periodId: 1,
      eventType: 'substitution',
      eventSubType: 'Einwechslung',
    }),
    'in'
  );
  assert.equal(
    classifySubstitutionEvent({
      eventId: '8',
      periodId: 1,
      eventType: 'substitution',
      eventSubType: 'Auswechslung',
    }),
    'out'
  );
  assert.equal(
    classifySubstitutionEvent({
      eventId: '9',
      periodId: 1,
      eventType: 'substitution',
      desc: 'Spieler eingewechselt',
    }),
    'in'
  );
  assert.equal(
    classifySubstitutionEvent({
      eventId: '10',
      periodId: 1,
      eventType: 'substitution',
      desc: 'Spieler ausgewechselt',
    }),
    'out'
  );
  // Non-substitution events must never be misclassified
  assert.equal(
    classifySubstitutionEvent({
      eventId: '11',
      periodId: 1,
      eventType: 'turnover',
      desc: 'Out of bounds turnover',
    }),
    null
  );
  assert.equal(
    classifySubstitutionEvent({
      eventId: '12',
      periodId: 1,
      eventType: 'timeout',
      desc: 'Time out',
    }),
    null
  );
});

test('tracks starter seeding, English + German subs, cross-quarter continuity, OT duration, and +/- math', () => {
  const { homeRows, awayRows } = standardRosters(true);
  const { detail, pbpDetail } = makeFixtures({
    homeRows,
    awayRows,
    periods: [
      {
        periodId: 1,
        events: [
          // Q1 08:00 (t=120): Home starter h1 hits 3PT -> 3-0
          {
            eventId: 'e1',
            periodId: 1,
            clock: 'PT08M00S',
            entityId: 'home',
            personId: 'h1',
            name: 'Daniel Friedrich',
            eventType: '3pt',
            success: true,
            scores: { home: 3, away: 0 },
          },
          // Q1 05:00 (t=300): English sub h5 OUT, h6 IN
          {
            eventId: 'e2',
            periodId: 1,
            clock: 'PT05M00S',
            entityId: 'home',
            personId: 'h5',
            name: 'Jakob Lohr',
            eventType: 'substitution',
            eventSubType: 'out',
            scores: { home: 3, away: 0 },
          },
          {
            eventId: 'e3',
            periodId: 1,
            clock: 'PT05M00S',
            entityId: 'home',
            personId: 'h6',
            name: 'Emil Moser',
            eventType: 'substitution',
            eventSubType: 'in',
            scores: { home: 3, away: 0 },
          },
          // Q1 02:00 (t=480): Away hits 2PT -> 3-2 (while h6 is on court, h5 is on bench)
          {
            eventId: 'e4',
            periodId: 1,
            clock: 'PT02M00S',
            entityId: 'away',
            personId: 'a1',
            name: 'Sebastian Käferle',
            eventType: '2pt',
            success: true,
            scores: { home: 3, away: 2 },
          },
        ],
      },
      {
        periodId: 2,
        events: [
          // Cross-quarter continuity: h6 stays in from Q1 05:00 into Q2 until Q2 06:00 (t=840)!
          // Q2 07:30 (t=750): h6 scores 2PT -> 5-2
          {
            eventId: 'e5',
            periodId: 2,
            clock: 'PT07M30S',
            entityId: 'home',
            personId: 'h6',
            name: 'Emil Moser',
            eventType: '2pt',
            success: true,
            scores: { home: 5, away: 2 },
          },
          // Q2 06:00 (t=840): German sub Auswechslung h6, Einwechslung h5
          {
            eventId: 'e6',
            periodId: 2,
            clock: 'PT06M00S',
            entityId: 'home',
            personId: 'h6',
            name: 'Emil Moser',
            eventType: 'substitution',
            desc: 'Auswechslung',
            scores: { home: 5, away: 2 },
          },
          {
            eventId: 'e7',
            periodId: 2,
            clock: 'PT06M00S',
            entityId: 'home',
            personId: 'h5',
            name: 'Jakob Lohr',
            eventType: 'substitution',
            desc: 'Einwechslung',
            scores: { home: 5, away: 2 },
          },
        ],
      },
      {
        periodId: 3,
        events: [
          // Period boundary sub at Q3 10:00 (t=1200): Away swaps a5 -> a6
          {
            eventId: 'e8',
            periodId: 3,
            clock: 'PT10M00S',
            entityId: 'away',
            personId: 'a5',
            name: 'Magdy Abou-Ahmed',
            eventType: 'substitutionOut',
            scores: { home: 5, away: 2 },
          },
          {
            eventId: 'e9',
            periodId: 3,
            clock: 'PT10M00S',
            entityId: 'away',
            personId: 'a6',
            name: 'Florian Köppel',
            eventType: 'substitutionIn',
            scores: { home: 5, away: 2 },
          },
          {
            eventId: 'e10',
            periodId: 3,
            clock: 'PT05M00S',
            entityId: 'away',
            personId: 'a6',
            name: 'Florian Köppel',
            eventType: '3pt',
            success: true,
            scores: { home: 5, away: 5 },
          },
        ],
      },
      {
        periodId: 4,
        events: [
          {
            eventId: 'e11',
            periodId: 4,
            clock: 'PT01M00S',
            entityId: 'home',
            personId: 'h2',
            name: 'Toni Blazan',
            eventType: '2pt',
            success: true,
            scores: { home: 7, away: 5 },
          },
          {
            eventId: 'e12',
            periodId: 4,
            clock: 'PT00M10S',
            entityId: 'away',
            personId: 'a1',
            name: 'Sebastian Käferle',
            eventType: '2pt',
            success: true,
            scores: { home: 7, away: 7 },
          },
        ],
      },
      {
        periodId: 5,
        isOvertime: true,
        durationMinutes: 5,
        events: [
          // OT 02:00 (t=2580): h5 hits game-winning 2PT -> 9-7
          {
            eventId: 'e13',
            periodId: 5,
            clock: 'PT02M00S',
            entityId: 'home',
            personId: 'h5',
            name: 'Jakob Lohr',
            eventType: '2pt',
            success: true,
            scores: { home: 9, away: 7 },
          },
        ],
      },
    ],
  });

  const res = analyzeGameRotations(detail, pbpDetail);
  assert.equal(res.hasSubstitutionData, true);
  assert.equal(res.totalDuration, 2700); // 4x10m + 5m OT
  assert.equal(res.periodBoundaries.length, 5);
  assert.equal(res.periodBoundaries[4].label, 'OT1');
  assert.equal(res.periodBoundaries[4].startSec, 2400);
  assert.equal(res.periodBoundaries[4].endSec, 2700);

  // h1 played entire 45 minutes (2700s), +2 (9-7), 3 pts
  const h1 = res.home.players.find((p) => p.personId === 'h1')!;
  assert.equal(h1.totalSeconds, 2700);
  assert.equal(h1.stints.length, 1);
  assert.equal(h1.plusMinus, 2);
  assert.equal(h1.points, 3);

  // h6 played ONE continuous cross-quarter stint: Q1 5:00 (300) -> Q2 6:00 (840) = 540s
  // During h6 stint: Away scored 2 (3-2), h6 scored 2 (5-2) -> Team +0 (2-2), 2 PTS
  const h6 = res.home.players.find((p) => p.personId === 'h6')!;
  assert.equal(h6.stints.length, 1);
  assert.equal(h6.stints[0].startPeriodId, 1);
  assert.equal(h6.stints[0].startClock, '5:00');
  assert.equal(h6.stints[0].endPeriodId, 2);
  assert.equal(h6.stints[0].endClock, '6:00');
  assert.equal(h6.stints[0].startSec, 300);
  assert.equal(h6.stints[0].endSec, 840);
  assert.equal(h6.stints[0].durationSec, 540);
  assert.equal(h6.stints[0].pointsFor, 2);
  assert.equal(h6.stints[0].pointsAgainst, 2);
  assert.equal(h6.stints[0].plusMinus, 0);
  assert.equal(h6.stints[0].pointsScored, 2);

  // h5 played TWO stints:
  // Stint 1: Q1 10:00 (0) -> Q1 5:00 (300), +3 (3-0)
  // Stint 2: Q2 6:00 (840) -> OT1 0:00 (2700) = 1860s, Team 4-5 -> -1 (Home scored Q4 +2, OT +2; Away scored Q3 +3, Q4 +2)
  const h5 = res.home.players.find((p) => p.personId === 'h5')!;
  assert.equal(h5.stints.length, 2);
  assert.equal(h5.stints[0].durationSec, 300);
  assert.equal(h5.stints[0].plusMinus, 3);
  assert.equal(h5.stints[1].durationSec, 1860);
  assert.equal(h5.stints[1].pointsFor, 4);
  assert.equal(h5.stints[1].pointsAgainst, 5);
  assert.equal(h5.stints[1].plusMinus, -1);
  assert.equal(h5.stints[1].pointsScored, 2);
  assert.equal(h5.totalSeconds, 2160);
  assert.equal(h5.plusMinus, 2);

  // Away period boundary sub at Q3 10:00: a5 closed cleanly at Q2 0:00 (1200), a6 opened at Q3 10:00 (1200)
  const a5 = res.away.players.find((p) => p.personId === 'a5')!;
  assert.equal(a5.stints[0].endSec, 1200);
  assert.equal(a5.stints[0].endPeriodId, 2);
  assert.equal(a5.stints[0].endClock, '0:00');
  const a6 = res.away.players.find((p) => p.personId === 'a6')!;
  assert.equal(a6.stints[0].startSec, 1200);
  assert.equal(a6.stints[0].startPeriodId, 3);
  assert.equal(a6.stints[0].startClock, '10:00');
  assert.equal(a6.totalSeconds, 1500); // Q3(600) + Q4(600) + OT(300)
  assert.equal(a6.points, 3);
});

test('reconciles missing sub-in from on-court events cleanly without crashing or creating 6-man overlaps', () => {
  const { homeRows, awayRows } = standardRosters(true);
  const { detail, pbpDetail } = makeFixtures({
    homeRows,
    awayRows,
    periods: [
      {
        periodId: 1,
        events: [
          {
            eventId: 'q1-1',
            periodId: 1,
            clock: 'PT05M00S',
            entityId: 'home',
            personId: 'h5',
            name: 'Jakob Lohr',
            eventType: '2pt',
            success: true,
            scores: { home: 2, away: 0 },
          },
        ],
      },
      {
        periodId: 2,
        events: [
          // Scorer forgot halftime/quarter sub (h5 out, h7 in).
          // At Q2 09:00 (t=660), h7 records a made 2PT!
          {
            eventId: 'q2-1',
            periodId: 2,
            clock: 'PT09M00S',
            entityId: 'home',
            personId: 'h7',
            name: 'Jonas Gstrein',
            eventType: '2pt',
            success: true,
            scores: { home: 4, away: 0 },
          },
          // At Q2 04:00 (t=960), h7 explicitly subs OUT and h5 explicitly subs IN
          // (proving h5 was the one who left before Q2 09:00!)
          {
            eventId: 'q2-2',
            periodId: 2,
            clock: 'PT04M00S',
            entityId: 'home',
            personId: 'h7',
            name: 'Jonas Gstrein',
            eventType: 'substitution',
            eventSubType: 'out',
            scores: { home: 4, away: 0 },
          },
          {
            eventId: 'q2-3',
            periodId: 2,
            clock: 'PT04M00S',
            entityId: 'home',
            personId: 'h5',
            name: 'Jakob Lohr',
            eventType: 'substitution',
            eventSubType: 'in',
            scores: { home: 4, away: 0 },
          },
        ],
      },
    ],
  });

  const res = analyzeGameRotations(detail, pbpDetail);
  assert.equal(res.hasSubstitutionData, true);

  const h7 = res.home.players.find((p) => p.personId === 'h7')!;
  assert.ok(h7);
  assert.equal(h7.stints.length, 1);
  assert.equal(h7.stints[0].startSec, 660);
  assert.equal(h7.stints[0].endSec, 960);
  assert.equal(h7.stints[0].durationSec, 300);
  assert.equal(h7.stints[0].pointsScored, 2);
  assert.equal(h7.stints[0].plusMinus, 2);

  // h5 should have been smoothly rotated out at t=660 and back in at t=960 (no overlapping stints!)
  const h5 = res.home.players.find((p) => p.personId === 'h5')!;
  assert.equal(h5.stints.length, 2);
  assert.equal(h5.stints[0].startSec, 0);
  assert.equal(h5.stints[0].endSec, 660);
  assert.equal(h5.stints[1].startSec, 960);
  assert.equal(h5.stints[1].endSec, 1200);
  assert.ok(h5.stints[0].endSec <= h5.stints[1].startSec);

  // All 5-man lineups remain exactly 5 players and total team lineup time = 1200s
  const totalLineupSec = res.home.lineups.reduce((s, u) => s + u.totalSeconds, 0);
  assert.equal(totalLineupSec, 1200);
  for (const unit of res.home.lineups) {
    assert.equal(unit.playerIds.length, 5);
  }
});

test('aggregates 5-man lineups across multiple separate stints and handles reversed same-clock sub order', () => {
  const { homeRows, awayRows } = standardRosters(true);
  const { detail, pbpDetail } = makeFixtures({
    homeRows,
    awayRows,
    periods: [
      {
        periodId: 1,
        events: [
          // Starting unit scores 6-0 over first 5:00 (0..300)
          {
            eventId: 'l1',
            periodId: 1,
            clock: 'PT07M00S',
            entityId: 'home',
            personId: 'h1',
            eventType: '3pt',
            success: true,
            scores: { home: 3, away: 0 },
          },
          {
            eventId: 'l2',
            periodId: 1,
            clock: 'PT05M30S',
            entityId: 'home',
            personId: 'h2',
            eventType: '3pt',
            success: true,
            scores: { home: 6, away: 0 },
          },
          // Reversed same-clock sub order at 05:00 (t=300): sub IN listed BEFORE sub OUT
          {
            eventId: 'l3',
            periodId: 1,
            clock: 'PT05M00S',
            entityId: 'home',
            personId: 'h6',
            eventType: 'substitution',
            eventSubType: 'in',
            scores: { home: 6, away: 0 },
          },
          {
            eventId: 'l4',
            periodId: 1,
            clock: 'PT05M00S',
            entityId: 'home',
            personId: 'h5',
            eventType: 'substitution',
            eventSubType: 'out',
            scores: { home: 6, away: 0 },
          },
          // Bench unit plays 3:00 (300..480) and is outscored 2-4 (-2)
          {
            eventId: 'l5',
            periodId: 1,
            clock: 'PT04M00S',
            entityId: 'away',
            personId: 'a1',
            eventType: '2pt',
            success: true,
            scores: { home: 6, away: 2 },
          },
          {
            eventId: 'l6',
            periodId: 1,
            clock: 'PT03M00S',
            entityId: 'home',
            personId: 'h6',
            eventType: '2pt',
            success: true,
            scores: { home: 8, away: 2 },
          },
          {
            eventId: 'l7',
            periodId: 1,
            clock: 'PT02M15S',
            entityId: 'away',
            personId: 'a2',
            eventType: '2pt',
            success: true,
            scores: { home: 8, away: 4 },
          },
          // Starting unit returns at 02:00 (t=480) and scores 4-0 over final 2:00 (480..600)
          {
            eventId: 'l8',
            periodId: 1,
            clock: 'PT02M00S',
            entityId: 'home',
            personId: 'h6',
            eventType: 'substitution',
            eventSubType: 'out',
            scores: { home: 8, away: 4 },
          },
          {
            eventId: 'l9',
            periodId: 1,
            clock: 'PT02M00S',
            entityId: 'home',
            personId: 'h5',
            eventType: 'substitution',
            eventSubType: 'in',
            scores: { home: 8, away: 4 },
          },
          {
            eventId: 'l10',
            periodId: 1,
            clock: 'PT00M40S',
            entityId: 'home',
            personId: 'h1',
            eventType: '2pt',
            success: true,
            scores: { home: 10, away: 4 },
          },
          {
            eventId: 'l11',
            periodId: 1,
            clock: 'PT00M15S',
            entityId: 'home',
            personId: 'h5',
            eventType: '2pt',
            success: true,
            scores: { home: 12, away: 4 },
          },
        ],
      },
    ],
  });

  const res = analyzeGameRotations(detail, pbpDetail);
  assert.equal(res.home.lineups.length, 2);

  // Starting 5 aggregated across 2 separate stints: 300s + 120s = 420s, 10-0 (+10)
  const startersUnit = res.home.lineups[0];
  assert.equal(startersUnit.totalSeconds, 420);
  assert.equal(startersUnit.stintCount, 2);
  assert.equal(startersUnit.pointsFor, 10);
  assert.equal(startersUnit.pointsAgainst, 0);
  assert.equal(startersUnit.plusMinus, 10);
  assert.equal(startersUnit.playerIds.length, 5);
  assert.equal(startersUnit.playerNames.length, 5);

  // Bench unit: 180s, 1 stint, 2-4 (-2)
  const benchUnit = res.home.lineups[1];
  assert.equal(benchUnit.totalSeconds, 180);
  assert.equal(benchUnit.stintCount, 1);
  assert.equal(benchUnit.pointsFor, 2);
  assert.equal(benchUnit.pointsAgainst, 4);
  assert.equal(benchUnit.plusMinus, -2);
});

test('infers starters from early Q1 events when box score omits starter flags', () => {
  const { homeRows, awayRows } = standardRosters(false);
  const { detail, pbpDetail } = makeFixtures({
    homeRows,
    awayRows,
    periods: [
      {
        periodId: 1,
        events: [
          { eventId: 's1', periodId: 1, clock: 'PT09M30S', entityId: 'home', personId: 'h1', eventType: '2pt', success: true, scores: { home: 2, away: 0 } },
          { eventId: 's2', periodId: 1, clock: 'PT09M10S', entityId: 'home', personId: 'h2', eventType: 'rebound', scores: { home: 2, away: 0 } },
          { eventId: 's3', periodId: 1, clock: 'PT08M40S', entityId: 'home', personId: 'h3', eventType: 'foul', scores: { home: 2, away: 0 } },
          { eventId: 's4', periodId: 1, clock: 'PT08M10S', entityId: 'home', personId: 'h4', eventType: 'steal', scores: { home: 2, away: 0 } },
          // h5 is subbed OUT at 06:00 before ever being subbed IN -> clearly started!
          { eventId: 's5', periodId: 1, clock: 'PT06M00S', entityId: 'home', personId: 'h5', eventType: 'substitution', eventSubType: 'out', scores: { home: 2, away: 0 } },
          { eventId: 's6', periodId: 1, clock: 'PT06M00S', entityId: 'home', personId: 'h6', eventType: 'substitution', eventSubType: 'in', scores: { home: 2, away: 0 } },
        ],
      },
    ],
  });

  const res = analyzeGameRotations(detail, pbpDetail);
  assert.equal(res.hasSubstitutionData, true);
  const h5 = res.home.players.find((p) => p.personId === 'h5')!;
  assert.equal(h5.starter, true);
  assert.equal(h5.stints[0].startSec, 0);
  assert.equal(h5.stints[0].endSec, 240);
  assert.equal(res.home.lineups.length, 2);
});

test('returns hasSubstitutionData: false cleanly when PBP has zero substitutions or is null', () => {
  const { homeRows, awayRows } = standardRosters(true);
  const { detail, pbpDetail } = makeFixtures({
    homeRows,
    awayRows,
    periods: [
      {
        periodId: 1,
        events: [
          {
            eventId: 'ns1',
            periodId: 1,
            clock: 'PT08M30S',
            entityId: 'home',
            personId: 'h1',
            eventType: '2pt',
            success: true,
            scores: { home: 2, away: 0 },
          },
          {
            eventId: 'ns2',
            periodId: 1,
            clock: 'PT07M00S',
            entityId: 'away',
            personId: 'a1',
            eventType: 'foul',
            scores: { home: 2, away: 0 },
          },
        ],
      },
    ],
  });

  const noSubRes = analyzeGameRotations(detail, pbpDetail);
  assert.equal(noSubRes.hasSubstitutionData, false);
  assert.equal(noSubRes.home.players.length, 0);
  assert.equal(noSubRes.away.players.length, 0);
  assert.equal(noSubRes.home.lineups.length, 0);
  assert.equal(noSubRes.away.lineups.length, 0);

  const nullPbpRes = analyzeGameRotations(detail, null);
  assert.equal(nullPbpRes.hasSubstitutionData, false);
  assert.equal(nullPbpRes.totalDuration, 0);

  assert.equal(formatDurationMmSs(385), '6:25');
  assert.equal(formatSignedPlusMinus(7), '+7');
  assert.equal(formatSignedPlusMinus(-3), '-3');
  assert.equal(formatSignedPlusMinus(0), '0');
});

test('clamps live in-progress periods, filters <30s cameos, and handles missing sub-out overflow', () => {
  const { homeRows, awayRows } = standardRosters(true);
  const { detail, pbpDetail } = makeFixtures({
    homeRows,
    awayRows,
    periods: [
      {
        periodId: 1,
        ended: false, // live period currently at 06:00 remaining (t=240)
        events: [
          // Starters play 0..220 (220s >= 30s)
          {
            eventId: 'live-1',
            periodId: 1,
            clock: 'PT06M20S',
            entityId: 'home',
            personId: 'h1',
            eventType: '2pt',
            success: true,
            // No scores map -> exercises made-shot score fallback
          },
          // Sub h6 IN without a logged sub OUT for h5 at 06:20 (t=220)
          {
            eventId: 'live-2',
            periodId: 1,
            clock: 'PT06M20S',
            entityId: 'home',
            personId: 'h6',
            eventType: 'substitution',
            eventSubType: 'in',
          },
          // Last event in live period at 06:00 (t=240) -> 20s cameo (<30s)
          {
            eventId: 'live-3',
            periodId: 1,
            clock: 'PT06M00S',
            entityId: 'home',
            personId: 'h6',
            eventType: '3pt',
            success: true,
          },
        ],
      },
    ],
  });

  const res = analyzeGameRotations(detail, pbpDetail);
  assert.equal(res.hasSubstitutionData, true);
  // Live period should clamp stints at t=240, not fake 600s
  const h1 = res.home.players.find((p) => p.personId === 'h1')!;
  assert.equal(h1.totalSeconds, 240);
  assert.equal(h1.points, 2);
  assert.equal(h1.plusMinus, 5); // 2 + 3 from shot fallback

  const h6 = res.home.players.find((p) => p.personId === 'h6')!;
  assert.equal(h6.totalSeconds, 20);
  assert.equal(h6.points, 3);
  assert.equal(h6.plusMinus, 3);

  // Only the >=30s starting unit (220s) should appear; the 20s cameo lineup is filtered out
  assert.equal(res.home.lineups.length, 1);
  assert.equal(res.home.lineups[0].totalSeconds, 220);
  assert.equal(res.home.lineups[0].playerIds.length, 5);
});
