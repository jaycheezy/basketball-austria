import {
  aggregateZones,
  classifyShotZone,
  computeShotEfficiencySummary,
  formatBaselineShortName,
  formatSignedNumber,
  formatSignedPct,
  getPpsColorCenter,
  type LeagueBaseline,
  type NormalizedShot,
  type ShotEfficiencySummary,
  type ShotMetric,
  type ZoneStats,
} from './shotZones';

export interface ShotInsightBullet {
  kind: 'tendency' | 'strength' | 'weakness' | 'rotation' | 'defense' | 'note';
  label: string;
  text: string;
}

export interface ShotInsightReport {
  viewTitle: string;
  colorKeyHint: string;
  archetype: string;
  headline: string;
  bullets: ShotInsightBullet[];
}

interface MacroRegion {
  id: 'paint' | 'mid' | 'three';
  label: string;
  attempts: number;
  made: number;
  points: number;
  pct: number;
  pps: number;
  baselinePct: number;
  baselinePps: number;
  relPct: number;
  relPps: number;
  sharePct: number;
}

const NAME_SUFFIXES = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'v']);

function formatSubject(
  name?: string,
  kind: 'player' | 'team' = 'player'
): { subject: string; possessive: string } {
  if (!name || !name.trim()) {
    return kind === 'team'
      ? { subject: 'This team', possessive: 'Its' }
      : { subject: 'This player', possessive: 'Their' };
  }
  const clean = name.trim();
  if (kind === 'team') {
    const possessive =
      clean.endsWith('s') || clean.endsWith('z') ? `${clean}'` : `${clean}'s`;
    return { subject: clean, possessive };
  }
  const parts = clean.split(/\s+/);
  // Use last name for cleaner sports-writing voice while ignoring generational suffixes (e.g., "Jr.", "III")
  let short = clean;
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    short =
      parts.length >= 3 && NAME_SUFFIXES.has(last.toLowerCase())
        ? parts[parts.length - 2]
        : last;
  }
  const possessive = short.endsWith('s') || short.endsWith('z') ? `${short}'` : `${short}'s`;
  return { subject: short, possessive };
}

function formatModeColorHint(
  mode: 'dots' | 'zones' | 'hex' | 'heat',
  metric: ShotMetric,
  compName: string,
  baseline: LeagueBaseline,
  isTeam = false
): string {
  if (mode === 'dots') {
    return isTeam
      ? '● Made · × Missed · Switch to Hex+Contour or Zones for efficiency'
      : '● Made · × Missed · Tap any marker for play details';
  }
  if (metric === 'pps') {
    const center = getPpsColorCenter(baseline);
    const highMark = (center + 0.15).toFixed(2);
    const lowMark = Math.max(0, center - 0.15).toFixed(2);
    return `Red = >${highMark} PPS · Blue = <${lowMark} PPS · ${compName} ${baseline.overallPps.toFixed(2)}`;
  }
  if (metric === 'volume') {
    const ptsLabel = isTeam ? 'most team points' : 'most points scored';
    if (mode === 'hex') return `Brighter gold/red = ${ptsLabel} · Bigger hex = more attempts`;
    if (mode === 'heat') return 'Brighter gold/yellow = highest scoring density';
    return `Brighter gold/red = ${ptsLabel}`;
  }
  // vsAvg
  if (mode === 'hex') {
    return `Red = beats ${compName} · Blue = trails · Bigger hex = ${isTeam ? 'higher volume' : 'more shots'}`;
  }
  if (mode === 'heat') {
    return `Red = beats ${compName} · Blue = trails · Stronger glow = higher density`;
  }
  return `Red = beats ${compName} · Blue = trails · Stronger fill = higher volume`;
}

function computeMacroRegions(
  zoneStats: ZoneStats[],
  totalAtt: number
): Record<'paint' | 'mid' | 'three', MacroRegion> {
  const build = (
    id: 'paint' | 'mid' | 'three',
    label: string,
    bucket: 'rim' | 'mid' | 'three'
  ): MacroRegion => {
    let attempts = 0;
    let made = 0;
    let points = 0;
    let basePctWeighted = 0;
    let basePpsWeighted = 0;

    for (const z of zoneStats) {
      if (z.zone.dietBucket !== bucket) continue;
      attempts += z.attempts;
      made += z.made;
      points += z.points;
      basePctWeighted += z.baselinePct * z.attempts;
      basePpsWeighted += z.baselinePps * z.attempts;
    }

    const pct = attempts > 0 ? (made / attempts) * 100 : 0;
    const pps = attempts > 0 ? points / attempts : 0;
    const baselinePct = attempts > 0 ? basePctWeighted / attempts : 0;
    const baselinePps = attempts > 0 ? basePpsWeighted / attempts : 0;

    return {
      id,
      label,
      attempts,
      made,
      points,
      pct,
      pps,
      baselinePct,
      baselinePps,
      relPct: pct - baselinePct,
      relPps: pps - baselinePps,
      sharePct: totalAtt > 0 ? (attempts / totalAtt) * 100 : 0,
    };
  };

  return {
    paint: build('paint', 'the paint', 'rim'),
    mid: build('mid', 'mid-range', 'mid'),
    three: build('three', '3-point range', 'three'),
  };
}

/**
 * Measures directional tilt strictly across actual perimeter wing/corner 3PT zones
 * so paint or mid-range shots are never described as wing/corner or perimeter attacks.
 */
function computeDirectionalBias(shots: NormalizedShot[]): {
  side: 'left' | 'right' | 'balanced';
  pct: number;
  sample: number;
} {
  let left = 0;
  let right = 0;
  for (const s of shots) {
    const zid = classifyShotZone(s);
    if (zid === 'three_corner_l' || zid === 'three_wing_l') left += 1;
    else if (zid === 'three_corner_r' || zid === 'three_wing_r') right += 1;
  }
  const sample = left + right;
  if (sample < 12) return { side: 'balanced', pct: 50, sample };
  const leftPct = (left / sample) * 100;
  if (leftPct >= 61) return { side: 'left', pct: Math.round(leftPct), sample };
  if (leftPct <= 39) return { side: 'right', pct: Math.round(100 - leftPct), sample };
  return { side: 'balanced', pct: Math.round(Math.max(leftPct, 100 - leftPct)), sample };
}

function classifyArchetype(
  summary: ShotEfficiencySummary,
  baseline: LeagueBaseline
): { badge: string; phrase: string } {
  const { rimPct, midPct, threePct } = summary.diet;
  if (threePct >= 52) {
    return { badge: 'Perimeter Heavy', phrase: 'a perimeter-heavy shooter' };
  }
  if (rimPct >= 58) {
    return { badge: 'Paint Attacker', phrase: 'a paint-first attacker' };
  }
  if (rimPct >= 36 && threePct >= 40 && midPct <= 14) {
    return { badge: 'Rim & 3', phrase: 'a modern rim-and-three scorer' };
  }
  if (midPct >= 24) {
    return { badge: 'Mid-Range Creator', phrase: 'a mid-range-oriented shot creator' };
  }
  if (rimPct >= 28 && midPct >= 14 && threePct >= 28) {
    return { badge: 'Three-Level', phrase: 'a balanced three-level scorer' };
  }
  if (threePct - baseline.diet.threePct >= 7) {
    return { badge: 'Floor Spacer', phrase: 'a floor-spacing shooter' };
  }
  if (rimPct - baseline.diet.rimPct >= 7) {
    return { badge: 'Interior Finisher', phrase: 'an interior-leaning finisher' };
  }
  return { badge: 'Balanced', phrase: 'a balanced scorer' };
}

function zoneNameLower(z: ZoneStats): string {
  switch (z.zone.id) {
    case 'rim':
      return 'the Restricted Area';
    case 'paint':
      return 'Non-RA Paint';
    case 'mid_left':
      return 'Left Mid-Range';
    case 'mid_center':
      return 'Center Mid-Range';
    case 'mid_right':
      return 'Right Mid-Range';
    case 'three_corner_l':
      return 'the Left Corner 3';
    case 'three_corner_r':
      return 'the Right Corner 3';
    case 'three_wing_l':
      return 'the Left Wing 3';
    case 'three_top':
      return 'Top of the Key 3';
    case 'three_wing_r':
      return 'the Right Wing 3';
  }
}

function describeTendency(
  summary: ShotEfficiencySummary,
  baseline: LeagueBaseline,
  bias: ReturnType<typeof computeDirectionalBias>,
  compName: string
): string {
  const rim = Math.round(summary.diet.rimPct);
  const mid = Math.round(summary.diet.midPct);
  const three = Math.round(summary.diet.threePct);

  const rimDelta = Math.round(summary.diet.rimPct - baseline.diet.rimPct);
  const threeDelta = Math.round(summary.diet.threePct - baseline.diet.threePct);

  let dietPart: string;
  if (three >= rim && three >= 40) {
    const deltaStr =
      Math.abs(threeDelta) >= 4
        ? ` (${threeDelta > 0 ? '+' : ''}${threeDelta}% vs ${compName})`
        : '';
    dietPart = `Takes ${three}% of shots from 3PT${deltaStr} and ${rim}% in the paint`;
  } else if (rim >= 45) {
    const deltaStr =
      Math.abs(rimDelta) >= 4
        ? ` (${rimDelta > 0 ? '+' : ''}${rimDelta}% vs ${compName})`
        : '';
    dietPart = `Lives in the paint (${rim}% of attempts${deltaStr}) with ${three}% from 3PT`;
  } else {
    dietPart = `Splits looks across the paint (${rim}%), 3PT (${three}%), and mid-range (${mid}%)`;
  }

  if (bias.side !== 'balanced') {
    return `${dietPart}, showing a clear ${bias.side}-side preference (${bias.pct}% of wing/corner looks).`;
  }
  if (mid <= 10 && summary.attempts >= 15) {
    return `${dietPart}, largely bypassing mid-range jumpers (${mid}%).`;
  }
  return `${dietPart}, operating fairly evenly across both sides of the court.`;
}

export function generateShotInsights(params: {
  shots: NormalizedShot[];
  zoneStats: ZoneStats[];
  summary: ShotEfficiencySummary;
  baseline: LeagueBaseline;
  metric: ShotMetric;
  mode: 'dots' | 'zones' | 'hex' | 'heat';
  subjectName?: string;
  subjectKind?: 'player' | 'team';
  leagueLabel?: string;
}): ShotInsightReport {
  const {
    shots,
    zoneStats,
    summary,
    baseline,
    metric,
    mode,
    subjectName,
    subjectKind = 'player',
    leagueLabel,
  } = params;

  const isTeam = subjectKind === 'team';
  const compName = formatBaselineShortName(baseline, leagueLabel);
  const { subject } = formatSubject(subjectName, subjectKind);
  const archetype = isTeam
    ? classifyTeamArchetype(summary, baseline)
    : classifyArchetype(summary, baseline);
  const bias = computeDirectionalBias(shots);
  const macros = computeMacroRegions(zoneStats, summary.attempts);
  const activeZones = zoneStats.filter((z) => z.attempts > 0);
  const ppsCenter = getPpsColorCenter(baseline);

  const minZoneAtt =
    summary.attempts >= 80
      ? 6
      : summary.attempts >= 40
      ? 4
      : summary.attempts >= 18
      ? 3
      : 2;

  const qualifiedZones = activeZones.filter((z) => z.attempts >= minZoneAtt);

  // Small sample fast path (< 8 attempts)
  if (summary.attempts < 8) {
    const topZone = [...activeZones].sort(
      (a, b) => b.attempts - a.attempts || b.points - a.points
    )[0];
    return {
      viewTitle:
        mode === 'dots'
          ? 'SHOT SUMMARY'
          : metric === 'pps'
          ? 'PPS SUMMARY'
          : metric === 'volume'
          ? 'SCORING SUMMARY'
          : 'VS AVG SUMMARY',
      colorKeyHint:
        mode === 'dots'
          ? '● Made · × Missed'
          : metric === 'volume'
          ? 'Brighter = more points'
          : metric === 'pps'
          ? 'Red = high pts/FGA · Blue = low'
          : `Red = above ${compName} · Blue = below`,
      archetype: 'Small Sample',
      headline: `${subject} has ${summary.made}-${summary.attempts} FG (${summary.points} PTS, ${summary.pps.toFixed(2)} pts/FGA) in this sample — efficiency colors stabilize after 15+ attempts.`,
      bullets: [
        {
          kind: 'tendency',
          label: 'Volume',
          text: topZone
            ? `Most looks so far came from ${zoneNameLower(topZone)} (${topZone.made}-${topZone.attempts}).`
            : 'Limited shot volume recorded in this selection.',
        },
      ],
    };
  }

  const tendencyBullet: ShotInsightBullet = {
    kind: 'tendency',
    label: 'Tendency',
    text: describeTendency(summary, baseline, bias, compName),
  };

  const identityClause = isTeam
    ? `${subject} runs ${archetype.phrase}`
    : `${subject} is ${archetype.phrase}`;

  // --- DOTS VIEW ---
  if (mode === 'dots') {
    const topVol = [...activeZones].sort(
      (a, b) => b.points - a.points || b.attempts - a.attempts
    )[0];
    const coldest = [...qualifiedZones]
      .filter(
        (z) =>
          z.zone.id !== topVol?.zone.id &&
          z.relPct <= -4 &&
          z.pct < z.baselinePct - 4
      )
      .sort((a, b) => a.relPct * Math.sqrt(a.attempts) - b.relPct * Math.sqrt(b.attempts))[0];

    const bullets: ShotInsightBullet[] = [tendencyBullet];
    if (topVol && topVol.points > 0) {
      bullets.push({
        kind: 'strength',
        label: 'Top Spot',
        text: `Most productive from ${zoneNameLower(topVol)} (${topVol.made}-${topVol.attempts}, ${topVol.pct.toFixed(0)}% FG for ${topVol.points} PTS).`,
      });
    }
    if (coldest) {
      bullets.push({
        kind: 'weakness',
        label: 'Cold Spot',
        text: `Missed most frequently from ${zoneNameLower(coldest)} (${coldest.made}-${coldest.attempts}, ${coldest.pct.toFixed(0)}% FG).`,
      });
    }

    return {
      viewTitle: 'SHOT SELECTION SUMMARY',
      colorKeyHint: formatModeColorHint(mode, metric, compName, baseline, false),
      archetype: archetype.badge,
      headline: `${identityClause}, shooting ${summary.made}-${summary.attempts} (${summary.fgPct.toFixed(1)}% FG, ${summary.efgPct.toFixed(1)}% eFG%) across ${summary.attempts} attempts.`,
      bullets,
    };
  }

  // --- VIEW 1: VS AVG (Relative Efficiency vs Comparator) ---
  if (metric === 'vsAvg') {
    const overallStatus =
      summary.pointsOverExpected >= 4
        ? `outperforms ${compName} expectations by ${formatSignedNumber(summary.pointsOverExpected, 1)} pts (${summary.efgPct.toFixed(1)}% eFG%)`
        : summary.pointsOverExpected <= -4
        ? `trails ${compName} expectations by ${Math.abs(summary.pointsOverExpected).toFixed(1)} pts (${summary.efgPct.toFixed(1)}% eFG%)`
        : `converts close to ${compName} expectations (${formatSignedNumber(summary.pointsOverExpected, 1)} pts vs exp, ${summary.efgPct.toFixed(1)}% eFG%)`;

    const shotQualityNote =
      summary.xPps >= baseline.overallPps + 0.035
        ? 'while generating high-value shot locations'
        : summary.xPps <= baseline.overallPps - 0.035
        ? 'on a tougher-than-average shot diet'
        : 'on a balanced-value shot diet';

    // Best positive relative zones
    const hotZones = [...qualifiedZones]
      .filter((z) => z.relPct >= 3.5)
      .sort((a, b) => b.relPct * Math.sqrt(b.attempts) - a.relPct * Math.sqrt(a.attempts));

    const coldZones = [...qualifiedZones]
      .filter((z) => z.relPct <= -3.5)
      .sort((a, b) => a.relPct * Math.sqrt(a.attempts) - b.relPct * Math.sqrt(b.attempts));

    let strengthText: string;
    let strengthKind: ShotInsightBullet['kind'] = 'strength';
    let strengthLabel = 'Strength';
    if (hotZones.length >= 2) {
      const a = hotZones[0];
      const b = hotZones[1];
      strengthText = `Red zones highlight above-baseline shooting in ${zoneNameLower(a)} (${a.pct.toFixed(0)}%, ${formatSignedPct(a.relPct, 1)}) and ${zoneNameLower(b)} (${b.pct.toFixed(0)}%, ${formatSignedPct(b.relPct, 1)}).`;
    } else if (hotZones.length === 1) {
      const a = hotZones[0];
      strengthText = `Biggest edge over ${compName} is ${zoneNameLower(a)}, converting ${a.made}-${a.attempts} (${a.pct.toFixed(0)}% FG, ${formatSignedPct(a.relPct, 1)}).`;
    } else {
      const bestMacro = [macros.paint, macros.three, macros.mid]
        .filter((m) => m.attempts >= 5)
        .sort((a, b) => b.relPct - a.relPct)[0];
      if (bestMacro) {
        if (bestMacro.relPct < 0) {
          strengthKind = 'note';
          strengthLabel = 'Steadiest Area';
        }
        strengthText =
          bestMacro.relPct >= 0
            ? `Steadiest relative efficiency comes from ${bestMacro.label} (${bestMacro.pct.toFixed(1)}% FG, ${formatSignedPct(bestMacro.relPct, 1)} vs ${compName} on ${bestMacro.attempts} FGA).`
            : `Holds closest to ${compName} in ${bestMacro.label} (${bestMacro.pct.toFixed(1)}% FG, ${formatSignedPct(bestMacro.relPct, 1)}).`;
      } else {
        strengthKind = 'note';
        strengthLabel = 'Balanced Profile';
        strengthText = 'Not enough volume in any single zone to establish a clear edge yet.';
      }
    }

    let weaknessText: string;
    let weaknessLabel = 'Weakness';
    let weaknessKind: ShotInsightBullet['kind'] = 'weakness';
    if (coldZones.length >= 2) {
      const a = coldZones[0];
      const b = coldZones[1];
      weaknessText = `Blue pockets flag below-baseline conversion in ${zoneNameLower(a)} (${a.pct.toFixed(0)}%, ${formatSignedPct(a.relPct, 1)}) and ${zoneNameLower(b)} (${b.pct.toFixed(0)}%, ${formatSignedPct(b.relPct, 1)}).`;
    } else if (coldZones.length === 1) {
      const a = coldZones[0];
      weaknessText = `Main cold spot vs ${compName} is ${zoneNameLower(a)} at ${a.made}-${a.attempts} (${a.pct.toFixed(0)}% FG, ${formatSignedPct(a.relPct, 1)}).`;
    } else {
      const worstMacro = [macros.paint, macros.three, macros.mid]
        .filter((m) => m.attempts >= 5)
        .sort((a, b) => a.relPct - b.relPct)[0];
      if (worstMacro && worstMacro.relPct <= -3) {
        weaknessText = `Cools off overall from ${worstMacro.label} (${worstMacro.pct.toFixed(1)}% FG, ${formatSignedPct(worstMacro.relPct, 1)} vs ${compName} on ${worstMacro.attempts} FGA).`;
      } else if (qualifiedZones.length === 0) {
        weaknessLabel = 'Spread Volume';
        weaknessKind = 'note';
        weaknessText = 'Attempts are spread across zones — no single spot has enough volume yet to isolate a cold pocket.';
      } else {
        weaknessLabel = 'No Major Leaks';
        weaknessKind = 'note';
        weaknessText = `No glaring cold zones — shoots near or above ${compName} across all high-volume areas.`;
      }
    }

    return {
      viewTitle: 'VS AVG SCOUTING READ',
      colorKeyHint: formatModeColorHint(mode, metric, compName, baseline, isTeam),
      archetype: archetype.badge,
      headline: `${identityClause} ${isTeam ? 'that' : 'who'} ${overallStatus}, ${shotQualityNote}.`,
      bullets: [
        tendencyBullet,
        { kind: strengthKind, label: strengthLabel, text: strengthText },
        { kind: weaknessKind, label: weaknessLabel, text: weaknessText },
      ],
    };
  }

  // --- VIEW 2: PPS (Points Per Field-Goal Attempt) ---
  if (metric === 'pps') {
    const ppsDiff = summary.pps - baseline.overallPps;
    const ppsRating =
      ppsDiff >= 0.08
        ? 'highly efficient'
        : ppsDiff >= 0.03
        ? 'above-baseline'
        : ppsDiff <= -0.09
        ? 'below-baseline'
        : ppsDiff <= -0.045
        ? 'slightly below-baseline'
        : 'on-par';

    const highPpsCutoff = ppsCenter + 0.08;
    const lowPpsCutoff = ppsCenter - 0.12;

    const topPpsZones = [...qualifiedZones]
      .filter((z) => z.pps >= highPpsCutoff)
      .sort(
        (a, b) =>
          (b.pps - ppsCenter) * Math.sqrt(b.attempts) -
          (a.pps - ppsCenter) * Math.sqrt(a.attempts)
      );

    const lowPpsZones = [...qualifiedZones]
      .filter((z) => z.pps <= lowPpsCutoff)
      .sort(
        (a, b) =>
          (a.pps - ppsCenter) * Math.sqrt(a.attempts) -
          (b.pps - ppsCenter) * Math.sqrt(b.attempts)
      );

    let strengthText: string;
    let strengthKind: ShotInsightBullet['kind'] = 'strength';
    let strengthLabel = 'Best Return';
    if (topPpsZones.length >= 2) {
      const a = topPpsZones[0];
      const b = topPpsZones[1];
      strengthText = `Highest scoring return comes from ${zoneNameLower(a)} (${a.pps.toFixed(2)} PPS on ${a.attempts} FGA) and ${zoneNameLower(b)} (${b.pps.toFixed(2)} PPS on ${b.attempts} FGA).`;
    } else if (topPpsZones.length === 1) {
      const a = topPpsZones[0];
      strengthText = `Most rewarding shots come from ${zoneNameLower(a)}, returning ${a.pps.toFixed(2)} PPS (${a.made}-${a.attempts}, ${a.points} PTS).`;
    } else {
      const bestMacro = [macros.paint, macros.three, macros.mid]
        .filter((m) => m.attempts >= 5)
        .sort((a, b) => b.pps - a.pps)[0];
      if (bestMacro && bestMacro.points > 0) {
        if (bestMacro.pps < ppsCenter - 0.05) {
          strengthKind = 'note';
          strengthLabel = 'Highest Return';
        }
        strengthText = `Best point return comes from ${bestMacro.label} at ${bestMacro.pps.toFixed(2)} PPS (${bestMacro.points} PTS on ${bestMacro.attempts} FGA).`;
      } else {
        strengthKind = 'note';
        strengthLabel = 'Return';
        strengthText = `Averages ${summary.pps.toFixed(2)} PPS across ${summary.attempts} tracked attempts.`;
      }
    }

    let weaknessText: string;
    let weaknessLabel = 'Low-Value Spots';
    let weaknessKind: ShotInsightBullet['kind'] = 'weakness';
    if (lowPpsZones.length >= 2) {
      const a = lowPpsZones[0];
      const b = lowPpsZones[1];
      weaknessText = `Blue zones drag down efficiency: ${zoneNameLower(a)} yields ${a.pps.toFixed(2)} PPS (${a.made}-${a.attempts}) and ${zoneNameLower(b)} yields ${b.pps.toFixed(2)} PPS (${b.made}-${b.attempts}).`;
    } else if (lowPpsZones.length === 1) {
      const a = lowPpsZones[0];
      weaknessText = `Lowest return is ${zoneNameLower(a)} at just ${a.pps.toFixed(2)} PPS (${a.made}-${a.attempts}) — well under the ${baseline.overallPps.toFixed(2)} ${compName} mark.`;
    } else {
      const worstMacro = [macros.paint, macros.three, macros.mid]
        .filter((m) => m.attempts >= 5)
        .sort((a, b) => a.pps - b.pps)[0];
      if (worstMacro && worstMacro.pps < ppsCenter - 0.05) {
        weaknessText = `Shot value dips in ${worstMacro.label} (${worstMacro.pps.toFixed(2)} PPS on ${worstMacro.attempts} FGA).`;
      } else if (qualifiedZones.length === 0) {
        weaknessLabel = 'Spread Volume';
        weaknessKind = 'note';
        weaknessText = 'Attempts are spread across zones — no single spot has enough volume yet to separate low-return areas.';
      } else {
        weaknessLabel = 'Strong Shot Value';
        weaknessKind = 'note';
        weaknessText = `Avoids low-return areas — generates solid points per FGA across every major zone.`;
      }
    }

    return {
      viewTitle: 'POINTS PER SHOT READ',
      colorKeyHint: formatModeColorHint(mode, metric, compName, baseline, isTeam),
      archetype: archetype.badge,
      headline: `${subject} averages ${summary.pps.toFixed(2)} points per FGA — a ${ppsRating} return compared to the ${baseline.overallPps.toFixed(2)} ${compName} (3PTs count 1.5× here).`,
      bullets: [
        tendencyBullet,
        { kind: strengthKind, label: strengthLabel, text: strengthText },
        { kind: weaknessKind, label: weaknessLabel, text: weaknessText },
      ],
    };
  }

  // --- VIEW 3: SCORING (Volume / Points Concentration) ---
  const byPoints = [...activeZones].sort(
    (a, b) => b.points - a.points || b.attempts - a.attempts
  );
  const top1 = byPoints[0];
  const top2 = byPoints[1];
  const totalPts = Math.max(1, summary.points);

  const top1Share = top1 ? Math.round((top1.points / totalPts) * 100) : 0;
  const top2Share = top2 ? Math.round((top2.points / totalPts) * 100) : 0;

  let strengthText: string;
  let strengthKind: ShotInsightBullet['kind'] = 'strength';
  let strengthLabel = 'Go-To Scoring';
  if (summary.points === 0) {
    strengthKind = 'note';
    strengthLabel = 'Scoring';
    strengthText = `No field-goal points recorded yet across ${summary.attempts} tracked attempts.`;
  } else if (top1 && top2 && top2.points > 0) {
    strengthText = `Primary scoring engine is ${zoneNameLower(top1)} (${top1.points} PTS · ${top1Share}% of FG scoring), followed by ${zoneNameLower(top2)} (${top2.points} PTS · ${top2Share}%).`;
  } else if (top1 && top1.points > 0) {
    strengthText = `Scoring is heavily concentrated in ${zoneNameLower(top1)} (${top1.points} PTS on ${top1.made}-${top1.attempts} FG).`;
  } else {
    strengthText = `Generated ${summary.points} total field-goal points across ${summary.attempts} attempts.`;
  }

  // In Scoring view, highlight either high-volume/low-return drain OR ignored court region
  const lowReturnVolume = [...qualifiedZones]
    .filter((z) => z.pps <= ppsCenter - 0.22 && z.attempts >= minZoneAtt + 1)
    .sort((a, b) => b.attempts - a.attempts)[0];

  let watchLabel = 'Underused Area';
  let watchKind: ShotInsightBullet['kind'] = 'note';
  let watchText: string;

  if (lowReturnVolume) {
    watchLabel = 'Low-Return Volume';
    watchKind = 'weakness';
    watchText = `Takes ${lowReturnVolume.attempts} shots from ${zoneNameLower(lowReturnVolume)} but converts only ${lowReturnVolume.points} PTS (${lowReturnVolume.made}-${lowReturnVolume.attempts}, ${lowReturnVolume.pct.toFixed(0)}%).`;
  } else {
    const quietestMacro = [macros.paint, macros.mid, macros.three].sort(
      (a, b) => a.points - b.points
    )[0];
    watchText = `Minimal scoring output from ${quietestMacro.label} — just ${quietestMacro.points} PTS (${Math.round(quietestMacro.sharePct)}% of total attempts).`;
  }

  const concentrationPhrase =
    summary.points === 0
      ? `has 0 FG points on 0-${summary.attempts} shooting`
      : top1Share + top2Share >= 58
      ? `concentrates ${top1Share + top2Share}% of field-goal scoring into just two hot spots (${summary.points} FG PTS on ${summary.made}-${summary.attempts} shooting)`
      : `spreads ${summary.points} field-goal points broadly across ${activeZones.filter((z) => z.points > 0).length} court zones (${summary.made}-${summary.attempts} shooting)`;

  return {
    viewTitle: 'SCORING VOLUME READ',
    colorKeyHint: formatModeColorHint(mode, metric, compName, baseline, isTeam),
    archetype: archetype.badge,
    headline: `${subject} ${concentrationPhrase}.`,
    bullets: [
      tendencyBullet,
      { kind: strengthKind, label: strengthLabel, text: strengthText },
      { kind: watchKind, label: watchLabel, text: watchText },
    ],
  };
}

export interface TeamPlayerVolumeInfo {
  id: string;
  name: string;
  attempts: number;
  points: number;
  efgPct: number;
  pps: number;
  pointsOverExpected: number;
  ppgLabel?: string;
}

function shortLastName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length >= 2 ? parts[parts.length - 1] : name.trim();
}

function classifyTeamArchetype(
  summary: ShotEfficiencySummary,
  baseline: LeagueBaseline
): { badge: string; phrase: string } {
  const { rimPct, midPct, threePct } = summary.diet;
  if (rimPct >= 44 && threePct >= 40 && midPct <= 12) {
    return { badge: 'Rim & 3', phrase: 'a modern rim-and-three offense' };
  }
  if (threePct >= 47) {
    return { badge: 'Pace & Space', phrase: 'a perimeter-driven pace-and-space offense' };
  }
  if (rimPct >= 54) {
    return { badge: 'Paint-First', phrase: 'a paint-dominant interior offense' };
  }
  if (midPct >= 20) {
    return { badge: 'Mid-Range Heavy', phrase: 'a mid-range-oriented half-court offense' };
  }
  if (threePct - baseline.diet.threePct >= 5) {
    return { badge: '3PT Oriented', phrase: 'a three-point-leaning offense' };
  }
  if (rimPct - baseline.diet.rimPct >= 5) {
    return { badge: 'Rim Pressure', phrase: 'a downhill paint-pressure offense' };
  }
  return { badge: 'Balanced', phrase: 'a balanced three-level offense' };
}

/**
 * Generates an automated team-wide scouting summary covering tendencies, offensive strengths/weaknesses
 * tailored to the active metric view (vs Avg, PPS, Scoring), rotation depth/concentration, and defensive shell.
 */
export function generateTeamShotInsights(params: {
  teamName: string;
  teamShots: NormalizedShot[];
  opponentShots?: NormalizedShot[];
  zoneStats: ZoneStats[];
  summary: ShotEfficiencySummary;
  baseline: LeagueBaseline;
  metric: ShotMetric;
  mode: 'dots' | 'zones' | 'hex' | 'heat';
  players: TeamPlayerVolumeInfo[];
  extraRotationCount: number;
  minFgaThreshold: number;
  leagueLabel?: string;
}): ShotInsightReport {
  const {
    teamName,
    teamShots,
    opponentShots = [],
    zoneStats,
    summary,
    baseline,
    metric,
    mode,
    players,
    extraRotationCount,
    minFgaThreshold,
    leagueLabel,
  } = params;

  const compName = formatBaselineShortName(baseline, leagueLabel);
  const archetype = classifyTeamArchetype(summary, baseline);
  const bias = computeDirectionalBias(teamShots);
  const macros = computeMacroRegions(zoneStats, summary.attempts);
  const activeZones = zoneStats.filter((z) => z.attempts > 0);
  const minZoneAtt = Math.max(8, Math.min(24, Math.round(summary.attempts * 0.035)));
  const qualifiedZones = activeZones.filter((z) => z.attempts >= minZoneAtt);
  const minMacroAtt = Math.max(8, Math.round(summary.attempts * 0.05));
  const qualifiedMacros = [macros.paint, macros.three, macros.mid].filter(
    (m) => m.attempts >= minMacroAtt
  );

  // Small-sample team fast path (< 25 team FGA) — describe counts without efficiency verdicts
  if (summary.attempts < 25) {
    const topZone = [...activeZones].sort(
      (a, b) => b.attempts - a.attempts || b.points - a.points
    )[0];
    const rim = Math.round(summary.diet.rimPct);
    const mid = Math.round(summary.diet.midPct);
    const three = Math.round(summary.diet.threePct);
    return {
      viewTitle:
        mode === 'dots'
          ? 'TEAM SHOT SUMMARY'
          : metric === 'pps'
          ? 'TEAM PPS SUMMARY'
          : metric === 'volume'
          ? 'TEAM SCORING SUMMARY'
          : 'TEAM VS AVG SUMMARY',
      colorKeyHint:
        mode === 'dots'
          ? '● Made · × Missed'
          : metric === 'volume'
          ? 'Brighter gold/red = most team points'
          : metric === 'pps'
          ? `Red = >1.15 pts/FGA · Blue = <0.85`
          : `Red = above ${compName} · Blue = below`,
      archetype: 'Small Sample',
      headline: `${teamName} is ${summary.made}-${summary.attempts} FG (${summary.points} PTS, ${summary.pps.toFixed(2)} pts/FGA) in this tracked sample — team efficiency verdicts stabilize after 25+ attempts.`,
      bullets: [
        {
          kind: 'tendency',
          label: 'Shot Mix',
          text: `Recorded ${rim}% paint, ${mid}% mid-range, and ${three}% 3PT across ${summary.attempts} tracked attempts.`,
        },
        ...(topZone
          ? [
              {
                kind: 'note' as const,
                label: 'Primary Volume',
                text: `Most attempts so far came from ${zoneNameLower(topZone)} (${topZone.made}-${topZone.attempts}, ${topZone.pct.toFixed(0)}% FG).`,
              },
            ]
          : []),
      ],
    };
  }

  // Tendency bullet (team shot profile + wing/corner 3PT directional bias)
  const rim = Math.round(summary.diet.rimPct);
  const mid = Math.round(summary.diet.midPct);
  const three = Math.round(summary.diet.threePct);
  const rimDelta = Math.round(summary.diet.rimPct - baseline.diet.rimPct);
  const threeDelta = Math.round(summary.diet.threePct - baseline.diet.threePct);

  const rimTag =
    Math.abs(rimDelta) >= 3 ? ` (${rimDelta > 0 ? '+' : ''}${rimDelta}% vs ${compName})` : '';
  const threeTag =
    Math.abs(threeDelta) >= 3
      ? ` (${threeDelta > 0 ? '+' : ''}${threeDelta}% vs ${compName})`
      : '';

  let tendencyText = `Generates ${rim}% of looks in the paint${rimTag} and ${three}% from 3PT${threeTag}`;
  if (mid <= 9) {
    tendencyText += `, virtually eliminating mid-range shots (${mid}%).`;
  } else {
    tendencyText += `, with ${mid}% from mid-range.`;
  }
  if (bias.side !== 'balanced') {
    tendencyText += ` Wing/corner 3PT volume leans ${bias.side} (${bias.pct}% of ${bias.sample} wing/corner 3s).`;
  }

  // Rotation & depth bullet
  let rotationBullet: ShotInsightBullet | null = null;
  const totalTeamAtt = Math.max(1, summary.attempts);
  const playersWithShots = players.filter((p) => p.attempts > 0);
  if (playersWithShots.length >= 2) {
    const top2Att = playersWithShots.slice(0, 2).reduce((s, p) => s + p.attempts, 0);
    const top5Att = playersWithShots.slice(0, 5).reduce((s, p) => s + p.attempts, 0);
    const top2Share = Math.round((top2Att / totalTeamAtt) * 100);
    const top5Share = Math.round((top5Att / totalTeamAtt) * 100);

    const effPool = playersWithShots.filter((p) => p.attempts >= Math.max(15, minFgaThreshold));
    const bestFinisher = [...effPool].sort(
      (a, b) => b.pointsOverExpected - a.pointsOverExpected
    )[0];

    const balancePhrase =
      top2Share >= 42
        ? `Star-driven attack — top 2 scorers carry ${top2Share}% of team FGA`
        : top5Share <= 68
        ? `Deep rotation — top 5 account for ${top5Share}% of team FGA`
        : `Core-driven rotation — top 5 generate ${top5Share}% of team FGA`;

    const depthPhrase =
      extraRotationCount > 0
        ? `, with ${extraRotationCount} additional rotation ${
            extraRotationCount === 1 ? 'player' : 'players'
          } clearing ${minFgaThreshold}+ FGA`
        : '';

    const hotHandPhrase =
      bestFinisher && bestFinisher.pointsOverExpected >= 4
        ? `. Top shot-maker: ${shortLastName(bestFinisher.name)} (${bestFinisher.efgPct.toFixed(1)}% eFG, ${formatSignedNumber(bestFinisher.pointsOverExpected, 1)} vs exp).`
        : '.';

    rotationBullet = {
      kind: 'rotation',
      label: 'Rotation & Depth',
      text: `${balancePhrase}${depthPhrase}${hotHandPhrase}`,
    };
  }

  // Opponent shooting bullet (factual opponent FG%/eFG% without over-inferring defensive scheme)
  let defenseBullet: ShotInsightBullet | null = null;
  if (opponentShots.length >= 60) {
    const oppZones = aggregateZones(opponentShots, baseline);
    const oppSummary = computeShotEfficiencySummary(opponentShots, baseline);
    const oppMinAtt = Math.max(8, Math.min(20, Math.round(opponentShots.length * 0.035)));
    const oppQual = oppZones.filter((z) => z.attempts >= oppMinAtt);

    let defDetail = `Opponents shoot ${oppSummary.efgPct.toFixed(1)}% eFG% (${oppSummary.pps.toFixed(2)} pts/FGA on ${opponentShots.length.toLocaleString()} FGA)`;

    if (baseline.source === 'league') {
      const highZone = [...oppQual]
        .filter((z) => z.relPct >= 3.0)
        .sort((a, b) => b.relPct * Math.sqrt(b.attempts) - a.relPct * Math.sqrt(a.attempts))[0];
      const lowZone = [...oppQual]
        .filter((z) => z.relPct <= -3.0)
        .sort((a, b) => a.relPct * Math.sqrt(a.attempts) - b.relPct * Math.sqrt(b.attempts))[0];

      if (highZone && lowZone) {
        defDetail += ` — highest vs ${compName} in ${zoneNameLower(highZone)} (${highZone.pct.toFixed(0)}%, ${formatSignedPct(highZone.relPct, 1)}), lowest in ${zoneNameLower(lowZone)} (${lowZone.pct.toFixed(0)}%, ${formatSignedPct(lowZone.relPct, 1)}).`;
      } else if (highZone) {
        defDetail += ` — highest vs ${compName} in ${zoneNameLower(highZone)} (${highZone.pct.toFixed(0)}%, ${formatSignedPct(highZone.relPct, 1)}).`;
      } else if (lowZone) {
        defDetail += ` — lowest vs ${compName} in ${zoneNameLower(lowZone)} (${lowZone.pct.toFixed(0)}%, ${formatSignedPct(lowZone.relPct, 1)}).`;
      } else {
        defDetail += ` — close to ${compName} across all major zones.`;
      }
    } else {
      defDetail += ` across tracked games.`;
    }

    defenseBullet = {
      kind: 'defense',
      label: 'Opponent Shooting',
      text: defDetail,
    };
  }

  // View-specific headline, strength & weakness
  let viewTitle: string;
  let colorKeyHint: string;
  let headline: string;
  let strengthBullet: ShotInsightBullet;
  let weaknessBullet: ShotInsightBullet;

  const ppsCenter = getPpsColorCenter(baseline);

  if (mode === 'dots') {
    const topZone = [...activeZones].sort(
      (a, b) => b.points - a.points || b.attempts - a.attempts
    )[0];
    const coldZone = [...qualifiedZones]
      .filter(
        (z) =>
          z.zone.id !== topZone?.zone.id &&
          z.relPct <= -3 &&
          z.pct < z.baselinePct - 3
      )
      .sort((a, b) => a.relPct * Math.sqrt(a.attempts) - b.relPct * Math.sqrt(b.attempts))[0];

    viewTitle = 'TEAM SHOT SELECTION READ';
    colorKeyHint = formatModeColorHint(mode, metric, compName, baseline, true);
    headline = `${teamName} runs ${archetype.phrase}, converting ${summary.made}-${summary.attempts} (${summary.fgPct.toFixed(1)}% FG, ${summary.efgPct.toFixed(1)}% eFG%).`;
    strengthBullet =
      topZone && topZone.points > 0
        ? {
            kind: 'strength',
            label: 'Top Spot',
            text: `Highest volume and scoring comes from ${zoneNameLower(topZone)} (${topZone.made}-${topZone.attempts}, ${topZone.pct.toFixed(0)}% FG for ${topZone.points} PTS).`,
          }
        : {
            kind: 'note',
            label: 'Scoring',
            text:
              summary.points === 0
                ? `No field-goal points recorded yet across ${summary.attempts} tracked attempts.`
                : 'Balanced shot conversion across the half-court.',
          };
    weaknessBullet = coldZone
      ? {
          kind: 'weakness',
          label: 'Cold Spot',
          text: `Struggles most in ${zoneNameLower(coldZone)} (${coldZone.made}-${coldZone.attempts}, ${coldZone.pct.toFixed(0)}% FG).`,
        }
      : qualifiedZones.length === 0
      ? {
          kind: 'note',
          label: 'Spread Volume',
          text: `Attempts are spread across zones — no single spot has enough volume yet to isolate a cold pocket.`,
        }
      : {
          kind: 'note',
          label: 'Steady Floor',
          text: `No major cold pockets across ${teamName}'s active shooting zones.`,
        };
  } else if (metric === 'vsAvg') {
    const status =
      summary.pointsOverExpected >= 10
        ? `beats ${compName} expectations by ${formatSignedNumber(summary.pointsOverExpected, 1)} pts (${summary.efgPct.toFixed(1)}% eFG%)`
        : summary.pointsOverExpected <= -10
        ? `trails ${compName} expectations by ${Math.abs(summary.pointsOverExpected).toFixed(1)} pts (${summary.efgPct.toFixed(1)}% eFG%)`
        : `converts right around ${compName} expectations (${formatSignedNumber(summary.pointsOverExpected, 1)} pts vs exp, ${summary.efgPct.toFixed(1)}% eFG%)`;

    const quality =
      summary.xPps >= baseline.overallPps + 0.025
        ? 'while creating high-value looks'
        : summary.xPps <= baseline.overallPps - 0.025
        ? 'while taking lower-value shot locations'
        : 'on balanced-value looks';

    const hot = [...qualifiedZones]
      .filter((z) => z.relPct >= 2.5)
      .sort((a, b) => b.relPct * Math.sqrt(b.attempts) - a.relPct * Math.sqrt(a.attempts));
    const cold = [...qualifiedZones]
      .filter((z) => z.relPct <= -2.5)
      .sort((a, b) => a.relPct * Math.sqrt(a.attempts) - b.relPct * Math.sqrt(b.attempts));

    viewTitle = 'TEAM VS AVG SCOUTING READ';
    colorKeyHint = formatModeColorHint(mode, metric, compName, baseline, true);
    headline = `${teamName} runs ${archetype.phrase} that ${status}, ${quality}.`;

    if (hot.length >= 2) {
      strengthBullet = {
        kind: 'strength',
        label: 'Team Strength',
        text: `Red zones beat ${compName} in ${zoneNameLower(hot[0])} (${hot[0].pct.toFixed(0)}%, ${formatSignedPct(hot[0].relPct, 1)}) and ${zoneNameLower(hot[1])} (${hot[1].pct.toFixed(0)}%, ${formatSignedPct(hot[1].relPct, 1)}).`,
      };
    } else if (hot.length === 1) {
      strengthBullet = {
        kind: 'strength',
        label: 'Team Strength',
        text: `Clearest offensive edge is ${zoneNameLower(hot[0])} at ${hot[0].made}-${hot[0].attempts} (${hot[0].pct.toFixed(0)}% FG, ${formatSignedPct(hot[0].relPct, 1)} vs ${compName}).`,
      };
    } else {
      const bestMacro = [...qualifiedMacros].sort((a, b) => b.relPct - a.relPct)[0];
      strengthBullet = bestMacro
        ? {
            kind: bestMacro.relPct >= 0 ? 'strength' : 'note',
            label: bestMacro.relPct >= 0 ? 'Team Strength' : 'Steadiest Area',
            text: `Steadiest relative efficiency comes from ${bestMacro.label} (${bestMacro.pct.toFixed(1)}% FG, ${formatSignedPct(bestMacro.relPct, 1)} vs ${compName} on ${bestMacro.attempts} FGA).`,
          }
        : {
            kind: 'note',
            label: 'Balanced Profile',
            text: 'Not enough volume in any single zone to establish a clear edge yet.',
          };
    }

    if (cold.length >= 2) {
      weaknessBullet = {
        kind: 'weakness',
        label: 'Team Weakness',
        text: `Blue areas trail ${compName} in ${zoneNameLower(cold[0])} (${cold[0].pct.toFixed(0)}%, ${formatSignedPct(cold[0].relPct, 1)}) and ${zoneNameLower(cold[1])} (${cold[1].pct.toFixed(0)}%, ${formatSignedPct(cold[1].relPct, 1)}).`,
      };
    } else if (cold.length === 1) {
      weaknessBullet = {
        kind: 'weakness',
        label: 'Team Weakness',
        text: `Primary offensive drag is ${zoneNameLower(cold[0])} at ${cold[0].made}-${cold[0].attempts} (${cold[0].pct.toFixed(0)}% FG, ${formatSignedPct(cold[0].relPct, 1)} vs ${compName}).`,
      };
    } else {
      const worstMacro = [...qualifiedMacros].sort((a, b) => a.relPct - b.relPct)[0];
      if (worstMacro && worstMacro.relPct <= -2.5) {
        weaknessBullet = {
          kind: 'weakness',
          label: 'Team Weakness',
          text: `Trails ${compName} overall from ${worstMacro.label} (${worstMacro.pct.toFixed(1)}% FG, ${formatSignedPct(worstMacro.relPct, 1)} on ${worstMacro.attempts} FGA).`,
        };
      } else if (qualifiedZones.length === 0) {
        weaknessBullet = {
          kind: 'note',
          label: 'Spread Volume',
          text: 'Attempts are spread across zones — no single area has enough volume yet to isolate a cold pocket.',
        };
      } else {
        weaknessBullet = {
          kind: 'note',
          label: 'No Major Leaks',
          text: `Consistent across the floor — no high-volume zone dips meaningfully below ${compName}.`,
        };
      }
    }
  } else if (metric === 'pps') {
    const ppsDiff = summary.pps - baseline.overallPps;
    const rating =
      ppsDiff >= 0.06
        ? 'an elite'
        : ppsDiff >= 0.02
        ? 'an above-baseline'
        : ppsDiff <= -0.06
        ? 'a below-baseline'
        : ppsDiff <= -0.025
        ? 'a slightly below-baseline'
        : 'an on-par';

    const highCutoff = ppsCenter + 0.08;
    const lowCutoff = ppsCenter - 0.1;

    const best = [...qualifiedZones]
      .filter((z) => z.pps >= highCutoff)
      .sort(
        (a, b) =>
          (b.pps - ppsCenter) * Math.sqrt(b.attempts) -
          (a.pps - ppsCenter) * Math.sqrt(a.attempts)
      );
    const worst = [...qualifiedZones]
      .filter((z) => z.pps <= lowCutoff)
      .sort(
        (a, b) =>
          (a.pps - ppsCenter) * Math.sqrt(a.attempts) -
          (b.pps - ppsCenter) * Math.sqrt(b.attempts)
      );

    viewTitle = 'TEAM POINTS PER SHOT READ';
    colorKeyHint = formatModeColorHint(mode, metric, compName, baseline, true);
    headline = `${teamName} averages ${summary.pps.toFixed(2)} points per FGA — ${rating} return vs the ${baseline.overallPps.toFixed(2)} ${compName} (3PTs count 1.5×).`;

    if (best.length >= 2) {
      strengthBullet = {
        kind: 'strength',
        label: 'Best Return',
        text: `Highest scoring value comes from ${zoneNameLower(best[0])} (${best[0].pps.toFixed(2)} PPS on ${best[0].attempts} FGA) and ${zoneNameLower(best[1])} (${best[1].pps.toFixed(2)} PPS).`,
      };
    } else if (best.length === 1) {
      strengthBullet = {
        kind: 'strength',
        label: 'Best Return',
        text: `Most rewarding offense comes from ${zoneNameLower(best[0])} at ${best[0].pps.toFixed(2)} PPS (${best[0].made}-${best[0].attempts}, ${best[0].points} PTS).`,
      };
    } else {
      const topM = [...qualifiedMacros].sort((a, b) => b.pps - a.pps)[0];
      strengthBullet =
        topM && topM.points > 0
          ? {
              kind: topM.pps >= ppsCenter - 0.05 ? 'strength' : 'note',
              label: topM.pps >= ppsCenter - 0.05 ? 'Best Return' : 'Highest Return',
              text: `Best overall return comes from ${topM.label} at ${topM.pps.toFixed(2)} PPS across ${topM.attempts} FGA.`,
            }
          : {
              kind: 'note',
              label: 'Even Return',
              text:
                summary.points === 0
                  ? `No field-goal points recorded yet across ${summary.attempts} tracked attempts.`
                  : `Not enough volume in any single zone to separate top PPS spots yet.`,
            };
    }

    if (worst.length >= 2) {
      weaknessBullet = {
        kind: 'weakness',
        label: 'Low-Value Spots',
        text: `Blue pockets pull efficiency down: ${zoneNameLower(worst[0])} returns ${worst[0].pps.toFixed(2)} PPS (${worst[0].attempts} FGA) and ${zoneNameLower(worst[1])} returns ${worst[1].pps.toFixed(2)} PPS.`,
      };
    } else if (worst.length === 1) {
      weaknessBullet = {
        kind: 'weakness',
        label: 'Low-Value Spots',
        text: `Lowest-value area is ${zoneNameLower(worst[0])} at ${worst[0].pps.toFixed(2)} PPS (${worst[0].made}-${worst[0].attempts}).`,
      };
    } else {
      const worstM = [...qualifiedMacros].sort((a, b) => a.pps - b.pps)[0];
      if (worstM && worstM.pps <= ppsCenter - 0.08) {
        weaknessBullet = {
          kind: 'weakness',
          label: 'Low-Value Spots',
          text: `Lowest overall return comes from ${worstM.label} at ${worstM.pps.toFixed(2)} PPS across ${worstM.attempts} FGA.`,
        };
      } else if (qualifiedZones.length === 0) {
        weaknessBullet = {
          kind: 'note',
          label: 'Spread Volume',
          text: 'Attempts are spread across zones — no single spot has enough volume yet to separate low-return areas.',
        };
      } else {
        weaknessBullet = {
          kind: 'note',
          label: 'Strong Shot Value',
          text: `Avoids low-return spots — produces solid points per FGA across every active court zone.`,
        };
      }
    }
  } else {
    // Scoring volume mode
    const byPts = [...activeZones].sort(
      (a, b) => b.points - a.points || b.attempts - a.attempts
    );
    const t1 = byPts[0];
    const t2 = byPts[1];
    const totalPts = Math.max(1, summary.points);
    const share1 = t1 ? Math.round((t1.points / totalPts) * 100) : 0;
    const share2 = t2 ? Math.round((t2.points / totalPts) * 100) : 0;

    const drain = [...qualifiedZones]
      .filter((z) => z.pps <= ppsCenter - 0.2 && z.attempts >= minZoneAtt + 4)
      .sort((a, b) => b.attempts - a.attempts)[0];

    viewTitle = 'TEAM SCORING VOLUME READ';
    colorKeyHint = formatModeColorHint(mode, metric, compName, baseline, true);
    headline =
      summary.points === 0
        ? `${teamName} has 0 FG points on 0-${summary.attempts} shooting in this tracked sample.`
        : `${teamName} has scored ${summary.points.toLocaleString()} FG points (${summary.made}-${summary.attempts}), with ${share1 + share2}% coming from its top two court zones.`;

    strengthBullet =
      summary.points === 0
        ? {
            kind: 'note',
            label: 'Scoring',
            text: `No field-goal points recorded yet across ${summary.attempts} tracked attempts.`,
          }
        : {
            kind: 'strength',
            label: 'Go-To Scoring',
            text:
              t1 && t2 && t2.points > 0
                ? `Main scoring hub is ${zoneNameLower(t1)} (${t1.points} PTS · ${share1}% of FG scoring), backed by ${zoneNameLower(t2)} (${t2.points} PTS · ${share2}%).`
                : `Lead scoring area is ${t1 ? zoneNameLower(t1) : 'the paint'} (${t1?.points ?? 0} PTS).`,
          };

    if (drain) {
      weaknessBullet = {
        kind: 'weakness',
        label: 'Low-Return Volume',
        text: `Logs ${drain.attempts} attempts in ${zoneNameLower(drain)} for just ${drain.points} PTS (${drain.made}-${drain.attempts}, ${drain.pct.toFixed(0)}%).`,
      };
    } else {
      const quiet = [macros.paint, macros.mid, macros.three].sort(
        (a, b) => a.points - b.points
      )[0];
      weaknessBullet = {
        kind: 'note',
        label: 'Underused Area',
        text: `Gets minimal scoring from ${quiet.label} — just ${quiet.points} PTS (${Math.round(quiet.sharePct)}% of team attempts).`,
      };
    }
  }

  const bullets: ShotInsightBullet[] = [
    { kind: 'tendency', label: 'Tendency', text: tendencyText },
    strengthBullet,
    weaknessBullet,
  ];
  if (rotationBullet) bullets.push(rotationBullet);
  if (defenseBullet) bullets.push(defenseBullet);

  return {
    viewTitle,
    colorKeyHint,
    archetype: archetype.badge,
    headline,
    bullets,
  };
}

/**
 * Generates a compact, single-line scouting takeaway for each player card inside TeamScoutingView,
 * synchronized to the active metric view (vs Avg, PPS, Scoring, or Dots).
 */
export function generateCompactPlayerNote(params: {
  zoneStats: ZoneStats[];
  summary: ShotEfficiencySummary;
  baseline: LeagueBaseline;
  metric: ShotMetric;
  mode: 'dots' | 'zones' | 'hex' | 'heat';
  leagueLabel?: string;
}): { archetype: string; text: string } {
  const { zoneStats, summary, baseline, metric, mode, leagueLabel } = params;
  const archetype = classifyArchetype(summary, baseline).badge;
  const compName = formatBaselineShortName(baseline, leagueLabel);
  const ppsCenter = getPpsColorCenter(baseline);

  if (summary.attempts < 8) {
    return {
      archetype: 'Low Vol',
      text: `${summary.made}-${summary.attempts} FG (${summary.pps.toFixed(2)} PPS) — small tracked sample.`,
    };
  }

  const minAtt = Math.max(3, Math.min(6, Math.round(summary.attempts * 0.08)));
  const qual = zoneStats.filter((z) => z.attempts >= minAtt);

  if (mode === 'dots' || metric === 'volume') {
    const byPts = [...zoneStats]
      .filter((z) => z.points > 0)
      .sort((a, b) => b.points - a.points || b.attempts - a.attempts);
    const p1 = byPts[0];
    const p2 = byPts[1];
    const pct1 = p1 ? Math.round((p1.points / Math.max(1, summary.points)) * 100) : 0;
    if (p1 && p2) {
      return {
        archetype,
        text: `${summary.points} FG PTS — led by ${p1.zone.shortLabel} (${p1.points}p, ${pct1}%) & ${p2.zone.shortLabel} (${p2.points}p).`,
      };
    }
    return {
      archetype,
      text: `${summary.points} FG PTS on ${summary.made}-${summary.attempts} (${summary.fgPct.toFixed(0)}% FG).`,
    };
  }

  if (metric === 'pps') {
    const best = [...qual]
      .filter((z) => z.pps >= ppsCenter + 0.1)
      .sort(
        (a, b) =>
          (b.pps - ppsCenter) * Math.sqrt(b.attempts) -
          (a.pps - ppsCenter) * Math.sqrt(a.attempts)
      )[0];
    const worst = [...qual]
      .filter((z) => z.pps <= ppsCenter - 0.15)
      .sort(
        (a, b) =>
          (a.pps - ppsCenter) * Math.sqrt(a.attempts) -
          (b.pps - ppsCenter) * Math.sqrt(b.attempts)
      )[0];

    if (best && worst) {
      return {
        archetype,
        text: `Best return: ${best.zone.shortLabel} (${best.pps.toFixed(2)} PPS); dips in ${worst.zone.shortLabel} (${worst.pps.toFixed(2)} PPS).`,
      };
    }
    if (best) {
      return {
        archetype,
        text: `High-value scorer led by ${best.zone.shortLabel} (${best.pps.toFixed(2)} PPS on ${best.attempts} FGA).`,
      };
    }
    if (worst) {
      return {
        archetype,
        text: `Low return in ${worst.zone.shortLabel} (${worst.pps.toFixed(2)} PPS on ${worst.made}-${worst.attempts}).`,
      };
    }
    return {
      archetype,
      text: `Steady ${summary.pps.toFixed(2)} PPS across active floor zones.`,
    };
  }

  // vsAvg
  const hot = [...qual]
    .filter((z) => z.relPct >= 3.5)
    .sort((a, b) => b.relPct * Math.sqrt(b.attempts) - a.relPct * Math.sqrt(a.attempts))[0];
  const cold = [...qual]
    .filter((z) => z.relPct <= -3.5)
    .sort((a, b) => a.relPct * Math.sqrt(a.attempts) - b.relPct * Math.sqrt(b.attempts))[0];

  if (hot && cold) {
    return {
      archetype,
      text: `Hot in ${hot.zone.shortLabel} (${formatSignedPct(hot.relPct, 1)}), cold in ${cold.zone.shortLabel} (${formatSignedPct(cold.relPct, 1)}).`,
    };
  }
  if (hot) {
    return {
      archetype,
      text: `Beats ${compName} in ${hot.zone.shortLabel} (${hot.pct.toFixed(0)}%, ${formatSignedPct(hot.relPct, 1)}) with no major cold spots.`,
    };
  }
  if (cold) {
    return {
      archetype,
      text: `Trails ${compName} in ${cold.zone.shortLabel} (${cold.pct.toFixed(0)}%, ${formatSignedPct(cold.relPct, 1)} on ${cold.attempts} FGA).`,
    };
  }
  return {
    archetype,
    text: `Shoots close to ${compName} across active zones (${formatSignedNumber(summary.pointsOverExpected, 1)} vs exp).`,
  };
}
