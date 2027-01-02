import { aggregateHexbins, type HexBin } from './shotZones';
import { hasMatchupEvidence, type MatchupTeam } from './matchupScouting';

export const MATCHUP_HEX_RADIUS = 9;
export const MIN_CELL_ATTEMPTS = 10;
export const PLAYER_HEX_RADIUS = 7.2;
export const MIN_PLAYER_CELL_ATTEMPTS = 6;
export type CellMetric = 'frequency' | 'efficiency';
export interface CourtCell {
  id: string;
  cx: number;
  cy: number;
  zoneLabel: string;
  taken: HexBin | null;
  allowed: HexBin | null;
}
export interface CourtComparison {
  cells: CourtCell[];
  totals: [number, number];
  coverage: [boolean, boolean];
  maxShare: number;
}
export type CellSide = 0 | 1;
export const binFor = (cell: CourtCell, side: CellSide) => side === 0 ? cell.taken : cell.allowed;
export function cellShare(cell: CourtCell, side: CellSide, comparison: CourtComparison): number | null {
  const total = comparison.totals[side];
  return total ? (binFor(cell, side)?.attempts || 0) / total : null;
}
export function canCompareCellEfficiency(cell: CourtCell, comparison: CourtComparison): boolean {
  return comparison.coverage.every(Boolean) &&
    (cell.taken?.attempts || 0) >= MIN_CELL_ATTEMPTS && (cell.allowed?.attempts || 0) >= MIN_CELL_ATTEMPTS;
}

/** Shared absolute PPS color ramp (0.70 blue -> 1.05 amber -> 1.40 red). */
export function ppsColor(pps: number): string {
  const norm = Math.max(0, Math.min(1, (pps - 0.7) / 0.7));
  const low = [59, 130, 246], center = [234, 179, 8], high = [239, 68, 68];
  const rgb = norm <= 0.5
    ? low.map((x, i) => Math.round(x + (center[i] - x) * norm * 2))
    : center.map((x, i) => Math.round(x + (high[i] - x) * (norm - 0.5) * 2));
  return 'rgb(' + rgb.join(',') + ')';
}

/** Same verified half-court coordinates, bin radius and share denominator definition.
 * These are distinct prior-game samples, not projections of the upcoming head-to-head. */
export function buildCourtComparison(attacking: MatchupTeam, defending: MatchupTeam): CourtComparison {
  const taken = aggregateHexbins(attacking.offenseShots, MATCHUP_HEX_RADIUS);
  const allowed = aggregateHexbins(defending.allowedShots, MATCHUP_HEX_RADIUS);
  const union = new Map<string, CourtCell>();
  for (const [bins, key] of [[taken, 'taken'], [allowed, 'allowed']] as const) {
    for (const bin of bins) {
      let cell = union.get(bin.id);
      if (!cell) {
        cell = { id: bin.id, cx: bin.cx, cy: bin.cy, zoneLabel: bin.dominantZoneLabel, taken: null, allowed: null };
        union.set(bin.id, cell);
      }
      cell[key] = bin;
      // Prefer the higher-volume side's dominant zone label for consistent naming.
      if (cell.taken && cell.allowed) {
        cell.zoneLabel = cell.taken.attempts >= cell.allowed.attempts ? cell.taken.dominantZoneLabel : cell.allowed.dominantZoneLabel;
      } else {
        cell.zoneLabel = bin.dominantZoneLabel;
      }
    }
  }
  const comparison: CourtComparison = {
    cells: [...union.values()].sort((a, b) => a.cy - b.cy || a.cx - b.cx || a.id.localeCompare(b.id)),
    totals: [attacking.offenseShots.length, defending.allowedShots.length],
    coverage: [hasMatchupEvidence(attacking), hasMatchupEvidence(defending)],
    maxShare: 0,
  };
  comparison.maxShare = Math.max(0, ...comparison.cells.flatMap(cell => [cellShare(cell, 0, comparison) || 0, cellShare(cell, 1, comparison) || 0]));
  return comparison;
}

/** All panels and cells use exactly the same scale; one made shot cannot imply high efficiency. */
export function cellAppearance(cell: CourtCell, side: CellSide, metric: CellMetric, comparison: CourtComparison) {
  const share = cellShare(cell, side, comparison), bin = binFor(cell, side);
  if (share === null) return { state: 'missing', radius: 5.5, fill: 'none', opacity: 0.45 } as const;
  if (!bin) return { state: 'zero', radius: 4, fill: 'none', opacity: 0.65 } as const;
  if (metric === 'frequency') {
    const proportion = Math.max(0, Math.min(1, share / Math.max(1e-8, comparison.maxShare)));
    const fill = side === 0 ? '#fb923c' : '#60a5fa';
    return { state: 'observed', radius: 2.4 + 5.6 * Math.sqrt(proportion), fill, opacity: 0.25 + 0.75 * proportion } as const;
  }
  if (!canCompareCellEfficiency(cell, comparison)) return { state: 'low', radius: 7.5, fill: '#737b88', opacity: 0.48 } as const;
  // Shared absolute PPS endpoints match the readable court color range.
  // Values beyond the endpoints are clipped visually, never numerically.
  return { state: 'observed', radius: 7.5, fill: ppsColor(bin.pps), opacity: 1 } as const;
}

/** Top court cells where both offense frequency and opponent allowed frequency converge. */
export function topOverlapCells(comparison: CourtComparison, limit = 3): CourtCell[] {
  if (!comparison.totals[0] || !comparison.totals[1]) return [];
  const scored = comparison.cells
    .filter((c) => (c.taken?.attempts || 0) >= 3 && (c.allowed?.attempts || 0) >= 3)
    .map((cell) => {
      const s0 = cellShare(cell, 0, comparison) || 0;
      const s1 = cellShare(cell, 1, comparison) || 0;
      return { cell, overlap: Math.sqrt(s0 * s1) };
    })
    .filter((item) => item.overlap >= 0.02)
    .sort((a, b) => b.overlap - a.overlap || a.cell.id.localeCompare(b.cell.id));
  return scored.slice(0, limit).map((item) => item.cell);
}
