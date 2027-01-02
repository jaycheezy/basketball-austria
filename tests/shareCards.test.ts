import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFinalScoreCardData } from '../src/finalScoreCardMetrics';
import { renderFinalScoreCard } from '../src/finalScoreCardRenderer';
import { buildPlayerSeasonCardData } from '../src/seasonCardMetrics';
import { renderPlayerSeasonCard } from '../src/seasonCardRenderer';
import { DEFAULT_LEAGUE_BASELINE, type NormalizedShot } from '../src/shotZones';
import type { FixtureDetailData, PersonDetailData } from '../src/types';

function createMockCanvasContext(): {
  ctx: CanvasRenderingContext2D;
  drawCalls: number;
  nanErrors: string[];
} {
  let drawCalls = 0;
  const nanErrors: string[] = [];
  const checkNums = (op: string, args: unknown[]) => {
    for (const a of args) {
      if (typeof a === 'number' && !Number.isFinite(a)) {
        nanErrors.push(`${op}(${args.join(',')})`);
      }
    }
  };
  const mockGrad = { addColorStop: () => {} };
  const handler: ProxyHandler<Record<string, unknown>> = {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      if (prop === 'measureText') {
        return (text: string) => ({ width: String(text).length * 14 });
      }
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return (...args: unknown[]) => {
          checkNums(String(prop), args);
          return mockGrad;
        };
      }
      return (...args: unknown[]) => {
        drawCalls += 1;
        checkNums(String(prop), args);
      };
    },
    set(target, prop, value) {
      target[prop as string] = value;
      return true;
    },
  };
  const ctx = new Proxy({}, handler) as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    get drawCalls() {
      return drawCalls;
    },
    nanErrors,
  };
}

function makeFinishedFixtureDetail(awayWins = false): FixtureDetailData {
  const homeScore = awayWins ? 81 : 91;
  const awayScore = awayWins ? 86 : 84;
  return {
    fixture: {
      fixtureId: 'fx-100',
      competitionName: 'win2day BSL',
      startTimeLocal: '2026-01-18T18:00:00+01:00',
      status: 'COMPLETE',
      venue: 'Sporthalle Oberwart',
      profile: { numberOfPeriods: 4, periodLength: 10, overtimeLength: 5 },
      competitors: [
        {
          entityId: 'home-1',
          name: 'UNGER STEEL Gunners Oberwart',
          code: 'OBW',
          isHome: true,
          score: homeScore,
          colors: { primary: '#16a34a' },
          logo: 'https://example.com/obw.png',
        },
        {
          entityId: 'away-1',
          name: 'Hefte Helfen Bulls Kapfenberg',
          code: 'KBG',
          isHome: false,
          score: awayScore,
          colors: { primary: '#eab308' },
          logo: 'https://example.com/kbg.png',
        },
      ],
    },
    periodData: [
      { periodId: 1, started: true, ended: true, teamScore: { 'home-1': 24, 'away-1': 21 } },
      { periodId: 2, started: true, ended: true, teamScore: { 'home-1': 21, 'away-1': 22 } },
      { periodId: 3, started: true, ended: true, teamScore: { 'home-1': 26, 'away-1': 19 } },
      { periodId: 4, started: true, ended: true, teamScore: { 'home-1': awayWins ? 10 : 20, 'away-1': awayWins ? 24 : 22 } },
    ],
    statistics: {
      data: {
        base: {
          home: {
            entity: {
              points: homeScore,
              pointsTwoMade: 24,
              pointsTwoAttempted: 40,
              pointsThreeMade: 10,
              pointsThreeAttempted: 24,
              freeThrowsMade: 13,
              freeThrowsAttempted: 16,
              reboundsOffensive: 12,
              reboundsDefensive: 26,
              turnovers: 9,
            },
            persons: [
              {
                rows: [
                  {
                    personId: 'p-allen',
                    personName: 'Robert Allen',
                    bib: '11',
                    starter: true,
                    participated: true,
                    personImage: 'https://example.com/allen.jpg',
                    statistics: {
                      points: 27,
                      rebounds: 9,
                      assists: 5,
                      efficiency: 31,
                    },
                  },
                  {
                    personId: 'p-knessl',
                    personName: 'Jonathan Knessl',
                    bib: '7',
                    starter: true,
                    participated: true,
                    statistics: { points: 14, rebounds: 3, assists: 4, efficiency: 16 },
                  },
                ],
              },
            ],
          },
          away: {
            entity: {
              points: awayScore,
              pointsTwoMade: 20,
              pointsTwoAttempted: 42,
              pointsThreeMade: 9,
              pointsThreeAttempted: 26,
              freeThrowsMade: 17,
              freeThrowsAttempted: 22,
              reboundsOffensive: 8,
              reboundsDefensive: 22,
              turnovers: 15,
            },
            persons: [
              {
                rows: [
                  {
                    personId: 'p-krstic',
                    personName: 'Nemanja Krstic',
                    bib: '9',
                    starter: true,
                    participated: true,
                    statistics: { points: 24, rebounds: 7, assists: 6, efficiency: 28 },
                  },
                ],
              },
            ],
          },
        },
      },
    },
  };
}

function makePbpDetail(): FixtureDetailData {
  return {
    fixture: makeFinishedFixtureDetail(false).fixture,
    periodData: [
      {
        periodId: 1,
        started: true,
        ended: true,
        durationMinutes: 10,
        elapsedMinutesBeforePeriod: 0,
        events: [
          {
            eventId: 'e1',
            eventType: '2pt',
            success: true,
            clock: 'PT09M10S',
            entityId: 'home-1',
            personId: 'p-allen',
            name: 'Robert Allen',
            x: 8,
            y: 50,
            scores: { 'home-1': 2, 'away-1': 0 },
          },
          {
            eventId: 'e2',
            eventType: '3pt',
            success: true,
            clock: 'PT07M30S',
            entityId: 'away-1',
            personId: 'p-krstic',
            name: 'Nemanja Krstic',
            x: 28,
            y: 12,
            scores: { 'home-1': 2, 'away-1': 3 },
          },
        ],
      },
      {
        periodId: 3,
        started: true,
        ended: true,
        durationMinutes: 10,
        elapsedMinutesBeforePeriod: 20,
        events: [
          {
            eventId: 'e3',
            eventType: '3pt',
            success: true,
            clock: 'PT02M00S',
            entityId: 'home-1',
            personId: 'p-allen',
            name: 'Robert Allen',
            x: 26,
            y: 90,
            scores: { 'home-1': 71, 'away-1': 60 },
          },
        ],
      },
      {
        periodId: 4,
        started: true,
        ended: true,
        durationMinutes: 10,
        elapsedMinutesBeforePeriod: 30,
        events: [
          {
            eventId: 'e4',
            eventType: '2pt',
            success: false,
            clock: 'PT01M10S',
            entityId: 'home-1',
            personId: 'p-allen',
            name: 'Robert Allen',
            x: 15,
            y: 44,
            scores: { 'home-1': 91, 'away-1': 84 },
          },
        ],
      },
    ],
  };
}

test('buildFinalScoreCardData orders winner on top, computes flow max lead, MVP shots & Four Factors', () => {
  const detail = makeFinishedFixtureDetail(false);
  const pbp = makePbpDetail();

  const cardDe = buildFinalScoreCardData({
    detail,
    pbpDetail: pbp,
    standingsByEntity: {
      'home-1': {
        entityId: 'home-1',
        name: 'Gunners',
        position: 1,
        results: { played: 19, wins: 16, losses: 3, points: 32 },
      },
      'away-1': {
        entityId: 'away-1',
        name: 'Bulls',
        position: 5,
        results: { played: 19, wins: 11, losses: 8, points: 22 },
      },
    },
    lang: 'de',
  });

  assert.ok(cardDe);
  assert.equal(cardDe.statusPill, 'ENDERGEBNIS');
  assert.equal(cardDe.topTeam.code, 'OBW');
  assert.equal(cardDe.topTeam.isWinner, true);
  assert.equal(cardDe.topTeam.record, '16-3');
  assert.equal(cardDe.topTeam.shortName, 'Gunners Oberwart');
  assert.equal(cardDe.bottomTeam.code, 'KBG');
  assert.equal(cardDe.bottomTeam.isWinner, false);
  assert.equal(cardDe.quarters.length, 4);
  assert.equal(cardDe.quarters[2].topScore, 26);
  assert.equal(cardDe.quarters[2].bottomScore, 19);

  // Flow stats
  assert.ok(cardDe.flow);
  assert.equal(cardDe.flow.maxTopLead, 11);
  assert.equal(cardDe.flow.maxBottomLead, 1);
  assert.equal(cardDe.flow.leadChanges, 2);

  // Winning team MVP + embedded shots
  assert.ok(cardDe.mvp);
  assert.equal(cardDe.mvp.personId, 'p-allen');
  assert.equal(cardDe.mvp.points, 27);
  assert.equal(cardDe.mvp.efficiency, 31);
  assert.equal(cardDe.mvp.shots.length, 3);

  // Four Factors (lower TOV% is better for topTeam)
  const tov = cardDe.fourFactors.find((f) => f.key === 'tov');
  const efg = cardDe.fourFactors.find((f) => f.key === 'efg');
  assert.ok(tov && efg);
  assert.equal(tov.topBetter, true);
  assert.equal(efg.topBetter, true);
});

test('buildFinalScoreCardData puts away team on top when away team wins and localizes EN labels', () => {
  const detail = makeFinishedFixtureDetail(true);
  const cardEn = buildFinalScoreCardData({ detail, lang: 'en' });
  assert.ok(cardEn);
  assert.equal(cardEn.statusPill, 'FINAL SCORE');
  assert.equal(cardEn.topTeam.code, 'KBG');
  assert.equal(cardEn.topTeam.isWinner, true);
  assert.equal(cardEn.bottomTeam.code, 'OBW');
  assert.equal(cardEn.quarters[3].topScore, 24);
  assert.equal(cardEn.quarters[3].bottomScore, 10);
  // MVP comes from the winning away team
  assert.equal(cardEn.mvp?.personId, 'p-krstic');
  // Without PBP, flow gracefully returns null
  assert.equal(cardEn.flow, null);
});

function makeShot(
  id: string,
  svgX: number,
  svgY: number,
  made: boolean,
  isThree: boolean
): NormalizedShot {
  return {
    eventId: id,
    entityId: 'swg',
    personId: 'p-df',
    name: 'Daniel Friedrich',
    made,
    isThree,
    periodId: 1,
    svgX,
    svgY,
  };
}

function makePersonDetails(): { logDetail: PersonDetailData; statsDetail: PersonDetailData } {
  const person: PersonDetailData['person'] = {
    id: 'p-df',
    name: 'Daniel Friedrich',
    bib: '5',
    teamId: 'swg',
    teamName: 'Raiffeisen Swans Gmunden',
    teamImage: 'https://example.com/swg.png',
    imageURL: 'https://example.com/df.jpg',
    colors: { primary: '#2563eb' },
    info: [{ key: 'position', value: 'PG' }],
    averages: [
      { key: 'pointsPerGame', name: 'PPG', value: 16.8 },
      { key: 'reboundsPerGame', name: 'RPG', value: 4.1 },
      { key: 'assistsPerGame', name: 'APG', value: 6.4 },
    ],
  };

  const logDetail: PersonDetailData = {
    person,
    log: {
      activeSeason: 's-2627',
      competitions: {
        bsl: {
          name: 'win2day BSL',
          seasons: [{ seasonId: 's-2627', nameLocal: '2026/27' }],
        },
      },
      headers: [],
      rows: Array.from({ length: 18 }, (_, i) => ({
        date: `2026-10-${String(i + 1).padStart(2, '0')}`,
        entityId: 'opp',
        name: 'Opponent',
        score: '86-80',
        result: { value: 'W' },
        statistics: [],
      })),
    },
  };

  const statsDetail: PersonDetailData = {
    person,
    statistics: {
      headers: [
        { key: 'minutesPerGame', name: 'MPG' },
        { key: 'pointsPerGame', name: 'PPG' },
        { key: 'pointsTwoMade', name: '2PM' },
        { key: 'pointsTwoAttempted', name: '2PA' },
        { key: 'pointsThreeMade', name: '3PM' },
        { key: 'pointsThreeAttempted', name: '3PA' },
        { key: 'pointsThreePercentage', name: '3P%' },
        { key: 'freeThrowsMade', name: 'FTM' },
        { key: 'freeThrowsAttempted', name: 'FTA' },
        { key: 'assists', name: 'AST' },
        { key: 'turnovers', name: 'TOV' },
        { key: 'efficiencyPerGame', name: 'EFF' },
      ],
      rows: [
        {
          seasonName: '2026/27',
          team: { id: 'swg', name: 'Raiffeisen Swans Gmunden' },
          statistics: ['PT31M00S', 16.8, 52, 90, 42, 102, 41.2, 72, 82, 115, 40, 20.1],
        },
      ],
    },
  };

  return { logDetail, statsDetail };
}

test('buildPlayerSeasonCardData produces dense hex mode, efficiency strip, callouts & 100% shot diet', () => {
  const { logDetail, statsDetail } = makePersonDetails();
  // Create 20 shots spread across 6 distinct court areas -> triggers hex mode
  const shots: NormalizedShot[] = [
    // Hot Rim (5/6)
    makeShot('r1', 75, 16, true, false),
    makeShot('r2', 74, 18, true, false),
    makeShot('r3', 76, 17, true, false),
    makeShot('r4', 75, 19, true, false),
    makeShot('r5', 73, 16, true, false),
    makeShot('r6', 77, 16, false, false),
    // Hot Left Corner 3 (4/6)
    makeShot('c1', 4, 14, true, true),
    makeShot('c2', 5, 16, true, true),
    makeShot('c3', 4, 20, true, true),
    makeShot('c4', 5, 12, true, true),
    makeShot('c5', 4, 18, false, true),
    makeShot('c6', 6, 22, false, true),
    // Mid-range (1/3)
    makeShot('m1', 30, 45, true, false),
    makeShot('m2', 120, 45, false, false),
    makeShot('m3', 75, 68, false, false),
    // Wing / Top 3s (3/5)
    makeShot('w1', 25, 82, true, true),
    makeShot('w2', 125, 82, true, true),
    makeShot('w3', 75, 88, true, true),
    makeShot('w4', 28, 78, false, true),
    makeShot('w5', 120, 80, false, true),
  ];

  const card = buildPlayerSeasonCardData({
    personDetail: logDetail,
    statisticsDetail: statsDetail,
    shots,
    baseline: { ...DEFAULT_LEAGUE_BASELINE, isEmpirical: true, source: 'league', sampleShots: 2400 },
    leagueShortName: 'BSL',
    lang: 'en',
  });

  assert.ok(card);
  assert.equal(card.gamesPlayed, 18);
  assert.equal(card.position, 'PG');
  assert.equal(card.ppg, '16.8');
  assert.equal(card.rpg, '4.1');
  assert.equal(card.apg, '6.4');
  assert.equal(card.useHexMap, true);
  assert.equal(card.comparatorShortLabel, 'BSL AVG');
  assert.ok(card.efficiencyStrip.some((s) => s.includes('TS%')));
  assert.ok(card.efficiencyStrip.some((s) => s.includes('41.2% 3P%')));
  assert.ok(card.efficiencyStrip.some((s) => s.includes('20.1 EFF')));
  assert.ok(card.efficiencyStrip.some((s) => s.includes('AST/TO')));
  assert.equal(card.callouts.length, 2);
  assert.equal(card.diet.rimPct + card.diet.midPct + card.diet.threePct, 100);
});

test('buildPlayerSeasonCardData falls back cleanly to dot mode for low-sample players and DE labels', () => {
  const { logDetail } = makePersonDetails();
  const fewShots: NormalizedShot[] = [
    makeShot('s1', 75, 16, true, false),
    makeShot('s2', 5, 15, true, true),
    makeShot('s3', 75, 88, false, true),
  ];

  const cardDe = buildPlayerSeasonCardData({
    personDetail: logDetail,
    shots: fewShots,
    baseline: DEFAULT_LEAGUE_BASELINE,
    leagueShortName: 'BSL',
    lang: 'de',
  });

  assert.ok(cardDe);
  assert.equal(cardDe.useHexMap, false);
  assert.equal(cardDe.comparatorShortLabel, 'FIBA Ø');
  assert.equal(cardDe.diet.rimPct + cardDe.diet.midPct + cardDe.diet.threePct, 100);
  // Falls back to shot summary efficiency strip when statisticsDetail isn't loaded
  assert.ok(cardDe.efficiencyStrip.some((s) => s.includes('eFG%')));
});

test('renderFinalScoreCard (9:16 & 4:5) and renderPlayerSeasonCard (hex & dot) execute cleanly with zero NaN coordinates', () => {
  const detail = makeFinishedFixtureDetail(false);
  const pbp = makePbpDetail();
  const finalData = buildFinalScoreCardData({ detail, pbpDetail: pbp, lang: 'de' });
  assert.ok(finalData);

  for (const aspect of ['9:16', '4:5'] as const) {
    const mock = createMockCanvasContext();
    renderFinalScoreCard(mock.ctx, finalData, { aspect, lang: 'de' });
    assert.ok(mock.drawCalls > 80, `Expected rich canvas rendering for ${aspect}`);
    assert.deepEqual(mock.nanErrors, [], `Found NaN canvas coords in ${aspect}`);
  }

  const { logDetail, statsDetail } = makePersonDetails();
  const manyShots: NormalizedShot[] = Array.from({ length: 18 }, (_, i) =>
    makeShot(`h${i}`, 12 + (i % 6) * 24, 16 + Math.floor(i / 6) * 28, i % 2 === 0, i % 3 === 0)
  );
  const hexData = buildPlayerSeasonCardData({
    personDetail: logDetail,
    statisticsDetail: statsDetail,
    shots: manyShots,
    baseline: DEFAULT_LEAGUE_BASELINE,
    leagueShortName: 'BSL',
    lang: 'en',
  });
  assert.ok(hexData && hexData.useHexMap);
  const mockHex = createMockCanvasContext();
  renderPlayerSeasonCard(mockHex.ctx, hexData, { lang: 'en' });
  assert.ok(mockHex.drawCalls > 80);
  assert.deepEqual(mockHex.nanErrors, []);

  const dotData = buildPlayerSeasonCardData({
    personDetail: logDetail,
    shots: manyShots.slice(0, 4),
    baseline: DEFAULT_LEAGUE_BASELINE,
    leagueShortName: 'BSL',
    lang: 'de',
  });
  assert.ok(dotData && !dotData.useHexMap);
  const mockDot = createMockCanvasContext();
  renderPlayerSeasonCard(mockDot.ctx, dotData, { lang: 'de' });
  assert.ok(mockDot.drawCalls > 60);
  assert.deepEqual(mockDot.nanErrors, []);
});
