import { formatClock, formatPeriodShort } from './api';
import { isAssistPbpEvent } from './pbpAnalytics';
import type {
  Competitor,
  FixtureDetailData,
  PlayByPlayEvent,
  PlayerBoxRow,
} from './types';

export interface StintSegment {
  id: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  startPeriodId: number;
  startClock: string;
  endPeriodId: number;
  endClock: string;
  pointsFor: number;
  pointsAgainst: number;
  plusMinus: number;
  pointsScored: number;
}

export interface PlayerRotationRow {
  personId: string;
  name: string;
  bib?: string | null;
  starter: boolean;
  totalSeconds: number;
  plusMinus: number;
  points: number;
  stints: StintSegment[];
}

export interface LineupUnit {
  key: string;
  playerIds: string[];
  playerNames: string[];
  totalSeconds: number;
  pointsFor: number;
  pointsAgainst: number;
  plusMinus: number;
  stintCount: number;
}

export interface PeriodBoundary {
  periodId: number;
  label: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  isOvertime: boolean;
}

export interface TeamRotationAnalysis {
  entityId: string;
  teamName: string;
  teamCode: string;
  players: PlayerRotationRow[];
  lineups: LineupUnit[];
  substitutionCount: number;
}

export interface GameRotationAnalysis {
  hasSubstitutionData: boolean;
  totalDuration: number;
  periodBoundaries: PeriodBoundary[];
  home: TeamRotationAnalysis;
  away: TeamRotationAnalysis;
}

const NON_SUB_EVENT_TYPES = new Set([
  '2pt',
  '3pt',
  'freethrow',
  'rebound',
  'assist',
  'turnover',
  'steal',
  'block',
  'foul',
  'foulon',
  'timeout',
  'jumpball',
  'period',
  'game',
  'violation',
  'ejection',
]);

const ON_COURT_EVENT_TYPES = new Set([
  '2pt',
  '3pt',
  'freethrow',
  'assist',
  'rebound',
  'steal',
  'block',
  'turnover',
  'foul',
  'foulon',
  'jumpball',
  'violation',
]);

const IN_EXACT_TOKENS = new Set([
  'in',
  'enter',
  'entering',
  'entered',
  'on',
  'subin',
  'substitutionin',
  'playerin',
  'ein',
  'einwechslung',
  'eingewechselt',
  'kommt',
  'rein',
]);

const OUT_EXACT_TOKENS = new Set([
  'out',
  'exit',
  'exiting',
  'exited',
  'leave',
  'leaving',
  'off',
  'subout',
  'substitutionout',
  'playerout',
  'aus',
  'auswechslung',
  'ausgewechselt',
  'geht',
  'raus',
]);

function detectSubDirectionFromText(raw?: string | null): 'in' | 'out' | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  const compact = trimmed.replace(/[^a-z0-9äöüß]/g, '');
  if (IN_EXACT_TOKENS.has(compact)) return 'in';
  if (OUT_EXACT_TOKENS.has(compact)) return 'out';

  const inMatch = trimmed.match(
    /(?:\b(?:in|enter|enters|entering|entered|sub\s*in|substitution\s*in)\b|einwechslung|eingewechselt)/i
  );
  const outMatch = trimmed.match(
    /(?:\b(?:out|exit|exits|exiting|exited|leave|leaves|leaving|sub\s*out|substitution\s*out)\b|auswechslung|ausgewechselt)/i
  );

  if (inMatch && !outMatch) return 'in';
  if (outMatch && !inMatch) return 'out';
  if (inMatch && outMatch) {
    return (inMatch.index ?? 0) <= (outMatch.index ?? 0) ? 'in' : 'out';
  }
  return null;
}

/**
 * Classifies Sportradar Connect substitution events across English and German locales.
 */
export function classifySubstitutionEvent(
  ev: PlayByPlayEvent
): 'in' | 'out' | null {
  const et = (ev.eventType || '').trim().toLowerCase();
  const etCompact = et.replace(/[^a-z0-9äöüß]/g, '');

  if (NON_SUB_EVENT_TYPES.has(etCompact)) return null;

  if (
    etCompact === 'substitutionin' ||
    etCompact === 'subin' ||
    etCompact === 'playerin' ||
    etCompact === 'einwechslung'
  ) {
    return 'in';
  }
  if (
    etCompact === 'substitutionout' ||
    etCompact === 'subout' ||
    etCompact === 'playerout' ||
    etCompact === 'auswechslung'
  ) {
    return 'out';
  }

  const isGenericSubType =
    etCompact === 'substitution' ||
    etCompact === 'sub' ||
    etCompact.includes('substit') ||
    etCompact.includes('wechsel');

  if (isGenericSubType) {
    return (
      detectSubDirectionFromText(ev.eventSubType) ||
      detectSubDirectionFromText(ev.desc)
    );
  }

  // Fallback when eventType is missing/unusual, requiring explicit substitution wording
  if (!etCompact) {
    const combined = `${ev.eventSubType || ''} ${ev.desc || ''}`.trim();
    if (!combined) return null;
    if (/(?:einwechslung|eingewechselt|\bsub(?:stitution)?\s+in\b)/i.test(combined)) {
      return 'in';
    }
    if (/(?:auswechslung|ausgewechselt|\bsub(?:stitution)?\s+out\b)/i.test(combined)) {
      return 'out';
    }
  }

  return null;
}

/**
 * Identifies player actions that prove the player is actively on the floor
 * (used for starter inference and missing sub-in reconciliation).
 */
export function isOnCourtActionEvent(ev: PlayByPlayEvent): boolean {
  if (!ev.personId || !ev.entityId) return false;
  if (classifySubstitutionEvent(ev) !== null) return false;

  const et = (ev.eventType || '').trim().toLowerCase();
  const etCompact = et.replace(/[^a-z0-9]/g, '');
  const sub = (ev.eventSubType || '').trim().toLowerCase();
  const desc = (ev.desc || '').trim().toLowerCase();

  if (
    (etCompact === 'foul' || etCompact === 'foulon') &&
    (sub.includes('bench') ||
      sub.includes('coach') ||
      desc.includes('bench') ||
      desc.includes('coach') ||
      desc.includes('bank') ||
      desc.includes('trainer'))
  ) {
    return false;
  }

  return ON_COURT_EVENT_TYPES.has(etCompact) || isAssistPbpEvent(ev);
}

/**
 * Parses Sportradar ISO clock ("PT09M30S") or MM:SS ("9:30") into remaining seconds.
 */
export function parseClockToRemainingSeconds(
  clock?: string | null
): number | null {
  if (!clock) return null;
  const trimmed = clock.trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(
    /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i
  );
  if (isoMatch) {
    const h = Number(isoMatch[1] || 0);
    const m = Number(isoMatch[2] || 0);
    const s = Number(isoMatch[3] || 0);
    return Math.round(h * 3600 + m * 60 + s);
  }

  const colonMatch = trimmed.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (colonMatch) {
    const m = Number(colonMatch[1] || 0);
    const s = Number(colonMatch[2] || 0);
    return Math.round(m * 60 + s);
  }

  return null;
}

export function formatDurationMmSs(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatSignedPlusMinus(pm: number): string {
  if (pm > 0) return `+${pm}`;
  return String(pm);
}

interface PlayerMeta {
  personId: string;
  entityId: string;
  name: string;
  bib?: string | null;
  starter: boolean;
  boxMinutesSec: number;
}

interface TimelineEntry {
  ev: PlayByPlayEvent;
  periodId: number;
  periodIndex: number;
  elapsedInPeriod: number;
  t: number;
  clock: string;
  subDir: 'in' | 'out' | null;
  onCourtAction: boolean;
}

interface OpenStint {
  id: string;
  startSec: number;
  startPeriodId: number;
  startClock: string;
  pointsFor: number;
  pointsAgainst: number;
  pointsScored: number;
}

interface MutableLineup {
  key: string;
  playerIds: string[];
  totalSeconds: number;
  pointsFor: number;
  pointsAgainst: number;
  stintCount: number;
}

interface TeamSimState {
  entityId: string;
  teamName: string;
  teamCode: string;
  meta: Map<string, PlayerMeta>;
  active: Set<string>;
  openStints: Map<string, OpenStint>;
  closedStints: Map<string, StintSegment[]>;
  lastSeenSec: Map<string, number>;
  lineups: Map<string, MutableLineup>;
  currentLineupKey: string | null;
  substitutionCount: number;
  stintSeq: number;
}

function parseBoxMinutesSeconds(iso?: string | null): number {
  const rem = parseClockToRemainingSeconds(iso);
  return rem ?? 0;
}

function createTeamState(
  comp: Competitor | undefined,
  boxRows: PlayerBoxRow[]
): TeamSimState {
  const entityId = comp?.entityId || '';
  const meta = new Map<string, PlayerMeta>();

  for (const row of boxRows) {
    if (!row.personId) continue;
    meta.set(row.personId, {
      personId: row.personId,
      entityId: row.entityId || entityId,
      name: row.personName || 'Player',
      bib: row.bib ?? null,
      starter: Boolean(row.starter),
      boxMinutesSec: parseBoxMinutesSeconds(row.statistics?.minutes),
    });
  }

  return {
    entityId,
    teamName: comp?.name || '',
    teamCode: comp?.code || comp?.name || '',
    meta,
    active: new Set<string>(),
    openStints: new Map<string, OpenStint>(),
    closedStints: new Map<string, StintSegment[]>(),
    lastSeenSec: new Map<string, number>(),
    lineups: new Map<string, MutableLineup>(),
    currentLineupKey: null,
    substitutionCount: 0,
    stintSeq: 0,
  };
}

function ensurePlayerMeta(
  team: TeamSimState,
  personId: string,
  ev?: PlayByPlayEvent
): PlayerMeta {
  let m = team.meta.get(personId);
  if (!m) {
    m = {
      personId,
      entityId: team.entityId,
      name: ev?.name || 'Player',
      bib: ev?.bib ?? null,
      starter: false,
      boxMinutesSec: 0,
    };
    team.meta.set(personId, m);
  } else {
    if ((!m.name || m.name === 'Player') && ev?.name) {
      m.name = ev.name;
    }
    if (!m.bib && ev?.bib) {
      m.bib = ev.bib;
    }
  }
  return m;
}

function openPlayerStint(
  team: TeamSimState,
  personId: string,
  startSec: number,
  startPeriodId: number,
  startClock: string
): void {
  if (team.active.has(personId)) return;
  team.active.add(personId);
  team.stintSeq += 1;
  team.openStints.set(personId, {
    id: `${team.entityId}-${personId}-${team.stintSeq}`,
    startSec,
    startPeriodId,
    startClock,
    pointsFor: 0,
    pointsAgainst: 0,
    pointsScored: 0,
  });
  team.lastSeenSec.set(personId, startSec);
}

function closePlayerStint(
  team: TeamSimState,
  personId: string,
  endSec: number,
  endPeriodId: number,
  endClock: string
): void {
  if (!team.active.has(personId)) return;
  team.active.delete(personId);
  const open = team.openStints.get(personId);
  team.openStints.delete(personId);
  if (!open) return;

  const clampedEnd = Math.max(open.startSec, endSec);
  const durationSec = clampedEnd - open.startSec;

  // Discard empty 0-second artifact stints (e.g. scorer sub correction at same clock)
  if (
    durationSec === 0 &&
    open.pointsFor === 0 &&
    open.pointsAgainst === 0 &&
    open.pointsScored === 0
  ) {
    return;
  }

  const seg: StintSegment = {
    id: open.id,
    startSec: open.startSec,
    endSec: clampedEnd,
    durationSec,
    startPeriodId: open.startPeriodId,
    startClock: open.startClock,
    endPeriodId,
    endClock,
    pointsFor: open.pointsFor,
    pointsAgainst: open.pointsAgainst,
    plusMinus: open.pointsFor - open.pointsAgainst,
    pointsScored: open.pointsScored,
  };

  let list = team.closedStints.get(personId);
  if (!list) {
    list = [];
    team.closedStints.set(personId, list);
  }
  list.push(seg);
}

function canonicalLineupKey(active: Set<string>): { key: string; ids: string[] } {
  const ids = Array.from(active).sort();
  return { key: ids.join('|'), ids };
}

function ensureLineup(team: TeamSimState, ids: string[], key: string): MutableLineup {
  let unit = team.lineups.get(key);
  if (!unit) {
    unit = {
      key,
      playerIds: ids,
      totalSeconds: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      stintCount: 0,
    };
    team.lineups.set(key, unit);
  }
  return unit;
}

function seedStartingLineup(
  team: TeamSimState,
  timeline: TimelineEntry[],
  firstPeriod: PeriodBoundary
): void {
  const explicitStarters = Array.from(team.meta.values()).filter((p) => p.starter);
  const sortedExplicit =
    explicitStarters.length > 5
      ? [...explicitStarters]
          .sort((a, b) => b.boxMinutesSec - a.boxMinutesSec)
          .slice(0, 5)
      : explicitStarters;

  const starterIds = new Set<string>(sortedExplicit.map((p) => p.personId));

  // If fewer than 5 starters are flagged in the box score, infer from early events before first sub-in
  if (starterIds.size < 5) {
    const subbedIn = new Set<string>();
    const q1SubbedOutBeforeIn: string[] = [];
    const q1ActedBeforeIn: string[] = [];
    const laterSubbedOutBeforeIn: string[] = [];

    for (const entry of timeline) {
      if (entry.ev.entityId !== team.entityId || !entry.ev.personId) continue;
      const pid = entry.ev.personId;
      const inFirstPeriod = entry.periodId === firstPeriod.periodId;

      if (entry.subDir === 'in') {
        subbedIn.add(pid);
      } else if (entry.subDir === 'out') {
        if (!subbedIn.has(pid) && !starterIds.has(pid)) {
          if (inFirstPeriod) q1SubbedOutBeforeIn.push(pid);
          else laterSubbedOutBeforeIn.push(pid);
        }
      } else if (inFirstPeriod && entry.onCourtAction) {
        if (!subbedIn.has(pid) && !starterIds.has(pid)) {
          q1ActedBeforeIn.push(pid);
        }
      }
    }

    for (const pid of [
      ...q1SubbedOutBeforeIn,
      ...q1ActedBeforeIn,
      ...laterSubbedOutBeforeIn,
    ]) {
      if (starterIds.size >= 5) break;
      if (starterIds.has(pid)) continue;
      starterIds.add(pid);
      if (explicitStarters.length === 0) {
        const m = team.meta.get(pid);
        if (m) m.starter = true;
      }
    }
  }

  const startClock = formatDurationMmSs(firstPeriod.durationSec);
  for (const pid of starterIds) {
    openPlayerStint(team, pid, firstPeriod.startSec, firstPeriod.periodId, startClock);
  }
}

/**
 * Selects the best active player to rotate out when reconciling a missing sub-in/sub-out.
 * Prefers a player whose next future event is an explicit sub-in (proving they already left),
 * otherwise the player silent for the current period / farthest from any future action.
 */
function pickEvictionCandidate(
  team: TeamSimState,
  timeline: TimelineEntry[],
  fromIndex: number,
  currentPeriodId: number,
  protectedIds: Set<string>
): string | null {
  const candidates = Array.from(team.active).filter(
    (pid) => !protectedIds.has(pid)
  );
  if (candidates.length === 0) return null;

  interface CandidateScore {
    pid: string;
    tier: number; // lower = better eviction candidate
    primaryOrder: number;
    lastSeen: number;
  }

  const scored: CandidateScore[] = candidates.map((pid) => {
    let firstEventIdx = Infinity;
    let firstEventSubDir: 'in' | 'out' | null = null;
    let hasPeriodEvent = false;
    let hasPeriodSubOut = false;

    for (let j = fromIndex; j < timeline.length; j++) {
      const e = timeline[j];
      if (e.ev.entityId !== team.entityId || e.ev.personId !== pid) continue;
      if (e.subDir === null && !e.onCourtAction) continue;

      if (firstEventIdx === Infinity) {
        firstEventIdx = j;
        firstEventSubDir = e.subDir;
      }
      if (e.periodId === currentPeriodId) {
        if (e.subDir === 'out') {
          hasPeriodSubOut = true;
          hasPeriodEvent = true;
        } else if (e.onCourtAction) {
          hasPeriodEvent = true;
        }
      }
      if (firstEventSubDir === 'in') break;
    }

    const lastSeen = team.lastSeenSec.get(pid) ?? -1;

    // Tier 0: Player's very next appearance in PBP is a SUB IN -> they definitely left earlier!
    if (firstEventSubDir === 'in') {
      return { pid, tier: 0, primaryOrder: firstEventIdx, lastSeen };
    }
    // Tier 1: No actions or sub-outs in the remainder of this period
    if (!hasPeriodEvent) {
      return { pid, tier: 1, primaryOrder: lastSeen, lastSeen };
    }
    // Tier 2: No sub-out in this period, rank by farthest future event
    if (!hasPeriodSubOut) {
      return { pid, tier: 2, primaryOrder: -firstEventIdx, lastSeen };
    }
    // Tier 3: Fallback — farthest next event, then longest silent
    return { pid, tier: 3, primaryOrder: -firstEventIdx, lastSeen };
  });

  scored.sort(
    (a, b) =>
      a.tier - b.tier ||
      a.primaryOrder - b.primaryOrder ||
      a.lastSeen - b.lastSeen
  );

  return scored[0]?.pid ?? null;
}

function finalizeTeamAnalysis(team: TeamSimState): TeamRotationAnalysis {
  const players: PlayerRotationRow[] = [];

  for (const [personId, stints] of team.closedStints.entries()) {
    if (!stints.length) continue;
    const meta = team.meta.get(personId);
    const totalSeconds = stints.reduce((acc, s) => acc + s.durationSec, 0);
    const plusMinus = stints.reduce((acc, s) => acc + s.plusMinus, 0);
    const points = stints.reduce((acc, s) => acc + s.pointsScored, 0);
    if (totalSeconds <= 0 && points <= 0) continue;

    players.push({
      personId,
      name: meta?.name || 'Player',
      bib: meta?.bib ?? null,
      starter: Boolean(meta?.starter),
      totalSeconds,
      plusMinus,
      points,
      stints,
    });
  }

  players.sort(
    (a, b) =>
      b.totalSeconds - a.totalSeconds ||
      Number(b.starter) - Number(a.starter) ||
      b.points - a.points ||
      a.name.localeCompare(b.name)
  );

  const playerSecondsById = new Map(
    players.map((p) => [p.personId, p.totalSeconds])
  );

  const allFiveMan: LineupUnit[] = Array.from(team.lineups.values())
    .filter((u) => u.playerIds.length === 5 && u.totalSeconds > 0)
    .map((u) => {
      const orderedIds = [...u.playerIds].sort((a, b) => {
        const secDiff =
          (playerSecondsById.get(b) ?? 0) - (playerSecondsById.get(a) ?? 0);
        if (secDiff !== 0) return secDiff;
        const na = team.meta.get(a)?.name || a;
        const nb = team.meta.get(b)?.name || b;
        return na.localeCompare(nb);
      });
      return {
        key: u.key,
        playerIds: orderedIds,
        playerNames: orderedIds.map((id) => team.meta.get(id)?.name || 'Player'),
        totalSeconds: u.totalSeconds,
        pointsFor: u.pointsFor,
        pointsAgainst: u.pointsAgainst,
        plusMinus: u.pointsFor - u.pointsAgainst,
        stintCount: Math.max(1, u.stintCount),
      };
    })
    .sort(
      (a, b) =>
        b.totalSeconds - a.totalSeconds ||
        b.plusMinus - a.plusMinus ||
        b.pointsFor - a.pointsFor
    );

  const qualifiedLineups = allFiveMan.filter((u) => u.totalSeconds >= 30);
  const lineups =
    qualifiedLineups.length > 0 ? qualifiedLineups : allFiveMan.slice(0, 6);

  return {
    entityId: team.entityId,
    teamName: team.teamName,
    teamCode: team.teamCode,
    players,
    lineups,
    substitutionCount: team.substitutionCount,
  };
}

/**
 * Reconstructs player stint timelines and 5-man lineup performance from box score + PBP.
 */
export function analyzeGameRotations(
  detail: FixtureDetailData,
  pbpDetail: FixtureDetailData | null
): GameRotationAnalysis {
  const competitors =
    detail.fixture?.competitors?.length
      ? detail.fixture.competitors
      : pbpDetail?.fixture?.competitors || [];
  const homeComp = competitors.find((c) => c.isHome) || competitors[0];
  const awayComp = competitors.find((c) => !c.isHome) || competitors[1];

  const statsRoot =
    detail.statistics?.data?.advanced || detail.statistics?.data?.base;
  const homeRows = statsRoot?.home?.persons?.[0]?.rows || [];
  const awayRows = statsRoot?.away?.persons?.[0]?.rows || [];

  const homeTeam = createTeamState(homeComp, homeRows);
  const awayTeam = createTeamState(awayComp, awayRows);

  const rawPeriods = [...(pbpDetail?.periodData || [])]
    .filter((p) => p.started || (p.events && p.events.length > 0))
    .sort((a, b) => a.periodId - b.periodId);

  if (!pbpDetail || rawPeriods.length === 0 || !homeTeam.entityId || !awayTeam.entityId) {
    return {
      hasSubstitutionData: false,
      totalDuration: 0,
      periodBoundaries: [],
      home: finalizeTeamAnalysis(homeTeam),
      away: finalizeTeamAnalysis(awayTeam),
    };
  }

  const profile = detail.fixture?.profile || pbpDetail.fixture?.profile;
  const regPeriods = profile?.numberOfPeriods || 4;
  const regLengthMin = profile?.periodLength || 10;
  const otLengthMin = profile?.overtimeLength || 5;

  const periodBoundaries: PeriodBoundary[] = [];
  const timeline: TimelineEntry[] = [];
  let runningSec = 0;

  for (let pIdx = 0; pIdx < rawPeriods.length; pIdx++) {
    const p = rawPeriods[pIdx];
    const isOvertime = Boolean(p.isOvertime || p.periodId > regPeriods);
    const durMin = p.durationMinutes || (isOvertime ? otLengthMin : regLengthMin);
    const durSec = durMin * 60;
    const startSec =
      p.elapsedMinutesBeforePeriod != null
        ? p.elapsedMinutesBeforePeriod * 60
        : runningSec;
    const endSec = startSec + durSec;

    periodBoundaries.push({
      periodId: p.periodId,
      label: formatPeriodShort(p.periodId),
      startSec,
      endSec,
      durationSec: durSec,
      isOvertime,
    });

    let prevElapsedInP = 0;
    for (const ev of p.events || []) {
      const remSec = parseClockToRemainingSeconds(ev.clock);
      const rawElapsed =
        remSec != null
          ? Math.max(0, Math.min(durSec, durSec - remSec))
          : prevElapsedInP;
      const elapsedInPeriod = Math.max(prevElapsedInP, rawElapsed);
      prevElapsedInP = elapsedInPeriod;

      const t = startSec + elapsedInPeriod;
      const clock = ev.clock
        ? formatClock(ev.clock)
        : formatDurationMmSs(Math.max(0, durSec - elapsedInPeriod));

      const subDir = classifySubstitutionEvent(ev);
      const onCourtAction = subDir === null && isOnCourtActionEvent(ev);

      // Register any player appearing in PBP who wasn't in box rows
      if (ev.personId) {
        if (ev.entityId === homeTeam.entityId) {
          ensurePlayerMeta(homeTeam, ev.personId, ev);
        } else if (ev.entityId === awayTeam.entityId) {
          ensurePlayerMeta(awayTeam, ev.personId, ev);
        }
      }

      timeline.push({
        ev,
        periodId: p.periodId,
        periodIndex: pIdx,
        elapsedInPeriod,
        t,
        clock,
        subDir,
        onCourtAction,
      });
    }

    if (endSec > runningSec) runningSec = endSec;
  }

  const totalDuration = periodBoundaries[periodBoundaries.length - 1].endSec;

  // Detect whether this game actually tracks substitutions
  let totalSubEvents = 0;
  for (const entry of timeline) {
    if (
      entry.subDir !== null &&
      entry.ev.personId &&
      (entry.ev.entityId === homeTeam.entityId ||
        entry.ev.entityId === awayTeam.entityId)
    ) {
      totalSubEvents += 1;
    }
  }

  if (totalSubEvents === 0) {
    return {
      hasSubstitutionData: false,
      totalDuration,
      periodBoundaries,
      home: finalizeTeamAnalysis(homeTeam),
      away: finalizeTeamAnalysis(awayTeam),
    };
  }

  // Determine active game end (clamped for live/in-progress last period)
  const lastRawPeriod = rawPeriods[rawPeriods.length - 1];
  const lastBoundary = periodBoundaries[periodBoundaries.length - 1];
  const lastPeriodEvents = timeline.filter(
    (e) => e.periodId === lastBoundary.periodId
  );
  let activeEndSec = lastBoundary.endSec;
  let activeEndPeriodId = lastBoundary.periodId;
  let activeEndClock = '0:00';
  if (lastRawPeriod.ended === false) {
    if (lastPeriodEvents.length > 0) {
      const lastEv = lastPeriodEvents[lastPeriodEvents.length - 1];
      activeEndSec = lastEv.t;
      activeEndPeriodId = lastEv.periodId;
      activeEndClock = lastEv.clock;
    } else {
      activeEndSec = lastBoundary.startSec;
      activeEndPeriodId = lastBoundary.periodId;
      activeEndClock = formatDurationMmSs(lastBoundary.durationSec);
    }
  }

  // Seed starting lineups at start of first period
  const firstPeriod = periodBoundaries[0];
  seedStartingLineup(homeTeam, timeline, firstPeriod);
  seedStartingLineup(awayTeam, timeline, firstPeriod);

  let lastT = firstPeriod.startSec;
  let lastPeriodId = firstPeriod.periodId;
  let lastClock = formatDurationMmSs(firstPeriod.durationSec);
  let curH = 0;
  let curA = 0;

  // Track players who explicitly entered/acted at the current timestamp so overflow cleanup never evicts them
  const touchedAtLastT = {
    home: new Set<string>(),
    away: new Set<string>(),
  };

  const advanceTimeTo = (nextT: number) => {
    const dt = nextT - lastT;
    if (dt <= 0) return;

    for (const team of [homeTeam, awayTeam]) {
      if (team.active.size === 5) {
        const { key, ids } = canonicalLineupKey(team.active);
        const unit = ensureLineup(team, ids, key);
        if (team.currentLineupKey !== key) {
          unit.stintCount += 1;
          team.currentLineupKey = key;
        }
        unit.totalSeconds += dt;
      } else {
        team.currentLineupKey = null;
      }
    }
    lastT = nextT;
  };

  const reconcileOverflows = (nextTimelineIdx: number) => {
    for (const [team, touched] of [
      [homeTeam, touchedAtLastT.home],
      [awayTeam, touchedAtLastT.away],
    ] as const) {
      while (team.active.size > 5) {
        const evictId = pickEvictionCandidate(
          team,
          timeline,
          nextTimelineIdx,
          lastPeriodId,
          touched
        );
        if (!evictId) break;
        closePlayerStint(team, evictId, lastT, lastPeriodId, lastClock);
      }
    }
  };

  const creditScoreDelta = (dH: number, dA: number) => {
    if (dH <= 0 && dA <= 0) return;

    for (const stint of homeTeam.openStints.values()) {
      stint.pointsFor += dH;
      stint.pointsAgainst += dA;
    }
    for (const stint of awayTeam.openStints.values()) {
      stint.pointsFor += dA;
      stint.pointsAgainst += dH;
    }

    if (homeTeam.active.size === 5) {
      const { key, ids } = canonicalLineupKey(homeTeam.active);
      const unit = ensureLineup(homeTeam, ids, key);
      if (homeTeam.currentLineupKey !== key) {
        unit.stintCount += 1;
        homeTeam.currentLineupKey = key;
      }
      unit.pointsFor += dH;
      unit.pointsAgainst += dA;
    }
    if (awayTeam.active.size === 5) {
      const { key, ids } = canonicalLineupKey(awayTeam.active);
      const unit = ensureLineup(awayTeam, ids, key);
      if (awayTeam.currentLineupKey !== key) {
        unit.stintCount += 1;
        awayTeam.currentLineupKey = key;
      }
      unit.pointsFor += dA;
      unit.pointsAgainst += dH;
    }
  };

  for (let i = 0; i < timeline.length; i++) {
    const entry = timeline[i];
    const { ev } = entry;

    if (entry.t > lastT) {
      reconcileOverflows(i);
      advanceTimeTo(entry.t);
      touchedAtLastT.home.clear();
      touchedAtLastT.away.clear();
    }
    lastPeriodId = entry.periodId;
    lastClock = entry.clock;

    const side: 'home' | 'away' | null =
      ev.entityId === homeTeam.entityId
        ? 'home'
        : ev.entityId === awayTeam.entityId
        ? 'away'
        : null;
    const team = side === 'home' ? homeTeam : side === 'away' ? awayTeam : null;
    const touchedSet =
      side === 'home'
        ? touchedAtLastT.home
        : side === 'away'
        ? touchedAtLastT.away
        : null;

    if (entry.subDir && team && ev.personId) {
      team.substitutionCount += 1;

      if (entry.subDir === 'out') {
        if (team.active.has(ev.personId)) {
          const open = team.openStints.get(ev.personId);
          // If subbed out right at a new period boundary (10:00/5:00), attribute end label cleanly to previous period 0:00
          let closePeriodId = entry.periodId;
          let closeClock = entry.clock;
          if (
            entry.elapsedInPeriod === 0 &&
            entry.periodIndex > 0 &&
            open &&
            open.startPeriodId < entry.periodId
          ) {
            closePeriodId = periodBoundaries[entry.periodIndex - 1].periodId;
            closeClock = '0:00';
          }
          closePlayerStint(team, ev.personId, entry.t, closePeriodId, closeClock);
        }
      } else {
        if (!team.active.has(ev.personId)) {
          openPlayerStint(team, ev.personId, entry.t, entry.periodId, entry.clock);
        }
        team.lastSeenSec.set(ev.personId, entry.t);
        touchedSet?.add(ev.personId);
      }
    } else if (entry.onCourtAction && team && ev.personId) {
      if (!team.active.has(ev.personId)) {
        // Missing sub-in reconciliation: smoothly enter the player into active set
        if (team.active.size >= 5) {
          const protectedIds = new Set<string>(touchedSet || []);
          protectedIds.add(ev.personId);
          const evictId = pickEvictionCandidate(
            team,
            timeline,
            i + 1,
            entry.periodId,
            protectedIds
          );
          if (evictId) {
            closePlayerStint(team, evictId, entry.t, entry.periodId, entry.clock);
          }
        }
        openPlayerStint(team, ev.personId, entry.t, entry.periodId, entry.clock);
      }
      team.lastSeenSec.set(ev.personId, entry.t);
      touchedSet?.add(ev.personId);
    }

    // Apply score delta (preferring authoritative ev.scores, falling back to made shots if scores omitted)
    const etLower = (ev.eventType || '').trim().toLowerCase();
    const madeShotPts =
      ev.success === true
        ? etLower === '3pt'
          ? 3
          : etLower === '2pt'
          ? 2
          : etLower === 'freethrow'
          ? 1
          : 0
        : 0;

    let dH = 0;
    let dA = 0;
    if (
      ev.scores &&
      ev.scores[homeTeam.entityId] != null &&
      ev.scores[awayTeam.entityId] != null
    ) {
      const hs = ev.scores[homeTeam.entityId];
      const as = ev.scores[awayTeam.entityId];
      dH = Math.max(0, hs - curH);
      dA = Math.max(0, as - curA);
      curH = hs;
      curA = as;
    } else if (madeShotPts > 0 && side) {
      if (side === 'home') {
        dH = madeShotPts;
        curH += madeShotPts;
      } else {
        dA = madeShotPts;
        curA += madeShotPts;
      }
    }

    if (dH > 0 || dA > 0) {
      creditScoreDelta(dH, dA);
    }

    if (madeShotPts > 0 && team && ev.personId) {
      const open = team.openStints.get(ev.personId);
      if (open) {
        open.pointsScored += madeShotPts;
      }
    }
  }

  // Finalize remaining clock & close all open stints at active game end
  reconcileOverflows(timeline.length);
  if (activeEndSec > lastT) {
    advanceTimeTo(activeEndSec);
  }

  for (const team of [homeTeam, awayTeam]) {
    const remainingIds = Array.from(team.active);
    for (const pid of remainingIds) {
      closePlayerStint(team, pid, activeEndSec, activeEndPeriodId, activeEndClock);
    }
  }

  return {
    hasSubstitutionData: true,
    totalDuration,
    periodBoundaries,
    home: finalizeTeamAnalysis(homeTeam),
    away: finalizeTeamAnalysis(awayTeam),
  };
}
