import { fetchFixtureDetail, fetchLeagueFixtures, isGameFinished } from './api';
import { extractNormalizedShots } from './seasonShots';
import { classifyShotZone, getZoneDef, type NormalizedShot } from './shotZones';
import type { Competitor, FixtureDetailData, FixtureSummary, PlayByPlayEvent } from './types';

export type RegionId = 'paint' | 'mid' | 'three';
export const MATCHUP_REGIONS: { id: RegionId; label: string; short: string }[] = [
  { id: 'paint', label: 'Rim & paint', short: 'Paint' },
  { id: 'mid', label: 'Mid-range', short: 'Mid' },
  { id: 'three', label: 'Three-point range', short: '3PT' },
];

export interface ShotCounts {
  attempts: number;
  made: number;
  points: number;
  pps: number | null;
  share: number;
}
export interface ShotProfile extends ShotCounts {
  regions: Record<RegionId, ShotCounts>;
}
export interface PlayerThreat {
  id: string;
  name: string;
  bib?: string | null;
  shots: NormalizedShot[];
  games: number;
  profile: ShotProfile;
}
interface GameSample {
  fixture: FixtureSummary;
  status: 'usable' | 'partial' | 'missing' | 'failed';
  shots: NormalizedShot[];
  recorded: Record<string, number>;
  mapped: Record<string, number>;
  boxReconciled: boolean;
}
export interface MatchupTeam {
  team: Competitor;
  eligible: number;
  tracked: number;
  partial: number;
  missing: number;
  failed: number;
  boxReconciled: number;
  offense: ShotProfile;
  allowed: ShotProfile;
  players: PlayerThreat[];
  offenseShots: NormalizedShot[];
  allowedShots: NormalizedShot[];
  evidence: GameSample[];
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

function emptySample(fixture: FixtureSummary, status: GameSample['status']): GameSample {
  return { fixture, status, shots: [], recorded: {}, mapped: {}, boxReconciled: false };
}

function seasonIds(detail: FixtureDetailData): string[] {
  return [detail.seasonId, detail.fixture?.seasonId, detail.banner?.season?.id].filter((value): value is string => !!value);
}

export function inspectGame(fixture: FixtureSummary, detail: FixtureDetailData, season: string): GameSample {
  const expected = twoTeams(fixture);
  const actual = detail.fixture && twoTeams(detail.fixture);
  if (!expected || !actual || detail.fixture.fixtureId !== fixture.fixtureId ||
      expected.some((team, idx) => team.entityId !== actual[idx].entityId) ||
      seasonIds(detail).some((value) => value !== season) || !isGameFinished(detail.fixture.status)) {
    return emptySample(fixture, 'failed');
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
  return { fixture, status, shots, recorded, mapped, boxReconciled };
}

export function summarizeShots(shots: NormalizedShot[]): ShotProfile {
  const makeCounts = (): ShotCounts => ({ attempts: 0, made: 0, points: 0, pps: null, share: 0 });
  const overall: ShotProfile = { ...makeCounts(), regions: { paint: makeCounts(), mid: makeCounts(), three: makeCounts() } };
  for (const shot of shots) {
    const zone = getZoneDef(classifyShotZone(shot));
    const key = zone.dietBucket === 'rim' ? 'paint' : zone.dietBucket;
    for (const count of [overall, overall.regions[key]]) {
      count.attempts++;
      if (shot.made) { count.made++; count.points += shot.isThree ? 3 : 2; }
    }
  }
  for (const count of [overall, ...Object.values(overall.regions)]) {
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
  const players = new Map<string, { shots: NormalizedShot[]; fixtures: Set<string> }>();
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
      entry.shots.push(shot);
      entry.fixtures.add(game.fixture.fixtureId);
    }
  }
  const threats = [...players.entries()].map(([id, entry]) => {
    const latest = entry.shots[entry.shots.length - 1];
    return { id, name: latest.name || 'Player', bib: latest.bib, games: entry.fixtures.size, shots: entry.shots, profile: summarizeShots(entry.shots) };
  }).sort((a, b) => b.profile.points - a.profile.points || b.profile.attempts - a.profile.attempts || a.id.localeCompare(b.id));
  return {
    team, eligible: evidence.length, tracked: usable.length,
    partial: evidence.filter((game) => game.status === 'partial').length,
    missing: evidence.filter((game) => game.status === 'missing').length,
    failed: evidence.filter((game) => game.status === 'failed').length,
    boxReconciled: usable.filter((game) => game.boxReconciled).length,
    offense: summarizeShots(offenseShots), allowed: summarizeShots(allowedShots),
    players: threats, offenseShots, allowedShots, evidence,
  };
}

export function hasMatchupEvidence(team: MatchupTeam): boolean {
  return team.tracked >= 3 && team.tracked / Math.max(1, team.eligible) >= 0.6;
}

export function chooseReviewArea(attacking: MatchupTeam, defending: MatchupTeam): RegionId | null {
  if (!hasMatchupEvidence(attacking) || !hasMatchupEvidence(defending)) return null;
  const candidates = MATCHUP_REGIONS.filter(({ id }) => {
    const offense = attacking.offense.regions[id];
    const allowed = defending.allowed.regions[id];
    // Descriptive screen, not a significance test or prediction. Require an actual
    // frequent scoring area AND observed points allowed, rather than picking a winner by default.
    return offense.attempts >= 20 && allowed.attempts >= 20 && offense.share >= 0.2 &&
      (offense.pps ?? 0) >= 1 && (allowed.pps ?? 0) >= 1;
  });
  return candidates.sort((a, b) => {
    const score = (id: RegionId) => attacking.offense.regions[id].share *
      ((attacking.offense.regions[id].pps ?? 0) + (defending.allowed.regions[id].pps ?? 0));
    return score(b.id) - score(a.id);
  })[0]?.id ?? null;
}

export function qualifiedThreats(team: MatchupTeam): PlayerThreat[] {
  if (!hasMatchupEvidence(team)) return [];
  return team.players.filter((player) => player.games >= 2 && player.profile.attempts >= 10 && player.profile.points > 0).slice(0, 3);
}

// A short-lived, scoped cache of verified PBP samples. The older shared shot cache
// lacks raw-attempt/period/season provenance, so do not treat it as verified matchup evidence.
const verifiedCache = new Map<string, { value: GameSample; fetchedAt: number }>();
const inFlight = new Map<string, Promise<GameSample>>();
const TTL = 10 * 60_000;
async function withDeadline<T>(load: (signal: AbortSignal) => Promise<T>, timeoutMs = 14_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return await load(controller.signal); }
  finally { clearTimeout(timer); }
}
async function loadGameSample(websiteId: string, seasonId: string, fixture: FixtureSummary, force = false): Promise<GameSample> {
  const key = JSON.stringify([websiteId, seasonId, fixture.fixtureId, ...fixture.competitors.map((team) => team.entityId)]);
  const cached = verifiedCache.get(key);
  if (!force && cached && Date.now() - cached.fetchedAt < TTL) return { ...cached.value, fixture };
  if (force) verifiedCache.delete(key);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const task = (async () => {
    try {
      const detail = await withDeadline((signal) => fetchFixtureDetail(websiteId, fixture.fixtureId, 'pbp', 'de-AT', signal));
      const value = inspectGame(fixture, detail, seasonId);
      if (value.status === 'usable') {
        verifiedCache.set(key, { value, fetchedAt: Date.now() });
        if (verifiedCache.size > 200) verifiedCache.delete(verifiedCache.keys().next().value!);
      }
      return value;
    } catch {
      return emptySample(fixture, 'failed');
    }
  })();
  inFlight.set(key, task);
  try { return await task; } finally { inFlight.delete(key); }
}

export async function loadMatchupReport(params: {
  websiteId: string; seasonId?: string; fixtureId: string;
  onProgress?: (done: number, total: number) => void; signal?: { cancelled: boolean };
  now?: number; force?: boolean;
}): Promise<MatchupReport> {
  const { websiteId, seasonId, fixtureId, onProgress, signal } = params;
  const now = params.now ?? Date.now();
  // Unlike the existing broad App state, this schedule is resolved for the exact route scope.
  const schedule = await withDeadline((signal) => fetchLeagueFixtures(websiteId, seasonId, 'de-AT', { strictSeason: true, signal }), 20_000);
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
  const selected = selectPriorGames(schedule.allGames, fixture, now);
  const samples: GameSample[] = [];
  onProgress?.(0, selected.eligible.length);
  for (let i = 0; i < selected.eligible.length; i += 4) {
    if (signal?.cancelled) throw new Error('Cancelled');
    const batch = await Promise.all(selected.eligible.slice(i, i + 4)
      .map((game) => loadGameSample(websiteId, schedule.seasonId, game, params.force)));
    samples.push(...batch);
    onProgress?.(samples.length, selected.eligible.length);
  }
  if (signal?.cancelled) throw new Error('Cancelled');
  return {
    fixture, seasonId: schedule.seasonId, cutoff: selected.cutoff,
    unknownDateGames: selected.unknownDateGames, historical: selected.historical,
    teams: [aggregateMatchupTeam(selected.teams[0], samples), aggregateMatchupTeam(selected.teams[1], samples)],
  };
}
