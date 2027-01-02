import { fetchFixtureDetail, fetchLeagueFixtures, isGameFinished, type LeagueFixturesResult } from './api';
import { extractNormalizedShots } from './seasonShots';
import { classifyShotZone, FIBA_ZONES, getZoneDef, type NormalizedShot, type ZoneId } from './shotZones';
import type { Competitor, FixtureDetailData, FixtureSummary, PlayByPlayEvent } from './types';

export type RegionId = 'paint' | 'mid' | 'three';
export const MATCHUP_REGIONS: { id: RegionId; label: string; short: string }[] = [
  { id: 'paint', label: 'Rim & paint', short: 'Paint' },
  { id: 'mid', label: 'Mid-range', short: 'Mid' },
  { id: 'three', label: 'Three-point range', short: '3PT' },
];

export const REGION_FLOOR_PPS: Record<RegionId, number> = { paint: 1.0, mid: 0.88, three: 0.96 };
export const REGION_BASE_PPS: Record<RegionId, number> = { paint: 1.08, mid: 0.82, three: 1.02 };
export const REGION_BASE_SHARE: Record<RegionId, number> = { paint: 0.48, mid: 0.14, three: 0.38 };
export const REGION_MIN_SHARE: Record<RegionId, number> = { paint: 0.2, mid: 0.14, three: 0.2 };

export type TacticalZoneId = 'rim' | 'short_paint' | 'mid' | 'corner_three' | 'arc_three';
export interface TacticalZoneDef {
  id: TacticalZoneId;
  label: string;
  areaText: string;
  parentRegion: RegionId;
  fibaZones: ZoneId[];
  basePps: number;
  floorPps: number;
  baseShare: number;
  minShare: number;
  minAtt: number;
}
export const TACTICAL_ZONES: TacticalZoneDef[] = [
  {
    id: 'rim',
    label: 'At the rim',
    areaText: 'at the rim',
    parentRegion: 'paint',
    fibaZones: ['rim'],
    basePps: 1.2,
    floorPps: 1.08,
    baseShare: 0.3,
    minShare: 0.14,
    minAtt: 18,
  },
  {
    id: 'short_paint',
    label: 'Short paint',
    areaText: 'in the short paint',
    parentRegion: 'paint',
    fibaZones: ['paint'],
    basePps: 0.86,
    floorPps: 0.82,
    baseShare: 0.18,
    minShare: 0.1,
    minAtt: 14,
  },
  {
    id: 'mid',
    label: 'Mid-range',
    areaText: 'from mid-range',
    parentRegion: 'mid',
    fibaZones: ['mid_left', 'mid_center', 'mid_right'],
    basePps: 0.82,
    floorPps: 0.84,
    baseShare: 0.14,
    minShare: 0.12,
    minAtt: 14,
  },
  {
    id: 'corner_three',
    label: 'Corner threes',
    areaText: 'from the corners',
    parentRegion: 'three',
    fibaZones: ['three_corner_l', 'three_corner_r'],
    basePps: 1.08,
    floorPps: 0.96,
    baseShare: 0.11,
    minShare: 0.08,
    minAtt: 12,
  },
  {
    id: 'arc_three',
    label: 'Wing & top threes',
    areaText: 'from three-point range',
    parentRegion: 'three',
    fibaZones: ['three_wing_l', 'three_top', 'three_wing_r'],
    basePps: 1.02,
    floorPps: 0.93,
    baseShare: 0.27,
    minShare: 0.16,
    minAtt: 18,
  },
];

export interface TacticalShotFocus {
  tacticalZone: TacticalZoneId | null;
  region: RegionId;
  label: string;
  areaText: string;
  focusFibaZone?: ZoneId;
  off: ShotCounts;
  all: ShotCounts;
  basePps: number;
  score: number;
}

export function shortTeamTag(team: Pick<Competitor, 'code' | 'name'>): string {
  const rawCode = team.code?.trim();
  if (rawCode && rawCode.length <= 8) return rawCode;
  const name = (team.name || '').trim();
  if (name && name.length <= 8) return name;
  const letters = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return letters.slice(0, 3) || 'TM';
}

export interface ShotCounts {
  attempts: number;
  made: number;
  threeMade: number;
  points: number;
  fgPct: number | null;
  efgPct: number | null;
  pps: number | null;
  share: number;
}
export interface ShotProfile extends ShotCounts {
  regions: Record<RegionId, ShotCounts>;
  zones: Record<ZoneId, ShotCounts>;
}
export interface PlayerThreat {
  id: string;
  name: string;
  bib?: string | null;
  portraitUrl?: string;
  shots: NormalizedShot[];
  games: number;
  profile: ShotProfile;
}
export interface GameSample {
  fixture: FixtureSummary;
  status: 'usable' | 'partial' | 'missing' | 'failed';
  reason?: string;
  shots: NormalizedShot[];
  recorded: Record<string, number>;
  mapped: Record<string, number>;
  boxReconciled: boolean;
  portraits?: Record<string, string>;
}
export interface TeamRecordSummary {
  wins: number;
  losses: number;
  form: Array<'W' | 'L'>;
  ptsFor: number | null;
  ptsAgainst: number | null;
  scoredGames: number;
}
export interface HeadToHeadMeeting {
  fixture: FixtureSummary;
  status: GameSample['status'];
  reason?: string;
  ownIsHome: boolean;
  ownScore: number | null;
  oppScore: number | null;
  outcome: 'W' | 'L' | null;
  ownOffense: ShotProfile | null;
  oppOffense: ShotProfile | null;
}
export interface MatchupTeam {
  team: Competitor;
  eligible: number;
  tracked: number;
  partial: number;
  missing: number;
  failed: number;
  boxReconciled: number;
  record: TeamRecordSummary;
  offense: ShotProfile;
  allowed: ShotProfile;
  players: PlayerThreat[];
  offenseShots: NormalizedShot[];
  allowedShots: NormalizedShot[];
  evidence: GameSample[];
}
export interface MatchupHeaderContext {
  seasonId: string;
  fixture: FixtureSummary;
  teams: [Competitor, Competitor];
  cutoff: number;
  unknownDateGames: number;
  historical: boolean;
  eligibleCount: number;
  cachedCount: number;
}
export interface MatchupReport {
  seasonId: string;
  fixture: FixtureSummary;
  cutoff: number;
  unknownDateGames: number;
  historical: boolean;
  teams: [MatchupTeam, MatchupTeam];
}

const qualifiedTimestamp = /(?:Z|[+-]\d\d:?\d\d)$/i;
export function fixtureTime(fixture: Pick<FixtureSummary, 'startTimeUTC' | 'startTimeLocal'>): number | null {
  const utc = fixture.startTimeUTC?.trim();
  const local = fixture.startTimeLocal?.trim();
  // startTimeUTC is an explicitly UTC field; a local-only value without an offset is ambiguous.
  const source = utc ? (qualifiedTimestamp.test(utc) ? utc : utc + 'Z')
    : local && qualifiedTimestamp.test(local) ? local : '';
  const time = source ? Date.parse(source) : NaN;
  return Number.isFinite(time) ? time : null;
}

function twoTeams(fixture: Pick<FixtureSummary, 'competitors'>): [Competitor, Competitor] | null {
  const list = fixture.competitors || [];
  if (list.length !== 2 || !list[0]?.entityId || !list[1]?.entityId || list[0].entityId === list[1].entityId) return null;
  const home = list.find((c) => c.isHome === true);
  const away = list.find((c) => c.isHome === false);
  return home && away ? [home, away] : null;
}

export function selectPriorGames(games: FixtureSummary[], fixture: FixtureSummary, now: number) {
  const teams = twoTeams(fixture);
  const tipoff = fixtureTime(fixture);
  if (!teams || tipoff == null || fixture.timesUnconfirmed) throw new Error('This fixture needs a confirmed tip-off and two verified teams before it can be scouted.');
  const historical = tipoff <= now;
  const cutoff = Math.min(tipoff, now);
  const ids = new Set(teams.map((team) => team.entityId));
  const seen = new Set<string>();
  const eligible: FixtureSummary[] = [];
  let unknownDateGames = 0;
  for (const game of games) {
    if (!game.fixtureId || seen.has(game.fixtureId) || game.fixtureId === fixture.fixtureId || !isGameFinished(game.status?.value)) continue;
    const competitors = twoTeams(game);
    if (!competitors?.some((team) => ids.has(team.entityId))) continue;
    seen.add(game.fixtureId);
    const start = fixtureTime(game);
    if (start == null || game.timesUnconfirmed) { unknownDateGames++; continue; }
    // A prior start alone does not establish a prior finish. For historical previews use a
    // conservative buffer because this feed does not expose a verified completed-at timestamp.
    if (start >= cutoff || (historical && cutoff - start < 4 * 60 * 60 * 1000)) continue;
    eligible.push(game);
  }
  eligible.sort((a, b) => fixtureTime(a)! - fixtureTime(b)! || a.fixtureId.localeCompare(b.fixtureId));
  return { teams, cutoff, historical, eligible, unknownDateGames };
}

function emptySample(fixture: FixtureSummary, status: GameSample['status'], reason?: string): GameSample {
  return { fixture, status, reason, shots: [], recorded: {}, mapped: {}, boxReconciled: false };
}

export function parseFiniteScore(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isFinite(num) && num >= 0 ? num : null;
}

// The exact verified fixture already carries portrait URLs. Never join on jersey or
// name (neither is unique); never construct a photo URL or fetch another roster.
const portraitKey = (entityId: string, personId: string) => JSON.stringify([entityId, personId]);
function approvedPortraitUrl(raw: string | null | undefined): string | undefined {
  if (!raw) return;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch { /* Missing or malformed media falls back to initials. */ }
}

function gamePortraits(valid: PlayByPlayEvent[], detail: FixtureDetailData, teams: [Competitor, Competitor]): Record<string,string> {
  const values = new Map<string, Set<string>>();
  const exactPlayers = new Set(valid.filter(e => e.entityId && e.personId).map(e => portraitKey(e.entityId!, e.personId!)));
  function add(team: string, person: string, raw?: string | null) {
    const key = portraitKey(team, person), url = approvedPortraitUrl(raw);
    if (!exactPlayers.has(key) || !url) return;
    if (!values.has(key)) values.set(key, new Set());
    values.get(key)!.add(url);
  }
  for (const e of valid) if (e.personId && e.entityId) add(e.entityId, e.personId, e.personImage);
  const stats = detail.statistics?.data;
  for (const block of [stats?.base, stats?.advanced]) {
    if (!block) continue;
    ([block.home, block.away]).forEach((side, i) => {
      for (const group of side?.persons || []) for (const row of group.rows || []) {
        if (row.entityId === teams[i].entityId && row.personId) add(row.entityId, row.personId, row.personImage);
      }
    });
  }
  // Conflicting images within a game are ambiguous; use the neutral fallback.
  return Object.fromEntries([...values].filter(([,urls])=>urls.size===1).map(([k,urls])=>[k, [...urls][0]]));
}

function seasonIds(detail: FixtureDetailData): string[] {
  return [detail.seasonId, detail.fixture?.seasonId, detail.banner?.season?.id].filter((value): value is string => !!value);
}

export function inspectGame(fixture: FixtureSummary, detail: FixtureDetailData, season: string): GameSample {
  const expected = twoTeams(fixture);
  const actual = detail.fixture && twoTeams(detail.fixture);
  if (!expected || !actual || detail.fixture.fixtureId !== fixture.fixtureId ||
      expected.some((team, idx) => team.entityId !== actual[idx].entityId) ||
      seasonIds(detail).some((value) => value !== season)) {
    return emptySample(fixture, 'failed', 'Fixture or season mismatch');
  }
  if (!isGameFinished(detail.fixture.status)) {
    return emptySample(fixture, 'failed', 'Not confirmed final');
  }
  const ids = new Set(expected.map((team) => team.entityId));
  const recorded: Record<string, number> = Object.fromEntries([...ids].map((id) => [id, 0]));
  const mapped: Record<string, number> = { ...recorded };
  const eventsById = new Map<string, PlayByPlayEvent>();
  const conflicts = new Set<string>();
  let identityMissing = false;
  const periods = detail.periodData || [];
  for (const period of periods) {
    for (const ev of period.events || []) {
      if (ev.eventType !== '2pt' && ev.eventType !== '3pt') continue;
      if (!ev.eventId || !ev.entityId || !ids.has(ev.entityId)) { identityMissing = true; continue; }
      const previous = eventsById.get(ev.eventId);
      if (previous && (previous.entityId !== ev.entityId || previous.success !== ev.success ||
          previous.eventType !== ev.eventType || previous.personId !== ev.personId || previous.x !== ev.x || previous.y !== ev.y)) {
        conflicts.add(ev.eventId);
        continue;
      }
      eventsById.set(ev.eventId, ev);
    }
  }
  const valid: PlayByPlayEvent[] = [];
  for (const ev of eventsById.values()) {
    recorded[ev.entityId!] += 1;
    if (conflicts.has(ev.eventId) || typeof ev.success !== 'boolean' ||
        typeof ev.x !== 'number' || typeof ev.y !== 'number' ||
        !Number.isFinite(ev.x) || !Number.isFinite(ev.y) || ev.x < 0 || ev.x > 100 || ev.y < 0 || ev.y > 100) continue;
    valid.push(ev);
    mapped[ev.entityId!] += 1;
  }
  const shots = extractNormalizedShots({ ...detail, periodData: [{ periodId: 1, events: valid }] });
  const statRoot = detail.statistics?.data?.advanced || detail.statistics?.data?.base;
  let boxReconciled = Boolean(statRoot);
  let integrityMismatch = false;
  const expectedSides = [statRoot?.home.entity, statRoot?.away.entity];
  for (let i = 0; i < expected.length; i++) {
    const id = expected[i].entityId;
    const stat = expectedSides[i];
    const two = stat?.pointsTwoAttempted;
    const three = stat?.pointsThreeAttempted;
    if (typeof two === 'number' && typeof three === 'number' && Number.isFinite(two + three) && two >= 0 && three >= 0) {
      const official = two + three;
      if (recorded[id] > official) integrityMismatch = true;
      recorded[id] = Math.max(recorded[id], official);
    } else boxReconciled = false;
  }
  const expectedPeriodCount = detail.fixture.profile?.numberOfPeriods || 4;
  const periodIds = new Set(periods.map((period) => Number(period.periodId)));
  const hasAllPeriods = Array.from({ length: expectedPeriodCount }, (_, i) => i + 1).every((id) => periodIds.has(id));
  const usable = !identityMissing && !integrityMismatch && conflicts.size === 0 && hasAllPeriods &&
    [...ids].every((id) => mapped[id] >= 10 && mapped[id] / Math.max(1, recorded[id]) >= 0.75);
  const status = usable ? 'usable' : shots.length || eventsById.size ? 'partial' : 'missing';
  let reason: string | undefined;
  if (status === 'missing') {
    reason = 'No mapped shots';
  } else if (status === 'partial') {
    if (conflicts.size > 0) reason = 'Conflicting shot events';
    else if (integrityMismatch) reason = 'PBP exceeds official FGA';
    else if (identityMissing) reason = 'Unattributed shot events';
    else if (!hasAllPeriods) reason = 'Missing regulation period';
    else {
      const failing = expected.find((team) => {
        const id = team.entityId;
        return mapped[id] < 10 || mapped[id] / Math.max(1, recorded[id]) < 0.75;
      });
      if (failing) {
        const id = failing.entityId;
        const label = shortTeamTag(failing);
        reason = mapped[id] < 10 ? `${label} <10 mapped shots` : `${label} <75% FGA mapped`;
      } else {
        reason = 'Incomplete shot coverage';
      }
    }
  }
  return { fixture, status, reason, shots, recorded, mapped, boxReconciled, portraits: usable ? gamePortraits(valid, detail, expected) : undefined };
}

export function summarizeShots(shots: NormalizedShot[]): ShotProfile {
  const makeCounts = (): ShotCounts => ({
    attempts: 0, made: 0, threeMade: 0, points: 0, fgPct: null, efgPct: null, pps: null, share: 0,
  });
  const zones = Object.fromEntries(FIBA_ZONES.map((z) => [z.id, makeCounts()])) as Record<ZoneId, ShotCounts>;
  const overall: ShotProfile = {
    ...makeCounts(),
    regions: { paint: makeCounts(), mid: makeCounts(), three: makeCounts() },
    zones,
  };
  for (const shot of shots) {
    const zoneId = classifyShotZone(shot);
    const zone = getZoneDef(zoneId);
    const key = zone.dietBucket === 'rim' ? 'paint' : zone.dietBucket;
    for (const count of [overall, overall.regions[key], overall.zones[zoneId]]) {
      count.attempts++;
      if (shot.made) {
        count.made++;
        if (shot.isThree) count.threeMade++;
        count.points += shot.isThree ? 3 : 2;
      }
    }
  }
  for (const count of [overall, ...Object.values(overall.regions), ...Object.values(overall.zones)]) {
    count.fgPct = count.attempts ? (count.made / count.attempts) * 100 : null;
    count.efgPct = count.attempts ? ((count.made + 0.5 * count.threeMade) / count.attempts) * 100 : null;
    count.pps = count.attempts ? count.points / count.attempts : null;
    count.share = overall.attempts ? count.attempts / overall.attempts : 0;
  }
  return overall;
}

export function aggregateMatchupTeam(team: Competitor, samples: GameSample[]): MatchupTeam {
  const evidence = samples.filter((game) => game.fixture.competitors.some((c) => c.entityId === team.entityId));
  const usable = evidence.filter((game) => game.status === 'usable');
  const offenseShots: NormalizedShot[] = [];
  const allowedShots: NormalizedShot[] = [];
  const players = new Map<string, { shots: NormalizedShot[]; fixtures: Set<string>; portraitUrl?: string; portraitTime?: number }>();
  let wins = 0;
  let losses = 0;
  let scoredGames = 0;
  let totalFor = 0;
  let totalAgainst = 0;
  const form: Array<'W' | 'L'> = [];
  for (const game of evidence) {
    const self = game.fixture.competitors.find((c) => c.entityId === team.entityId);
    const other = game.fixture.competitors.find((c) => c.entityId !== team.entityId);
    const sFor = parseFiniteScore(self?.score);
    const sAgainst = parseFiniteScore(other?.score);
    if (sFor != null && sAgainst != null) {
      scoredGames++;
      totalFor += sFor;
      totalAgainst += sAgainst;
      if (sFor > sAgainst) { wins++; form.push('W'); }
      else if (sFor < sAgainst) { losses++; form.push('L'); }
    }
  }
  for (const game of usable) {
    for (const shot of game.shots) {
      if (shot.entityId !== team.entityId) { allowedShots.push(shot); continue; }
      offenseShots.push(shot);
      if (!shot.personId) continue;
      let entry = players.get(shot.personId);
      if (!entry) {
        entry = { shots: [], fixtures: new Set<string>() };
        players.set(shot.personId, entry);
      }
      const portraitTime = fixtureTime(game.fixture) ?? -Infinity;
      const portraitUrl = game.portraits?.[portraitKey(team.entityId, shot.personId)];
      if (portraitUrl && (entry.portraitTime === undefined || portraitTime >= entry.portraitTime)) {
        entry.portraitUrl = portraitUrl;
        entry.portraitTime = portraitTime;
      }
      entry.shots.push(shot);
      entry.fixtures.add(game.fixture.fixtureId);
    }
  }
  const threats = [...players.entries()].map(([id, entry]) => {
    const latest = entry.shots[entry.shots.length - 1];
    return { id, name: latest.name || 'Player', bib: latest.bib, portraitUrl: entry.portraitUrl, games: entry.fixtures.size, shots: entry.shots, profile: summarizeShots(entry.shots) };
  }).sort((a, b) => b.profile.points - a.profile.points || b.profile.attempts - a.profile.attempts || a.id.localeCompare(b.id));
  return {
    team, eligible: evidence.length, tracked: usable.length,
    partial: evidence.filter((game) => game.status === 'partial').length,
    missing: evidence.filter((game) => game.status === 'missing').length,
    failed: evidence.filter((game) => game.status === 'failed').length,
    boxReconciled: usable.filter((game) => game.boxReconciled).length,
    record: {
      wins, losses, form, scoredGames,
      ptsFor: scoredGames ? totalFor / scoredGames : null,
      ptsAgainst: scoredGames ? totalAgainst / scoredGames : null,
    },
    offense: summarizeShots(offenseShots), allowed: summarizeShots(allowedShots),
    players: threats, offenseShots, allowedShots, evidence,
  };
}

/** Re-aggregate the team over the most recent `maxGames` prior eligible fixtures. */
export function sliceMatchupTeamWindow(team: MatchupTeam, maxGames: number | null): MatchupTeam {
  if (maxGames == null || maxGames <= 0 || team.evidence.length <= maxGames) return team;
  return aggregateMatchupTeam(team.team, team.evidence.slice(-maxGames));
}

/** Extract prior head-to-head meetings between `own` and `opp` inside the verified window (newest first). */
export function extractHeadToHead(own: MatchupTeam, opp: MatchupTeam): HeadToHeadMeeting[] {
  const meetings: HeadToHeadMeeting[] = [];
  for (const game of own.evidence) {
    const ownComp = game.fixture.competitors.find((c) => c.entityId === own.team.entityId);
    const oppComp = game.fixture.competitors.find((c) => c.entityId === opp.team.entityId);
    if (!ownComp || !oppComp) continue;
    const ownScore = parseFiniteScore(ownComp.score);
    const oppScore = parseFiniteScore(oppComp.score);
    const outcome = ownScore != null && oppScore != null && ownScore !== oppScore
      ? (ownScore > oppScore ? 'W' : 'L')
      : null;
    const usable = game.status === 'usable';
    meetings.push({
      fixture: game.fixture,
      status: game.status,
      reason: game.reason,
      ownIsHome: Boolean(ownComp.isHome),
      ownScore,
      oppScore,
      outcome,
      ownOffense: usable ? summarizeShots(game.shots.filter((s) => s.entityId === own.team.entityId)) : null,
      oppOffense: usable ? summarizeShots(game.shots.filter((s) => s.entityId === opp.team.entityId)) : null,
    });
  }
  return meetings.reverse();
}

/** Directional split strictly across perimeter wing & corner 3PT zones (never paint/mid-range). */
export function computeWingCornerSplit(shots: NormalizedShot[]): {
  left: number; right: number; sample: number; lean: 'left' | 'right' | 'balanced'; pct: number;
} {
  let left = 0;
  let right = 0;
  for (const s of shots) {
    const zid = classifyShotZone(s);
    if (zid === 'three_corner_l' || zid === 'three_wing_l') left++;
    else if (zid === 'three_corner_r' || zid === 'three_wing_r') right++;
  }
  const sample = left + right;
  if (sample < 12) return { left, right, sample, lean: 'balanced', pct: 50 };
  const leftPct = (left / sample) * 100;
  if (leftPct >= 61) return { left, right, sample, lean: 'left', pct: Math.round(leftPct) };
  if (leftPct <= 39) return { left, right, sample, lean: 'right', pct: Math.round(100 - leftPct) };
  return { left, right, sample, lean: 'balanced', pct: Math.round(Math.max(leftPct, 100 - leftPct)) };
}

export function hasMatchupEvidence(team: MatchupTeam): boolean {
  return team.tracked >= 3 && team.tracked / Math.max(1, team.eligible) >= 0.6;
}

/** Aggregate a 5-zone tactical bucket from a profile's 10 FIBA zone counts. */
export function summarizeTacticalZone(profile: ShotProfile, id: TacticalZoneId): ShotCounts {
  const def = TACTICAL_ZONES.find((z) => z.id === id)!;
  let attempts = 0;
  let made = 0;
  let threeMade = 0;
  let points = 0;
  for (const zid of def.fibaZones) {
    const z = profile.zones[zid];
    if (!z) continue;
    attempts += z.attempts;
    made += z.made;
    threeMade += z.threeMade;
    points += z.points;
  }
  return {
    attempts,
    made,
    threeMade,
    points,
    fgPct: attempts ? (made / attempts) * 100 : null,
    efgPct: attempts ? ((made + 0.5 * threeMade) / attempts) * 100 : null,
    pps: attempts ? points / attempts : null,
    share: profile.attempts ? attempts / profile.attempts : 0,
  };
}

/**
 * Baseline-normalized mismatch score: measures efficiency lift above zone baseline
 * plus relative volume intensity vs. typical FIBA share (so high-share Paint never
 * automatically outranks a genuinely superior 3PT or mid-range mismatch).
 */
export function mismatchScore(off: ShotCounts, all: ShotCounts, basePps: number, baseShare: number): number {
  const offEffLift = ((off.pps ?? 0) - basePps) / basePps;
  const allEffLift = ((all.pps ?? 0) - basePps) / basePps;
  const volRatio = Math.sqrt(off.share * Math.max(0.03, all.share)) / baseShare;
  const volLift = Math.min(1.5, volRatio) - 1;
  return (offEffLift + allEffLift) * 2.4 + volLift * 0.45;
}

export function chooseReviewArea(attacking: MatchupTeam, defending: MatchupTeam): RegionId | null {
  if (!hasMatchupEvidence(attacking) || !hasMatchupEvidence(defending)) return null;
  const candidates = MATCHUP_REGIONS.filter(({ id }) => {
    const offense = attacking.offense.regions[id];
    const allowed = defending.allowed.regions[id];
    const floor = REGION_FLOOR_PPS[id];
    // Descriptive screen, not a significance test or prediction. Require an actual
    // frequent scoring area AND observed efficiency on both sides relative to zone scale.
    return offense.attempts >= 20 && allowed.attempts >= 20 && offense.share >= REGION_MIN_SHARE[id] &&
      (offense.pps ?? 0) >= floor && (allowed.pps ?? 0) >= floor;
  });
  return candidates.sort((a, b) => {
    const score = (id: RegionId) => mismatchScore(
      attacking.offense.regions[id], defending.allowed.regions[id],
      REGION_BASE_PPS[id], REGION_BASE_SHARE[id]
    );
    return score(b.id) - score(a.id);
  })[0]?.id ?? null;
}

/**
 * Select the strongest 5-zone tactical shot focus (Rim, Short Paint, Mid-Range,
 * Corner 3s, Above-the-Break 3s), falling back to the 3 macro regions when smaller
 * early-season samples split attempts below sub-zone minimums.
 */
export function chooseTacticalShotFocus(attacking: MatchupTeam, defending: MatchupTeam): TacticalShotFocus | null {
  if (!hasMatchupEvidence(attacking) || !hasMatchupEvidence(defending)) return null;

  const candidates: TacticalShotFocus[] = [];
  for (const def of TACTICAL_ZONES) {
    const off = summarizeTacticalZone(attacking.offense, def.id);
    const all = summarizeTacticalZone(defending.allowed, def.id);
    if (
      off.attempts < def.minAtt ||
      all.attempts < def.minAtt ||
      off.share < def.minShare ||
      (off.pps ?? 0) < def.floorPps ||
      (all.pps ?? 0) < def.floorPps
    ) continue;

    // Pick the more active specific FIBA sub-zone (e.g. left vs right corner 3) for deep-link highlighting.
    let focusFibaZone: ZoneId | undefined;
    if (def.fibaZones.length === 1) {
      focusFibaZone = def.fibaZones[0];
    } else if (def.id === 'corner_three') {
      const [l, r] = def.fibaZones;
      const lVol = (attacking.offense.zones[l]?.attempts || 0) + (defending.allowed.zones[l]?.attempts || 0);
      const rVol = (attacking.offense.zones[r]?.attempts || 0) + (defending.allowed.zones[r]?.attempts || 0);
      focusFibaZone = lVol >= rVol ? l : r;
    }

    candidates.push({
      tacticalZone: def.id,
      region: def.parentRegion,
      label: def.label,
      areaText: def.areaText,
      focusFibaZone,
      off,
      all,
      basePps: def.basePps,
      score: mismatchScore(off, all, def.basePps, def.baseShare),
    });
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0];
  }

  // Fallback to 3 macro regions for smaller samples where sub-zones split attempts below minAtt.
  const region = chooseReviewArea(attacking, defending);
  if (!region) return null;
  const off = attacking.offense.regions[region];
  const all = defending.allowed.regions[region];
  const meta = MATCHUP_REGIONS.find((r) => r.id === region)!;
  const areaTextMap: Record<RegionId, string> = { paint: 'in the paint', mid: 'from mid-range', three: 'from three' };
  return {
    tacticalZone: null,
    region,
    label: meta.label,
    areaText: areaTextMap[region],
    off,
    all,
    basePps: REGION_BASE_PPS[region],
    score: mismatchScore(off, all, REGION_BASE_PPS[region], REGION_BASE_SHARE[region]),
  };
}

export function qualifiedThreats(team: MatchupTeam, limit = 6): PlayerThreat[] {
  if (!hasMatchupEvidence(team)) return [];
  const qualified = team.players.filter((player) => player.games >= 2 && player.profile.attempts >= 10 && player.profile.points > 0);
  return limit > 0 ? qualified.slice(0, limit) : qualified;
}

// Scoped cache of verified usable PBP samples (memory + bounded localStorage) with full provenance.
// The older shared shot cache lacks raw-attempt/period/season provenance, so never treat it as matchup evidence.
const SAMPLE_STORAGE_PREFIX = 'ba_matchup_sample_v1:';
const SAMPLE_INDEX_KEY = 'ba_matchup_sample_index_v1';
const MAX_MEMORY_SAMPLES = 200;
const MAX_PERSISTED_SAMPLES = 80;
const RECENT_GAME_WINDOW_MS = 48 * 60 * 60 * 1000;
const RECENT_SAMPLE_TTL = 15 * 60_000;
const PERSISTED_SAMPLE_TTL = 7 * 24 * 60 * 60 * 1000;
const SCHEDULE_TTL = 2 * 60_000;
const FETCH_CONCURRENCY = 6;

interface PersistedGameSample {
  v: 1;
  websiteId: string;
  seasonId: string;
  fixtureId: string;
  teamIds: [string, string];
  fetchedAt: number;
  status: 'usable';
  shots: NormalizedShot[];
  recorded: Record<string, number>;
  mapped: Record<string, number>;
  boxReconciled: boolean;
  portraits?: Record<string, string>;
}

const verifiedCache = new Map<string, { value: GameSample; fetchedAt: number }>();
const inFlight = new Map<string, Promise<GameSample>>();
const scheduleCache = new Map<string, { value: LeagueFixturesResult; fetchedAt: number }>();

function getStorage(): Storage | null {
  try {
    const storage = typeof globalThis !== 'undefined' ? globalThis.localStorage : undefined;
    if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') return null;
    return storage;
  } catch {
    return null;
  }
}

function canonicalTeamIds(fixture: FixtureSummary): [string, string] {
  const teams = twoTeams(fixture);
  if (teams) return [teams[0].entityId, teams[1].entityId];
  return [fixture.competitors[0]?.entityId || '', fixture.competitors[1]?.entityId || ''];
}

function sampleMemoryKey(websiteId: string, seasonId: string, fixture: FixtureSummary): string {
  return JSON.stringify([websiteId, seasonId, fixture.fixtureId, ...canonicalTeamIds(fixture)]);
}

function sampleStorageKey(websiteId: string, seasonId: string, fixtureId: string): string {
  return `${SAMPLE_STORAGE_PREFIX}${websiteId}:${seasonId}:${fixtureId}`;
}

function sampleMaxAge(fixture: FixtureSummary, now: number): number {
  const tipoff = fixtureTime(fixture);
  if (tipoff == null || now - tipoff < RECENT_GAME_WINDOW_MS) return RECENT_SAMPLE_TTL;
  return PERSISTED_SAMPLE_TTL;
}

function readStorageIndex(storage: Storage): Array<[string, number]> {
  try {
    const raw = storage.getItem(SAMPLE_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is [string, number] =>
      Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'number'
    );
  } catch {
    return [];
  }
}

function writeStorageIndex(storage: Storage, entries: Array<[string, number]>): void {
  try {
    storage.setItem(SAMPLE_INDEX_KEY, JSON.stringify(entries));
  } catch { /* ignore storage quota errors */ }
}

function deletePersistedSample(storageKey: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(storageKey);
    const next = readStorageIndex(storage).filter(([k]) => k !== storageKey);
    writeStorageIndex(storage, next);
  } catch { /* ignore storage errors */ }
}

function readCachedSample(websiteId: string, seasonId: string, fixture: FixtureSummary, now: number): GameSample | null {
  const memKey = sampleMemoryKey(websiteId, seasonId, fixture);
  const maxAge = sampleMaxAge(fixture, now);
  const wallNow = Date.now();
  const mem = verifiedCache.get(memKey);
  if (mem) {
    if (wallNow - mem.fetchedAt < maxAge) return { ...mem.value, fixture };
    verifiedCache.delete(memKey);
  }

  const storage = getStorage();
  if (!storage) return null;
  const sKey = sampleStorageKey(websiteId, seasonId, fixture.fixtureId);
  try {
    const raw = storage.getItem(sKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedGameSample>;
    const expectedIds = canonicalTeamIds(fixture);
    if (
      parsed?.v !== 1 ||
      parsed.status !== 'usable' ||
      parsed.websiteId !== websiteId ||
      parsed.seasonId !== seasonId ||
      parsed.fixtureId !== fixture.fixtureId ||
      !Array.isArray(parsed.teamIds) ||
      parsed.teamIds[0] !== expectedIds[0] ||
      parsed.teamIds[1] !== expectedIds[1] ||
      !Array.isArray(parsed.shots) ||
      typeof parsed.fetchedAt !== 'number' ||
      !parsed.recorded || !parsed.mapped
    ) {
      deletePersistedSample(sKey);
      return null;
    }
    if (wallNow - parsed.fetchedAt >= maxAge) {
      deletePersistedSample(sKey);
      return null;
    }
    const sample: GameSample = {
      fixture,
      status: 'usable',
      shots: parsed.shots,
      recorded: parsed.recorded,
      mapped: parsed.mapped,
      boxReconciled: Boolean(parsed.boxReconciled),
      portraits: parsed.portraits,
    };
    verifiedCache.set(memKey, { value: sample, fetchedAt: parsed.fetchedAt });
    if (verifiedCache.size > MAX_MEMORY_SAMPLES) verifiedCache.delete(verifiedCache.keys().next().value!);
    return sample;
  } catch {
    deletePersistedSample(sKey);
    return null;
  }
}

function writeCachedSample(websiteId: string, seasonId: string, fixture: FixtureSummary, sample: GameSample): void {
  if (sample.status !== 'usable') return;
  const fetchedAt = Date.now();
  const memKey = sampleMemoryKey(websiteId, seasonId, fixture);
  verifiedCache.set(memKey, { value: sample, fetchedAt });
  if (verifiedCache.size > MAX_MEMORY_SAMPLES) verifiedCache.delete(verifiedCache.keys().next().value!);

  const storage = getStorage();
  if (!storage) return;
  const sKey = sampleStorageKey(websiteId, seasonId, fixture.fixtureId);
  const payload: PersistedGameSample = {
    v: 1,
    websiteId,
    seasonId,
    fixtureId: fixture.fixtureId,
    teamIds: canonicalTeamIds(fixture),
    fetchedAt,
    status: 'usable',
    shots: sample.shots,
    recorded: sample.recorded,
    mapped: sample.mapped,
    boxReconciled: sample.boxReconciled,
    portraits: sample.portraits,
  };
  const serialized = JSON.stringify(payload);
  let index = readStorageIndex(storage).filter(([k]) => k !== sKey);
  index.push([sKey, fetchedAt]);
  index.sort((a, b) => a[1] - b[1]);
  while (index.length > MAX_PERSISTED_SAMPLES) {
    const oldest = index.shift();
    if (oldest) {
      try { storage.removeItem(oldest[0]); } catch { /* ignore */ }
    }
  }
  try {
    storage.setItem(sKey, serialized);
    writeStorageIndex(storage, index);
  } catch {
    // On QuotaExceededError evict the oldest entries and retry once.
    const evictCount = Math.min(12, Math.max(1, index.length - 1));
    for (let i = 0; i < evictCount; i++) {
      const oldest = index.shift();
      if (oldest && oldest[0] !== sKey) {
        try { storage.removeItem(oldest[0]); } catch { /* ignore */ }
      }
    }
    try {
      storage.setItem(sKey, serialized);
      writeStorageIndex(storage, index);
    } catch { /* ignore persistent quota limit; in-memory cache still holds it */ }
  }
}

export function clearMatchupCachesForTest(): void {
  verifiedCache.clear();
  inFlight.clear();
  scheduleCache.clear();
  const storage = getStorage();
  if (storage) {
    for (const [k] of readStorageIndex(storage)) {
      try { storage.removeItem(k); } catch { /* ignore */ }
    }
    try { storage.removeItem(SAMPLE_INDEX_KEY); } catch { /* ignore */ }
  }
}

async function withDeadline<T>(load: (signal: AbortSignal) => Promise<T>, timeoutMs = 14_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return await load(controller.signal); }
  finally { clearTimeout(timer); }
}

async function loadGameSample(websiteId: string, seasonId: string, fixture: FixtureSummary, now: number, force = false): Promise<GameSample> {
  const memKey = sampleMemoryKey(websiteId, seasonId, fixture);
  const sKey = sampleStorageKey(websiteId, seasonId, fixture.fixtureId);
  if (!force) {
    const cached = readCachedSample(websiteId, seasonId, fixture, now);
    if (cached) return cached;
  } else {
    verifiedCache.delete(memKey);
    deletePersistedSample(sKey);
  }
  const pending = inFlight.get(memKey);
  if (pending) return pending;
  const task = (async () => {
    try {
      const detail = await withDeadline((signal) => fetchFixtureDetail(websiteId, fixture.fixtureId, 'pbp', 'de-AT', signal));
      const value = inspectGame(fixture, detail, seasonId);
      if (value.status === 'usable') {
        writeCachedSample(websiteId, seasonId, fixture, value);
      }
      return value;
    } catch {
      return emptySample(fixture, 'failed', 'Feed unavailable');
    }
  })();
  inFlight.set(memKey, task);
  try { return await task; } finally { inFlight.delete(memKey); }
}

async function loadVerifiedSchedule(websiteId: string, seasonId: string | undefined, force = false): Promise<LeagueFixturesResult> {
  const key = JSON.stringify([websiteId, seasonId || '']);
  if (!force) {
    const cached = scheduleCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < SCHEDULE_TTL) return cached.value;
  } else {
    scheduleCache.delete(key);
  }
  const schedule = await withDeadline(
    (signal) => fetchLeagueFixtures(websiteId, seasonId, 'de-AT', { strictSeason: true, signal }),
    20_000
  );
  if (schedule.seasonId) {
    scheduleCache.set(key, { value: schedule, fetchedAt: Date.now() });
    if (scheduleCache.size > 20) scheduleCache.delete(scheduleCache.keys().next().value!);
  }
  return schedule;
}

export async function loadMatchupReport(params: {
  websiteId: string;
  seasonId?: string;
  fixtureId: string;
  onContext?: (context: MatchupHeaderContext) => void;
  onProgress?: (done: number, total: number, cachedCount?: number) => void;
  signal?: { cancelled: boolean };
  now?: number;
  force?: boolean;
}): Promise<MatchupReport> {
  const { websiteId, seasonId, fixtureId, onContext, onProgress, signal, force } = params;
  const now = params.now ?? Date.now();
  // Unlike the existing broad App state, this schedule is resolved for the exact route scope.
  const schedule = await loadVerifiedSchedule(websiteId, seasonId, force);
  const fixture = schedule.allGames.find((game) => game.fixtureId === fixtureId);
  if (!fixture || !schedule.seasonId || (seasonId && schedule.seasonId !== seasonId)) {
    throw new Error('This fixture was not found in the selected league and season. Choose it from the correct schedule.');
  }
  if (schedule.reportedSeasonId !== schedule.seasonId) {
    // When the fixture endpoint doesn't echo its season, independently corroborate
    // the selected fixture's season rather than assume the requested scope was honored.
    const detail = await withDeadline((signal) => fetchFixtureDetail(websiteId, fixtureId, 'statistics', 'de-AT', signal));
    const expected = twoTeams(fixture), actual = detail.fixture && twoTeams(detail.fixture);
    const reported = seasonIds(detail);
    if (!expected || !actual || detail.fixture.fixtureId !== fixtureId ||
        expected.some((team, idx) => team.entityId !== actual[idx].entityId) ||
        !reported.length || reported.some((value) => value !== schedule.seasonId)) {
      throw new Error('The fixture season could not be verified against the schedule.');
    }
  }
  if (signal?.cancelled) throw new Error('Cancelled');

  const selected = selectPriorGames(schedule.allGames, fixture, now);
  const total = selected.eligible.length;
  const samples = new Array<GameSample>(total);
  const pendingIndices: number[] = [];
  let cachedCount = 0;

  // Resolve any verified cached games synchronously before opening network workers.
  for (let i = 0; i < total; i++) {
    const game = selected.eligible[i];
    const cached = !force ? readCachedSample(websiteId, schedule.seasonId, game, now) : null;
    if (cached) {
      samples[i] = cached;
      cachedCount++;
    } else {
      pendingIndices.push(i);
    }
  }

  onContext?.({
    seasonId: schedule.seasonId,
    fixture,
    teams: selected.teams,
    cutoff: selected.cutoff,
    unknownDateGames: selected.unknownDateGames,
    historical: selected.historical,
    eligibleCount: total,
    cachedCount,
  });

  let done = cachedCount;
  onProgress?.(done, total, cachedCount);

  if (pendingIndices.length > 0) {
    let cursor = 0;
    const workerCount = Math.min(FETCH_CONCURRENCY, pendingIndices.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < pendingIndices.length) {
        if (signal?.cancelled) return;
        const idx = pendingIndices[cursor++];
        const game = selected.eligible[idx];
        const sample = await loadGameSample(websiteId, schedule.seasonId, game, now, force);
        if (signal?.cancelled) return;
        samples[idx] = sample;
        done++;
        onProgress?.(done, total, cachedCount);
      }
    });
    await Promise.all(workers);
  }

  if (signal?.cancelled) throw new Error('Cancelled');
  return {
    fixture, seasonId: schedule.seasonId, cutoff: selected.cutoff,
    unknownDateGames: selected.unknownDateGames, historical: selected.historical,
    teams: [aggregateMatchupTeam(selected.teams[0], samples), aggregateMatchupTeam(selected.teams[1], samples)],
  };
}
