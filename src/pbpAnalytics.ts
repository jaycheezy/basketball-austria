import { formatClock, parseMinutesToSeconds } from './api';
import type { TeamSeasonBoxTotals } from './shotZones';
import type {
  FixtureDetailData,
  PlayByPlayEvent,
  PlayerStatsValues,
} from './types';

export interface ScoringRun {
  id: string;
  entityId: string;
  side: 'home' | 'away';
  points: number;
  startT: number;
  endT: number;
  startPeriodId: number;
  startClock: string;
  endPeriodId: number;
  endClock: string;
  startHomeScore: number;
  startAwayScore: number;
  endHomeScore: number;
  endAwayScore: number;
}

export interface ShotTypeRow {
  key: string;
  label: string;
  attempts: number;
  made: number;
  points: number;
  fgPct: number;
  pps: number;
  sharePct: number;
}

export interface ShotTypeBreakdown {
  rows: ShotTypeRow[];
  classifiedAttempts: number;
  totalAttempts: number;
}

export interface AssistPair {
  entityId: string;
  passerId: string;
  passerName: string;
  shooterId: string;
  shooterName: string;
  count: number;
  points: number;
}

export interface AssistCreationSummary {
  totalMadeFg: number;
  assistedFg: number;
  unassistedFg: number;
  assistedPct: number | null;
  twoMade: number;
  twoAssisted: number;
  twoAssistedPct: number | null;
  threeMade: number;
  threeAssisted: number;
  threeAssistedPct: number | null;
  topPairs: AssistPair[];
}

export interface GameAssistSummary {
  home: AssistCreationSummary;
  away: AssistCreationSummary;
}

export interface ClutchSideStats {
  entityId: string;
  pts: number;
  fgm: number;
  fga: number;
  fgPct: number | null;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  tov: number;
  ast: number;
  reb: number;
  stl: number;
  blk: number;
  pf: number;
}

export interface ClutchPlayerLine {
  personId: string;
  name: string;
  bib?: string | null;
  entityId: string;
  pts: number;
  fgm: number;
  fga: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  ast: number;
  tov: number;
}

export interface GameClutchSummary {
  hasClutchTime: boolean;
  clutchEventCount: number;
  home: ClutchSideStats;
  away: ClutchSideStats;
  topPlayers: ClutchPlayerLine[];
}

export interface PlayerAdvancedMetrics {
  minutes: number;
  tsPct: number | null;
  efgPct: number | null;
  usgPct: number | null;
  astToRatio: number | null;
  threePtAttemptRate: number | null; // 3PA / FGA (%)
  ftAttemptRate: number | null; // FTA / FGA (%)
  doubleDouble: boolean;
  tripleDouble: boolean;
  per40: {
    pts: number;
    reb: number;
    ast: number;
    stl: number;
    blk: number;
    tov: number;
    eff: number | null;
  } | null;
}

export interface PlayerPbpContext {
  madeFg: number;
  assistedFg: number;
  unassistedFg: number;
  assistedPct: number | null;
  pairedAssists: number;
  assistedPoints: number;
  shotTypes: ShotTypeBreakdown;
}

function readNum(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function safePct(num: number, den: number): number | null {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;
  return (num / den) * 100;
}

export function isAssistPbpEvent(ev: PlayByPlayEvent): boolean {
  const et = (ev.eventType || '').trim().toLowerCase();
  const sub = (ev.eventSubType || '').trim().toLowerCase();
  if (et === '2pt' || et === '3pt' || et === 'freethrow') return false;
  if (et === 'assist' || sub === 'assist') return true;
  const desc = (ev.desc || '').trim().toLowerCase();
  return desc === 'assist' || desc.startsWith('assist ') || desc.includes(' assist');
}

const GENERIC_SUBTYPE_TOKENS = new Set([
  '',
  '2pt',
  '3pt',
  '2p',
  '3p',
  'fg',
  'fieldgoal',
  'made',
  'missed',
  'shot',
  'other',
  'unknown',
]);

/**
 * Classifies Sportradar PBP `eventSubType` (with `desc` fallback) into a clean
 * basketball shot-type label. Returns null when no specific action type is recorded.
 */
export function normalizeShotSubType(
  rawSubType?: string | null,
  desc?: string | null
): { key: string; label: string } | null {
  const raw = (rawSubType || '').trim();
  const compact = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  const text = `${raw} ${desc || ''}`.toLowerCase();

  if (compact.includes('dunk') || compact.includes('alleyoop') || /\bdunk\b|alley[- ]?oop/.test(text)) {
    return { key: 'dunk', label: 'Dunk' };
  }
  if (compact.includes('tipin') || compact.includes('putback') || /\btip[- ]?in\b|\bputback\b/.test(text)) {
    return { key: 'tipin', label: 'Tip-In' };
  }
  if (
    compact.includes('layup') ||
    compact.includes('fingerroll') ||
    compact.includes('korbleger') ||
    /\blayup\b|lay-up|finger roll|korbleger/.test(text)
  ) {
    return { key: 'layup', label: 'Layup' };
  }
  if (
    compact.includes('hook') ||
    compact.includes('float') ||
    compact.includes('runner') ||
    /\bhook\b|\bfloater\b|\bfloating\b|\bhakenwurf\b/.test(text)
  ) {
    return { key: 'floater_hook', label: 'Floater / Hook' };
  }
  if (
    compact.includes('pullup') ||
    compact.includes('stepback') ||
    compact.includes('fadeaway') ||
    compact.includes('turnaround') ||
    /pull[- ]?up|step[- ]?back|fade[- ]?away|turn[- ]?around/.test(text)
  ) {
    return { key: 'pullup_fade', label: 'Pull-Up / Step-Back' };
  }
  if (
    compact.includes('jumpshot') ||
    compact.includes('catchandshoot') ||
    compact.includes('sprungwurf') ||
    /jump\s*shot|sprungwurf|catch\s*&?\s*shoot/.test(text)
  ) {
    return { key: 'jumpshot', label: 'Jump Shot' };
  }

  if (raw && !GENERIC_SUBTYPE_TOKENS.has(compact)) {
    const label = raw
      .replace(/[_-]+/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();
    return { key: compact, label };
  }

  return null;
}

export function computeShotTypeBreakdown(
  shots: Array<{
    made: boolean;
    isThree: boolean;
    subType?: string | null;
    desc?: string | null;
  }>
): ShotTypeBreakdown {
  const buckets = new Map<
    string,
    { key: string; label: string; attempts: number; made: number; points: number }
  >();
  let classifiedAttempts = 0;

  for (const s of shots) {
    const cat = normalizeShotSubType(s.subType, s.desc);
    if (!cat) continue;
    classifiedAttempts += 1;
    let b = buckets.get(cat.key);
    if (!b) {
      b = { key: cat.key, label: cat.label, attempts: 0, made: 0, points: 0 };
      buckets.set(cat.key, b);
    }
    b.attempts += 1;
    if (s.made) {
      b.made += 1;
      b.points += s.isThree ? 3 : 2;
    }
  }

  const denom = Math.max(1, classifiedAttempts);
  const rows: ShotTypeRow[] = Array.from(buckets.values())
    .sort((a, b) => b.attempts - a.attempts || b.points - a.points)
    .map((b) => ({
      key: b.key,
      label: b.label,
      attempts: b.attempts,
      made: b.made,
      points: b.points,
      fgPct: (b.made / b.attempts) * 100,
      pps: b.points / b.attempts,
      sharePct: (b.attempts / denom) * 100,
    }));

  return {
    rows,
    classifiedAttempts,
    totalAttempts: shots.length,
  };
}

interface PairedAssistLink {
  periodId: number;
  shotEventId: string;
  shotIndex: number;
  entityId: string;
  isThree: boolean;
  passerId: string;
  passerName: string;
  shooterId: string;
  shooterName: string;
}

function pairGameAssists(pbpDetail: FixtureDetailData | null): {
  links: PairedAssistLink[];
  assistedShotKeys: Set<string>;
} {
  const links: PairedAssistLink[] = [];
  const assistedShotKeys = new Set<string>();
  if (!pbpDetail?.periodData?.length) return { links, assistedShotKeys };

  for (const period of pbpDetail.periodData) {
    const events = period.events || [];
    const usedShotIndices = new Set<number>();

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev.entityId || !isAssistPbpEvent(ev)) continue;

      const offsets = [-1, 1, -2, 2, -3, 3];
      for (const off of offsets) {
        const j = i + off;
        if (j < 0 || j >= events.length || usedShotIndices.has(j)) continue;
        const cand = events[j];
        if (cand.entityId !== ev.entityId) continue;
        if (ev.personId && cand.personId && cand.personId === ev.personId) continue;
        if (cand.eventType !== '2pt' && cand.eventType !== '3pt') continue;
        if (cand.success !== true) continue;
        if (ev.clock && cand.clock && ev.clock !== cand.clock) continue;

        usedShotIndices.add(j);
        const shotKey = cand.eventId || `${period.periodId}:${j}`;
        assistedShotKeys.add(shotKey);
        links.push({
          periodId: period.periodId,
          shotEventId: shotKey,
          shotIndex: j,
          entityId: ev.entityId,
          isThree: cand.eventType === '3pt',
          passerId: ev.personId || '',
          passerName: ev.name || 'Teammate',
          shooterId: cand.personId || '',
          shooterName: cand.name || 'Shooter',
        });
        break;
      }
    }
  }

  return { links, assistedShotKeys };
}

/**
 * Computes Assisted vs. Unassisted made FGs (overall, 2PT, 3PT) and top passer->shooter
 * connections from play-by-play events, optionally scoped by team, period, or shooter.
 */
export function computeAssistCreation(
  pbpDetail: FixtureDetailData | null,
  filter?: { entityId?: string; personId?: string; periodId?: number }
): AssistCreationSummary {
  const empty: AssistCreationSummary = {
    totalMadeFg: 0,
    assistedFg: 0,
    unassistedFg: 0,
    assistedPct: null,
    twoMade: 0,
    twoAssisted: 0,
    twoAssistedPct: null,
    threeMade: 0,
    threeAssisted: 0,
    threeAssistedPct: null,
    topPairs: [],
  };
  if (!pbpDetail?.periodData?.length) return empty;

  const { links, assistedShotKeys } = pairGameAssists(pbpDetail);

  let totalMadeFg = 0;
  let assistedFg = 0;
  let twoMade = 0;
  let twoAssisted = 0;
  let threeMade = 0;
  let threeAssisted = 0;

  for (const period of pbpDetail.periodData) {
    if (filter?.periodId != null && period.periodId !== filter.periodId) continue;
    const events = period.events || [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.eventType !== '2pt' && ev.eventType !== '3pt') continue;
      if (ev.success !== true) continue;
      if (filter?.entityId && ev.entityId !== filter.entityId) continue;
      if (filter?.personId && ev.personId !== filter.personId) continue;

      const shotKey = ev.eventId || `${period.periodId}:${i}`;
      const isAssisted = assistedShotKeys.has(shotKey);
      const isThree = ev.eventType === '3pt';

      totalMadeFg += 1;
      if (isAssisted) assistedFg += 1;
      if (isThree) {
        threeMade += 1;
        if (isAssisted) threeAssisted += 1;
      } else {
        twoMade += 1;
        if (isAssisted) twoAssisted += 1;
      }
    }
  }

  const pairMap = new Map<string, AssistPair>();
  for (const link of links) {
    if (filter?.periodId != null && link.periodId !== filter.periodId) continue;
    if (filter?.entityId && link.entityId !== filter.entityId) continue;
    if (filter?.personId && link.shooterId !== filter.personId) continue;
    if (!link.passerName || !link.shooterName) continue;

    const key = `${link.entityId}:${link.passerId || link.passerName}->${link.shooterId || link.shooterName}`;
    let pair = pairMap.get(key);
    if (!pair) {
      pair = {
        entityId: link.entityId,
        passerId: link.passerId,
        passerName: link.passerName,
        shooterId: link.shooterId,
        shooterName: link.shooterName,
        count: 0,
        points: 0,
      };
      pairMap.set(key, pair);
    }
    pair.count += 1;
    pair.points += link.isThree ? 3 : 2;
  }

  const topPairs = Array.from(pairMap.values())
    .sort((a, b) => b.count - a.count || b.points - a.points)
    .slice(0, 5);

  return {
    totalMadeFg,
    assistedFg,
    unassistedFg: Math.max(0, totalMadeFg - assistedFg),
    assistedPct: safePct(assistedFg, totalMadeFg),
    twoMade,
    twoAssisted,
    twoAssistedPct: safePct(twoAssisted, twoMade),
    threeMade,
    threeAssisted,
    threeAssistedPct: safePct(threeAssisted, threeMade),
    topPairs,
  };
}

export function computeGameAssistSummary(
  pbpDetail: FixtureDetailData | null
): GameAssistSummary | null {
  if (!pbpDetail?.periodData?.length) return null;
  const home =
    pbpDetail.fixture.competitors.find((c) => c.isHome) ||
    pbpDetail.fixture.competitors[0];
  const away =
    pbpDetail.fixture.competitors.find((c) => !c.isHome) ||
    pbpDetail.fixture.competitors[1];
  if (!home || !away) return null;

  const homeSum = computeAssistCreation(pbpDetail, { entityId: home.entityId });
  const awaySum = computeAssistCreation(pbpDetail, { entityId: away.entityId });
  if (homeSum.totalMadeFg === 0 && awaySum.totalMadeFg === 0) return null;

  return { home: homeSum, away: awaySum };
}

export function computePlayerPbpContext(
  pbpDetail: FixtureDetailData | null,
  personId: string,
  teamId?: string | null
): PlayerPbpContext | null {
  if (!pbpDetail?.periodData?.length || !personId) return null;

  const creation = computeAssistCreation(pbpDetail, {
    personId,
    entityId: teamId || undefined,
  });
  const { links } = pairGameAssists(pbpDetail);

  let pairedAssists = 0;
  let assistedPoints = 0;
  for (const link of links) {
    if (link.passerId === personId && (!teamId || link.entityId === teamId)) {
      pairedAssists += 1;
      assistedPoints += link.isThree ? 3 : 2;
    }
  }

  const playerShots: Array<{
    made: boolean;
    isThree: boolean;
    subType?: string | null;
    desc?: string | null;
  }> = [];
  for (const period of pbpDetail.periodData) {
    for (const ev of period.events || []) {
      if (ev.personId !== personId) continue;
      if (teamId && ev.entityId && ev.entityId !== teamId) continue;
      if (ev.eventType !== '2pt' && ev.eventType !== '3pt') continue;
      if (typeof ev.success !== 'boolean') continue;
      playerShots.push({
        made: ev.success,
        isThree: ev.eventType === '3pt',
        subType: ev.eventSubType ?? null,
        desc: ev.desc ?? null,
      });
    }
  }

  return {
    madeFg: creation.totalMadeFg,
    assistedFg: creation.assistedFg,
    unassistedFg: creation.unassistedFg,
    assistedPct: creation.assistedPct,
    pairedAssists,
    assistedPoints,
    shotTypes: computeShotTypeBreakdown(playerShots),
  };
}

/**
 * Detects pure unanswered scoring runs (>= minRunPoints straight points by one team)
 * from chronological play-by-play score changes, aligned to GameFlowChart elapsed seconds.
 */
export function detectScoringRuns(
  pbpDetail: FixtureDetailData | null,
  homeEntityId: string,
  awayEntityId: string,
  minRunPoints = 7
): ScoringRun[] {
  const periods = pbpDetail?.periodData || [];
  if (!periods.length || !homeEntityId || !awayEntityId) return [];

  let prevH = 0;
  let prevA = 0;
  let maxT = 0;

  let activeSide: 'home' | 'away' | null = null;
  let runPts = 0;
  let startT = 0;
  let endT = 0;
  let startPeriodId = 1;
  let startClock = '10:00';
  let endPeriodId = 1;
  let endClock = '10:00';
  let startH = 0;
  let startA = 0;
  let endH = 0;
  let endA = 0;

  const runs: ScoringRun[] = [];
  const flushRun = () => {
    if (activeSide && runPts >= minRunPoints) {
      runs.push({
        id: `${activeSide}-${startPeriodId}-${startT}-${runPts}`,
        entityId: activeSide === 'home' ? homeEntityId : awayEntityId,
        side: activeSide,
        points: runPts,
        startT,
        endT,
        startPeriodId,
        startClock,
        endPeriodId,
        endClock,
        startHomeScore: startH,
        startAwayScore: startA,
        endHomeScore: endH,
        endAwayScore: endA,
      });
    }
  };

  for (const p of periods) {
    if (!p.started && !(p.events && p.events.length)) continue;
    const durMin = p.durationMinutes || (p.isOvertime ? 5 : 10);
    const durSec = durMin * 60;
    const periodStartSec =
      p.elapsedMinutesBeforePeriod != null
        ? p.elapsedMinutesBeforePeriod * 60
        : maxT;

    for (const ev of p.events || []) {
      if (!ev.scores) continue;
      const hs = ev.scores[homeEntityId];
      const as = ev.scores[awayEntityId];
      if (hs == null || as == null) continue;

      const dH = hs - prevH;
      const dA = as - prevA;
      if (dH === 0 && dA === 0) continue;

      const rem = parseMinutesToSeconds(ev.clock);
      const elapsedInP = Math.max(0, Math.min(durSec, durSec - rem));
      const t = periodStartSec + elapsedInP;
      const clockStr = formatClock(ev.clock);

      if (dH > 0 && dA === 0) {
        if (activeSide === 'home') {
          runPts += dH;
          endT = t;
          endPeriodId = p.periodId;
          endClock = clockStr;
          endH = hs;
          endA = as;
        } else {
          flushRun();
          activeSide = 'home';
          runPts = dH;
          startT = t;
          endT = t;
          startPeriodId = p.periodId;
          startClock = clockStr;
          endPeriodId = p.periodId;
          endClock = clockStr;
          startH = prevH;
          startA = prevA;
          endH = hs;
          endA = as;
        }
      } else if (dA > 0 && dH === 0) {
        if (activeSide === 'away') {
          runPts += dA;
          endT = t;
          endPeriodId = p.periodId;
          endClock = clockStr;
          endH = hs;
          endA = as;
        } else {
          flushRun();
          activeSide = 'away';
          runPts = dA;
          startT = t;
          endT = t;
          startPeriodId = p.periodId;
          startClock = clockStr;
          endPeriodId = p.periodId;
          endClock = clockStr;
          startH = prevH;
          startA = prevA;
          endH = hs;
          endA = as;
        }
      } else {
        // Simultaneous delta (unusual correction): end any active run cleanly
        flushRun();
        activeSide = null;
        runPts = 0;
      }

      prevH = hs;
      prevA = as;
    }

    const periodEnd = periodStartSec + durSec;
    if (periodEnd > maxT) maxT = periodEnd;
  }

  flushRun();
  return runs.sort((a, b) => b.points - a.points || a.startT - b.startT);
}

/**
 * Computes Clutch-Time team & player stats:
 * Last 5:00 of regulation final period (Q4) or any overtime, when the score margin
 * entering the play was within +/- 5 points.
 */
export function computeClutchStats(
  pbpDetail: FixtureDetailData | null
): GameClutchSummary | null {
  if (!pbpDetail?.periodData?.length) return null;
  const home =
    pbpDetail.fixture.competitors.find((c) => c.isHome) ||
    pbpDetail.fixture.competitors[0];
  const away =
    pbpDetail.fixture.competitors.find((c) => !c.isHome) ||
    pbpDetail.fixture.competitors[1];
  if (!home || !away) return null;

  const regPeriods = pbpDetail.fixture.profile?.numberOfPeriods || 4;
  const makeSide = (entityId: string): ClutchSideStats => ({
    entityId,
    pts: 0,
    fgm: 0,
    fga: 0,
    fgPct: null,
    fg3m: 0,
    fg3a: 0,
    ftm: 0,
    fta: 0,
    tov: 0,
    ast: 0,
    reb: 0,
    stl: 0,
    blk: 0,
    pf: 0,
  });

  const homeSide = makeSide(home.entityId);
  const awaySide = makeSide(away.entityId);
  const players = new Map<string, ClutchPlayerLine>();

  let curH = 0;
  let curA = 0;
  let clutchEventCount = 0;

  for (const period of pbpDetail.periodData) {
    const isFinalReg = period.periodId === regPeriods && !period.isOvertime;
    const isOt = Boolean(period.isOvertime || period.periodId > regPeriods);

    for (const ev of period.events || []) {
      const marginBefore = Math.abs(curH - curA);
      const remSec = ev.clock ? parseMinutesToSeconds(ev.clock) : null;

      const inClutchClock = isOt || (isFinalReg && remSec != null && remSec <= 300);
      const isClutch = inClutchClock && marginBefore <= 5;

      if (isClutch && ev.entityId) {
        const side =
          ev.entityId === home.entityId
            ? homeSide
            : ev.entityId === away.entityId
            ? awaySide
            : null;

        if (side) {
          const et = (ev.eventType || '').trim().toLowerCase();
          const ensurePlayer = () => {
            if (!ev.personId) return null;
            let p = players.get(ev.personId);
            if (!p) {
              p = {
                personId: ev.personId,
                name: ev.name || 'Player',
                bib: ev.bib,
                entityId: ev.entityId!,
                pts: 0,
                fgm: 0,
                fga: 0,
                fg3m: 0,
                fg3a: 0,
                ftm: 0,
                fta: 0,
                ast: 0,
                tov: 0,
              };
              players.set(ev.personId, p);
            }
            return p;
          };

          if (et === '2pt' || et === '3pt') {
            if (typeof ev.success === 'boolean') {
              clutchEventCount += 1;
              side.fga += 1;
              if (et === '3pt') side.fg3a += 1;
              const p = ensurePlayer();
              if (p) {
                p.fga += 1;
                if (et === '3pt') p.fg3a += 1;
              }
              if (ev.success) {
                const pts = et === '3pt' ? 3 : 2;
                side.fgm += 1;
                if (et === '3pt') side.fg3m += 1;
                side.pts += pts;
                if (p) {
                  p.fgm += 1;
                  if (et === '3pt') p.fg3m += 1;
                  p.pts += pts;
                }
              }
            }
          } else if (et === 'freethrow') {
            if (typeof ev.success === 'boolean') {
              clutchEventCount += 1;
              side.fta += 1;
              const p = ensurePlayer();
              if (p) p.fta += 1;
              if (ev.success) {
                side.ftm += 1;
                side.pts += 1;
                if (p) {
                  p.ftm += 1;
                  p.pts += 1;
                }
              }
            }
          } else if (et === 'turnover') {
            clutchEventCount += 1;
            side.tov += 1;
            const p = ensurePlayer();
            if (p) p.tov += 1;
          } else if (isAssistPbpEvent(ev)) {
            clutchEventCount += 1;
            side.ast += 1;
            const p = ensurePlayer();
            if (p) p.ast += 1;
          } else if (et === 'rebound') {
            clutchEventCount += 1;
            side.reb += 1;
          } else if (et === 'steal') {
            clutchEventCount += 1;
            side.stl += 1;
          } else if (et === 'block') {
            clutchEventCount += 1;
            side.blk += 1;
          } else if (et === 'foul') {
            clutchEventCount += 1;
            side.pf += 1;
          }
        }
      }

      if (ev.scores) {
        if (ev.scores[home.entityId] != null) curH = ev.scores[home.entityId];
        if (ev.scores[away.entityId] != null) curA = ev.scores[away.entityId];
      }
    }
  }

  homeSide.fgPct = safePct(homeSide.fgm, homeSide.fga);
  awaySide.fgPct = safePct(awaySide.fgm, awaySide.fga);

  const topPlayers = Array.from(players.values())
    .filter((p) => p.pts > 0 || p.fga > 0 || p.fta > 0 || p.ast > 0)
    .sort((a, b) => b.pts - a.pts || b.fgm - a.fgm || b.ast - a.ast)
    .slice(0, 6);

  return {
    hasClutchTime: clutchEventCount > 0,
    clutchEventCount,
    home: homeSide,
    away: awaySide,
    topPlayers,
  };
}

/**
 * Computes single-game player advanced metrics: TS%, eFG%, USG%, AST/TO,
 * 3PAr, FTr, Double-Double / Triple-Double flags, and Per-40 FIBA scaling.
 */
export function computePlayerGameAdvanced(
  stats: PlayerStatsValues,
  teamContext?: {
    teamEntity?: PlayerStatsValues | null;
    gameMinutes?: number;
  }
): PlayerAdvancedMetrics {
  const sec = parseMinutesToSeconds(stats.minutes);
  const minutes = sec / 60;

  const fg2m = readNum(stats.pointsTwoMade);
  const fg2a = readNum(stats.pointsTwoAttempted);
  const fg3m = readNum(stats.pointsThreeMade);
  const fg3a = readNum(stats.pointsThreeAttempted);
  const fgm = fg2m + fg3m;
  const fga = fg2a + fg3a;
  const ftm = readNum(stats.freeThrowsMade);
  const fta = readNum(stats.freeThrowsAttempted);
  const pts = stats.points != null ? readNum(stats.points) : fg2m * 2 + fg3m * 3 + ftm;
  const reb = readNum(stats.rebounds);
  const ast = readNum(stats.assists);
  const stl = readNum(stats.steals);
  const blk = readNum(stats.blocks);
  const tov = readNum(stats.turnovers);
  const eff = stats.efficiency != null ? readNum(stats.efficiency) : null;

  const tsPct = safePct(pts, 2 * (fga + 0.44 * fta));
  const efgPct = safePct(fgm + 0.5 * fg3m, fga);
  const astToRatio = tov > 0 ? ast / tov : ast > 0 ? ast : null;
  const threePtAttemptRate = safePct(fg3a, fga);
  const ftAttemptRate = safePct(fta, fga);

  let usgPct: number | null = null;
  const te = teamContext?.teamEntity;
  if (te && minutes >= 1) {
    const teamFga = readNum(te.pointsTwoAttempted) + readNum(te.pointsThreeAttempted);
    const teamFta = readNum(te.freeThrowsAttempted);
    const teamTov = readNum(te.turnovers);
    const teamPossUsed = teamFga + 0.44 * teamFta + teamTov;

    const teamSec = parseMinutesToSeconds(te.minutes);
    const teamGameMin =
      teamContext?.gameMinutes && teamContext.gameMinutes > 0
        ? teamContext.gameMinutes
        : teamSec >= 60 * 150
        ? teamSec / 60 / 5
        : 40;

    if (teamPossUsed > 0 && teamGameMin > 0) {
      const playerPossUsed = fga + 0.44 * fta + tov;
      usgPct = (100 * playerPossUsed * teamGameMin) / (minutes * teamPossUsed);
    }
  }

  const ddCats = [pts, reb, ast, stl, blk].filter((v) => v >= 10).length;

  const per40 =
    minutes >= 5
      ? {
          pts: (pts * 40) / minutes,
          reb: (reb * 40) / minutes,
          ast: (ast * 40) / minutes,
          stl: (stl * 40) / minutes,
          blk: (blk * 40) / minutes,
          tov: (tov * 40) / minutes,
          eff: eff != null ? (eff * 40) / minutes : null,
        }
      : null;

  return {
    minutes,
    tsPct,
    efgPct,
    usgPct,
    astToRatio,
    threePtAttemptRate,
    ftAttemptRate,
    doubleDouble: ddCats >= 2,
    tripleDouble: ddCats >= 3,
    per40,
  };
}

/**
 * Computes season-level player advanced metrics (TS%, eFG%, optional USG% via teamBox,
 * AST/TO, 3PAr, FTr, and Per-40 FIBA stats) from a Sportradar `person_detail?sub=statistics` row map.
 */
export function computePlayerSeasonAdvanced(
  statMap: Record<string, number | string | null>,
  gp: number | null,
  teamSeasonBox?: TeamSeasonBoxTotals | null
): PlayerAdvancedMetrics {
  const mpgSec = parseMinutesToSeconds(String(statMap.minutesPerGame || ''));
  const mpg = mpgSec / 60;
  const totalMin = gp && mpg > 0 ? mpg * gp : 0;

  const fg2m = readNum(statMap.pointsTwoMade);
  const fg2a = readNum(statMap.pointsTwoAttempted);
  const fg3m = readNum(statMap.pointsThreeMade);
  const fg3a = readNum(statMap.pointsThreeAttempted);
  const fgm =
    statMap.fieldGoalsMade != null ? readNum(statMap.fieldGoalsMade) : fg2m + fg3m;
  const fga =
    statMap.fieldGoalsAttempted != null
      ? readNum(statMap.fieldGoalsAttempted)
      : fg2a + fg3a;
  const ftm = readNum(statMap.freeThrowsMade);
  const fta = readNum(statMap.freeThrowsAttempted);
  const totalPts =
    statMap.points != null
      ? readNum(statMap.points)
      : fg2m * 2 + fg3m * 3 + ftm;

  const reb = readNum(statMap.rebounds);
  const ast = readNum(statMap.assists);
  const stl = readNum(statMap.steals);
  const blk = readNum(statMap.blocks);
  const tov = readNum(statMap.turnovers);
  const eff = statMap.efficiency != null ? readNum(statMap.efficiency) : null;

  const tsPct = safePct(totalPts, 2 * (fga + 0.44 * fta));
  const efgPct = safePct(fgm + 0.5 * fg3m, fga);
  const astToRatio = tov > 0 ? ast / tov : ast > 0 ? ast : null;
  const threePtAttemptRate = safePct(fg3a, fga);
  const ftAttemptRate = safePct(fta, fga);

  let usgPct: number | null = null;
  if (teamSeasonBox && totalMin >= 15 && teamSeasonBox.minutes > 0) {
    const teamFga = teamSeasonBox.fg2a + teamSeasonBox.fg3a;
    const teamPossUsed = teamFga + 0.44 * teamSeasonBox.fta + teamSeasonBox.tov;
    if (teamPossUsed > 0) {
      const playerPossUsed = fga + 0.44 * fta + tov;
      usgPct =
        (100 * playerPossUsed * teamSeasonBox.minutes) /
        (totalMin * teamPossUsed);
    }
  }

  let per40: PlayerAdvancedMetrics['per40'] = null;
  if (mpg >= 5 && gp && gp > 0) {
    const ppg =
      statMap.pointsPerGame != null ? readNum(statMap.pointsPerGame) : totalPts / gp;
    const scale = 40 / mpg;
    per40 = {
      pts: ppg * scale,
      reb: (reb / gp) * scale,
      ast: (ast / gp) * scale,
      stl: (stl / gp) * scale,
      blk: (blk / gp) * scale,
      tov: (tov / gp) * scale,
      eff: eff != null ? (eff / gp) * scale : null,
    };
  }

  return {
    minutes: mpg,
    tsPct,
    efgPct,
    usgPct,
    astToRatio,
    threePtAttemptRate,
    ftAttemptRate,
    doubleDouble: false,
    tripleDouble: false,
    per40,
  };
}
