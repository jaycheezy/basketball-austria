import { formatPeriodShort, parseMinutesToSeconds } from './api';
import type { LeagueBaselineSnapshot, TeamSeasonBoxTotals } from './shotZones';
import type { FixtureDetailData, PlayerStatsValues } from './types';

export type MetricPolarity = 'higher' | 'lower' | 'neutral';

export interface TeamEfficiencyMetrics {
  games: number;
  minutes: number;
  possessions: number | null;
  possessionsPerGame: number | null;
  pace: number | null; // possessions per 40 FIBA minutes
  ortg: number | null; // points per 100 possessions
  drtg: number | null; // opponent points per 100 possessions
  netRtg: number | null; // ortg - drtg
  ppg: number | null;
  oppg: number | null;
  // Offense Four Factors + shooting
  efgPct: number | null;
  tsPct: number | null;
  tovPct: number | null;
  orbPct: number | null;
  ftRate: number | null; // FTM / FGA (%)
  ftaRate: number | null; // FTA / FGA (%)
  // Defense Allowed Four Factors
  oppEfgPct: number | null;
  oppTovPct: number | null;
  oppOrbPct: number | null;
  drbPct: number | null;
  oppFtRate: number | null; // Opp FTM / Opp FGA (%)
  // Supporting ratios
  astPct: number | null; // AST / FGM (%)
  astToRatio: number | null;
}

export type RankedMetricKey =
  | 'netRtg'
  | 'ortg'
  | 'drtg'
  | 'pace'
  | 'efgPct'
  | 'tsPct'
  | 'tovPct'
  | 'orbPct'
  | 'ftRate'
  | 'oppEfgPct'
  | 'oppTovPct'
  | 'oppOrbPct'
  | 'drbPct'
  | 'oppFtRate';

export const METRIC_POLARITY: Record<RankedMetricKey, MetricPolarity> = {
  netRtg: 'higher',
  ortg: 'higher',
  drtg: 'lower',
  pace: 'neutral',
  efgPct: 'higher',
  tsPct: 'higher',
  tovPct: 'lower',
  orbPct: 'higher',
  ftRate: 'higher',
  oppEfgPct: 'lower',
  oppTovPct: 'higher',
  oppOrbPct: 'lower',
  drbPct: 'higher',
  oppFtRate: 'lower',
};

export interface MetricRankInfo {
  rank: number; // 1 = best (or fastest for pace)
  total: number;
  percentile: number | null; // 0..100 (100 = best), null if < 2 teams
}

export interface RankedTeamAnalytics {
  entityId: string;
  totals: TeamSeasonBoxTotals;
  metrics: TeamEfficiencyMetrics;
  ranks: Partial<Record<RankedMetricKey, MetricRankInfo>>;
}

export interface LeagueTeamAnalyticsSummary {
  seasonId: string;
  gamesCount: number;
  finishedGamesTotal: number;
  teamCount: number;
  teams: Record<string, RankedTeamAnalytics>;
  leagueAvg: TeamEfficiencyMetrics;
  updatedAt: string;
}

export interface GameSideAdvancedStats {
  possessions: number | null;
  ortg: number | null;
  efgPct: number | null;
  tsPct: number | null;
  tovPct: number | null;
  orbPct: number | null;
  ftRate: number | null; // FTM / FGA (%)
  ftaRate: number | null; // FTA / FGA (%)
  astPct: number | null;
}

export interface GameAdvancedStats {
  minutes: number;
  pace: number | null;
  possessions: number | null;
  home: GameSideAdvancedStats;
  away: GameSideAdvancedStats;
}

export interface AnalysisPeriodColumn {
  periodId: number;
  label: string;
}

export interface AnalysisPeriodMetric {
  key: string;
  label: string;
  isPct: boolean;
  homeValues: Array<number | null>;
  awayValues: Array<number | null>;
  homeTotal: number | null;
  awayTotal: number | null;
}

export interface AnalysisPeriodsBreakdown {
  periods: AnalysisPeriodColumn[];
  metrics: AnalysisPeriodMetric[];
}

function safePct(num: number, den: number): number | null {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;
  return (num / den) * 100;
}

function safeRatio(num: number, den: number): number | null {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;
  return num / den;
}

/**
 * Standard Dean Oliver single-team possession estimate:
 * FGA - ORB + TOV + 0.44 * FTA
 */
export function estimateRawPossessions(
  fga: number,
  orb: number,
  tov: number,
  fta: number
): number {
  return Math.max(0, fga - orb + tov + 0.44 * fta);
}

/**
 * Computes Four Factors, Pace (per 40 FIBA minutes), ORtg, DRtg, and Net Rating
 * from additive season box-score totals for a team (offense + opponents allowed).
 */
export function computeTeamEfficiencyMetrics(
  t: TeamSeasonBoxTotals
): TeamEfficiencyMetrics {
  const fgm = t.fg2m + t.fg3m;
  const fga = t.fg2a + t.fg3a;
  const oppFgm = t.oppFg2m + t.oppFg3m;
  const oppFga = t.oppFg2a + t.oppFg3a;

  const ownRawPoss = estimateRawPossessions(fga, t.orb, t.tov, t.fta);
  const oppRawPoss = estimateRawPossessions(
    oppFga,
    t.oppOrb,
    t.oppTov,
    t.oppFta
  );

  // Average both teams' possession estimates when both sides are present
  const possRaw =
    ownRawPoss > 0 && oppRawPoss > 0
      ? (ownRawPoss + oppRawPoss) / 2
      : ownRawPoss > 0
      ? ownRawPoss
      : 0;
  const possessions = possRaw > 0 ? possRaw : null;

  const possessionsPerGame =
    possessions != null && t.games > 0 ? possessions / t.games : null;
  const pace =
    possessions != null && t.minutes > 0 ? (40 * possessions) / t.minutes : null;

  const ortg = possessions != null ? (100 * t.pts) / possessions : null;
  const drtg = possessions != null ? (100 * t.oppPts) / possessions : null;
  const netRtg = ortg != null && drtg != null ? ortg - drtg : null;

  const ppg = t.games > 0 ? t.pts / t.games : null;
  const oppg = t.games > 0 ? t.oppPts / t.games : null;

  const efgPct = safePct(fgm + 0.5 * t.fg3m, fga);
  const tsPct = safePct(t.pts, 2 * (fga + 0.44 * t.fta));
  const tovPct = safePct(t.tov, fga + 0.44 * t.fta + t.tov);
  const orbPct = safePct(t.orb, t.orb + t.oppDrb);
  const ftRate = safePct(t.ftm, fga);
  const ftaRate = safePct(t.fta, fga);

  const oppEfgPct = safePct(oppFgm + 0.5 * t.oppFg3m, oppFga);
  const oppTovPct = safePct(t.oppTov, oppFga + 0.44 * t.oppFta + t.oppTov);
  const oppOrbPct = safePct(t.oppOrb, t.oppOrb + t.drb);
  const drbPct = oppOrbPct != null ? 100 - oppOrbPct : safePct(t.drb, t.drb + t.oppOrb);
  const oppFtRate = safePct(t.oppFtm, oppFga);

  const astPct = safePct(t.ast, fgm);
  const astToRatio = safeRatio(t.ast, t.tov);

  return {
    games: t.games,
    minutes: t.minutes,
    possessions,
    possessionsPerGame,
    pace,
    ortg,
    drtg,
    netRtg,
    ppg,
    oppg,
    efgPct,
    tsPct,
    tovPct,
    orbPct,
    ftRate,
    ftaRate,
    oppEfgPct,
    oppTovPct,
    oppOrbPct,
    drbPct,
    oppFtRate,
    astPct,
    astToRatio,
  };
}

const RANKED_METRIC_KEYS: RankedMetricKey[] = [
  'netRtg',
  'ortg',
  'drtg',
  'pace',
  'efgPct',
  'tsPct',
  'tovPct',
  'orbPct',
  'ftRate',
  'oppEfgPct',
  'oppTovPct',
  'oppOrbPct',
  'drbPct',
  'oppFtRate',
];

function isStrictlyBetter(
  a: number,
  b: number,
  polarity: MetricPolarity
): boolean {
  const eps = 1e-9;
  if (polarity === 'lower') return a < b - eps;
  return a > b + eps;
}

function isTied(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9;
}

/**
 * Computes ranked team efficiency metrics, league averages, and 0..100 percentiles
 * from a server-aggregated LeagueBaselineSnapshot containing `teamBox`.
 */
export function computeLeagueTeamAnalytics(
  snapshot: LeagueBaselineSnapshot | null | undefined,
  scope?: { websiteId?: string; seasonId?: string }
): LeagueTeamAnalyticsSummary | null {
  if (!snapshot?.teamBox || snapshot.version !== 1) return null;
  if (scope?.websiteId && snapshot.websiteId !== scope.websiteId) return null;
  if (scope?.seasonId && snapshot.seasonId && snapshot.seasonId !== scope.seasonId) {
    return null;
  }
  const entries = Object.entries(snapshot.teamBox).filter(
    ([, totals]) => totals && totals.games > 0
  );
  if (!entries.length) return null;

  const teams: Record<string, RankedTeamAnalytics> = {};
  const aggregateTotals: TeamSeasonBoxTotals = {
    games: 0,
    minutes: 0,
    pts: 0,
    fg2m: 0,
    fg2a: 0,
    fg3m: 0,
    fg3a: 0,
    ftm: 0,
    fta: 0,
    orb: 0,
    drb: 0,
    ast: 0,
    stl: 0,
    blk: 0,
    tov: 0,
    pf: 0,
    oppPts: 0,
    oppFg2m: 0,
    oppFg2a: 0,
    oppFg3m: 0,
    oppFg3a: 0,
    oppFtm: 0,
    oppFta: 0,
    oppOrb: 0,
    oppDrb: 0,
    oppTov: 0,
  };

  for (const [entityId, totals] of entries) {
    teams[entityId] = {
      entityId,
      totals,
      metrics: computeTeamEfficiencyMetrics(totals),
      ranks: {},
    };
    for (const key of Object.keys(aggregateTotals) as Array<keyof TeamSeasonBoxTotals>) {
      aggregateTotals[key] += totals[key] || 0;
    }
  }

  // Compute competition ranks and mid-rank percentiles (0..100) across all teams
  for (const key of RANKED_METRIC_KEYS) {
    const polarity = METRIC_POLARITY[key];
    const valid = entries
      .map(([id]) => ({ id, val: teams[id].metrics[key] }))
      .filter((x): x is { id: string; val: number } => x.val != null && Number.isFinite(x.val));

    const n = valid.length;
    if (!n) continue;

    for (const item of valid) {
      let betterCount = 0;
      let worseCount = 0;
      let tiedCount = 0;
      for (const other of valid) {
        if (isTied(other.val, item.val)) {
          tiedCount += 1;
        } else if (isStrictlyBetter(other.val, item.val, polarity)) {
          betterCount += 1;
        } else {
          worseCount += 1;
        }
      }
      const rank = betterCount + 1;
      const percentile =
        n >= 2
          ? Math.round(((worseCount + 0.5 * (tiedCount - 1)) / (n - 1)) * 100)
          : null;
      teams[item.id].ranks[key] = { rank, total: n, percentile };
    }
  }

  return {
    seasonId: snapshot.seasonId,
    gamesCount: snapshot.teamBoxGamesCount ?? snapshot.gamesCount,
    finishedGamesTotal: snapshot.finishedGamesTotal,
    teamCount: entries.length,
    teams,
    leagueAvg: computeTeamEfficiencyMetrics(aggregateTotals),
    updatedAt: snapshot.updatedAt,
  };
}

function inferDetailGameMinutes(detail: FixtureDetailData): number {
  const regPeriods = detail.fixture.profile?.numberOfPeriods || 4;
  const regLen = detail.fixture.profile?.periodLength || 10;
  const otLen = detail.fixture.profile?.overtimeLength || 5;
  const baseRegMinutes = regPeriods * regLen;

  const periods = detail.periodData || [];
  if (periods.length > 0) {
    let total = 0;
    let counted = 0;
    for (const p of periods) {
      if (p.started === false && !p.ended && !p.teamScore && !(p.events && p.events.length)) {
        continue;
      }
      const isOt = Boolean(p.isOvertime || p.periodId > regPeriods);
      const dur =
        typeof p.durationMinutes === 'number' && p.durationMinutes > 0
          ? p.durationMinutes
          : isOt
          ? otLen
          : regLen;
      total += dur;
      counted += 1;
    }
    if (counted > 0 && total > 0) {
      return Math.round(total);
    }
  }

  const statsRoot =
    detail.statistics?.data?.advanced || detail.statistics?.data?.base;
  const sec = parseMinutesToSeconds(statsRoot?.home?.entity?.minutes);
  if (sec >= 60 * 150) {
    const inferred = Math.round(sec / 60 / 5 / 5) * 5;
    if (inferred >= baseRegMinutes) return inferred;
  }

  return baseRegMinutes;
}

function readNum(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function computeGameSideStats(
  own: PlayerStatsValues,
  opp: PlayerStatsValues,
  sharedPossessions: number | null
): GameSideAdvancedStats {
  const fg2m = readNum(own.pointsTwoMade);
  const fg2a = readNum(own.pointsTwoAttempted);
  const fg3m = readNum(own.pointsThreeMade);
  const fg3a = readNum(own.pointsThreeAttempted);
  const fgm = fg2m + fg3m;
  const fga = fg2a + fg3a;
  const ftm = readNum(own.freeThrowsMade);
  const fta = readNum(own.freeThrowsAttempted);
  const orb = readNum(own.reboundsOffensive);
  const tov = readNum(own.turnovers);
  const ast = readNum(own.assists);
  const pts =
    own.points != null ? readNum(own.points) : fg2m * 2 + fg3m * 3 + ftm;

  const oppDrb = readNum(opp.reboundsDefensive);
  const ownPoss = estimateRawPossessions(fga, orb, tov, fta);
  const poss = sharedPossessions ?? (ownPoss > 0 ? ownPoss : null);

  return {
    possessions: poss,
    ortg: poss != null && poss > 0 ? (100 * pts) / poss : null,
    efgPct: safePct(fgm + 0.5 * fg3m, fga),
    tsPct: safePct(pts, 2 * (fga + 0.44 * fta)),
    tovPct: safePct(tov, fga + 0.44 * fta + tov),
    orbPct: safePct(orb, orb + oppDrb),
    ftRate: safePct(ftm, fga),
    ftaRate: safePct(fta, fga),
    astPct: safePct(ast, fgm),
  };
}

/**
 * Computes single-game Four Factors, Possessions, Pace (per 40 min), and ORtg
 * directly from FixtureDetailData (works live and for completed games).
 */
export function computeGameAdvancedStats(
  detail: FixtureDetailData | null | undefined
): GameAdvancedStats | null {
  if (!detail) return null;
  const statsRoot =
    detail.statistics?.data?.advanced || detail.statistics?.data?.base;
  const he = statsRoot?.home?.entity;
  const ae = statsRoot?.away?.entity;
  if (!he || !ae) return null;

  const hFga = readNum(he.pointsTwoAttempted) + readNum(he.pointsThreeAttempted);
  const aFga = readNum(ae.pointsTwoAttempted) + readNum(ae.pointsThreeAttempted);
  if (hFga === 0 && aFga === 0) return null;

  const hPoss = estimateRawPossessions(
    hFga,
    readNum(he.reboundsOffensive),
    readNum(he.turnovers),
    readNum(he.freeThrowsAttempted)
  );
  const aPoss = estimateRawPossessions(
    aFga,
    readNum(ae.reboundsOffensive),
    readNum(ae.turnovers),
    readNum(ae.freeThrowsAttempted)
  );

  const sharedPoss =
    hPoss > 0 && aPoss > 0
      ? (hPoss + aPoss) / 2
      : hPoss > 0
      ? hPoss
      : aPoss > 0
      ? aPoss
      : null;

  const minutes = inferDetailGameMinutes(detail);
  const pace =
    sharedPoss != null && minutes > 0 ? (40 * sharedPoss) / minutes : null;

  return {
    minutes,
    pace,
    possessions: sharedPoss,
    home: computeGameSideStats(he, ae, sharedPoss),
    away: computeGameSideStats(ae, he, sharedPoss),
  };
}

const KNOWN_PERIOD_METRICS: Array<{
  key: string;
  label: string;
  isPct?: boolean;
}> = [
  { key: 'points', label: 'Points' },
  { key: 'fieldGoalsEffectivePercentage', label: 'eFG%', isPct: true },
  { key: 'fieldGoalsPercentage', label: 'FG%', isPct: true },
  { key: 'pointsTwoPercentage', label: '2P%', isPct: true },
  { key: 'pointsThreePercentage', label: '3P%', isPct: true },
  { key: 'freeThrowsPercentage', label: 'FT%', isPct: true },
  { key: 'pointsInThePaint', label: 'Paint Pts' },
  { key: 'pointsFastBreak', label: 'Fast Break' },
  { key: 'pointsSecondChance', label: '2nd Chance' },
  { key: 'pointsFromTurnover', label: 'Off Turnovers' },
  { key: 'pointsFromBench', label: 'Bench Pts' },
  { key: 'rebounds', label: 'Rebounds' },
  { key: 'reboundsOffensive', label: 'Off Reb' },
  { key: 'assists', label: 'Assists' },
  { key: 'turnovers', label: 'Turnovers' },
  { key: 'steals', label: 'Steals' },
  { key: 'blocks', label: 'Blocks' },
  { key: 'biggestLead', label: 'Biggest Lead' },
  { key: 'biggestScoringRun', label: 'Biggest Run' },
];

const IGNORED_PERIOD_KEYS = new Set([
  'period',
  'periodId',
  'periodNumber',
  'id',
  'name',
  'label',
  'shortLabel',
  'timeInLead',
]);

function parseNullableNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && !v.startsWith('PT')) {
    const cleaned = v.replace(/%$/, '').trim();
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Extracts quarter-by-quarter team stats by combining `analysis.home.periods` /
 * `analysis.away.periods` with official quarter scores from `detail.periodData`.
 */
export function extractAnalysisPeriods(
  detail: FixtureDetailData,
  analysisDetail: FixtureDetailData | null
): AnalysisPeriodsBreakdown | null {
  const home =
    detail.fixture.competitors.find((c) => c.isHome) ||
    detail.fixture.competitors[0];
  const away =
    detail.fixture.competitors.find((c) => !c.isHome) ||
    detail.fixture.competitors[1];
  if (!home || !away) return null;

  const homePeriods = analysisDetail?.analysis?.home?.periods || [];
  const awayPeriods = analysisDetail?.analysis?.away?.periods || [];
  const periodData = (detail.periodData || []).filter(
    (p) => p.started !== false || p.ended || p.teamScore != null
  );

  const count = Math.max(
    periodData.length,
    homePeriods.length,
    awayPeriods.length
  );
  if (count === 0) return null;

  const periods: AnalysisPeriodColumn[] = Array.from({ length: count }, (_, i) => {
    const pd = periodData[i];
    const hp = homePeriods[i];
    const pid =
      pd?.periodId ??
      parseNullableNumber(hp?.periodId ?? hp?.periodNumber) ??
      i + 1;
    return {
      periodId: pid,
      label: formatPeriodShort(pid),
    };
  });

  const headerMap = new Map<string, string>();
  for (const h of analysisDetail?.analysis?.headers || []) {
    if (h.key && (h.code || h.name)) {
      headerMap.set(h.key, h.name || h.code || h.key);
    }
  }

  // Discover all candidate stat keys: curated keys first, then any extra numeric keys from analysis.periods
  const discoveredKeys: Array<{ key: string; label: string; isPct: boolean }> = [];
  const seen = new Set<string>();

  for (const spec of KNOWN_PERIOD_METRICS) {
    seen.add(spec.key);
    discoveredKeys.push({
      key: spec.key,
      label: spec.label,
      isPct: Boolean(spec.isPct),
    });
  }

  for (const row of [...homePeriods, ...awayPeriods]) {
    if (!row || typeof row !== 'object') continue;
    for (const [k, v] of Object.entries(row)) {
      if (seen.has(k) || IGNORED_PERIOD_KEYS.has(k)) continue;
      if (parseNullableNumber(v) == null) continue;
      seen.add(k);
      const isPct = /percentage|pct/i.test(k);
      discoveredKeys.push({
        key: k,
        label: headerMap.get(k) || k.replace(/([A-Z])/g, ' $1').trim(),
        isPct,
      });
    }
  }

  const hTotalObj = analysisDetail?.analysis?.home?.total;
  const aTotalObj = analysisDetail?.analysis?.away?.total;
  const metrics: AnalysisPeriodMetric[] = [];

  for (const spec of discoveredKeys) {
    const homeValues: Array<number | null> = [];
    const awayValues: Array<number | null> = [];
    let hasAnyValue = false;
    let hasNonZero = false;

    for (let i = 0; i < count; i++) {
      let hv = parseNullableNumber(homePeriods[i]?.[spec.key]);
      let av = parseNullableNumber(awayPeriods[i]?.[spec.key]);

      // Fill quarter points from periodData if analysis didn't include 'points'
      if (spec.key === 'points' && periodData[i]?.teamScore) {
        if (hv == null && periodData[i].teamScore?.[home.entityId] != null) {
          hv = Number(periodData[i].teamScore![home.entityId]);
        }
        if (av == null && periodData[i].teamScore?.[away.entityId] != null) {
          av = Number(periodData[i].teamScore![away.entityId]);
        }
      }

      if (hv != null || av != null) hasAnyValue = true;
      if ((hv ?? 0) !== 0 || (av ?? 0) !== 0) hasNonZero = true;
      homeValues.push(hv);
      awayValues.push(av);
    }

    if (!hasAnyValue) continue;
    // Skip secondary analysis keys that are literally 0 in every period for both teams
    if (spec.key !== 'points' && !hasNonZero) continue;

    let homeTotal = parseNullableNumber(hTotalObj?.[spec.key]);
    let awayTotal = parseNullableNumber(aTotalObj?.[spec.key]);
    if (spec.key === 'points') {
      if (homeTotal == null && home.score != null) {
        homeTotal = parseNullableNumber(home.score);
      }
      if (awayTotal == null && away.score != null) {
        awayTotal = parseNullableNumber(away.score);
      }
    }
    if (!spec.isPct && spec.key !== 'biggestLead' && spec.key !== 'biggestScoringRun') {
      if (homeTotal == null && homeValues.every((v) => v != null)) {
        homeTotal = homeValues.reduce<number>((s, v) => s + (v ?? 0), 0);
      }
      if (awayTotal == null && awayValues.every((v) => v != null)) {
        awayTotal = awayValues.reduce<number>((s, v) => s + (v ?? 0), 0);
      }
    }

    metrics.push({
      key: spec.key,
      label: spec.label,
      isPct: spec.isPct,
      homeValues,
      awayValues,
      homeTotal,
      awayTotal,
    });
  }

  if (!metrics.length) return null;
  return { periods, metrics };
}

/**
 * Formats a Sportradar standings streak integer (e.g. +4 -> "W4", -2 -> "L2").
 * Falls back to computing the trailing streak from `resultString` (e.g. "WWLWW" -> "W2").
 */
export function formatStreak(
  streak?: number | null,
  resultString?: string | null
): { text: string; type: 'w' | 'l' | 'none' } {
  if (typeof streak === 'number' && Number.isFinite(streak) && streak !== 0) {
    return streak > 0
      ? { text: `W${Math.round(streak)}`, type: 'w' }
      : { text: `L${Math.round(Math.abs(streak))}`, type: 'l' };
  }
  const clean = (resultString || '').trim().toUpperCase().replace(/[^WL]/g, '');
  if (!clean) return { text: '—', type: 'none' };
  const last = clean[clean.length - 1];
  let count = 0;
  for (let i = clean.length - 1; i >= 0; i--) {
    if (clean[i] === last) count += 1;
    else break;
  }
  if (!count) return { text: '—', type: 'none' };
  return last === 'W'
    ? { text: `W${count}`, type: 'w' }
    : { text: `L${count}`, type: 'l' };
}

export function percentileTierColor(
  percentile: number | null | undefined,
  polarity: MetricPolarity = 'higher'
): string {
  if (percentile == null || polarity === 'neutral') return '#94a3b8';
  if (percentile >= 75) return '#4ade80';
  if (percentile >= 55) return '#86efac';
  if (percentile <= 25) return '#f87171';
  if (percentile <= 45) return '#fbbf24';
  return '#cbd5e1';
}

export function formatSignedDecimal(val: number | null, decimals = 1): string {
  if (val == null || !Number.isFinite(val)) return '—';
  const rounded = Number(val.toFixed(decimals));
  if (Object.is(rounded, -0) || rounded === 0) {
    return (0).toFixed(decimals);
  }
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(decimals)}`;
}
