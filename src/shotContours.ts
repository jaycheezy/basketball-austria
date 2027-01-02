import {
  classifyShotZone,
  DEFAULT_LEAGUE_BASELINE,
  formatSignedPct,
  getPpsColorCenter,
  PPS_COLOR_HALF_SPAN,
  VS_AVG_COLOR_HALF_SPAN,
  type HexBin,
  type LeagueBaseline,
  type NormalizedShot,
  type ShotMetric,
} from './shotZones';

export type ContourTone = 'hot' | 'warm' | 'cool' | 'cold';

export interface ContourBand {
  levelIndex: number;
  tone: ContourTone;
  path: string;
  stroke: string;
  opacity: number;
  strokeWidth: number;
}

export interface ContourBlobGlow {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  color: string;
  opacity: number;
}

export interface ShotContourLayer {
  bands: ContourBand[];
  glows: ContourBlobGlow[];
}

export interface SpatialCallout {
  id: string;
  kind: 'hot' | 'cold';
  anchorX: number;
  anchorY: number;
  pillX: number;
  pillY: number;
  dotColor: string;
  text: string;
  subText?: string;
}

const TONE_STROKE: Record<ContourTone, string> = {
  hot: '#ef4444',
  warm: '#f59e0b',
  cool: '#38bdf8',
  cold: '#3b82f6',
};

function classifyTone(normEff: number): ContourTone {
  if (normEff >= 0.34) return 'hot';
  if (normEff >= -0.08) return 'warm';
  if (normEff >= -0.45) return 'cool';
  return 'cold';
}

function interpEdge(
  x1: number,
  y1: number,
  v1: number,
  x2: number,
  y2: number,
  v2: number,
  level: number
): [number, number] {
  const denom = v2 - v1;
  const t = Math.abs(denom) < 1e-6 ? 0.5 : Math.max(0, Math.min(1, (level - v1) / denom));
  return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
}

// Standard 16-case marching squares edge table (edges: 0=top, 1=right, 2=bottom, 3=left)
const MS_TABLE: Array<Array<[number, number]>> = [
  [],
  [[3, 2]],
  [[2, 1]],
  [[3, 1]],
  [[0, 1]],
  [[3, 0], [2, 1]],
  [[0, 2]],
  [[3, 0]],
  [[3, 0]],
  [[0, 2]],
  [[0, 1], [3, 2]],
  [[0, 1]],
  [[3, 1]],
  [[2, 1]],
  [[3, 2]],
  [],
];

/**
 * Generates smooth Gaussian-KDE topographic iso-contour bands colored by local
 * shooting efficiency (relative FG%, PPS, or scoring volume) using marching squares.
 */
export function generateEfficiencyContours(
  shots: NormalizedShot[],
  metric: ShotMetric,
  baseline: LeagueBaseline = DEFAULT_LEAGUE_BASELINE
): ShotContourLayer {
  if (shots.length < 4) {
    return { bands: [], glows: [] };
  }
  if (metric === 'volume' && !shots.some((s) => s.made)) {
    return { bands: [], glows: [] };
  }

  const STEP = 2.5; // SVG units per grid cell -> 61 x 57 grid (fast & crisp)
  const NX = Math.floor(150 / STEP) + 1;
  const NY = Math.floor(140 / STEP) + 1;
  const totalCells = NX * NY;

  const density = new Float32Array(totalCells);
  const effNum = new Float32Array(totalCells);
  const effDen = new Float32Array(totalCells);

  const sigmaDens = 8.4;
  const twoSigDensSq = 2 * sigmaDens * sigmaDens;
  const sigmaEff = 11.2;
  const twoSigEffSq = 2 * sigmaEff * sigmaEff;
  const radCells = Math.ceil((sigmaEff * 2.5) / STEP);
  const ppsCenter = getPpsColorCenter(baseline);

  for (const s of shots) {
    const zid = classifyShotZone(s);
    const zb = baseline.zones[zid];
    const shotPts = s.made ? (s.isThree ? 3 : 2) : 0;
    const shotPct = s.made ? 100 : 0;

    // In volume mode, only score-bearing makes drive scoring contours (0-pt misses never create red rings)
    if (metric === 'volume' && !s.made) continue;

    let normEff: number;
    if (metric === 'volume') {
      normEff = s.isThree ? 0.85 : 0.55;
    } else if (metric === 'pps') {
      normEff = (shotPts - ppsCenter) / PPS_COLOR_HALF_SPAN;
    } else {
      normEff = (shotPct - zb.fgPct) / VS_AVG_COLOR_HALF_SPAN;
    }

    const cxIdx = Math.round(s.svgX / STEP);
    const cyIdx = Math.round(s.svgY / STEP);
    const minX = Math.max(0, cxIdx - radCells);
    const maxX = Math.min(NX - 1, cxIdx + radCells);
    const minY = Math.max(0, cyIdx - radCells);
    const maxY = Math.min(NY - 1, cyIdx + radCells);

    const densWeight = metric === 'volume' ? (s.isThree ? 1.5 : 1.0) : 1;

    for (let gy = minY; gy <= maxY; gy++) {
      const dy = gy * STEP - s.svgY;
      const dy2 = dy * dy;
      const rowOffset = gy * NX;
      for (let gx = minX; gx <= maxX; gx++) {
        const dx = gx * STEP - s.svgX;
        const d2 = dx * dx + dy2;
        const idx = rowOffset + gx;
        density[idx] += densWeight * Math.exp(-d2 / twoSigDensSq);
        const ke = Math.exp(-d2 / twoSigEffSq);
        effNum[idx] += normEff * ke;
        effDen[idx] += ke;
      }
    }
  }

  let maxDens = 0;
  for (let i = 0; i < totalCells; i++) {
    if (density[i] > maxDens) maxDens = density[i];
  }
  if (maxDens < 1.15) {
    return { bands: [], glows: [] };
  }

  // Normalize density to 0..1 with gentle square-root lift so secondary clusters get rings too
  const normDens = new Float32Array(totalCells);
  for (let i = 0; i < totalCells; i++) {
    normDens[i] = Math.pow(density[i] / maxDens, 0.72);
  }

  const levels = [
    { threshold: 0.28, opacity: 0.34, strokeWidth: 0.52 },
    { threshold: 0.48, opacity: 0.52, strokeWidth: 0.62 },
    { threshold: 0.68, opacity: 0.7, strokeWidth: 0.72 },
  ];

  const bands: ContourBand[] = [];

  for (let lIdx = 0; lIdx < levels.length; lIdx++) {
    const { threshold, opacity, strokeWidth } = levels[lIdx];
    const buckets: Record<ContourTone, string[]> = {
      hot: [],
      warm: [],
      cool: [],
      cold: [],
    };

    for (let gy = 0; gy < NY - 1; gy++) {
      const y0 = gy * STEP;
      const y1 = y0 + STEP;
      const row0 = gy * NX;
      const row1 = (gy + 1) * NX;

      for (let gx = 0; gx < NX - 1; gx++) {
        const i00 = row0 + gx;
        const i10 = i00 + 1;
        const i11 = row1 + gx + 1;
        const i01 = row1 + gx;

        const v00 = normDens[i00];
        const v10 = normDens[i10];
        const v11 = normDens[i11];
        const v01 = normDens[i01];

        const code =
          (v00 >= threshold ? 8 : 0) |
          (v10 >= threshold ? 4 : 0) |
          (v11 >= threshold ? 2 : 0) |
          (v01 >= threshold ? 1 : 0);

        if (code === 0 || code === 15) continue;

        // Require at least modest absolute shot presence so isolated 1-shot noise stays clean
        const avgRaw = (density[i00] + density[i10] + density[i11] + density[i01]) * 0.25;
        if (avgRaw < 0.72) continue;

        const x0 = gx * STEP;
        const x1 = x0 + STEP;

        const edgePoint = (edge: number): [number, number] => {
          switch (edge) {
            case 0:
              return interpEdge(x0, y0, v00, x1, y0, v10, threshold);
            case 1:
              return interpEdge(x1, y0, v10, x1, y1, v11, threshold);
            case 2:
              return interpEdge(x0, y1, v01, x1, y1, v11, threshold);
            default:
              return interpEdge(x0, y0, v00, x0, y1, v01, threshold);
          }
        };

        // Determine local efficiency tone at this cell center (empirical Bayes shrunk on cell average)
        const avgDen = (effDen[i00] + effDen[i10] + effDen[i11] + effDen[i01]) * 0.25;
        const avgNum = (effNum[i00] + effNum[i10] + effNum[i11] + effNum[i01]) * 0.25;
        const shrunkEff = avgNum / (avgDen + 2.2);
        const tone = metric === 'volume'
          ? lIdx >= 1
            ? 'hot'
            : 'warm'
          : classifyTone(shrunkEff);

        const segs = MS_TABLE[code];
        for (const [eA, eB] of segs) {
          const [ax, ay] = edgePoint(eA);
          const [bx, by] = edgePoint(eB);
          // Clip cleanly inside court perimeter
          if (ax < 1.5 || ax > 148.5 || bx < 1.5 || bx > 148.5) continue;
          if (ay < 1.5 || ay > 138.5 || by < 1.5 || by > 138.5) continue;
          buckets[tone].push(
            `M${ax.toFixed(1)} ${ay.toFixed(1)}L${bx.toFixed(1)} ${by.toFixed(1)}`
          );
        }
      }
    }

    for (const tone of ['cold', 'cool', 'warm', 'hot'] as ContourTone[]) {
      if (buckets[tone].length > 0) {
        bands.push({
          levelIndex: lIdx,
          tone,
          path: buckets[tone].join(''),
          stroke: TONE_STROKE[tone],
          opacity,
          strokeWidth,
        });
      }
    }
  }

  // Extract up to 4 soft local-peak backdrop glows to give depth behind contours & hexes
  const glows: ContourBlobGlow[] = [];
  const candidates: Array<{ x: number; y: number; d: number; tone: ContourTone }> = [];

  for (let gy = 2; gy < NY - 2; gy++) {
    for (let gx = 2; gx < NX - 2; gx++) {
      const idx = gy * NX + gx;
      const v = density[idx];
      if (v < Math.max(1.3, maxDens * 0.28)) continue;
      if (
        v >= density[idx - 1] &&
        v >= density[idx + 1] &&
        v >= density[idx - NX] &&
        v >= density[idx + NX]
      ) {
        const shrunkEff = effNum[idx] / (effDen[idx] + 2.0);
        const tone = metric === 'volume' ? 'hot' : classifyTone(shrunkEff);
        candidates.push({ x: gx * STEP, y: gy * STEP, d: v, tone });
      }
    }
  }

  candidates.sort((a, b) => b.d - a.d);
  for (const c of candidates) {
    if (glows.length >= 4) break;
    const tooClose = glows.some((g) => Math.hypot(g.cx - c.x, g.cy - c.y) < 26);
    if (tooClose) continue;
    const ratio = Math.min(1, c.d / maxDens);
    glows.push({
      cx: c.x,
      cy: c.y,
      rx: 13 + ratio * 11,
      ry: 13 + ratio * 11,
      color: TONE_STROKE[c.tone],
      opacity: 0.14 + ratio * 0.14,
    });
  }

  return { bands, glows };
}

/**
 * Picks up to 2 crisp, non-overlapping spatial callout badges (strongest hot cluster +
 * clearest cold contrast cluster) when a player has enough season volume.
 */
export function pickSpatialCallouts(
  hexbins: HexBin[],
  metric: ShotMetric,
  baseline: LeagueBaseline = DEFAULT_LEAGUE_BASELINE
): SpatialCallout[] {
  if (metric === 'volume' || hexbins.length < 4) return [];

  const totalAtt = hexbins.reduce((sum, h) => sum + h.attempts, 0);
  if (totalAtt < 15) return [];

  const minClusterAtt = totalAtt >= 80 ? 6 : totalAtt >= 35 ? 4 : 3;
  const ppsCenter = getPpsColorCenter(baseline);

  // Group immediate neighboring hexes (within 11.5 SVG units) to get stable cluster stats
  const clusters = hexbins
    .filter((h) => h.attempts >= 2)
    .map((center) => {
      let att = 0;
      let made = 0;
      let pts = 0;
      let basePctSum = 0;
      let basePpsSum = 0;
      let wx = 0;
      let wy = 0;
      for (const other of hexbins) {
        if (Math.hypot(other.cx - center.cx, other.cy - center.cy) <= 11.5) {
          att += other.attempts;
          made += other.made;
          pts += other.points;
          basePctSum += other.baselinePct * other.attempts;
          basePpsSum += other.baselinePps * other.attempts;
          wx += other.cx * other.attempts;
          wy += other.cy * other.attempts;
        }
      }
      const pct = att > 0 ? (made / att) * 100 : 0;
      const pps = att > 0 ? pts / att : 0;
      const basePct = att > 0 ? basePctSum / att : 45;
      const basePps = att > 0 ? basePpsSum / att : ppsCenter;
      const relPct = pct - basePct;
      const relPps = pps - basePps;
      const shrink = att / (att + 4.5);
      const volWeight = Math.pow(att, 0.72);
      return {
        cx: wx / Math.max(1, att),
        cy: wy / Math.max(1, att),
        att,
        made,
        pps,
        relPct,
        relPps,
        hotScore: (metric === 'pps' ? (pps - ppsCenter) * 28 : relPct) * volWeight * shrink,
        coldScore: (metric === 'pps' ? (ppsCenter - pps) * 28 : -relPct) * volWeight * shrink,
      };
    })
    .filter((c) => c.att >= minClusterAtt);

  if (!clusters.length) return [];

  const result: SpatialCallout[] = [];

  // 1) Best hot spot
  const bestHot = [...clusters]
    .filter((c) => (metric === 'pps' ? c.pps >= ppsCenter + 0.12 : c.relPct >= 3.0))
    .sort((a, b) => b.hotScore - a.hotScore)[0];

  const placePill = (
    ax: number,
    ay: number,
    existing?: SpatialCallout
  ): [number, number] => {
    // Push pill away from the dense rim/paint center (75, 28) into open court space
    const dx = ax - 75;
    let px: number;
    let py: number;

    if (Math.abs(dx) < 18 && ay < 42) {
      // Near the rim -> place pill cleanly to the right of the paint
      px = Math.min(115, ax + 34);
      py = Math.max(18, ay + 6);
    } else if (dx <= 0) {
      // Left half -> prefer offsetting away from center or lower open floor
      px = ax > 42 ? Math.max(35, ax - 14) : Math.min(72, ax + 24);
      py = ay < 58 ? ay + 18 : Math.min(124, ay + 16);
    } else {
      // Right half -> prefer offsetting cleanly inward or below into open floor
      px = ax < 108 ? Math.min(115, ax + 14) : Math.max(78, ax - 26);
      py = ay < 58 ? ay + 18 : Math.min(124, ay + 16);
    }

    if (existing && Math.abs(py - existing.pillY) < 17 && Math.abs(px - existing.pillX) < 54) {
      py = py >= existing.pillY ? Math.min(126, existing.pillY + 19) : Math.max(14, existing.pillY - 19);
    }
    px = Math.max(34, Math.min(116, px));
    py = Math.max(13, Math.min(126, py));
    return [px, py];
  };

  if (bestHot) {
    const [pillX, pillY] = placePill(bestHot.cx, bestHot.cy);
    const label =
      metric === 'pps'
        ? `${bestHot.pps.toFixed(2)} PPS · ${bestHot.made}-${bestHot.att}`
        : `${formatSignedPct(bestHot.relPct, 1)} · ${bestHot.made}-${bestHot.att}`;
    result.push({
      id: 'callout-hot',
      kind: 'hot',
      anchorX: bestHot.cx,
      anchorY: bestHot.cy,
      pillX,
      pillY,
      dotColor: '#ef4444',
      text: label,
    });
  }

  // 2) Coldest contrast spot (well separated from hot spot)
  const bestCold = [...clusters]
    .filter((c) => {
      const isCold = metric === 'pps' ? c.pps <= ppsCenter - 0.12 : c.relPct <= -3.5;
      if (!isCold) return false;
      if (bestHot && Math.hypot(c.cx - bestHot.cx, c.cy - bestHot.cy) < 30) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.coldScore - a.coldScore)[0];

  if (bestCold) {
    const [pillX, pillY] = placePill(bestCold.cx, bestCold.cy, result[0]);
    const label =
      metric === 'pps'
        ? `${bestCold.pps.toFixed(2)} PPS · ${bestCold.made}-${bestCold.att}`
        : `${formatSignedPct(bestCold.relPct, 1)} · ${bestCold.made}-${bestCold.att}`;
    result.push({
      id: 'callout-cold',
      kind: 'cold',
      anchorX: bestCold.cx,
      anchorY: bestCold.cy,
      pillX,
      pillY,
      dotColor: '#38bdf8',
      text: label,
    });
  }

  return result;
}
