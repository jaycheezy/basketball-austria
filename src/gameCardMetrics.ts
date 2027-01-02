import {
  formatClock,
  formatDateTimeBadge,
  formatMinutesCompact,
  formatMinutesExact,
  formatPeriodShort,
  isGameFinished,
  isGameLive,
  normalizeTeamGlowColor,
  parseMinutesToSeconds,
} from './api';
import { extractNormalizedShots } from './seasonShots';
import {
  computeShotEfficiencySummary,
  DEFAULT_LEAGUE_BASELINE,
  type LeagueBaseline,
  type NormalizedShot,
} from './shotZones';
import type {
  Competitor,
  FixtureDetailData,
  PlayByPlayEvent,
  PlayerBoxRow,
} from './types';

export interface GameCardAssistedShot {
  eventId: string;
  recipientId: string;
  recipientName: string;
  recipientLastName: string;
  recipientBib: string;
  isThree: boolean;
  points: 2 | 3;
  periodId: number;
  clock: string;
  svgX: number | null;
  svgY: number | null;
  scoreLabel: string;
  calloutText: string;
  isClutch: boolean;
  t?: number;
}

export interface GameCardAssistRecipient {
  personId: string;
  name: string;
  lastName: string;
  bib: string;
  assists: number;
  twoAssists: number;
  threeAssists: number;
  points: number;
}

export interface AssistedPointsBreakdown {
  assistedPoints: number;
  assistedTwoCount: number;
  assistedThreeCount: number;
  pairedAssists: number;
  assistedShots: GameCardAssistedShot[];
  recipients: GameCardAssistRecipient[];
  spotlightAssist: GameCardAssistedShot | null;
}

export interface GameCardRecommendation {
  variant: 'takeover' | 'arcs' | 'floorGeneral' | 'paintGlass';
  reason: string;
  badgeLabel: 'Takeover' | 'Shot Cast' | 'Floor General' | 'Paint & Glass';
  earned?: boolean;
}

export type ShotCastArcStrategy = 'threes' | 'jumpers' | 'all';

export interface ShotCastArcSelection {
  arcShots: NormalizedShot[];
  ringShots: NormalizedShot[];
  strategy: ShotCastArcStrategy;
  arcThreeCount: number;
  arcTwoCount: number;
  ringTwoCount: number;
}

const SHOT_CAST_RIM_X = 75;
const SHOT_CAST_RIM_Y = 15.2;
// ~1.5m restricted-area / point-blank rim radius (10 SVG units = 1m)
const SHOT_CAST_RIM_RADIUS = 15;

/**
 * Smartly decides which made shots should render as soaring 3D arcs vs glowing floor rings
 * on a Shot Cast card (eliminating the manual 3PT / All Made toggle):
 *  - 3+ made 3PT: golden 3PT arcs are the hero; made 2PTs stay as glowing floor rings.
 *  - 0-2 made 3PT with 6+ total makes and 3+ outside shots (3PT + mid-range/floater 2PT):
 *    arc all 3PTs & non-rim 2PT jumpers, and ring point-blank rim finishes to keep the hoop clean.
 *  - Otherwise (e.g. 2 made 3PT + 3 made 2PT, or a pure slasher with <= 10 makes):
 *    arc all made field goals (gold for 3PT, team accent for 2PT).
 */
export function selectShotCastArcShots(
  shots: NormalizedShot[]
): ShotCastArcSelection {
  const made = shots.filter((s) => s.made);
  const madeThrees = made.filter((s) => s.isThree);
  const madeTwos = made.filter((s) => !s.isThree);
  const isRimTwo = (s: NormalizedShot) =>
    Math.hypot(s.svgX - SHOT_CAST_RIM_X, s.svgY - SHOT_CAST_RIM_Y) <=
    SHOT_CAST_RIM_RADIUS;
  const madeMidTwos = madeTwos.filter((s) => !isRimTwo(s));
  const madeRimTwos = madeTwos.filter((s) => isRimTwo(s));

  if (madeThrees.length >= 3) {
    return {
      arcShots: madeThrees,
      ringShots: madeTwos,
      strategy: 'threes',
      arcThreeCount: madeThrees.length,
      arcTwoCount: 0,
      ringTwoCount: madeTwos.length,
    };
  }

  if (
    madeRimTwos.length > 0 &&
    madeThrees.length + madeMidTwos.length >= 3 &&
    made.length >= 6
  ) {
    const arcShots = [...madeThrees, ...madeMidTwos];
    return {
      arcShots,
      ringShots: madeRimTwos,
      strategy: 'jumpers',
      arcThreeCount: madeThrees.length,
      arcTwoCount: madeMidTwos.length,
      ringTwoCount: madeRimTwos.length,
    };
  }

  if (made.length <= 10 || madeThrees.length + madeMidTwos.length < 2) {
    return {
      arcShots: made,
      ringShots: [],
      strategy: 'all',
      arcThreeCount: madeThrees.length,
      arcTwoCount: madeTwos.length,
      ringTwoCount: 0,
    };
  }

  const arcShots = [...madeThrees, ...madeMidTwos];
  return {
    arcShots,
    ringShots: madeRimTwos,
    strategy: 'jumpers',
    arcThreeCount: madeThrees.length,
    arcTwoCount: madeMidTwos.length,
    ringTwoCount: madeRimTwos.length,
  };
}

export interface GameCardQuarterPaintPulse {
  periodId: number;
  label: string;
  rebounds: number;
  paintPoints: number;
  blocks: number;
  isPeak: boolean;
}

export interface GameCardPaintEvent {
  kind: 'rebound' | 'oreb' | 'dreb' | 'block' | 'paintMake';
  t: number;
  periodId: number;
  eventId?: string;
}

export interface GameCardFlowPoint {
  t: number; // elapsed seconds
  margin: number; // player's team score minus opponent score (positive = player's team leads)
  teamScore: number;
  oppScore: number;
  periodId: number;
  clock: string;
}

export interface GameCardPeriodBoundary {
  periodId: number;
  startT: number;
  endT: number;
  label: string;
}

export interface GameCardScoringPin {
  eventId: string;
  t: number;
  margin: number;
  periodId: number;
  clock: string;
  points: number;
  kind: '2pt' | '3pt' | 'ft';
  isClutch: boolean;
}

export interface GameCardQuarterSplit {
  periodId: number;
  label: string;
  points: number;
  isHot: boolean;
}

export interface GameCardSpotlightShot {
  eventId: string;
  svgX: number;
  svgY: number;
  isThree: boolean;
  periodId: number;
  clock: string;
  shotLabel: string;
  scoreLabel: string;
  calloutText: string;
  isClutch: boolean;
  t?: number;
}

export interface GameCardFlowData {
  points: GameCardFlowPoint[];
  boundaries: GameCardPeriodBoundary[];
  scoringPins: GameCardScoringPin[];
  totalDuration: number;
  maxTeamLead: number;
  maxOppLead: number;
}

export interface PlayerGameCardData {
  playerId: string;
  playerName: string;
  lastName: string;
  bib: string;
  position: string;
  personImage: string | null;

  teamName: string;
  teamCode: string;
  teamColor: string;
  teamLogo: string | null;
  oppName: string;
  oppCode: string;
  oppColor: string;
  oppLogo: string | null;

  homeCode: string;
  awayCode: string;
  homeLogo: string | null;
  awayLogo: string | null;
  homeScore: number;
  awayScore: number;
  teamScore: number;
  oppScore: number;
  isHome: boolean;
  isFinished: boolean;
  isLive: boolean;
  isWin: boolean | null;
  statusBadge: string;
  leagueLabel: string;
  leagueShortLabel: string;
  gameDateLabel: string;

  points: number;
  rebounds: number;
  reboundsOffensive: number;
  reboundsDefensive: number;
  teamRebounds: number;
  reboundSharePct: number;
  assists: number;
  turnovers: number;
  astToRatioLabel: string;
  steals: number;
  blocks: number;
  stocks: number;
  foulsDrawn: number;
  pointsInThePaint: number;
  isDoubleDouble: boolean;
  isTripleDouble: boolean;
  plusMinus: number | null;
  efficiency: number | null;
  minutesLabel: string;
  minutesCompact: string;

  fgMade: number;
  fgAtt: number;
  twoMade: number;
  twoAtt: number;
  threeMade: number;
  threeAtt: number;
  ftMade: number;
  ftAtt: number;
  efgPct: number;
  pps: number;
  pointsOverExpected: number | null;

  shots: NormalizedShot[];
  shotElapsedSec?: Record<string, number>;
  trackedThreeMade: number;
  trackedThreeAtt: number;
  trackedTwoMade: number;
  trackedTwoAtt: number;

  assistedPoints: number;
  assistedTwoCount: number;
  assistedThreeCount: number;
  pairedAssists: number;
  isPartialAssistPair: boolean;
  totalCreatedPoints: number;
  restOfTeamPoints: number;
  scoredSharePct: number;
  assistedSharePct: number;
  totalCreatedSharePct: number;
  restSharePct: number;

  assistedShots: GameCardAssistedShot[];
  assistRecipients: GameCardAssistRecipient[];
  spotlightAssist: GameCardAssistedShot | null;

  gameFlow: GameCardFlowData;
  quarterPoints: GameCardQuarterSplit[];
  spotlightShot: GameCardSpotlightShot | null;

  paintShotsMade: number;
  paintShotsAtt: number;
  spotlightPaintShot: GameCardSpotlightShot | null;
  quarterPaintPulse: GameCardQuarterPaintPulse[];
  paintTimelineEvents?: GameCardPaintEvent[];
}

function shortTeamCode(comp?: Competitor | null): string {
  if (!comp) return 'TEAM';
  if (comp.code && comp.code.trim()) return comp.code.trim().toUpperCase();
  const letters = comp.name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return letters.slice(0, 4) || 'TEAM';
}

function shortLastName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts.length >= 2 ? parts[parts.length - 1] : fullName.trim() || 'Player';
}

function parseClockRemainingSeconds(clock?: string | null): number {
  if (!clock) return 0;
  const trimmed = clock.trim();
  if (trimmed.startsWith('PT')) return parseMinutesToSeconds(trimmed);
  const mmss = trimmed.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (mmss) {
    return Math.round(Number(mmss[1]) * 60 + Number(mmss[2]));
  }
  return 0;
}

function formatShotPlayLabel(ev: PlayByPlayEvent, isThree: boolean): string {
  const raw = `${ev.eventSubType || ''} ${ev.desc || ''}`.toLowerCase();
  if (raw.includes('stepback') || raw.includes('step-back') || raw.includes('step back')) {
    return isThree ? 'Step-Back 3PT' : 'Step-Back Jumper';
  }
  if (raw.includes('pullup') || raw.includes('pull-up') || raw.includes('pull up')) {
    return isThree ? 'Pull-Up 3PT' : 'Pull-Up Jumper';
  }
  if (raw.includes('fadeaway') || raw.includes('fade away')) {
    return isThree ? 'Fadeaway 3PT' : 'Fadeaway';
  }
  if (raw.includes('float')) return 'Floater';
  if (raw.includes('alleyoop') || raw.includes('alley-oop') || raw.includes('alley oop')) {
    return 'Alley-Oop';
  }
  if (raw.includes('dunk')) return 'Dunk';
  if (raw.includes('driving') && raw.includes('layup')) return 'Driving Layup';
  if (raw.includes('layup') || raw.includes('korbleger')) return 'Layup';
  if (raw.includes('hook')) return 'Hook Shot';
  if (raw.includes('tipin') || raw.includes('tip-in') || raw.includes('tip in') || raw.includes('putback')) {
    return 'Tip-In';
  }
  if (raw.includes('turnaround')) {
    return isThree ? 'Turnaround 3PT' : 'Turnaround Jumper';
  }
  if (raw.includes('jump')) {
    return isThree ? '3PT Jump Shot' : 'Jump Shot';
  }
  return isThree ? '3PT' : '2PT';
}

function buildTakeoverTimeline(params: {
  pbpDetail: FixtureDetailData | null;
  playerId: string;
  teamId: string;
  oppId: string | null;
  homeId: string;
  awayId: string | null;
  shots: NormalizedShot[];
  boxPoints: number;
}): {
  gameFlow: GameCardFlowData;
  quarterPoints: GameCardQuarterSplit[];
  spotlightShot: GameCardSpotlightShot | null;
  shotElapsedSec: Record<string, number>;
} {
  const { pbpDetail, playerId, teamId, oppId, homeId, awayId, shots, boxPoints } = params;
  const periods = pbpDetail?.periodData || [];
  if (!periods.length) {
    return {
      gameFlow: {
        points: [],
        boundaries: [],
        scoringPins: [],
        totalDuration: 2400,
        maxTeamLead: 0,
        maxOppLead: 0,
      },
      quarterPoints: [],
      spotlightShot: null,
      shotElapsedSec: {},
    };
  }

  const shotsByEventId = new Map<string, NormalizedShot>();
  for (const sh of shots) {
    shotsByEventId.set(sh.eventId, sh);
  }

  const flowPoints: GameCardFlowPoint[] = [
    { t: 0, margin: 0, teamScore: 0, oppScore: 0, periodId: 1, clock: '10:00' },
  ];
  const boundaries: GameCardPeriodBoundary[] = [];
  const scoringPins: GameCardScoringPin[] = [];
  const quarterTotals = new Map<number, number>();
  const shotElapsedSec: Record<string, number> = {};

  let maxT = 0;
  let maxTeamLead = 0;
  let maxOppLead = 0;
  let lastTeamScore = 0;
  let lastOppScore = 0;
  let lastMargin = 0;
  let pbpScoredTotal = 0;

  let bestSpot: { score: number; shot: GameCardSpotlightShot } | null = null;

  for (const p of periods) {
    const events = (p.events || []) as PlayByPlayEvent[];
    if (!p.started && events.length === 0) continue;

    const durMin = p.durationMinutes || (p.isOvertime || p.periodId > 4 ? 5 : 10);
    const durSec = durMin * 60;
    const startSec =
      p.elapsedMinutesBeforePeriod != null
        ? p.elapsedMinutesBeforePeriod * 60
        : maxT;
    const endSec = startSec + durSec;
    boundaries.push({
      periodId: p.periodId,
      startT: startSec,
      endT: endSec,
      label: formatPeriodShort(p.periodId),
    });
    if (!quarterTotals.has(p.periodId)) {
      quarterTotals.set(p.periodId, 0);
    }

    for (const ev of events) {
      const rem = parseClockRemainingSeconds(ev.clock);
      const elapsedInP = Math.max(0, Math.min(durSec, durSec - rem));
      const t = startSec + elapsedInP;
      const clockLabel = formatClock(ev.clock);

      const prevMargin = lastMargin;
      let hasScoreSample = false;
      let curHomeScore: number | null = null;
      let curAwayScore: number | null = null;

      if (ev.scores && oppId) {
        const ts = ev.scores[teamId];
        const os = ev.scores[oppId];
        if (ts != null && os != null) {
          hasScoreSample = true;
          const margin = ts - os;
          if (margin > maxTeamLead) maxTeamLead = margin;
          if (-margin > maxOppLead) maxOppLead = -margin;
          if (ts !== lastTeamScore || os !== lastOppScore) {
            flowPoints.push({
              t,
              margin,
              teamScore: ts,
              oppScore: os,
              periodId: p.periodId,
              clock: clockLabel,
            });
            lastTeamScore = ts;
            lastOppScore = os;
            lastMargin = margin;
          }
        }
        const hs = ev.scores[homeId];
        const as = awayId ? ev.scores[awayId] : undefined;
        if (hs != null && as != null) {
          curHomeScore = hs;
          curAwayScore = as;
        }
      }

      if (
        ev.personId === playerId &&
        ev.eventId &&
        (ev.eventType === '2pt' || ev.eventType === '3pt')
      ) {
        shotElapsedSec[ev.eventId] = t;
      }

      if (
        ev.personId === playerId &&
        ev.success === true &&
        (ev.eventType === '2pt' ||
          ev.eventType === '3pt' ||
          ev.eventType === 'freeThrow')
      ) {
        const pts = ev.eventType === '3pt' ? 3 : ev.eventType === '2pt' ? 2 : 1;
        const kind: '2pt' | '3pt' | 'ft' =
          ev.eventType === '3pt'
            ? '3pt'
            : ev.eventType === '2pt'
            ? '2pt'
            : 'ft';
        const isClutch = p.periodId >= 4;

        quarterTotals.set(p.periodId, (quarterTotals.get(p.periodId) || 0) + pts);
        pbpScoredTotal += pts;

        // Collapse multiple free throws at the exact same timestamp into one clean pin
        const prevPin = scoringPins[scoringPins.length - 1];
        if (
          kind === 'ft' &&
          prevPin &&
          prevPin.kind === 'ft' &&
          prevPin.periodId === p.periodId &&
          Math.abs(prevPin.t - t) <= 1
        ) {
          prevPin.points += pts;
          prevPin.margin = lastMargin;
        } else {
          scoringPins.push({
            eventId: ev.eventId,
            t,
            margin: lastMargin,
            periodId: p.periodId,
            clock: clockLabel,
            points: pts,
            kind,
            isClutch,
          });
        }

        if (kind === '2pt' || kind === '3pt') {
          const normShot = shotsByEventId.get(ev.eventId);
          if (normShot) {
            const isThree = kind === '3pt';
            const marginAfter = lastMargin;
            const marginBefore = hasScoreSample ? marginAfter - pts : prevMargin;

            let leverage = 0;
            if (isClutch && marginBefore <= 0 && marginAfter >= 0) {
              leverage += 105; // Go-ahead or tying bucket in Q4 / OT
            } else if (isClutch && Math.abs(marginBefore) <= 10) {
              leverage += 70; // Close Q4 / OT bucket
            } else if (isClutch) {
              leverage += 42;
            } else if (p.periodId === 3 && marginBefore <= 0 && marginAfter >= 0) {
              leverage += 34;
            }
            if (isClutch && rem <= 180) {
              leverage += 22; // Final 3 minutes boost
            }
            if (isThree) {
              const dist = Math.hypot(normShot.svgX - 75, normShot.svgY - 15.2);
              leverage += 24 + Math.min(12, Math.max(0, (dist - 67) * 0.6));
            } else {
              leverage += 6;
            }
            leverage += t / 600; // Prefer later moments on ties

            const periodStr = formatPeriodShort(p.periodId);
            const timePart = clockLabel ? `${periodStr} ${clockLabel}` : periodStr;
            const shotLabel = formatShotPlayLabel(ev, isThree);
            const scoreLabel =
              curHomeScore != null && curAwayScore != null
                ? `${curHomeScore}–${curAwayScore}`
                : '';
            const calloutText = [timePart, shotLabel, scoreLabel]
              .filter(Boolean)
              .join(' · ');

            if (!bestSpot || leverage > bestSpot.score) {
              bestSpot = {
                score: leverage,
                shot: {
                  eventId: ev.eventId,
                  svgX: normShot.svgX,
                  svgY: normShot.svgY,
                  isThree,
                  periodId: p.periodId,
                  clock: clockLabel,
                  shotLabel,
                  scoreLabel,
                  calloutText,
                  isClutch,
                  t,
                },
              };
            }
          }
        }
      }
    }

    if (endSec > maxT) maxT = endSec;
  }

  if (flowPoints.length > 1 && flowPoints[flowPoints.length - 1].t < maxT) {
    flowPoints.push({
      ...flowPoints[flowPoints.length - 1],
      t: maxT,
      margin: lastMargin,
    });
  }

  // Only display quarter burst strip when PBP scoring attribution matches box score honestly
  let quarterPoints: GameCardQuarterSplit[] = [];
  if (
    boundaries.length > 0 &&
    (pbpScoredTotal === boxPoints ||
      (boxPoints > 0 && pbpScoredTotal > 0 && Math.abs(pbpScoredTotal - boxPoints) <= 1))
  ) {
    const rawSplits = boundaries.map((b) => ({
      periodId: b.periodId,
      label: b.label,
      points: quarterTotals.get(b.periodId) || 0,
      isHot: false,
    }));
    const maxPts = Math.max(...rawSplits.map((q) => q.points));
    if (maxPts >= 8) {
      // Mark the latest quarter achieving maxPts (>=8) as the takeover burst
      for (let i = rawSplits.length - 1; i >= 0; i--) {
        if (rawSplits[i].points === maxPts) {
          rawSplits[i].isHot = true;
          break;
        }
      }
    }
    quarterPoints = rawSplits;
  }

  return {
    gameFlow: {
      points: flowPoints,
      boundaries,
      scoringPins,
      totalDuration: Math.max(2400, maxT),
      maxTeamLead,
      maxOppLead,
    },
    quarterPoints,
    spotlightShot: bestSpot ? bestSpot.shot : null,
    shotElapsedSec,
  };
}

function isPaintCoordinate(svgX: number, svgY: number): boolean {
  return svgX >= 48 && svgX <= 102 && svgY <= 62;
}

function isInteriorPlaySubType(ev: PlayByPlayEvent): boolean {
  const raw = `${ev.eventSubType || ''} ${ev.desc || ''}`.toLowerCase();
  return (
    raw.includes('dunk') ||
    raw.includes('layup') ||
    raw.includes('korbleger') ||
    raw.includes('tip') ||
    raw.includes('putback') ||
    raw.includes('hook') ||
    raw.includes('alley') ||
    raw.includes('paint')
  );
}

function buildPaintAndGlassDetails(params: {
  pbpDetail: FixtureDetailData | null;
  playerId: string;
  homeId: string;
  awayId: string | null;
  shots: NormalizedShot[];
}): {
  paintShotsMade: number;
  paintShotsAtt: number;
  spotlightPaintShot: GameCardSpotlightShot | null;
  quarterPaintPulse: GameCardQuarterPaintPulse[];
  paintTimelineEvents: GameCardPaintEvent[];
} {
  const { pbpDetail, playerId, homeId, awayId, shots } = params;

  const paintShots = shots.filter(
    (s) => !s.isThree && isPaintCoordinate(s.svgX, s.svgY)
  );
  const paintShotsMade = paintShots.filter((s) => s.made).length;
  const paintShotsAtt = paintShots.length;

  const periods = pbpDetail?.periodData || [];
  if (!periods.length) {
    return {
      paintShotsMade,
      paintShotsAtt,
      spotlightPaintShot: null,
      quarterPaintPulse: [],
      paintTimelineEvents: [],
    };
  }

  const shotsByEventId = new Map<string, NormalizedShot>();
  for (const sh of shots) shotsByEventId.set(sh.eventId, sh);

  const pulseRows: GameCardQuarterPaintPulse[] = [];
  const paintTimelineEvents: GameCardPaintEvent[] = [];
  let bestInterior: { score: number; shot: GameCardSpotlightShot } | null = null;
  let totalPulseSignal = 0;
  let runningMaxT = 0;

  for (const p of periods) {
    const events = (p.events || []) as PlayByPlayEvent[];
    if (!p.started && events.length === 0) continue;

    const durMin = p.durationMinutes || (p.isOvertime || p.periodId > 4 ? 5 : 10);
    const durSec = durMin * 60;
    const startSec =
      p.elapsedMinutesBeforePeriod != null
        ? p.elapsedMinutesBeforePeriod * 60
        : runningMaxT;
    const endSec = startSec + durSec;

    let qReb = 0;
    let qPaintPts = 0;
    let qBlk = 0;

    for (const ev of events) {
      if (ev.personId !== playerId) continue;
      const et = (ev.eventType || '').trim().toLowerCase();
      const rem = parseClockRemainingSeconds(ev.clock);
      const elapsedInP = Math.max(0, Math.min(durSec, durSec - rem));
      const t = startSec + elapsedInP;

      if (et === 'rebound') {
        qReb += 1;
        const subRaw = `${ev.eventSubType || ''} ${ev.desc || ''}`.toLowerCase();
        const rebKind: GameCardPaintEvent['kind'] =
          subRaw.includes('off') || subRaw.includes('offensiv')
            ? 'oreb'
            : subRaw.includes('def') || subRaw.includes('defensiv')
            ? 'dreb'
            : 'rebound';
        paintTimelineEvents.push({
          kind: rebKind,
          t,
          periodId: p.periodId,
          eventId: ev.eventId,
        });
      } else if (et === 'block') {
        qBlk += 1;
        paintTimelineEvents.push({
          kind: 'block',
          t,
          periodId: p.periodId,
          eventId: ev.eventId,
        });
      } else if (et === '2pt' && ev.success === true) {
        const norm = shotsByEventId.get(ev.eventId);
        const inPaint = norm
          ? isPaintCoordinate(norm.svgX, norm.svgY)
          : isInteriorPlaySubType(ev);
        if (inPaint) {
          qPaintPts += 2;
          paintTimelineEvents.push({
            kind: 'paintMake',
            t,
            periodId: p.periodId,
            eventId: ev.eventId,
          });
        }
        // Track highest-leverage interior make inside zoomed paint frame
        if (norm && norm.svgX >= 18 && norm.svgX <= 132 && norm.svgY <= 78) {
          const shotLabel = formatShotPlayLabel(ev, false);
          const raw = shotLabel.toLowerCase();
          let score = p.periodId * 10;
          if (raw.includes('dunk') || raw.includes('alley-oop')) score += 48;
          else if (raw.includes('tip-in')) score += 36;
          else if (raw.includes('hook') || raw.includes('driving layup')) score += 22;
          else if (inPaint) score += 12;
          if (p.periodId >= 4) score += 26;

          const clockLabel = formatClock(ev.clock);
          const periodStr = formatPeriodShort(p.periodId);
          const hs = ev.scores ? ev.scores[homeId] : undefined;
          const as = awayId && ev.scores ? ev.scores[awayId] : undefined;
          const scoreLabel = hs != null && as != null ? `${hs}–${as}` : '';
          const timePart = clockLabel ? `${periodStr} ${clockLabel}` : periodStr;
          const calloutText = [timePart, shotLabel, scoreLabel]
            .filter(Boolean)
            .join(' · ');

          if (!bestInterior || score > bestInterior.score) {
            bestInterior = {
              score,
              shot: {
                eventId: ev.eventId,
                svgX: norm.svgX,
                svgY: norm.svgY,
                isThree: false,
                periodId: p.periodId,
                clock: clockLabel,
                shotLabel,
                scoreLabel,
                calloutText,
                isClutch: p.periodId >= 4,
                t,
              },
            };
          }
        }
      }
    }

    if (endSec > runningMaxT) runningMaxT = endSec;
    totalPulseSignal += qReb + qPaintPts + qBlk;
    pulseRows.push({
      periodId: p.periodId,
      label: formatPeriodShort(p.periodId),
      rebounds: qReb,
      paintPoints: qPaintPts,
      blocks: qBlk,
      isPeak: false,
    });
  }

  let quarterPaintPulse: GameCardQuarterPaintPulse[] = [];
  if (pulseRows.length > 0 && totalPulseSignal > 0) {
    let maxImpact = 0;
    for (const r of pulseRows) {
      const imp = r.rebounds + r.paintPoints + r.blocks * 2;
      if (imp > maxImpact) maxImpact = imp;
    }
    if (maxImpact >= 5) {
      for (let i = pulseRows.length - 1; i >= 0; i--) {
        const imp =
          pulseRows[i].rebounds + pulseRows[i].paintPoints + pulseRows[i].blocks * 2;
        if (imp === maxImpact) {
          pulseRows[i].isPeak = true;
          break;
        }
      }
    }
    quarterPaintPulse = pulseRows;
  }

  return {
    paintShotsMade,
    paintShotsAtt,
    spotlightPaintShot: bestInterior ? bestInterior.shot : null,
    quarterPaintPulse,
    paintTimelineEvents,
  };
}

function isAssistEvent(ev: PlayByPlayEvent): boolean {
  const et = (ev.eventType || '').trim().toLowerCase();
  const sub = (ev.eventSubType || '').trim().toLowerCase();
  if (et === '2pt' || et === '3pt' || et === 'freethrow') return false;
  if (et === 'assist' || sub === 'assist') return true;
  const desc = (ev.desc || '').trim().toLowerCase();
  return desc === 'assist' || desc.startsWith('assist ') || desc.includes(' assist');
}

/**
 * Pairs a player's PBP assist events with the adjacent teammate made 2PT/3PT field goal
 * in the same period & clock to compute exact points created, recipient totals, and assisted shot coordinates.
 */
export function computeAssistedPointsFromPbp(
  pbpDetail: FixtureDetailData | null,
  personId: string,
  teamId: string,
  options?: {
    allShots?: NormalizedShot[];
    teamRosterById?: Map<string, { name: string; bib: string }>;
    homeId?: string | null;
    awayId?: string | null;
  }
): AssistedPointsBreakdown {
  if (!pbpDetail?.periodData?.length || !personId || !teamId) {
    return {
      assistedPoints: 0,
      assistedTwoCount: 0,
      assistedThreeCount: 0,
      pairedAssists: 0,
      assistedShots: [],
      recipients: [],
      spotlightAssist: null,
    };
  }

  const shotsByEventId = new Map<string, NormalizedShot>();
  if (options?.allShots) {
    for (const sh of options.allShots) {
      shotsByEventId.set(sh.eventId, sh);
    }
  } else {
    for (const sh of extractNormalizedShots(pbpDetail)) {
      shotsByEventId.set(sh.eventId, sh);
    }
  }

  const homeId =
    options?.homeId ??
    pbpDetail.fixture?.competitors?.find((c) => c.isHome)?.entityId ??
    null;
  const awayId =
    options?.awayId ??
    pbpDetail.fixture?.competitors?.find((c) => !c.isHome)?.entityId ??
    null;

  let assistedPoints = 0;
  let assistedTwoCount = 0;
  let assistedThreeCount = 0;
  let pairedAssists = 0;
  const assistedShots: GameCardAssistedShot[] = [];
  const recipientMap = new Map<string, GameCardAssistRecipient>();
  let bestAssist: { score: number; shot: GameCardAssistedShot } | null = null;

  let assistMaxT = 0;
  for (const period of pbpDetail.periodData) {
    const events = (period.events || []) as PlayByPlayEvent[];
    const durMin =
      period.durationMinutes || (period.isOvertime || period.periodId > 4 ? 5 : 10);
    const durSec = durMin * 60;
    const startSec =
      period.elapsedMinutesBeforePeriod != null
        ? period.elapsedMinutesBeforePeriod * 60
        : assistMaxT;
    const endSec = startSec + durSec;
    const usedShotIndices = new Set<number>();

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.personId !== personId || ev.entityId !== teamId) continue;
      if (!isAssistEvent(ev)) continue;

      // Search nearest made 2pt/3pt teammate shot at the exact same clock within +/-3 events
      const offsets = [-1, 1, -2, 2, -3, 3];
      for (const off of offsets) {
        const j = i + off;
        if (j < 0 || j >= events.length || usedShotIndices.has(j)) continue;
        const cand = events[j];
        if (cand.entityId !== teamId) continue;
        if (cand.personId === personId) continue;
        if (cand.eventType !== '2pt' && cand.eventType !== '3pt') continue;
        if (cand.success !== true) continue;
        if (ev.clock && cand.clock && ev.clock !== cand.clock) continue;

        usedShotIndices.add(j);
        pairedAssists += 1;
        const isThree = cand.eventType === '3pt';
        const pts: 2 | 3 = isThree ? 3 : 2;
        if (isThree) {
          assistedThreeCount += 1;
          assistedPoints += 3;
        } else {
          assistedTwoCount += 1;
          assistedPoints += 2;
        }

        const recipientId = cand.personId || `teammate-${j}`;
        const rosterInfo = options?.teamRosterById?.get(recipientId);
        const recipientName = (
          rosterInfo?.name ||
          cand.name ||
          'Teammate'
        ).trim();
        const rawBib = (rosterInfo?.bib || cand.bib || '').trim().replace(/^#/, '');
        const recipientBib = rawBib ? `#${rawBib}` : '';
        const recipientLastName = shortLastName(recipientName);

        const normShot = shotsByEventId.get(cand.eventId);
        const clockLabel = formatClock(cand.clock || ev.clock);
        const periodStr = formatPeriodShort(period.periodId);
        const hs = homeId && cand.scores ? cand.scores[homeId] : undefined;
        const as = awayId && cand.scores ? cand.scores[awayId] : undefined;
        const scoreLabel = hs != null && as != null ? `${hs}–${as}` : '';

        const targetLabel = recipientBib
          ? `${recipientBib} ${recipientLastName}`
          : recipientLastName;
        const timePart = clockLabel ? `${periodStr} ${clockLabel}` : periodStr;
        const calloutText = [
          timePart,
          `Assist to ${targetLabel}`,
          isThree ? '3PT' : '2PT',
        ]
          .filter(Boolean)
          .join(' · ');

        const remSec = parseClockRemainingSeconds(cand.clock || ev.clock);
        const elapsedInP = Math.max(0, Math.min(durSec, durSec - remSec));
        const assistT = startSec + elapsedInP;

        const assistedShot: GameCardAssistedShot = {
          eventId: cand.eventId,
          recipientId,
          recipientName,
          recipientLastName,
          recipientBib,
          isThree,
          points: pts,
          periodId: period.periodId,
          clock: clockLabel,
          svgX: normShot ? normShot.svgX : null,
          svgY: normShot ? normShot.svgY : null,
          scoreLabel,
          calloutText,
          isClutch: period.periodId >= 4,
          t: assistT,
        };
        assistedShots.push(assistedShot);

        const existingRec = recipientMap.get(recipientId);
        if (existingRec) {
          existingRec.assists += 1;
          existingRec.points += pts;
          if (isThree) existingRec.threeAssists += 1;
          else existingRec.twoAssists += 1;
        } else {
          recipientMap.set(recipientId, {
            personId: recipientId,
            name: recipientName,
            lastName: recipientLastName,
            bib: recipientBib,
            assists: 1,
            twoAssists: isThree ? 0 : 1,
            threeAssists: isThree ? 1 : 0,
            points: pts,
          });
        }

        if (assistedShot.svgX != null && assistedShot.svgY != null) {
          const rem = parseClockRemainingSeconds(cand.clock || ev.clock);
          let leverage = period.periodId * 10 + (isThree ? 22 : 8);
          if (period.periodId >= 4) leverage += 38;
          if (period.periodId >= 4 && rem <= 180) leverage += 24;
          if (!bestAssist || leverage > bestAssist.score) {
            bestAssist = { score: leverage, shot: assistedShot };
          }
        }
        break;
      }
    }
    if (endSec > assistMaxT) assistMaxT = endSec;
  }

  const recipients = Array.from(recipientMap.values()).sort(
    (a, b) => b.points - a.points || b.assists - a.assists || a.lastName.localeCompare(b.lastName)
  );

  return {
    assistedPoints,
    assistedTwoCount,
    assistedThreeCount,
    pairedAssists,
    assistedShots,
    recipients,
    spotlightAssist: bestAssist ? bestAssist.shot : null,
  };
}

/**
 * Opinionated single-game card & badge classifier across 4 distinct archetypes:
 *  - 'takeover' (Game Takeover): exclusive to winning-team alpha stars / clutch closers
 *    (or heroic 25+ pt performances in tight losses <= 6 pts). Never awarded as a fallback.
 *  - 'floorGeneral' (Floor General): dedicated playmaking engines (8+ AST, 7+ AST w/ <=3 TO, or 6+ AST w/ <=1 TO).
 *  - 'paintGlass' (Paint & Glass): glass cleaners, rim protectors & paint anchors (4+ BLK, 3+ BLK & 7+ REB, 12+ REB, interior DD, or 14+ Paint PTS & 7+ REB).
 *  - 'arcs' (Shot Cast): 3PT sharpshooters, high-efficiency scorers & losing-team scoring engines (requires >= 3 FGM to earn a Box Score badge).
 */
export function recommendGameCard(params: {
  player: PlayerBoxRow;
  team: Competitor;
  opp?: Competitor | null;
  teamTopPoints?: number;
  pbpDetail?: FixtureDetailData | null;
  alwaysReturn?: boolean;
}): GameCardRecommendation | null {
  const {
    player,
    team,
    opp = null,
    teamTopPoints = 0,
    pbpDetail = null,
    alwaysReturn = false,
  } = params;

  if (player.participated === false) return null;

  const s = player.statistics || {};
  const twoMade = Number(s.pointsTwoMade ?? 0) || 0;
  const twoAtt = Number(s.pointsTwoAttempted ?? 0) || 0;
  const threeMade = Number(s.pointsThreeMade ?? 0) || 0;
  const threeAtt = Number(s.pointsThreeAttempted ?? 0) || 0;
  const ftMade = Number(s.freeThrowsMade ?? 0) || 0;
  const fgMade = twoMade + threeMade;
  const fgAtt = twoAtt + threeAtt;
  const points =
    s.points != null ? Number(s.points) : twoMade * 2 + threeMade * 3 + ftMade;
  const rebounds = Number(s.rebounds ?? 0) || 0;
  const reboundsOffensive = Number(s.reboundsOffensive ?? 0) || 0;
  const assists = Number(s.assists ?? 0) || 0;
  const turnovers = Number(s.turnovers ?? 0) || 0;
  const steals = Number(s.steals ?? 0) || 0;
  const blocks = Number(s.blocks ?? 0) || 0;
  const stocks = blocks + steals;
  const pointsInThePaint = Number(s.pointsInThePaint ?? 0) || 0;
  const plusMinus = s.plusMinus != null ? Number(s.plusMinus) : null;

  const efgPct = fgAtt > 0 ? (fgMade + 0.5 * threeMade) / fgAtt : 0;
  const threePct = threeAtt > 0 ? threeMade / threeAtt : 0;
  const twoPct = twoAtt > 0 ? twoMade / twoAtt : 0;

  const doubleCats = [points, rebounds, assists, steals, blocks].filter(
    (v) => v >= 10
  ).length;
  const isDoubleDouble = doubleCats >= 2;
  const isTeamLeader =
    points >= 15 && teamTopPoints > 0 && points >= teamTopPoints;

  const teamScore = Number(team.score ?? 0) || 0;
  const oppScore = Number(opp?.score ?? 0) || 0;
  const hasScore = teamScore > 0 || oppScore > 0;
  const scoreDiff = teamScore - oppScore;
  const isWinningTeam = hasScore && scoreDiff > 0;
  const isLosingTeam = hasScore && scoreDiff < 0;
  const absMargin = Math.abs(scoreDiff);

  // Optional PBP signals when play-by-play is already cached
  let pbpHotQuarterPts = 0;
  let pbpClutchPts = 0;
  if (pbpDetail?.periodData?.length) {
    for (const p of pbpDetail.periodData) {
      let qPts = 0;
      for (const ev of (p.events || []) as PlayByPlayEvent[]) {
        if (ev.personId !== player.personId || ev.success !== true) continue;
        const pts =
          ev.eventType === '3pt'
            ? 3
            : ev.eventType === '2pt'
            ? 2
            : ev.eventType === 'freeThrow'
            ? 1
            : 0;
        qPts += pts;
      }
      if (qPts > pbpHotQuarterPts) pbpHotQuarterPts = qPts;
      if (p.periodId >= 4) pbpClutchPts += qPts;
    }
  }

  const buildFloorGeneral = (earned: boolean): GameCardRecommendation => {
    const reason =
      points >= 10 && assists >= 10
        ? `${points} PTS · ${assists} AST`
        : turnovers === 0
        ? `${assists} AST · 0 TO`
        : `${assists} AST · ${(assists / turnovers).toFixed(1)} A/TO`;
    return {
      variant: 'floorGeneral',
      reason,
      badgeLabel: 'Floor General',
      earned,
    };
  };

  const buildPaintGlass = (earned: boolean): GameCardRecommendation => {
    let reason: string;
    if (blocks >= 3 && rebounds >= 7) {
      reason = `${rebounds} REB · ${blocks} BLK`;
    } else if (blocks >= 4) {
      reason = `${blocks} BLK · ${rebounds} REB`;
    } else if (reboundsOffensive >= 4 && rebounds >= 9) {
      reason = `${rebounds} REB (${reboundsOffensive} OFF)`;
    } else if (stocks >= 5 && blocks >= 2) {
      reason = `${blocks} BLK · ${steals} STL · ${rebounds} REB`;
    } else if (pointsInThePaint >= 12 && rebounds >= 6) {
      reason = `${rebounds} REB · ${pointsInThePaint} Paint PTS`;
    } else if (blocks >= 2) {
      reason = `${rebounds} REB · ${blocks} BLK`;
    } else {
      reason = `${rebounds} REB · ${points} PTS`;
    }
    return {
      variant: 'paintGlass',
      reason,
      badgeLabel: 'Paint & Glass',
      earned,
    };
  };

  const buildTakeover = (earned: boolean): GameCardRecommendation => {
    let reason: string;
    if (pbpClutchPts >= 8) {
      reason = `${pbpClutchPts} Q4/OT PTS`;
    } else if (pbpHotQuarterPts >= 11) {
      reason = `${pbpHotQuarterPts}-pt burst`;
    } else if (isDoubleDouble) {
      reason = `${points} PTS · ${
        rebounds >= assists ? `${rebounds} REB` : `${assists} AST`
      }`;
    } else if (plusMinus != null && plusMinus >= 12) {
      reason = `${points} PTS · +${plusMinus}`;
    } else {
      reason = `${points} PTS`;
    }
    return {
      variant: 'takeover',
      reason,
      badgeLabel: 'Takeover',
      earned,
    };
  };

  const buildShotCast = (earned: boolean): GameCardRecommendation => {
    const teamSharePct =
      teamScore > 0 ? Math.round((points / Math.max(teamScore, points)) * 100) : 0;
    let reason: string;
    if ((threeMade >= 4 || (threeMade >= 3 && threePct >= 0.5)) && assists >= 5) {
      reason = `${threeMade}-${threeAtt} 3PT · ${assists} AST`;
    } else if (threeMade >= 3) {
      reason = `${threeMade}-${threeAtt} 3PT`;
    } else if (efgPct >= 0.65 && fgMade >= 5) {
      reason = `${fgMade}-${fgAtt} FG · ${Math.round(efgPct * 100)}% eFG`;
    } else if (teamSharePct >= 22 && points >= 16) {
      reason = `${points} PTS · ${teamSharePct}% Team PTS`;
    } else if (fgMade > 0) {
      reason = `${points} PTS · ${fgMade}-${fgAtt} FG`;
    } else {
      reason = `${points} PTS`;
    }
    return {
      variant: 'arcs',
      reason,
      badgeLabel: 'Shot Cast',
      earned,
    };
  };

  // Strict per-archetype earned badge gates
  const qualifiesFloorGeneral =
    assists >= 8 ||
    (assists >= 7 && turnovers <= 3) ||
    (assists >= 6 && turnovers <= 1);

  const qualifiesPaintGlass =
    blocks >= 4 ||
    (blocks >= 3 && (rebounds >= 7 || pointsInThePaint >= 10 || twoMade >= 5)) ||
    (rebounds >= 12 && threeMade <= 2) ||
    (rebounds >= 10 &&
      threeMade <= 2 &&
      (reboundsOffensive >= 4 ||
        blocks >= 2 ||
        (points >= 10 && threeMade <= 1))) ||
    (pointsInThePaint >= 14 && rebounds >= 7 && threeMade === 0) ||
    (twoMade >= 7 && twoPct >= 0.65 && threeMade === 0 && rebounds >= 7) ||
    (stocks >= 5 && blocks >= 2 && rebounds >= 6);

  const efficientEnough = fgAtt === 0 || efgPct >= 0.45;
  const qualifiesTakeover =
    efficientEnough &&
    (isLosingTeam
      ? points >= 25 && absMargin <= 6
      : isWinningTeam
      ? (isTeamLeader && points >= 18) ||
        (isTeamLeader &&
          points >= 16 &&
          (absMargin <= 10 || (plusMinus != null && plusMinus >= 14))) ||
        points >= 22 ||
        (pbpClutchPts >= 8 && points >= 14) ||
        (pbpHotQuarterPts >= 11 && points >= 16)
      : points >= 22 ||
        (isTeamLeader && points >= 18 && (plusMinus ?? 0) >= 8));

  const isThreeRainmaker =
    threeMade >= 5 || (threeMade >= 4 && threePct >= 0.35);
  const isHotThreeShooter =
    threeMade >= 3 && threePct >= 0.5 && points >= 11;
  const qualifiesShotCast =
    fgMade >= 3 &&
    (isThreeRainmaker ||
      isHotThreeShooter ||
      (points >= 18 && efgPct >= 0.5) ||
      (isLosingTeam &&
        isTeamLeader &&
        points >= 17 &&
        fgMade >= 5 &&
        efgPct >= 0.45) ||
      (isWinningTeam && points >= 16 && fgMade >= 6 && efgPct >= 0.62));

  // Opinionated priority resolution for earned badges
  if (qualifiesFloorGeneral) {
    const takeoverOverrides = qualifiesTakeover && points >= 24 && assists < 10;
    const rainmakerOverrides =
      qualifiesShotCast && threeMade >= 5 && assists < 9;
    if (!takeoverOverrides && !rainmakerOverrides) {
      return buildFloorGeneral(true);
    }
  }

  if (qualifiesPaintGlass) {
    const takeoverOverrides =
      qualifiesTakeover &&
      blocks < 3 &&
      rebounds < 13 &&
      (points >= 22 || (isTeamLeader && points >= 20));
    if (!takeoverOverrides) {
      return buildPaintGlass(true);
    }
  }

  if (qualifiesTakeover) {
    const pureRainmakerOverrides =
      qualifiesShotCast &&
      isThreeRainmaker &&
      threeMade * 3 >= points * 0.55 &&
      points < 28 &&
      pbpClutchPts < 8;
    if (pureRainmakerOverrides) {
      return buildShotCast(true);
    }
    return buildTakeover(true);
  }

  if (qualifiesShotCast) {
    return buildShotCast(true);
  }

  if (!alwaysReturn) {
    return null;
  }

  // Non-earned opinionated best-fit fallback (PlayerSheet / Gamecast):
  // Takeover is never given as a fallback; route to Floor General, Paint & Glass, or Shot Cast.
  if (
    (assists >= 4 &&
      (assists >= 5 || assists * 2.5 >= points) &&
      assists >= rebounds) ||
    (assists >= 3 && fgMade <= 2 && rebounds <= 4)
  ) {
    return buildFloorGeneral(false);
  }

  if (
    blocks >= 2 ||
    (rebounds >= 6 && threeMade === 0 && rebounds >= points * 0.55) ||
    (pointsInThePaint >= 8 && threeMade === 0 && rebounds >= 4) ||
    (fgMade === 0 && (rebounds >= 2 || blocks >= 1 || steals >= 1))
  ) {
    return buildPaintGlass(false);
  }

  return buildShotCast(false);
}

/**
 * Selects a curated subset of quick-share card recommendations for one team's Box Score:
 * - Capped at maxPerTeam (default 3; capped at 2 on losses by >= 12 pts)
 * - Balanced impact weighting across scoring, playmaking, rebounding, and rim protection
 * - Preserves top Floor General / Paint & Glass specialist over duplicate secondary Shot Cast lines
 * - Limits Game Takeover to at most 1 alpha per team (unless a 2nd posts >= 26 PTS or >= 30 EFF)
 */
export function selectBoxScoreCardRecommendations(params: {
  rows: PlayerBoxRow[];
  team: Competitor;
  opp?: Competitor | null;
  pbpDetail?: FixtureDetailData | null;
  maxPerTeam?: number;
}): Map<string, GameCardRecommendation> {
  const { rows, team, opp = null, pbpDetail = null, maxPerTeam = 3 } = params;
  const map = new Map<string, GameCardRecommendation>();
  if (!rows.length || maxPerTeam <= 0) return map;

  const teamScore = Number(team.score ?? 0) || 0;
  const oppScore = Number(opp?.score ?? 0) || 0;
  const hasScore = teamScore > 0 || oppScore > 0;
  const isBigLoss = hasScore && oppScore - teamScore >= 12;
  const effectiveMax = Math.min(maxPerTeam, isBigLoss ? 2 : maxPerTeam);

  let teamTopPoints = 0;
  for (const r of rows) {
    if (r.participated === false) continue;
    const pts = Number(r.statistics?.points ?? 0) || 0;
    if (pts > teamTopPoints) teamTopPoints = pts;
  }

  const candidates: Array<{
    row: PlayerBoxRow;
    rec: GameCardRecommendation;
    impact: number;
    points: number;
    eff: number;
    threeMade: number;
    fgMade: number;
  }> = [];

  for (const row of rows) {
    const rec = recommendGameCard({
      player: row,
      team,
      opp,
      teamTopPoints,
      pbpDetail,
    });
    if (!rec) continue;
    const s = row.statistics || {};
    const pts = Number(s.points ?? 0) || 0;
    const reb = Number(s.rebounds ?? 0) || 0;
    const oreb = Number(s.reboundsOffensive ?? 0) || 0;
    const ast = Number(s.assists ?? 0) || 0;
    const blk = Number(s.blocks ?? 0) || 0;
    const stl = Number(s.steals ?? 0) || 0;
    const threeM = Number(s.pointsThreeMade ?? 0) || 0;
    const twoM = Number(s.pointsTwoMade ?? 0) || 0;
    const eff = Number(s.efficiency ?? 0) || 0;
    const pm = Number(s.plusMinus ?? 0) || 0;
    const impact =
      pts * 1.15 +
      reb * 0.65 +
      oreb * 0.55 +
      ast * 1.45 +
      blk * 2.5 +
      stl * 1.35 +
      threeM * 1.15 +
      Math.max(0, eff) * 0.35 +
      Math.max(0, pm) * 0.2 +
      (pts >= 16 && pts >= teamTopPoints ? 5 : 0);
    candidates.push({
      row,
      rec,
      impact,
      points: pts,
      eff,
      threeMade: threeM,
      fgMade: twoM + threeM,
    });
  }

  candidates.sort((a, b) => b.impact - a.impact);
  const selected = candidates.slice(0, effectiveMax);

  // Preserve an unmistakable Floor General or Paint & Glass specialist over a redundant generic Shot Cast scorer
  if (candidates.length > effectiveMax) {
    const overflow = candidates.slice(effectiveMax);
    for (const specialistVariant of ['floorGeneral', 'paintGlass'] as const) {
      if (selected.some((c) => c.rec.variant === specialistVariant)) continue;
      const topSpec = overflow.find((c) => c.rec.variant === specialistVariant);
      if (!topSpec) continue;

      const shotCastIndices = selected
        .map((c, idx) => ({ c, idx }))
        .filter(({ c }) => c.rec.variant === 'arcs');
      if (shotCastIndices.length >= 2) {
        const replaceable = shotCastIndices[shotCastIndices.length - 1];
        if (
          replaceable.c.points < 20 &&
          replaceable.c.threeMade < 4 &&
          replaceable.c.points < teamTopPoints
        ) {
          selected[replaceable.idx] = topSpec;
        }
      }
    }
  }

  // Keep Game Takeover truly special: at most 1 Takeover badge per team unless another player posts >=26 pts or >=30 EFF
  let takeoverCount = 0;
  for (const item of selected) {
    let finalRec = item.rec;
    if (finalRec.variant === 'takeover') {
      if (takeoverCount >= 1 && item.points < 26 && item.eff < 30) {
        const s = item.row.statistics || {};
        const threeM = Number(s.pointsThreeMade ?? 0) || 0;
        const threeA = Number(s.pointsThreeAttempted ?? 0) || 0;
        const twoM = Number(s.pointsTwoMade ?? 0) || 0;
        const twoA = Number(s.pointsTwoAttempted ?? 0) || 0;
        const reb = Number(s.rebounds ?? 0) || 0;
        const ast = Number(s.assists ?? 0) || 0;
        const to = Number(s.turnovers ?? 0) || 0;
        const blk = Number(s.blocks ?? 0) || 0;

        if (ast >= 7 && to <= 3) {
          finalRec = {
            variant: 'floorGeneral',
            reason: to === 0 ? `${ast} AST · 0 TO` : `${ast} AST · ${(ast / to).toFixed(1)} A/TO`,
            badgeLabel: 'Floor General',
            earned: true,
          };
        } else if (blk >= 3 || (reb >= 10 && threeM <= 1)) {
          finalRec = {
            variant: 'paintGlass',
            reason: blk >= 3 ? `${reb} REB · ${blk} BLK` : `${reb} REB · ${item.points} PTS`,
            badgeLabel: 'Paint & Glass',
            earned: true,
          };
        } else if (item.fgMade >= 3) {
          const reason =
            threeM >= 3
              ? `${threeM}-${threeA} 3PT`
              : `${item.points} PTS · ${twoM + threeM}-${twoA + threeA} FG`;
          finalRec = {
            variant: 'arcs',
            reason,
            badgeLabel: 'Shot Cast',
            earned: true,
          };
        } else {
          continue;
        }
      } else {
        takeoverCount += 1;
      }
    }
    map.set(item.row.personId, finalRec);
  }

  return map;
}

/**
 * Resolves the single authoritative share card for any active player, keeping
 * Box Score pills, PlayerSheet, Gamecast, and the locked Share Modal 100% consistent.
 */
export function resolvePlayerGameCard(params: {
  player: PlayerBoxRow;
  team: Competitor;
  opp?: Competitor | null;
  teamRows?: PlayerBoxRow[];
  pbpDetail?: FixtureDetailData | null;
}): GameCardRecommendation | null {
  const { player, team, opp = null, teamRows = [], pbpDetail = null } = params;
  if (player.participated === false) return null;

  let teamTopPoints = 0;
  let curatedTakeoverAwarded = false;
  if (teamRows.length > 0) {
    const curated = selectBoxScoreCardRecommendations({
      rows: teamRows,
      team,
      opp,
      pbpDetail,
    });
    const exact = curated.get(player.personId);
    if (exact) return exact;

    for (const r of curated.values()) {
      if (r.variant === 'takeover') curatedTakeoverAwarded = true;
    }
    for (const r of teamRows) {
      if (r.participated === false) continue;
      const pts = Number(r.statistics?.points ?? 0) || 0;
      if (pts > teamTopPoints) teamTopPoints = pts;
    }
  }

  const rec = recommendGameCard({
    player,
    team,
    opp,
    teamTopPoints,
    pbpDetail,
    alwaysReturn: true,
  });
  if (!rec) return null;

  // Never grant a duplicate Takeover in PlayerSheet if a teammate already holds the team's Takeover badge
  if (rec.variant === 'takeover' && curatedTakeoverAwarded) {
    const s = player.statistics || {};
    const threeM = Number(s.pointsThreeMade ?? 0) || 0;
    const threeA = Number(s.pointsThreeAttempted ?? 0) || 0;
    const twoM = Number(s.pointsTwoMade ?? 0) || 0;
    const twoA = Number(s.pointsTwoAttempted ?? 0) || 0;
    const pts = Number(s.points ?? 0) || 0;
    return {
      variant: 'arcs',
      reason:
        threeM >= 3
          ? `${threeM}-${threeA} 3PT`
          : `${pts} PTS · ${twoM + threeM}-${twoA + threeA} FG`,
      badgeLabel: 'Shot Cast',
      earned: false,
    };
  }

  return rec;
}

export function buildPlayerGameCardData(params: {
  player: PlayerBoxRow;
  team: Competitor;
  fixtureDetail: FixtureDetailData | null;
  pbpDetail: FixtureDetailData | null;
  leagueShortName?: string;
  leagueName?: string;
  leagueBaseline?: LeagueBaseline;
}): PlayerGameCardData {
  const {
    player,
    team,
    fixtureDetail,
    pbpDetail,
    leagueShortName,
    leagueName,
    leagueBaseline = DEFAULT_LEAGUE_BASELINE,
  } = params;

  const fx = fixtureDetail?.fixture || pbpDetail?.fixture;
  const competitors = fx?.competitors || [];
  const home = competitors.find((c) => c.isHome) || competitors[0] || team;
  const away =
    competitors.find((c) => !c.isHome && c.entityId !== home.entityId) ||
    competitors[1] ||
    null;

  const isHome = home.entityId === team.entityId;
  const opp = isHome ? away : home;

  const homeScore = Number(home?.score ?? 0) || 0;
  const awayScore = Number(away?.score ?? 0) || 0;
  const teamScore = isHome ? homeScore : awayScore;
  const oppScore = isHome ? awayScore : homeScore;

  const finished = isGameFinished(fx?.status);
  const live = !finished && isGameLive(fx?.status);
  const isWin =
    finished && teamScore !== oppScore ? teamScore > oppScore : null;
  const statusBadge = finished ? 'FINAL' : live ? 'LIVE' : 'GAME';

  const s = player.statistics || {};
  const twoMade = Number(s.pointsTwoMade ?? 0) || 0;
  const twoAtt = Number(s.pointsTwoAttempted ?? 0) || 0;
  const threeMade = Number(s.pointsThreeMade ?? 0) || 0;
  const threeAtt = Number(s.pointsThreeAttempted ?? 0) || 0;
  const ftMade = Number(s.freeThrowsMade ?? 0) || 0;
  const ftAtt = Number(s.freeThrowsAttempted ?? 0) || 0;
  const fgMade = twoMade + threeMade;
  const fgAtt = twoAtt + threeAtt;
  const points =
    s.points != null ? Number(s.points) : twoMade * 2 + threeMade * 3 + ftMade;
  const rebounds = Number(s.rebounds ?? 0) || 0;
  const reboundsOffensive = Number(s.reboundsOffensive ?? 0) || 0;
  const reboundsDefensive =
    s.reboundsDefensive != null
      ? Number(s.reboundsDefensive) || 0
      : Math.max(0, rebounds - reboundsOffensive);
  const assists = Number(s.assists ?? 0) || 0;
  const turnovers = Number(s.turnovers ?? 0) || 0;
  const astToRatioLabel =
    assists > 0
      ? turnovers > 0
        ? `${(assists / turnovers).toFixed(1)} A/TO`
        : `${assists}:0 A/TO`
      : '—';
  const steals = Number(s.steals ?? 0) || 0;
  const blocks = Number(s.blocks ?? 0) || 0;
  const stocks = blocks + steals;
  const foulsDrawn = Number(s.foulsDrawn ?? 0) || 0;
  const pointsInThePaint = Number(s.pointsInThePaint ?? 0) || 0;
  const plusMinus = s.plusMinus != null ? Number(s.plusMinus) : null;
  const efficiency = s.efficiency != null ? Number(s.efficiency) : null;

  const doubleStatCount = [points, rebounds, assists, steals, blocks].filter(
    (v) => v >= 10
  ).length;
  const isDoubleDouble = doubleStatCount >= 2;
  const isTripleDouble = doubleStatCount >= 3;

  const efgPct = fgAtt > 0 ? ((fgMade + 0.5 * threeMade) / fgAtt) * 100 : 0;
  const pps = fgAtt > 0 ? (twoMade * 2 + threeMade * 3) / fgAtt : 0;

  const allNormalizedShots = extractNormalizedShots(pbpDetail);
  const shots = allNormalizedShots.filter(
    (sh) => sh.personId === player.personId
  );

  const trackedThreeMade = shots.filter((sh) => sh.isThree && sh.made).length;
  const trackedThreeAtt = shots.filter((sh) => sh.isThree).length;
  const trackedTwoMade = shots.filter((sh) => !sh.isThree && sh.made).length;
  const trackedTwoAtt = shots.filter((sh) => !sh.isThree).length;

  const shotSummary =
    shots.length >= 3
      ? computeShotEfficiencySummary(shots, leagueBaseline)
      : null;

  const statsRoot =
    fixtureDetail?.statistics?.data?.advanced ||
    fixtureDetail?.statistics?.data?.base;
  const teamStatsBlock = isHome ? statsRoot?.home : statsRoot?.away;
  const teamBoxRows = teamStatsBlock?.persons?.[0]?.rows || [];
  const teamRosterById = new Map<string, { name: string; bib: string }>();
  let summedPlayerRebs = 0;
  for (const r of teamBoxRows) {
    if (r.personId) {
      teamRosterById.set(r.personId, {
        name: r.personName,
        bib: r.bib || '',
      });
    }
    summedPlayerRebs += Number(r.statistics?.rebounds ?? 0) || 0;
  }

  const rawTeamRebs =
    Number(teamStatsBlock?.entity?.rebounds ?? 0) ||
    summedPlayerRebs + (Number(teamStatsBlock?.extra?.rebounds ?? 0) || 0);
  const teamRebounds = Math.max(rawTeamRebs, rebounds);
  const reboundSharePct =
    teamRebounds > 0 ? (rebounds / teamRebounds) * 100 : 0;

  const assistInfo = computeAssistedPointsFromPbp(
    pbpDetail,
    player.personId,
    team.entityId,
    {
      allShots: allNormalizedShots,
      teamRosterById,
      homeId: home.entityId,
      awayId: away?.entityId || null,
    }
  );

  // Guard total created points against teamScore (e.g., if live feed briefly lags)
  const effectiveTeamScore = Math.max(teamScore, points);
  const cappedAssistedPts = Math.max(
    0,
    Math.min(assistInfo.assistedPoints, Math.max(0, effectiveTeamScore - points))
  );
  const totalCreatedPoints = points + cappedAssistedPts;
  const restOfTeamPoints = Math.max(0, effectiveTeamScore - totalCreatedPoints);

  const scoredSharePct =
    effectiveTeamScore > 0 ? (points / effectiveTeamScore) * 100 : 0;
  const assistedSharePct =
    effectiveTeamScore > 0 ? (cappedAssistedPts / effectiveTeamScore) * 100 : 0;
  const totalCreatedSharePct =
    effectiveTeamScore > 0 ? (totalCreatedPoints / effectiveTeamScore) * 100 : 0;
  const restSharePct = Math.max(0, 100 - scoredSharePct - assistedSharePct);

  const { date } = formatDateTimeBadge(fx?.startTimeLocal || fx?.startTimeUTC);
  const leagueLabel =
    leagueName ||
    fx?.competitionName ||
    (leagueShortName ? `Basketball Austria ${leagueShortName}` : 'Basketball Austria');

  const takeover = buildTakeoverTimeline({
    pbpDetail,
    playerId: player.personId,
    teamId: team.entityId,
    oppId: opp?.entityId || null,
    homeId: home.entityId,
    awayId: away?.entityId || null,
    shots,
    boxPoints: points,
  });

  const paintGlass = buildPaintAndGlassDetails({
    pbpDetail,
    playerId: player.personId,
    homeId: home.entityId,
    awayId: away?.entityId || null,
    shots,
  });

  return {
    playerId: player.personId,
    playerName: player.personName,
    lastName: shortLastName(player.personName),
    bib: player.bib ? `#${player.bib}` : '',
    position: player.position || '',
    personImage: player.personImage || null,

    teamName: team.name,
    teamCode: shortTeamCode(team),
    teamColor: normalizeTeamGlowColor(team.colors?.primary, '#ef4444'),
    teamLogo: team.logo || null,
    oppName: opp?.name || 'Opponent',
    oppCode: shortTeamCode(opp),
    oppColor: normalizeTeamGlowColor(opp?.colors?.primary, '#38bdf8'),
    oppLogo: opp?.logo || null,

    homeCode: shortTeamCode(home),
    awayCode: shortTeamCode(away),
    homeLogo: home?.logo || null,
    awayLogo: away?.logo || null,
    homeScore,
    awayScore,
    teamScore: effectiveTeamScore,
    oppScore,
    isHome,
    isFinished: finished,
    isLive: live,
    isWin,
    statusBadge,
    leagueLabel,
    leagueShortLabel:
      leagueShortName && leagueName && leagueName.toLowerCase().includes('win2day')
        ? `win2day ${leagueShortName}`
        : leagueShortName || leagueLabel,
    gameDateLabel: date !== 'TBD' ? date : '',

    points,
    rebounds,
    reboundsOffensive,
    reboundsDefensive,
    teamRebounds,
    reboundSharePct,
    assists,
    turnovers,
    astToRatioLabel,
    steals,
    blocks,
    stocks,
    foulsDrawn,
    pointsInThePaint,
    isDoubleDouble,
    isTripleDouble,
    plusMinus,
    efficiency,
    minutesLabel: formatMinutesExact(s.minutes),
    minutesCompact: s.minutes ? `${formatMinutesCompact(s.minutes)} MIN` : '',

    fgMade,
    fgAtt,
    twoMade,
    twoAtt,
    threeMade,
    threeAtt,
    ftMade,
    ftAtt,
    efgPct,
    pps,
    pointsOverExpected: shotSummary ? shotSummary.pointsOverExpected : null,

    shots,
    shotElapsedSec: takeover.shotElapsedSec,
    trackedThreeMade,
    trackedThreeAtt,
    trackedTwoMade,
    trackedTwoAtt,

    assistedPoints: cappedAssistedPts,
    assistedTwoCount: assistInfo.assistedTwoCount,
    assistedThreeCount: assistInfo.assistedThreeCount,
    pairedAssists: assistInfo.pairedAssists,
    isPartialAssistPair:
      assistInfo.pairedAssists > 0 && assistInfo.pairedAssists < assists,
    totalCreatedPoints,
    restOfTeamPoints,
    scoredSharePct,
    assistedSharePct,
    totalCreatedSharePct,
    restSharePct,

    assistedShots: assistInfo.assistedShots,
    assistRecipients: assistInfo.recipients,
    spotlightAssist: assistInfo.spotlightAssist,

    gameFlow: takeover.gameFlow,
    quarterPoints: takeover.quarterPoints,
    spotlightShot: takeover.spotlightShot,

    paintShotsMade: paintGlass.paintShotsMade,
    paintShotsAtt: paintGlass.paintShotsAtt,
    spotlightPaintShot: paintGlass.spotlightPaintShot,
    quarterPaintPulse: paintGlass.quarterPaintPulse,
    paintTimelineEvents: paintGlass.paintTimelineEvents,
  };
}
