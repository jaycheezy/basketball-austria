import {
  buildPlayerGameCardData,
  recommendGameCard,
  type GameCardRecommendation,
  type PlayerGameCardData,
} from '../gameCardMetrics';
import type { GameCardVariant } from '../gameCardRenderer';
import { DEFAULT_LEAGUE_BASELINE, type NormalizedShot } from '../shotZones';
import type {
  Competitor,
  FixtureDetailData,
  PlayByPlayEvent,
  PlayerBoxRow,
} from '../types';

export type DevPresetId = 'signature' | 'edgeCases' | 'emptyPbp';

export interface DevCardFixture {
  id: string;
  label: string;
  variant: GameCardVariant;
  player: PlayerBoxRow;
  team: Competitor;
  opp: Competitor;
  fixtureDetail: FixtureDetailData;
  pbpDetail: FixtureDetailData | null;
  recommendation: GameCardRecommendation;
  cardData: PlayerGameCardData;
  leagueName: string;
  leagueShortName: string;
}

function makeCompetitor(overrides: Partial<Competitor>): Competitor {
  return {
    entityId: 'team-home',
    name: 'Raiffeisen Flyers Wels',
    code: 'WELS',
    isHome: true,
    score: 92,
    colors: { primary: '#e13b2d' },
    ...overrides,
  };
}

function makeTakeoverScenario(preset: DevPresetId): DevCardFixture {
  const isEdge = preset === 'edgeCases';
  const home = makeCompetitor({
    entityId: 'wels',
    name: 'Raiffeisen Flyers Wels',
    code: 'WELS',
    isHome: true,
    score: isEdge ? 88 : 92,
    colors: { primary: '#e13b2d' },
  });
  const away = makeCompetitor({
    entityId: 'gmunden',
    name: 'Raiffeisen Swans Gmunden',
    code: 'GMU',
    isHome: false,
    score: isEdge ? 84 : 85,
    colors: { primary: '#2563eb' },
  });

  // Edge case: Heroic 27-pt losing-team Takeover in an OT 4-pt nail-biter with long name
  const team = isEdge ? away : home;
  const opp = isEdge ? home : away;

  const player: PlayerBoxRow = {
    personId: 'dev-takeover-1',
    personName: isEdge ? 'Alexander-Maximilian Krenn-Vuckovic' : 'Zach Laput',
    bib: isEdge ? '23' : '3',
    position: 'G',
    entityId: team.entityId,
    starter: true,
    participated: true,
    statistics: isEdge
      ? {
          minutes: 'PT41M18S',
          points: 27,
          rebounds: 6,
          assists: 4,
          steals: 2,
          blocks: 0,
          turnovers: 2,
          plusMinus: -2,
          efficiency: 26,
          pointsTwoMade: 7,
          pointsTwoAttempted: 12,
          pointsThreeMade: 3,
          pointsThreeAttempted: 7,
          freeThrowsMade: 4,
          freeThrowsAttempted: 5,
        }
      : {
          minutes: 'PT33M42S',
          points: 28,
          rebounds: 7,
          assists: 5,
          steals: 2,
          blocks: 0,
          turnovers: 2,
          plusMinus: 14,
          efficiency: 31,
          pointsTwoMade: 6,
          pointsTwoAttempted: 9,
          pointsThreeMade: 4,
          pointsThreeAttempted: 7,
          freeThrowsMade: 4,
          freeThrowsAttempted: 5,
        },
  };

  const pid = player.personId;
  const tid = team.entityId;
  const oid = opp.entityId;

  const periods: FixtureDetailData['periodData'] = [
    {
      periodId: 1,
      started: true,
      durationMinutes: 10,
      elapsedMinutesBeforePeriod: 0,
      events: [
        { eventId: 't-o1', periodId: 1, clock: 'PT8M30S', entityId: oid, personId: 'o1', eventType: '3pt', success: true, scores: { [tid]: 2, [oid]: 7 } },
        { eventId: 't-1', periodId: 1, clock: 'PT7M10S', entityId: tid, personId: pid, eventType: '2pt', eventSubType: 'drivingLayup', success: true, x: 9, y: 47, scores: { [tid]: 6, [oid]: 7 } },
        { eventId: 't-m1', periodId: 1, clock: 'PT5M20S', entityId: tid, personId: pid, eventType: '3pt', success: false, x: 28, y: 20 },
        { eventId: 't-ft1', periodId: 1, clock: 'PT3M12S', entityId: tid, personId: pid, eventType: 'freeThrow', success: true, scores: { [tid]: 14, [oid]: 16 } },
        { eventId: 't-ft2', periodId: 1, clock: 'PT3M12S', entityId: tid, personId: pid, eventType: 'freeThrow', success: true, scores: { [tid]: 15, [oid]: 16 } },
      ],
    },
    {
      periodId: 2,
      started: true,
      durationMinutes: 10,
      elapsedMinutesBeforePeriod: 10,
      events: [
        { eventId: 't-o2', periodId: 2, clock: 'PT8M00S', entityId: oid, personId: 'o2', eventType: '2pt', success: true, scores: { [tid]: 24, [oid]: 31 } },
        { eventId: 't-2', periodId: 2, clock: 'PT6M15S', entityId: tid, personId: pid, eventType: '3pt', eventSubType: 'jumpShot', success: true, x: 8, y: 4, scores: { [tid]: 29, [oid]: 31 } },
        { eventId: 't-3', periodId: 2, clock: 'PT3M40S', entityId: tid, personId: pid, eventType: '2pt', eventSubType: 'floater', success: true, x: 14, y: 54, scores: { [tid]: 37, [oid]: 35 } },
        { eventId: 't-m2', periodId: 2, clock: 'PT1M10S', entityId: tid, personId: pid, eventType: '2pt', success: false, x: 19, y: 66 },
        { eventId: 't-4', periodId: 2, clock: 'PT0M28S', entityId: tid, personId: pid, eventType: 'freeThrow', success: true, scores: { [tid]: 42, [oid]: 41 } },
      ],
    },
    {
      periodId: 3,
      started: true,
      durationMinutes: 10,
      elapsedMinutesBeforePeriod: 20,
      events: [
        { eventId: 't-5', periodId: 3, clock: 'PT8M40S', entityId: tid, personId: pid, eventType: '3pt', eventSubType: 'pullUpJumpShot', success: true, x: 29, y: 76, scores: { [tid]: 50, [oid]: 45 } },
        { eventId: 't-6', periodId: 3, clock: 'PT6M18S', entityId: tid, personId: pid, eventType: '2pt', eventSubType: 'drivingLayup', success: true, x: 7, y: 52, scores: { [tid]: 56, [oid]: 47 } },
        { eventId: 't-7', periodId: 3, clock: 'PT4M05S', entityId: tid, personId: pid, eventType: '3pt', eventSubType: 'jumpShot', success: true, x: 27, y: 24, scores: { [tid]: 63, [oid]: 51 } },
        { eventId: 't-m3', periodId: 3, clock: 'PT2M15S', entityId: tid, personId: pid, eventType: '3pt', success: false, x: 26, y: 84 },
        { eventId: 't-8', periodId: 3, clock: 'PT0M52S', entityId: tid, personId: pid, eventType: '2pt', eventSubType: 'jumpShot', success: true, x: 17, y: 34, scores: { [tid]: 69, [oid]: 58 } },
        { eventId: 't-ft3', periodId: 3, clock: 'PT0M11S', entityId: tid, personId: pid, eventType: 'freeThrow', success: true, scores: { [tid]: 70, [oid]: 60 } },
      ],
    },
    {
      periodId: 4,
      started: true,
      durationMinutes: 10,
      elapsedMinutesBeforePeriod: 30,
      events: [
        { eventId: 't-o4', periodId: 4, clock: 'PT4M20S', entityId: oid, personId: 'o1', eventType: '3pt', success: true, scores: { [tid]: 76, [oid]: 77 } },
        { eventId: 't-9', periodId: 4, clock: 'PT3M10S', entityId: tid, personId: pid, eventType: '2pt', eventSubType: 'drivingLayup', success: true, x: 8, y: 48, scores: { [tid]: 78, [oid]: 77 } },
        { eventId: 't-m4', periodId: 4, clock: 'PT2M05S', entityId: tid, personId: pid, eventType: '2pt', success: false, x: 12, y: 58 },
        { eventId: 't-10', periodId: 4, clock: 'PT1M12S', entityId: tid, personId: pid, eventType: isEdge ? '2pt' : '3pt', eventSubType: isEdge ? 'fadeaway' : 'stepBackJumpShot', success: true, x: isEdge ? 19 : 28, y: isEdge ? 68 : 77, scores: { [tid]: isEdge ? 80 : 85, [oid]: isEdge ? 79 : 83 } },
        { eventId: 't-11', periodId: 4, clock: 'PT0M24S', entityId: tid, personId: pid, eventType: '2pt', eventSubType: 'drivingLayup', success: true, x: 7, y: 49, scores: { [tid]: isEdge ? 82 : 90, [oid]: isEdge ? 82 : 85 } },
      ],
    },
  ];

  if (isEdge) {
    periods.push({
      periodId: 5,
      started: true,
      isOvertime: true,
      durationMinutes: 5,
      elapsedMinutesBeforePeriod: 40,
      events: [
        { eventId: 't-ot1', periodId: 5, clock: 'PT3M15S', entityId: tid, personId: pid, eventType: '2pt', eventSubType: 'pullUpJumpShot', success: true, x: 16, y: 38, scores: { [tid]: 84, [oid]: 83 } },
        { eventId: 't-ot2', periodId: 5, clock: 'PT0M45S', entityId: oid, personId: 'o1', eventType: '3pt', success: true, scores: { [tid]: 84, [oid]: 88 } },
      ],
    });
  }

  const fixtureDetail: FixtureDetailData = {
    fixture: {
      fixtureId: `dev-fx-takeover-${preset}`,
      status: 'CONFIRMED',
      startTimeLocal: '2026-12-28T19:00:00+01:00',
      competitors: [home, away],
    },
    periodData: periods,
  };

  const pbpDetail = preset === 'emptyPbp' ? null : fixtureDetail;
  const recommendation =
    recommendGameCard({
      player,
      team,
      opp,
      teamTopPoints: player.statistics.points ?? 0,
      pbpDetail,
      alwaysReturn: true,
    }) || {
      variant: 'takeover',
      reason: `${player.statistics.points ?? 0} PTS`,
      badgeLabel: 'Takeover',
      earned: true,
    };

  const cardData = buildPlayerGameCardData({
    player,
    team,
    fixtureDetail,
    pbpDetail,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
    leagueBaseline: DEFAULT_LEAGUE_BASELINE,
  });

  return {
    id: `takeover-${preset}`,
    label: 'Game Takeover',
    variant: 'takeover',
    player,
    team,
    opp,
    fixtureDetail,
    pbpDetail,
    recommendation: { ...recommendation, variant: 'takeover', badgeLabel: 'Takeover' },
    cardData,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
  };
}

function makeShotCastScenario(preset: DevPresetId): DevCardFixture {
  const isEdge = preset === 'edgeCases';
  const home = makeCompetitor({
    entityId: 'graz',
    name: 'UBSC Raiffeisen Graz',
    code: 'GRA',
    isHome: true,
    score: 79,
    colors: { primary: '#d97706' },
  });
  const away = makeCompetitor({
    entityId: 'wels',
    name: 'Raiffeisen Flyers Wels',
    code: 'WEL',
    isHome: false,
    score: 103,
    colors: { primary: '#e13b2d' },
  });

  // Edge case: 0-for-0 3PT slasher & mid-range scorer (verifies smart 2PT jumper arcs + rim rings!)
  const player: PlayerBoxRow = {
    personId: 'dev-shotcast-1',
    personName: isEdge ? 'Lukas Schartmüller' : 'Dragan Bjeletic',
    bib: isEdge ? '14' : '0',
    position: isEdge ? 'SF' : 'PF',
    entityId: away.entityId,
    starter: true,
    participated: true,
    statistics: isEdge
      ? {
          minutes: 'PT27M05S',
          points: 20,
          rebounds: 5,
          assists: 4,
          steals: 1,
          blocks: 0,
          turnovers: 1,
          plusMinus: 13,
          efficiency: 22,
          pointsTwoMade: 9,
          pointsTwoAttempted: 12,
          pointsThreeMade: 0,
          pointsThreeAttempted: 0,
          freeThrowsMade: 2,
          freeThrowsAttempted: 2,
        }
      : {
          minutes: 'PT28M44S',
          points: 19,
          rebounds: 7,
          assists: 3,
          steals: 1,
          blocks: 0,
          turnovers: 1,
          plusMinus: 11,
          efficiency: 24,
          pointsTwoMade: 2,
          pointsTwoAttempted: 3,
          pointsThreeMade: 5,
          pointsThreeAttempted: 7,
          freeThrowsMade: 0,
          freeThrowsAttempted: 0,
        },
  };

  const events: PlayByPlayEvent[] = isEdge
    ? [
        { eventId: 'sc-e1', periodId: 1, clock: 'PT8M10S', entityId: away.entityId, personId: player.personId, eventType: '2pt', success: true, x: 8, y: 50 },
        { eventId: 'sc-e2', periodId: 1, clock: 'PT5M30S', entityId: away.entityId, personId: player.personId, eventType: '2pt', success: true, x: 13, y: 38 },
        { eventId: 'sc-e3', periodId: 2, clock: 'PT7M20S', entityId: away.entityId, personId: player.personId, eventType: '2pt', success: true, x: 16, y: 63 },
        { eventId: 'sc-e4', periodId: 2, clock: 'PT4M00S', entityId: away.entityId, personId: player.personId, eventType: '2pt', success: false, x: 18, y: 42 },
        { eventId: 'sc-e5', periodId: 3, clock: 'PT6M40S', entityId: away.entityId, personId: player.personId, eventType: '2pt', success: true, x: 9, y: 54 },
        { eventId: 'sc-e6', periodId: 3, clock: 'PT2M15S', entityId: away.entityId, personId: player.personId, eventType: '2pt', success: true, x: 19, y: 26 },
        { eventId: 'sc-e7', periodId: 4, clock: 'PT4M10S', entityId: away.entityId, personId: player.personId, eventType: '2pt', success: true, x: 11, y: 45 },
        { eventId: 'sc-em1', periodId: 2, clock: 'PT2M00S', entityId: away.entityId, personId: 'mate-1', eventType: '3pt', success: true, x: 27, y: 18 },
        { eventId: 'sc-ea1', periodId: 2, clock: 'PT2M00S', entityId: away.entityId, personId: player.personId, eventType: 'assist' },
      ]
    : [
        { eventId: 'sc-1', periodId: 1, clock: 'PT8M45S', entityId: away.entityId, personId: player.personId, eventType: '3pt', success: true, x: 28, y: 22 },
        { eventId: 'sc-2', periodId: 1, clock: 'PT5M12S', entityId: away.entityId, personId: player.personId, eventType: '3pt', success: true, x: 29, y: 36 },
        { eventId: 'sc-3', periodId: 2, clock: 'PT7M30S', entityId: away.entityId, personId: player.personId, eventType: '2pt', success: true, x: 9, y: 46 },
        { eventId: 'sc-4', periodId: 2, clock: 'PT3M18S', entityId: away.entityId, personId: player.personId, eventType: '3pt', success: false, x: 27, y: 78 },
        { eventId: 'sc-5', periodId: 3, clock: 'PT8M05S', entityId: away.entityId, personId: player.personId, eventType: '3pt', success: true, x: 6, y: 95 },
        { eventId: 'sc-6', periodId: 3, clock: 'PT4M42S', entityId: away.entityId, personId: player.personId, eventType: '3pt', success: true, x: 30, y: 54 },
        { eventId: 'sc-7', periodId: 3, clock: 'PT1M15S', entityId: away.entityId, personId: player.personId, eventType: '2pt', success: true, x: 11, y: 54 },
        { eventId: 'sc-8', periodId: 4, clock: 'PT6M10S', entityId: away.entityId, personId: player.personId, eventType: '3pt', success: true, x: 26, y: 15 },
        { eventId: 'sc-9', periodId: 4, clock: 'PT3M00S', entityId: away.entityId, personId: player.personId, eventType: '3pt', success: false, x: 29, y: 62 },
        { eventId: 'sc-10', periodId: 4, clock: 'PT1M50S', entityId: away.entityId, personId: player.personId, eventType: '2pt', success: false, x: 10, y: 41 },
        // 3 paired assists (8 assisted pts)
        { eventId: 'sc-m1', periodId: 1, clock: 'PT2M00S', entityId: away.entityId, personId: 'mate-a', eventType: '3pt', success: true, x: 26, y: 80 },
        { eventId: 'sc-a1', periodId: 1, clock: 'PT2M00S', entityId: away.entityId, personId: player.personId, eventType: 'assist' },
        { eventId: 'sc-m2', periodId: 2, clock: 'PT1M10S', entityId: away.entityId, personId: 'mate-b', eventType: '3pt', success: true, x: 7, y: 5 },
        { eventId: 'sc-a2', periodId: 2, clock: 'PT1M10S', entityId: away.entityId, personId: player.personId, eventType: 'assist' },
        { eventId: 'sc-m3', periodId: 3, clock: 'PT0M40S', entityId: away.entityId, personId: 'mate-c', eventType: '2pt', success: true, x: 8, y: 50 },
        { eventId: 'sc-a3', periodId: 3, clock: 'PT0M40S', entityId: away.entityId, personId: player.personId, eventType: 'assist' },
      ];

  const periodData = [1, 2, 3, 4].map((pid) => ({
    periodId: pid,
    started: true,
    events: events.filter((ev) => ev.periodId === pid),
  }));

  const fixtureDetail: FixtureDetailData = {
    fixture: {
      fixtureId: `dev-fx-shotcast-${preset}`,
      status: 'CONFIRMED',
      startTimeLocal: '2026-11-21T19:00:00+01:00',
      competitors: [home, away],
    },
    periodData,
  };

  const pbpDetail = preset === 'emptyPbp' ? null : fixtureDetail;
  const recommendation =
    recommendGameCard({
      player,
      team: away,
      opp: home,
      teamTopPoints: 24,
      pbpDetail,
      alwaysReturn: true,
    }) || {
      variant: 'arcs',
      reason: isEdge ? '20 PTS · 9-12 FG' : '5-7 3PT',
      badgeLabel: 'Shot Cast',
      earned: true,
    };

  const cardData = buildPlayerGameCardData({
    player,
    team: away,
    fixtureDetail,
    pbpDetail,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
    leagueBaseline: DEFAULT_LEAGUE_BASELINE,
  });

  return {
    id: `arcs-${preset}`,
    label: 'Shot Cast',
    variant: 'arcs',
    player,
    team: away,
    opp: home,
    fixtureDetail,
    pbpDetail,
    recommendation: { ...recommendation, variant: 'arcs', badgeLabel: 'Shot Cast' },
    cardData,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
  };
}

function makeFloorGeneralScenario(preset: DevPresetId): DevCardFixture {
  const isEdge = preset === 'edgeCases';
  const home = makeCompetitor({
    entityId: 'swans',
    name: 'Raiffeisen Swans Gmunden',
    code: 'SWANS',
    isHome: true,
    score: 94,
    colors: { primary: '#2563eb' },
  });
  const away = makeCompetitor({
    entityId: 'wels',
    name: 'Raiffeisen Flyers Wels',
    code: 'WELS',
    isHome: false,
    score: 82,
    colors: { primary: '#e13b2d' },
  });

  const player: PlayerBoxRow = {
    personId: 'dev-fg-1',
    personName: isEdge ? 'Sebastian-Johannes Käferle' : 'Benedikt Güttl',
    bib: '5',
    position: 'PG',
    entityId: home.entityId,
    starter: true,
    participated: true,
    statistics: isEdge
      ? {
          minutes: 'PT34M12S',
          points: 8,
          rebounds: 4,
          assists: 11,
          turnovers: 0,
          steals: 3,
          blocks: 0,
          plusMinus: 19,
          efficiency: 23,
          pointsTwoMade: 2,
          pointsTwoAttempted: 4,
          pointsThreeMade: 1,
          pointsThreeAttempted: 3,
          freeThrowsMade: 1,
          freeThrowsAttempted: 1,
        }
      : {
          minutes: 'PT31M10S',
          points: 11,
          rebounds: 3,
          assists: 9,
          turnovers: 1,
          steals: 2,
          blocks: 0,
          plusMinus: 16,
          efficiency: 22,
          pointsTwoMade: 2,
          pointsTwoAttempted: 4,
          pointsThreeMade: 2,
          pointsThreeAttempted: 4,
          freeThrowsMade: 1,
          freeThrowsAttempted: 1,
        },
  };

  const pbpPeriods: FixtureDetailData['periodData'] = [
    {
      periodId: 1,
      started: true,
      events: [
        { eventId: 'fg-s1', periodId: 1, clock: 'PT8M10S', entityId: 'swans', personId: 'p-15', name: 'Erik Dietz', bib: '15', eventType: '2pt', success: true, x: 9, y: 48, scores: { swans: 8, wels: 6 } },
        { eventId: 'fg-a1', periodId: 1, clock: 'PT8M10S', entityId: 'swans', personId: player.personId, eventType: 'assist' },
        { eventId: 'fg-s2', periodId: 1, clock: 'PT5M00S', entityId: 'swans', personId: 'p-15', name: 'Erik Dietz', bib: '15', eventType: '3pt', success: true, x: 28, y: 20, scores: { swans: 18, wels: 14 } },
        { eventId: 'fg-a2', periodId: 1, clock: 'PT5M00S', entityId: 'swans', personId: player.personId, eventType: 'assist' },
        { eventId: 'fg-s3', periodId: 1, clock: 'PT2M15S', entityId: 'swans', personId: 'p-21', name: 'Luka Novak', bib: '21', eventType: '3pt', success: true, x: 7, y: 6, scores: { swans: 25, wels: 19 } },
        { eventId: 'fg-a3', periodId: 1, clock: 'PT2M15S', entityId: 'swans', personId: player.personId, eventType: 'assist' },
      ],
    },
    {
      periodId: 2,
      started: true,
      events: [
        { eventId: 'fg-s4', periodId: 2, clock: 'PT6M40S', entityId: 'swans', personId: 'p-11', name: 'Jan Bauer', bib: '11', eventType: '2pt', success: true, x: 10, y: 55, scores: { swans: 39, wels: 32 } },
        { eventId: 'fg-a4', periodId: 2, clock: 'PT6M40S', entityId: 'swans', personId: player.personId, eventType: 'assist' },
        { eventId: 'fg-s5', periodId: 2, clock: 'PT3M10S', entityId: 'swans', personId: 'p-15', name: 'Erik Dietz', bib: '15', eventType: '2pt', success: true, x: 7, y: 52, scores: { swans: 46, wels: 38 } },
        { eventId: 'fg-a5', periodId: 2, clock: 'PT3M10S', entityId: 'swans', personId: player.personId, eventType: 'assist' },
      ],
    },
    {
      periodId: 3,
      started: true,
      events: [
        { eventId: 'fg-s6', periodId: 3, clock: 'PT7M20S', entityId: 'swans', personId: 'p-21', name: 'Luka Novak', bib: '21', eventType: '3pt', success: true, x: 27, y: 79, scores: { swans: 64, wels: 54 } },
        { eventId: 'fg-a6', periodId: 3, clock: 'PT7M20S', entityId: 'swans', personId: player.personId, eventType: 'assist' },
        { eventId: 'fg-s7', periodId: 3, clock: 'PT4M05S', entityId: 'swans', personId: 'p-9', name: 'Max Huber', bib: '9', eventType: '2pt', success: true, x: 12, y: 42, scores: { swans: 72, wels: 61 } },
        { eventId: 'fg-a7', periodId: 3, clock: 'PT4M05S', entityId: 'swans', personId: player.personId, eventType: 'assist' },
        { eventId: 'fg-s8', periodId: 3, clock: 'PT0M40S', entityId: 'swans', personId: 'p-4', name: 'Tim Mayer', bib: '4', eventType: '2pt', success: true, x: 8, y: 51, scores: { swans: 78, wels: 66 } },
        { eventId: 'fg-a8', periodId: 3, clock: 'PT0M40S', entityId: 'swans', personId: player.personId, eventType: 'assist' },
      ],
    },
    {
      periodId: 4,
      started: true,
      events: [
        { eventId: 'fg-s9', periodId: 4, clock: 'PT2M14S', entityId: 'swans', personId: 'p-7', name: 'Marko Kostic', bib: '7', eventType: '3pt', success: true, x: 7, y: 95, scores: { swans: 89, wels: 79 } },
        { eventId: 'fg-a9', periodId: 4, clock: 'PT2M14S', entityId: 'swans', personId: player.personId, eventType: 'assist' },
      ],
    },
  ];

  // Note: in edgeCases, box score has 11 AST while PBP has 9 paired assists -> shows partial pairing prefix `≥`!
  const fixtureDetail: FixtureDetailData = {
    fixture: {
      fixtureId: `dev-fx-fg-${preset}`,
      status: 'CONFIRMED',
      startTimeLocal: '2026-12-26T17:30:00+01:00',
      competitors: [home, away],
    },
    periodData: pbpPeriods,
  };

  const pbpDetail = preset === 'emptyPbp' ? null : fixtureDetail;
  const recommendation =
    recommendGameCard({
      player,
      team: home,
      opp: away,
      teamTopPoints: 21,
      pbpDetail,
      alwaysReturn: true,
    }) || {
      variant: 'floorGeneral',
      reason: '9 AST · 9.0 A/TO',
      badgeLabel: 'Floor General',
      earned: true,
    };

  const cardData = buildPlayerGameCardData({
    player,
    team: home,
    fixtureDetail,
    pbpDetail,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
    leagueBaseline: DEFAULT_LEAGUE_BASELINE,
  });

  return {
    id: `floorGeneral-${preset}`,
    label: 'Floor General',
    variant: 'floorGeneral',
    player,
    team: home,
    opp: away,
    fixtureDetail,
    pbpDetail,
    recommendation: { ...recommendation, variant: 'floorGeneral', badgeLabel: 'Floor General' },
    cardData,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
  };
}

function makePaintGlassScenario(preset: DevPresetId): DevCardFixture {
  const isEdge = preset === 'edgeCases';
  const home = makeCompetitor({
    entityId: 'lions',
    name: 'druck.at Traiskirchen Lions',
    code: 'LIONS',
    isHome: true,
    score: 92,
    colors: { primary: '#dc2626' },
  });
  const away = makeCompetitor({
    entityId: 'swans',
    name: 'Raiffeisen Swans Gmunden',
    code: 'SWANS',
    isHome: false,
    score: 81,
    colors: { primary: '#2563eb' },
  });

  const player: PlayerBoxRow = {
    personId: 'dev-pg-1',
    personName: isEdge ? 'Bogdan Blazevic' : 'Erik Dietz',
    bib: isEdge ? '33' : '15',
    position: 'C',
    entityId: home.entityId,
    starter: true,
    participated: true,
    statistics: isEdge
      ? {
          minutes: 'PT36M20S',
          points: 14,
          rebounds: 15,
          reboundsOffensive: 6,
          reboundsDefensive: 9,
          assists: 1,
          steals: 2,
          blocks: 0,
          foulsDrawn: 6,
          pointsInThePaint: 14,
          pointsTwoMade: 6,
          pointsTwoAttempted: 8,
          pointsThreeMade: 0,
          pointsThreeAttempted: 0,
          freeThrowsMade: 2,
          freeThrowsAttempted: 4,
          plusMinus: 12,
          efficiency: 26,
        }
      : {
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
  };

  const periods: FixtureDetailData['periodData'] = [
    {
      periodId: 1,
      started: true,
      events: [
        { eventId: 'pg1-r1', periodId: 1, clock: 'PT8M10S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg1-r2', periodId: 1, clock: 'PT6M00S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg1-r3', periodId: 1, clock: 'PT3M40S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg1-s1', periodId: 1, clock: 'PT4M30S', entityId: 'lions', personId: player.personId, eventType: '2pt', eventSubType: 'layup', success: true, x: 8, y: 49, scores: { lions: 14, swans: 10 } },
        { eventId: 'pg1-s2', periodId: 1, clock: 'PT1M15S', entityId: 'lions', personId: player.personId, eventType: '2pt', eventSubType: 'tipIn', success: true, x: 7, y: 52, scores: { lions: 22, swans: 17 } },
      ],
    },
    {
      periodId: 2,
      started: true,
      events: [
        { eventId: 'pg2-b1', periodId: 2, clock: 'PT7M10S', entityId: 'lions', personId: player.personId, eventType: 'block' },
        { eventId: 'pg2-r1', periodId: 2, clock: 'PT5M30S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg2-r2', periodId: 2, clock: 'PT2M40S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg2-s1', periodId: 2, clock: 'PT3M10S', entityId: 'lions', personId: player.personId, eventType: '2pt', success: false, x: 11, y: 55 },
        { eventId: 'pg2-s2', periodId: 2, clock: 'PT1M05S', entityId: 'lions', personId: player.personId, eventType: '2pt', eventSubType: 'hookShot', success: true, x: 12, y: 43, scores: { lions: 44, swans: 39 } },
      ],
    },
    {
      periodId: 3,
      started: true,
      events: [
        { eventId: 'pg3-r1', periodId: 3, clock: 'PT8M10S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg3-r2', periodId: 3, clock: 'PT7M00S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg3-r3', periodId: 3, clock: 'PT5M30S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg3-r4', periodId: 3, clock: 'PT3M20S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg3-r5', periodId: 3, clock: 'PT1M10S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg3-b1', periodId: 3, clock: 'PT6M12S', entityId: 'lions', personId: player.personId, eventType: 'block' },
        { eventId: 'pg3-s1', periodId: 3, clock: 'PT4M18S', entityId: 'lions', personId: player.personId, eventType: '2pt', eventSubType: 'dunk', success: true, x: 7, y: 51, scores: { lions: 68, swans: 59 } },
        { eventId: 'pg3-s2', periodId: 3, clock: 'PT2M05S', entityId: 'lions', personId: player.personId, eventType: '2pt', eventSubType: 'hookShot', success: true, x: 11, y: 45, scores: { lions: 72, swans: 62 } },
        { eventId: 'pg3-s3', periodId: 3, clock: 'PT0M32S', entityId: 'lions', personId: player.personId, eventType: '2pt', eventSubType: 'drivingLayup', success: true, x: 9, y: 54, scores: { lions: 76, swans: 64 } },
      ],
    },
    {
      periodId: 4,
      started: true,
      events: [
        { eventId: 'pg4-b1', periodId: 4, clock: 'PT5M00S', entityId: 'lions', personId: player.personId, eventType: 'block' },
        { eventId: 'pg4-b2', periodId: 4, clock: 'PT2M00S', entityId: 'lions', personId: player.personId, eventType: 'block' },
        { eventId: 'pg4-r1', periodId: 4, clock: 'PT6M40S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg4-r2', periodId: 4, clock: 'PT4M10S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg4-r3', periodId: 4, clock: 'PT1M10S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg4-r4', periodId: 4, clock: 'PT0M20S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg4-s1', periodId: 4, clock: 'PT3M15S', entityId: 'lions', personId: player.personId, eventType: '2pt', eventSubType: 'dunk', success: true, x: 8, y: 47, scores: { lions: 86, swans: 77 } },
        { eventId: 'pg4-m1', periodId: 4, clock: 'PT1M45S', entityId: 'lions', personId: player.personId, eventType: '2pt', success: false, x: 13, y: 58 },
      ],
    },
  ];

  if (isEdge) {
    periods.push({
      periodId: 5,
      started: true,
      isOvertime: true,
      events: [
        { eventId: 'pg5-r1', periodId: 5, clock: 'PT3M00S', entityId: 'lions', personId: player.personId, eventType: 'rebound' },
        { eventId: 'pg5-s1', periodId: 5, clock: 'PT1M40S', entityId: 'lions', personId: player.personId, eventType: '2pt', eventSubType: 'tipIn', success: true, x: 8, y: 51, scores: { lions: 92, swans: 81 } },
      ],
    });
  }

  const fixtureDetail: FixtureDetailData = {
    fixture: {
      fixtureId: `dev-fx-pg-${preset}`,
      status: 'CONFIRMED',
      startTimeLocal: '2026-12-26T17:30:00+01:00',
      competitors: [home, away],
    },
    statistics: {
      data: {
        advanced: {
          home: {
            entity: { rebounds: 42 },
            persons: [{ headers: [], rows: [player] }],
          },
          away: {
            entity: { rebounds: 34 },
            persons: [{ headers: [], rows: [] }],
          },
        },
      },
    },
    periodData: periods,
  };

  const pbpDetail = preset === 'emptyPbp' ? null : fixtureDetail;
  const recommendation =
    recommendGameCard({
      player,
      team: home,
      opp: away,
      teamTopPoints: 22,
      pbpDetail,
      alwaysReturn: true,
    }) || {
      variant: 'paintGlass',
      reason: '14 REB · 4 BLK',
      badgeLabel: 'Paint & Glass',
      earned: true,
    };

  const cardData = buildPlayerGameCardData({
    player,
    team: home,
    fixtureDetail,
    pbpDetail,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
    leagueBaseline: DEFAULT_LEAGUE_BASELINE,
  });

  return {
    id: `paintGlass-${preset}`,
    label: 'Paint & Glass',
    variant: 'paintGlass',
    player,
    team: home,
    opp: away,
    fixtureDetail,
    pbpDetail,
    recommendation: { ...recommendation, variant: 'paintGlass', badgeLabel: 'Paint & Glass' },
    cardData,
    leagueName: 'win2day Basketball Superliga',
    leagueShortName: 'BSL',
  };
}

export function buildDevShareCardFixtures(preset: DevPresetId): DevCardFixture[] {
  return [
    makeTakeoverScenario(preset),
    makeShotCastScenario(preset),
    makeFloorGeneralScenario(preset),
    makePaintGlassScenario(preset),
  ];
}

/** Deterministic realistic 140-shot season profile for side-by-side CourtShotPlot inspection */
export function buildDevSeasonShots(): NormalizedShot[] {
  const shots: NormalizedShot[] = [];
  let idx = 0;

  // Deterministic pseudo-random generator (LCG)
  let seed = 421337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const pushCluster = (
    count: number,
    cx: number,
    cy: number,
    spreadX: number,
    spreadY: number,
    isThree: boolean,
    makeRate: number
  ) => {
    for (let i = 0; i < count; i++) {
      idx += 1;
      const svgX = Math.max(3, Math.min(147, cx + (rand() - 0.5) * 2 * spreadX));
      const svgY = Math.max(4, Math.min(126, cy + (rand() - 0.5) * 2 * spreadY));
      const made = rand() < makeRate;
      shots.push({
        eventId: `dev-shot-${idx}`,
        entityId: 'wels',
        personId: 'dev-takeover-1',
        name: 'Zach Laput',
        bib: '3',
        made,
        isThree,
        svgX,
        svgY,
        periodId: (idx % 4) + 1,
        clock: `0${(idx % 9) + 1}:${String((idx * 17) % 60).padStart(2, '0')}`,
      });
    }
  };

  // Hot rim & restricted area finishing (68% FG)
  pushCluster(42, 75, 18, 10, 8, false, 0.68);
  // Floater / paint non-RA (48% FG)
  pushCluster(20, 75, 36, 16, 12, false, 0.48);
  // Sparse right mid-range (55% FG)
  pushCluster(12, 106, 46, 10, 14, false, 0.55);
  // Hot left corner 3 (52% 3PT!)
  pushCluster(18, 6.5, 14, 2.5, 10, true, 0.52);
  // Above-the-break left wing 3 (41% 3PT)
  pushCluster(20, 32, 74, 14, 10, true, 0.41);
  // Cold right wing 3 (24% 3PT)
  pushCluster(18, 118, 72, 14, 10, true, 0.24);
  // Top of key 3 (38% 3PT)
  pushCluster(14, 75, 89, 14, 6, true, 0.38);

  return shots;
}
