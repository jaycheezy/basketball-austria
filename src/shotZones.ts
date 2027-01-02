export interface NormalizedShot {
  eventId: string;
  entityId: string;
  personId: string;
  name: string;
  bib?: string | null;
  made: boolean;
  isThree: boolean;
  periodId: number;
  clock?: string | null;
  desc?: string | null;
  subType?: string | null;
  scores?: Record<string, number>;
  svgX: number;
  svgY: number;
}

export type ZoneId =
  | 'rim'
  | 'paint'
  | 'mid_left'
  | 'mid_center'
  | 'mid_right'
  | 'three_corner_l'
  | 'three_corner_r'
  | 'three_wing_l'
  | 'three_top'
  | 'three_wing_r';

export type ShotDietBucket = 'rim' | 'mid' | 'three';

export interface ZoneDef {
  id: ZoneId;
  label: string;
  shortLabel: string;
  isThree: boolean;
  dietBucket: ShotDietBucket;
  baselinePct: number;
  path: string;
  labelX: number;
  labelY: number;
}

export interface ZoneBaseline {
  fgPct: number; // 0..100
  pps: number; // 0..3
  sampleAttempts: number;
}

export type BaselineSource = 'league' | 'opponents' | 'prior';

export interface LeagueBaseline {
  zones: Record<ZoneId, ZoneBaseline>;
  overallEfgPct: number;
  overallPps: number;
  diet: {
    rimPct: number;
    midPct: number;
    threePct: number;
  };
  sampleShots: number;
  isEmpirical: boolean;
  source: BaselineSource;
  gamesCount?: number;
}

export interface TeamSeasonBoxTotals {
  games: number;
  minutes: number;
  pts: number;
  fg2m: number;
  fg2a: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  orb: number;
  drb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  oppPts: number;
  oppFg2m: number;
  oppFg2a: number;
  oppFg3m: number;
  oppFg3a: number;
  oppFtm: number;
  oppFta: number;
  oppOrb: number;
  oppDrb: number;
  oppTov: number;
}

/** Compact server-aggregated league zone & team-box snapshot from /api/league-baseline */
export interface LeagueBaselineSnapshot {
  version: 1;
  leagueKey: string;
  leagueSlug: string;
  websiteId: string;
  seasonId: string;
  updatedAt: string;
  gamesCount: number;
  finishedGamesTotal: number;
  totalShots: number;
  processedFixtureIds: string[];
  provisionalFixtures?: Record<
    string,
    { checkedAt: string; checks: number; shots: number }
  >;
  zones: Record<ZoneId, [number, number]>;
  byTeam: Record<string, Record<ZoneId, [number, number]>>;
  teamBoxGamesCount?: number;
  teamBoxProcessedIds?: string[];
  teamBoxProvisionalFixtures?: Record<
    string,
    { checkedAt: string; checks: number }
  >;
  teamBox?: Record<string, TeamSeasonBoxTotals>;
}

export function formatBaselineComparatorLabel(
  baseline: LeagueBaseline,
  leagueShortName?: string
): string {
  const league = leagueShortName || 'League';
  if (baseline.source === 'prior' || !baseline.isEmpirical) {
    return 'vs FIBA Baseline';
  }
  if (baseline.source === 'opponents') {
    return `vs Opponents (${baseline.sampleShots.toLocaleString()} shots)`;
  }
  return `vs ${league} Avg (${baseline.sampleShots.toLocaleString()} shots)`;
}

export function formatBaselineShortName(
  baseline: LeagueBaseline,
  leagueShortName?: string
): string {
  if (baseline.source === 'prior' || !baseline.isEmpirical) {
    return 'FIBA baseline';
  }
  if (baseline.source === 'opponents') {
    return 'opponents faced';
  }
  return `${leagueShortName || 'league'} avg`;
}

export interface ZoneStats {
  zone: ZoneDef;
  attempts: number;
  made: number;
  points: number;
  pct: number;
  pps: number;
  baselinePct: number;
  baselinePps: number;
  relPct: number; // pct - baselinePct
  relPps: number; // pps - baselinePps
}

export interface ShotDietSplit {
  rimPct: number;
  midPct: number;
  threePct: number;
  rimAtt: number;
  midAtt: number;
  threeAtt: number;
  totalAtt: number;
}

export interface ShotEfficiencySummary {
  attempts: number;
  made: number;
  points: number;
  fgPct: number;
  efgPct: number;
  pps: number;
  xPps: number;
  expectedPoints: number;
  pointsOverExpected: number;
  relEfgPct: number;
  diet: ShotDietSplit;
}

// Note: 'paint' is ordered before 'rim' so SVG renders 'rim' cleanly on top.
export const FIBA_ZONES: ZoneDef[] = [
  {
    id: 'paint',
    label: 'Paint (Non-RA)',
    shortLabel: 'Paint',
    isThree: false,
    dietBucket: 'rim',
    baselinePct: 43,
    path: 'M 50.5 1 L 99.5 1 L 99.5 58 L 50.5 58 Z',
    labelX: 75,
    labelY: 45,
  },
  {
    id: 'rim',
    label: 'Restricted Area',
    shortLabel: 'Rim',
    isThree: false,
    dietBucket: 'rim',
    baselinePct: 60,
    path: 'M 68.8 1 L 81.2 1 A 16 16 0 1 1 68.8 1 Z',
    labelX: 75,
    labelY: 24,
  },
  {
    id: 'mid_left',
    label: 'Left Mid-Range',
    shortLabel: 'L Mid',
    isThree: false,
    dietBucket: 'mid',
    baselinePct: 40,
    path: 'M 9 1 L 50.5 1 L 50.5 58 L 52.54 58 L 43.31 75.35 A 67.5 67.5 0 0 1 9 29.9 Z',
    labelX: 29,
    labelY: 43,
  },
  {
    id: 'mid_center',
    label: 'Center Mid-Range',
    shortLabel: 'C Mid',
    isThree: false,
    dietBucket: 'mid',
    baselinePct: 41,
    path: 'M 52.54 58 L 97.46 58 L 106.69 75.35 A 67.5 67.5 0 0 1 43.31 75.35 Z',
    labelX: 75,
    labelY: 69.5,
  },
  {
    id: 'mid_right',
    label: 'Right Mid-Range',
    shortLabel: 'R Mid',
    isThree: false,
    dietBucket: 'mid',
    baselinePct: 40,
    path: 'M 99.5 1 L 141 1 L 141 29.9 A 67.5 67.5 0 0 1 106.69 75.35 L 97.46 58 L 99.5 58 Z',
    labelX: 121,
    labelY: 43,
  },
  {
    id: 'three_corner_l',
    label: 'Left Corner 3',
    shortLabel: 'L Corner',
    isThree: true,
    dietBucket: 'three',
    baselinePct: 36,
    path: 'M 1 1 L 9 1 L 9 29.9 L 1 29.9 Z',
    labelX: 5,
    labelY: 15.5,
  },
  {
    id: 'three_corner_r',
    label: 'Right Corner 3',
    shortLabel: 'R Corner',
    isThree: true,
    dietBucket: 'three',
    baselinePct: 36,
    path: 'M 141 1 L 149 1 L 149 29.9 L 141 29.9 Z',
    labelX: 145,
    labelY: 15.5,
  },
  {
    id: 'three_wing_l',
    label: 'Left Wing 3',
    shortLabel: 'L Wing 3',
    isThree: true,
    dietBucket: 'three',
    baselinePct: 34,
    path: 'M 1 29.9 L 9 29.9 A 67.5 67.5 0 0 0 47.55 77.41 L 20.13 139 L 1 139 Z',
    labelX: 23,
    labelY: 96,
  },
  {
    id: 'three_top',
    label: 'Top of Key 3',
    shortLabel: 'Top 3',
    isThree: true,
    dietBucket: 'three',
    baselinePct: 34,
    path: 'M 47.55 77.41 A 67.5 67.5 0 0 0 102.45 77.41 L 129.87 139 L 20.13 139 Z',
    labelX: 75,
    labelY: 108.5,
  },
  {
    id: 'three_wing_r',
    label: 'Right Wing 3',
    shortLabel: 'R Wing 3',
    isThree: true,
    dietBucket: 'three',
    baselinePct: 34,
    path: 'M 102.45 77.41 A 67.5 67.5 0 0 0 141 29.9 L 149 29.9 L 149 139 L 129.87 139 Z',
    labelX: 127,
    labelY: 96,
  },
];

const ZONE_MAP: Record<ZoneId, ZoneDef> = FIBA_ZONES.reduce((acc, z) => {
  acc[z.id] = z;
  return acc;
}, {} as Record<ZoneId, ZoneDef>);

export function getZoneDef(id: ZoneId): ZoneDef {
  return ZONE_MAP[id];
}

export function classifyShotZone(shot: NormalizedShot): ZoneId {
  const dx = shot.svgX - 75;
  const dy = shot.svgY - 15.75;
  const dist = Math.hypot(dx, dy);
  const angle = (Math.atan2(dx, dy) * 180) / Math.PI;

  if (!shot.isThree) {
    if (dist <= 16) return 'rim';
    if (shot.svgX >= 50.5 && shot.svgX <= 99.5 && shot.svgY <= 58) return 'paint';
    if (angle < -28) return 'mid_left';
    if (angle > 28) return 'mid_right';
    return 'mid_center';
  }

  if (shot.svgY <= 29.9 && (shot.svgX <= 30 || shot.svgX >= 120)) {
    return shot.svgX < 75 ? 'three_corner_l' : 'three_corner_r';
  }
  if (dy <= 0) return 'three_top';
  if (angle < -24) return 'three_wing_l';
  if (angle > 24) return 'three_wing_r';
  return 'three_top';
}

export function createDefaultLeagueBaseline(): LeagueBaseline {
  const zones = {} as Record<ZoneId, ZoneBaseline>;
  for (const z of FIBA_ZONES) {
    const pps = (z.baselinePct / 100) * (z.isThree ? 3 : 2);
    zones[z.id] = {
      fgPct: z.baselinePct,
      pps,
      sampleAttempts: 0,
    };
  }
  return {
    zones,
    overallEfgPct: 50.8,
    overallPps: 1.016,
    diet: {
      rimPct: 45,
      midPct: 15,
      threePct: 40,
    },
    sampleShots: 0,
    isEmpirical: false,
    source: 'prior',
  };
}

export const DEFAULT_LEAGUE_BASELINE: LeagueBaseline = createDefaultLeagueBaseline();

const SYMMETRIC_ZONE_PAIR: Partial<Record<ZoneId, ZoneId>> = {
  mid_left: 'mid_right',
  mid_right: 'mid_left',
  three_corner_l: 'three_corner_r',
  three_corner_r: 'three_corner_l',
  three_wing_l: 'three_wing_r',
  three_wing_r: 'three_wing_l',
};

/**
 * Blend empirical league shots (from cached season PBP games) with FIBA priors via
 * empirical Bayes shrinkage. Mirrors left/right zone pairs so symmetric court areas
 * share an identical benchmark, and optionally excludes the active team's own shots
 * so a single team's cold/hot streak never distorts its own league baseline.
 */
export function buildLeagueBaseline(
  leagueShots: NormalizedShot[],
  options?: {
    excludeEntityId?: string;
    sourceHint?: BaselineSource;
    gamesCount?: number;
  }
): LeagueBaseline {
  if (!leagueShots.length) return DEFAULT_LEAGUE_BASELINE;

  let sample = leagueShots;
  let excludedActiveTeam = false;
  if (options?.excludeEntityId) {
    const others = leagueShots.filter(
      (s) => s.entityId !== options.excludeEntityId
    );
    if (others.length >= 120) {
      sample = others;
      excludedActiveTeam = true;
    }
  }

  const zoneCounts = new Map<ZoneId, { att: number; made: number }>();
  for (const z of FIBA_ZONES) {
    zoneCounts.set(z.id, { att: 0, made: 0 });
  }

  let totalPts = 0;
  let rimAtt = 0;
  let midAtt = 0;

  for (const s of sample) {
    const zid = classifyShotZone(s);
    const zdef = ZONE_MAP[zid];
    const bucket = zoneCounts.get(zid)!;
    bucket.att += 1;
    if (s.made) {
      bucket.made += 1;
      totalPts += s.isThree ? 3 : 2;
    }
    if (zdef.dietBucket === 'rim') rimAtt += 1;
    else if (zdef.dietBucket === 'mid') midAtt += 1;
  }

  const resolvedSource: BaselineSource =
    sample.length < 120
      ? 'prior'
      : options?.sourceHint || (excludedActiveTeam ? 'opponents' : 'league');

  return buildBaselineFromZoneCounts(
    zoneCounts,
    totalPts,
    rimAtt,
    midAtt,
    sample.length,
    resolvedSource,
    options?.gamesCount
  );
}

function buildBaselineFromZoneCounts(
  zoneCounts: Map<ZoneId, { att: number; made: number }>,
  totalPts: number,
  rimAtt: number,
  midAtt: number,
  n: number,
  source: BaselineSource,
  gamesCount?: number
): LeagueBaseline {
  // Never label a blended <120-shot sample as pure 'prior' ("vs FIBA Baseline")
  if (n < 120) return DEFAULT_LEAGUE_BASELINE;

  // Empirical-Bayes hierarchical league scale: adapts the FIBA zone prior to the
  // league's overall scoring environment (e.g. women's/youth leagues vs men's pro)
  // so small zones don't drift upward toward men's FIBA priors.
  let priorExpectedPtsOnLeague = 0;
  for (const z of FIBA_ZONES) {
    const att = zoneCounts.get(z.id)!.att;
    priorExpectedPtsOnLeague += att * (z.baselinePct / 100) * (z.isThree ? 3 : 2);
  }
  const LEAGUE_SCALE_PRIOR_WEIGHT = 300;
  const leagueScale =
    (totalPts + LEAGUE_SCALE_PRIOR_WEIGHT * DEFAULT_LEAGUE_BASELINE.overallPps) /
    (priorExpectedPtsOnLeague +
      LEAGUE_SCALE_PRIOR_WEIGHT * DEFAULT_LEAGUE_BASELINE.overallPps);

  const ZONE_PRIOR_WEIGHT = 60;
  const zones = {} as Record<ZoneId, ZoneBaseline>;
  let weightedZoneExpPts = 0;
  for (const z of FIBA_ZONES) {
    const own = zoneCounts.get(z.id)!;
    const mirrorId = SYMMETRIC_ZONE_PAIR[z.id];
    const mirror = mirrorId ? zoneCounts.get(mirrorId)! : null;
    const pooledAtt = own.att + (mirror ? mirror.att : 0);
    const pooledMade = own.made + (mirror ? mirror.made : 0);

    const adaptedPriorFrac = Math.max(
      0.15,
      Math.min(0.8, (z.baselinePct / 100) * leagueScale)
    );
    const blendedFrac =
      (pooledMade + ZONE_PRIOR_WEIGHT * adaptedPriorFrac) /
      (pooledAtt + ZONE_PRIOR_WEIGHT);
    const fgPct = blendedFrac * 100;
    const pps = blendedFrac * (z.isThree ? 3 : 2);
    zones[z.id] = {
      fgPct,
      pps,
      sampleAttempts: pooledAtt,
    };
    weightedZoneExpPts += own.att * pps;
  }

  // Keep overallPps consistent with the empirical league & hierarchical zone baselines
  const GLOBAL_PRIOR_WEIGHT = 60;
  const priorGlobalPps = weightedZoneExpPts / n;
  const overallPps =
    (totalPts + GLOBAL_PRIOR_WEIGHT * priorGlobalPps) / (n + GLOBAL_PRIOR_WEIGHT);
  const overallEfgPct = overallPps * 50;

  const DIET_PRIOR_WEIGHT = 120;
  const denom = n + DIET_PRIOR_WEIGHT;
  const rimPct =
    ((rimAtt + DIET_PRIOR_WEIGHT * (DEFAULT_LEAGUE_BASELINE.diet.rimPct / 100)) /
      denom) *
    100;
  const midPct =
    ((midAtt + DIET_PRIOR_WEIGHT * (DEFAULT_LEAGUE_BASELINE.diet.midPct / 100)) /
      denom) *
    100;
  const threePct = Math.max(0, 100 - rimPct - midPct);

  return {
    zones,
    overallEfgPct,
    overallPps,
    diet: {
      rimPct,
      midPct,
      threePct,
    },
    sampleShots: n,
    isEmpirical: true,
    source,
    gamesCount,
  };
}

/**
 * Builds a symmetric LeagueBaseline directly from a server-aggregated /api/league-baseline
 * snapshot, folding in any locally loaded shots from games not yet in the snapshot, and
 * deciding `excludeEntityId` eligibility once after merging so snapshot and raw loaders
 * produce identical sample sizes near the 120-shot threshold.
 */
export function buildLeagueBaselineFromSnapshot(
  snapshot: LeagueBaselineSnapshot,
  options?: {
    excludeEntityId?: string;
    extraShots?: NormalizedShot[];
  }
): LeagueBaseline {
  // First merge snapshot totals + extraShots into combined totals & excluded-team totals
  const allZoneCounts = new Map<ZoneId, { att: number; made: number }>();
  const exZoneCounts = new Map<ZoneId, { att: number; made: number }>();
  const snapExclude = options?.excludeEntityId
    ? snapshot.byTeam?.[options.excludeEntityId]
    : undefined;

  let combinedTotalAtt = 0;
  let excludedTotalAtt = 0;

  for (const z of FIBA_ZONES) {
    const rawPair = snapshot.zones[z.id] || [0, 0];
    const exPair = snapExclude?.[z.id] || [0, 0];
    allZoneCounts.set(z.id, { att: rawPair[0], made: rawPair[1] });
    exZoneCounts.set(z.id, { att: exPair[0], made: exPair[1] });
    combinedTotalAtt += rawPair[0];
    excludedTotalAtt += exPair[0];
  }

  if (options?.extraShots?.length) {
    for (const s of options.extraShots) {
      const zid = classifyShotZone(s);
      const madeInc = s.made ? 1 : 0;
      const allBucket = allZoneCounts.get(zid)!;
      allBucket.att += 1;
      allBucket.made += madeInc;
      combinedTotalAtt += 1;

      if (options.excludeEntityId && s.entityId === options.excludeEntityId) {
        const exBucket = exZoneCounts.get(zid)!;
        exBucket.att += 1;
        exBucket.made += madeInc;
        excludedTotalAtt += 1;
      }
    }
  }

  // Decide exclusion once on the fully merged sample (identical rule to buildLeagueBaseline)
  const applyExclude =
    Boolean(options?.excludeEntityId) &&
    excludedTotalAtt > 0 &&
    combinedTotalAtt - excludedTotalAtt >= 120;

  const finalCounts = new Map<ZoneId, { att: number; made: number }>();
  let totalShots = 0;
  let totalPts = 0;
  let rimAtt = 0;
  let midAtt = 0;

  for (const z of FIBA_ZONES) {
    const a = allZoneCounts.get(z.id)!;
    const e = exZoneCounts.get(z.id)!;
    const att = applyExclude ? Math.max(0, a.att - e.att) : a.att;
    const made = applyExclude
      ? Math.max(0, Math.min(att, a.made - e.made))
      : a.made;
    finalCounts.set(z.id, { att, made });

    totalShots += att;
    totalPts += made * (z.isThree ? 3 : 2);
    if (z.dietBucket === 'rim') rimAtt += att;
    else if (z.dietBucket === 'mid') midAtt += att;
  }

  const teamCount = Object.keys(snapshot.byTeam || {}).length;
  const source: BaselineSource =
    totalShots < 120
      ? 'prior'
      : teamCount >= 3 || snapshot.gamesCount >= 6
      ? 'league'
      : 'opponents';

  return buildBaselineFromZoneCounts(
    finalCounts,
    totalPts,
    rimAtt,
    midAtt,
    totalShots,
    source,
    snapshot.gamesCount
  );
}

export function computeShotEfficiencySummary(
  shots: NormalizedShot[],
  baseline: LeagueBaseline = DEFAULT_LEAGUE_BASELINE
): ShotEfficiencySummary {
  const attempts = shots.length;
  let made = 0;
  let threeMade = 0;
  let points = 0;
  let expectedPoints = 0;
  let rimAtt = 0;
  let midAtt = 0;
  let threeAtt = 0;

  for (const s of shots) {
    const zid = classifyShotZone(s);
    const zdef = ZONE_MAP[zid];
    const zb = baseline.zones[zid];
    expectedPoints += zb.pps;

    if (s.made) {
      made += 1;
      if (s.isThree) {
        threeMade += 1;
        points += 3;
      } else {
        points += 2;
      }
    }

    if (zdef.dietBucket === 'rim') rimAtt += 1;
    else if (zdef.dietBucket === 'mid') midAtt += 1;
    else threeAtt += 1;
  }

  const fgPct = attempts > 0 ? (made / attempts) * 100 : 0;
  const efgPct = attempts > 0 ? ((made + 0.5 * threeMade) / attempts) * 100 : 0;
  const pps = attempts > 0 ? points / attempts : 0;
  const xPps = attempts > 0 ? expectedPoints / attempts : 0;
  const pointsOverExpected = points - expectedPoints;

  return {
    attempts,
    made,
    points,
    fgPct,
    efgPct,
    pps,
    xPps,
    expectedPoints,
    pointsOverExpected,
    relEfgPct: efgPct - baseline.overallEfgPct,
    diet: {
      rimPct: attempts > 0 ? (rimAtt / attempts) * 100 : 0,
      midPct: attempts > 0 ? (midAtt / attempts) * 100 : 0,
      threePct: attempts > 0 ? (threeAtt / attempts) * 100 : 0,
      rimAtt,
      midAtt,
      threeAtt,
      totalAtt: attempts,
    },
  };
}

export function aggregateZones(
  shots: NormalizedShot[],
  baseline: LeagueBaseline = DEFAULT_LEAGUE_BASELINE
): ZoneStats[] {
  const map = new Map<ZoneId, { attempts: number; made: number; points: number }>();
  for (const z of FIBA_ZONES) {
    map.set(z.id, { attempts: 0, made: 0, points: 0 });
  }
  for (const s of shots) {
    const id = classifyShotZone(s);
    const bucket = map.get(id)!;
    bucket.attempts += 1;
    if (s.made) {
      bucket.made += 1;
      bucket.points += s.isThree ? 3 : 2;
    }
  }
  return FIBA_ZONES.map((zone) => {
    const b = map.get(zone.id)!;
    const pct = b.attempts > 0 ? (b.made / b.attempts) * 100 : 0;
    const pps = b.attempts > 0 ? b.points / b.attempts : 0;
    const zb = baseline.zones[zone.id];
    return {
      zone,
      attempts: b.attempts,
      made: b.made,
      points: b.points,
      pct,
      pps,
      baselinePct: zb.fgPct,
      baselinePps: zb.pps,
      relPct: b.attempts > 0 ? pct - zb.fgPct : 0,
      relPps: b.attempts > 0 ? pps - zb.pps : 0,
    };
  });
}

/** Shared visual scale constants across Zones, Hex, Heat, Contours, and legends. */
export const PPS_COLOR_HALF_SPAN = 0.35;
export const VS_AVG_COLOR_HALF_SPAN = 12;

export function getPpsColorCenter(
  baseline: LeagueBaseline = DEFAULT_LEAGUE_BASELINE
): number {
  return baseline.isEmpirical ? baseline.overallPps : 1.0;
}

/**
 * Smooth diverging thermal RGB for relative efficiency (cold blue -> gold -> blazing red).
 * Input `t` in [-1, 1] where -1 = cold (#2563eb), 0 = neutral (#eab308), +1 = hot (#ef4444).
 */
export function divergingThermalRgb(t: number): [number, number, number] {
  const c = Math.max(-1, Math.min(1, t));
  if (c < -0.45) {
    // Deep blue (#2563eb) -> Cyan-blue (#38bdf8)
    const k = (c + 1) / 0.55;
    return [
      Math.round(37 + k * (56 - 37)),
      Math.round(99 + k * (189 - 99)),
      Math.round(235 + k * (248 - 235)),
    ];
  }
  if (c < 0) {
    // Cyan-blue (#38bdf8) -> Warm gold (#eab308)
    const k = (c + 0.45) / 0.45;
    return [
      Math.round(56 + k * (234 - 56)),
      Math.round(189 + k * (179 - 189)),
      Math.round(248 + k * (8 - 248)),
    ];
  }
  if (c < 0.48) {
    // Warm gold (#eab308) -> Bright orange (#f97316)
    const k = c / 0.48;
    return [
      Math.round(234 + k * (249 - 234)),
      Math.round(179 + k * (115 - 179)),
      Math.round(8 + k * (22 - 8)),
    ];
  }
  // Bright orange (#f97316) -> Blazing crimson (#ef4444)
  const k = (c - 0.48) / 0.52;
  return [
    Math.round(249 + k * (239 - 249)),
    Math.round(115 + k * (68 - 115)),
    Math.round(22 + k * (68 - 22)),
  ];
}

export type ShotMetric = 'vsAvg' | 'pps' | 'volume';

export function getZoneFillColor(
  stat: ZoneStats,
  metric: ShotMetric,
  maxPoints: number,
  maxAttempts = 1,
  baseline: LeagueBaseline = DEFAULT_LEAGUE_BASELINE
): string {
  if (stat.attempts === 0) return 'rgba(255, 255, 255, 0.025)';

  if (metric === 'volume') {
    if (stat.points === 0) return 'rgba(100, 116, 139, 0.16)';
    const ratio = Math.min(1, stat.points / Math.max(1, maxPoints));
    const r = Math.round(234 + ratio * 12);
    const g = Math.round(165 - ratio * 97);
    const b = Math.round(32 + ratio * 36);
    const alpha = 0.28 + ratio * 0.44;
    return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
  }

  const volRatio = Math.min(1, stat.attempts / Math.max(1, maxAttempts));
  const alpha = 0.22 + Math.pow(volRatio, 0.52) * 0.5;

  // Shrink small-sample zones slightly toward neutral so 1/1 doesn't overwhelm color scale
  const shrink = stat.attempts / (stat.attempts + 2.5);
  const ppsCenter = getPpsColorCenter(baseline);
  const norm =
    metric === 'pps'
      ? ((stat.pps - ppsCenter) / PPS_COLOR_HALF_SPAN) * shrink
      : (stat.relPct / VS_AVG_COLOR_HALF_SPAN) * shrink;

  const [r, g, b] = divergingThermalRgb(norm);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
}

export interface HexBin {
  id: string;
  cx: number;
  cy: number;
  attempts: number;
  made: number;
  points: number;
  threeCount: number;
  pct: number;
  pps: number;
  baselinePct: number;
  baselinePps: number;
  relPct: number;
  relPps: number;
  shrunkRelPct: number;
  shrunkPps: number;
  dominantZone: ZoneId;
  dominantZoneLabel: string;
}

function axialRound(qf: number, rf: number): [number, number] {
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const qDiff = Math.abs(q - qf);
  const rDiff = Math.abs(r - rf);
  const sDiff = Math.abs(s - sf);
  if (qDiff > rDiff && qDiff > sDiff) {
    q = -r - s;
  } else if (rDiff > sDiff) {
    r = -q - s;
  }
  return [q, r];
}

const HEX_ORIGIN_X = 75;
const HEX_ORIGIN_Y = 15.75;
const HEX_MIN_CX = 2.2;
const HEX_MAX_CX = 147.8;
const HEX_MIN_CY = 2.2;
const HEX_MAX_CY = 137.8;
const SQRT3 = Math.sqrt(3);

function hexCenterFromAxial(q: number, r: number, hexRadius: number): [number, number] {
  return [
    HEX_ORIGIN_X + hexRadius * SQRT3 * (q + r / 2),
    HEX_ORIGIN_Y + hexRadius * 1.5 * r,
  ];
}

function isHexCenterInBounds(cx: number, cy: number): boolean {
  return (
    cx >= HEX_MIN_CX &&
    cx <= HEX_MAX_CX &&
    cy >= HEX_MIN_CY &&
    cy <= HEX_MAX_CY
  );
}

/**
 * Maps a shot to a regular rim-centered axial hex cell. If the nearest lattice cell's
 * center lies outside the court perimeter, snaps to the nearest in-bounds lattice neighbor
 * so hexes never overlap or get clipped off-screen.
 */
function shotHexCoordinates(
  shot: Pick<NormalizedShot, 'svgX' | 'svgY'>,
  hexRadius: number
): [number, number] {
  const lx = shot.svgX - HEX_ORIGIN_X;
  const ly = shot.svgY - HEX_ORIGIN_Y;
  const qf = ((SQRT3 / 3) * lx - (1 / 3) * ly) / hexRadius;
  const rf = ((2 / 3) * ly) / hexRadius;
  const [q, r] = axialRound(qf, rf);
  const [cx, cy] = hexCenterFromAxial(q, r, hexRadius);
  if (isHexCenterInBounds(cx, cy)) return [q, r];

  let best: [number, number] = [q, r];
  let bestDist = Infinity;
  let bestCenterX = cx;
  for (let dr = -2; dr <= 2; dr++) {
    for (let dq = -2; dq <= 2; dq++) {
      const nq = q + dq;
      const nr = r + dr;
      const [ncx, ncy] = hexCenterFromAxial(nq, nr, hexRadius);
      if (!isHexCenterInBounds(ncx, ncy)) continue;
      const d = Math.hypot(ncx - shot.svgX, ncy - shot.svgY);
      if (
        d < bestDist - 1e-9 ||
        (Math.abs(d - bestDist) <= 1e-9 &&
          Math.abs(ncx - HEX_ORIGIN_X) < Math.abs(bestCenterX - HEX_ORIGIN_X))
      ) {
        bestDist = d;
        best = [nq, nr];
        bestCenterX = ncx;
      }
    }
  }
  return best;
}

export function shotHexId(shot: Pick<NormalizedShot, 'svgX' | 'svgY'>, hexRadius: number): string {
  return shotHexCoordinates(shot, hexRadius).join(',');
}

export function aggregateHexbins(
  shots: NormalizedShot[],
  hexRadius = 4.4,
  baseline: LeagueBaseline = DEFAULT_LEAGUE_BASELINE
): HexBin[] {
  const map = new Map<
    string,
    {
      cx: number;
      cy: number;
      attempts: number;
      made: number;
      points: number;
      threeCount: number;
      baselinePctSum: number;
      baselinePpsSum: number;
      zoneCounts: Partial<Record<ZoneId, number>>;
    }
  >();

  for (const s of shots) {
    const [q, r] = shotHexCoordinates(s, hexRadius);
    const key = `${q},${r}`;
    let bin = map.get(key);
    if (!bin) {
      const [cx, cy] = hexCenterFromAxial(q, r, hexRadius);
      bin = {
        cx,
        cy,
        attempts: 0,
        made: 0,
        points: 0,
        threeCount: 0,
        baselinePctSum: 0,
        baselinePpsSum: 0,
        zoneCounts: {},
      };
      map.set(key, bin);
    }
    const zid = classifyShotZone(s);
    const zb = baseline.zones[zid];
    bin.attempts += 1;
    bin.baselinePctSum += zb.fgPct;
    bin.baselinePpsSum += zb.pps;
    bin.zoneCounts[zid] = (bin.zoneCounts[zid] || 0) + 1;
    if (s.isThree) bin.threeCount += 1;
    if (s.made) {
      bin.made += 1;
      bin.points += s.isThree ? 3 : 2;
    }
  }

  const HEX_SHRINK_K = 2.5;
  const ppsCenter = getPpsColorCenter(baseline);

  return Array.from(map.entries()).map(([id, b]) => {
    const pct = b.attempts > 0 ? (b.made / b.attempts) * 100 : 0;
    const pps = b.attempts > 0 ? b.points / b.attempts : 0;
    const baselinePct = b.attempts > 0 ? b.baselinePctSum / b.attempts : 45;
    const baselinePps = b.attempts > 0 ? b.baselinePpsSum / b.attempts : ppsCenter;
    const relPct = pct - baselinePct;
    const relPps = pps - baselinePps;

    const shrinkWeight = b.attempts / (b.attempts + HEX_SHRINK_K);
    const shrunkRelPct = relPct * shrinkWeight;
    // Shrink absolute PPS toward the league PPS center (matching Zones/Heat/Contours)
    // so a 1/1 layup doesn't double-count the rim prior into max crimson.
    const shrunkPps = ppsCenter + (pps - ppsCenter) * shrinkWeight;

    let dominantZone: ZoneId = 'paint';
    let bestCount = -1;
    for (const [zid, cnt] of Object.entries(b.zoneCounts) as Array<[ZoneId, number]>) {
      if (cnt > bestCount) {
        bestCount = cnt;
        dominantZone = zid;
      }
    }

    return {
      id,
      cx: b.cx,
      cy: b.cy,
      attempts: b.attempts,
      made: b.made,
      points: b.points,
      threeCount: b.threeCount,
      pct,
      pps,
      baselinePct,
      baselinePps,
      relPct,
      relPps,
      shrunkRelPct,
      shrunkPps,
      dominantZone,
      dominantZoneLabel: ZONE_MAP[dominantZone].label,
    };
  });
}

export function hexPolygonPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

export function getHexFillColor(
  bin: HexBin,
  metric: ShotMetric,
  maxPoints: number,
  baseline: LeagueBaseline = DEFAULT_LEAGUE_BASELINE
): string {
  if (metric === 'volume') {
    if (bin.points === 0) return 'rgba(100, 116, 139, 0.40)';
    const ratio = Math.min(1, bin.points / Math.max(1, maxPoints));
    const r = Math.round(234 + ratio * 12);
    const g = Math.round(165 - ratio * 97);
    const b = Math.round(32 + ratio * 36);
    return `rgba(${r}, ${g}, ${b}, 0.90)`;
  }

  const ppsCenter = getPpsColorCenter(baseline);
  const norm =
    metric === 'pps'
      ? (bin.shrunkPps - ppsCenter) / PPS_COLOR_HALF_SPAN
      : bin.shrunkRelPct / VS_AVG_COLOR_HALF_SPAN;

  const [r, g, b] = divergingThermalRgb(norm);
  return `rgba(${r}, ${g}, ${b}, 0.90)`;
}

export function formatSignedPct(val: number, decimals = 1): string {
  const rounded = Number(val.toFixed(decimals));
  if (rounded === 0) return decimals > 0 ? `0.${'0'.repeat(decimals)}%` : '0%';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(decimals)}%`;
}

export function formatSignedNumber(val: number, decimals = 1): string {
  const rounded = Number(val.toFixed(decimals));
  if (rounded === 0) return decimals > 0 ? `0.${'0'.repeat(decimals)}` : '0';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(decimals)}`;
}
