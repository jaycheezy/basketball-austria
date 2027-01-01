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

export interface ZoneDef {
  id: ZoneId;
  label: string;
  isThree: boolean;
  baselinePct: number;
  path: string;
  labelX: number;
  labelY: number;
}

export interface ZoneStats {
  zone: ZoneDef;
  attempts: number;
  made: number;
  points: number;
  pct: number;
}

// Note: 'paint' is ordered before 'rim' so SVG renders 'rim' cleanly on top.
export const FIBA_ZONES: ZoneDef[] = [
  {
    id: 'paint',
    label: 'Paint (Non-RA)',
    isThree: false,
    baselinePct: 43,
    path: 'M 50.5 1 L 99.5 1 L 99.5 58 L 50.5 58 Z',
    labelX: 75,
    labelY: 45,
  },
  {
    id: 'rim',
    label: 'Restricted Area',
    isThree: false,
    baselinePct: 60,
    path: 'M 59 1 L 91 1 A 16 16 0 1 1 59 1 Z',
    labelX: 75,
    labelY: 24,
  },
  {
    id: 'mid_left',
    label: 'Left Mid-Range',
    isThree: false,
    baselinePct: 40,
    path: 'M 9 1 L 50.5 1 L 50.5 58 L 52.54 58 L 43.31 75.35 A 67.5 67.5 0 0 1 9 29.9 Z',
    labelX: 29,
    labelY: 43,
  },
  {
    id: 'mid_center',
    label: 'Center Mid-Range',
    isThree: false,
    baselinePct: 41,
    path: 'M 52.54 58 L 97.46 58 L 106.69 75.35 A 67.5 67.5 0 0 1 43.31 75.35 Z',
    labelX: 75,
    labelY: 69.5,
  },
  {
    id: 'mid_right',
    label: 'Right Mid-Range',
    isThree: false,
    baselinePct: 40,
    path: 'M 99.5 1 L 141 1 L 141 29.9 A 67.5 67.5 0 0 1 106.69 75.35 L 97.46 58 L 99.5 58 Z',
    labelX: 121,
    labelY: 43,
  },
  {
    id: 'three_corner_l',
    label: 'Left Corner 3',
    isThree: true,
    baselinePct: 36,
    path: 'M 1 1 L 9 1 L 9 29.9 L 1 29.9 Z',
    labelX: 5,
    labelY: 15.5,
  },
  {
    id: 'three_corner_r',
    label: 'Right Corner 3',
    isThree: true,
    baselinePct: 36,
    path: 'M 141 1 L 149 1 L 149 29.9 L 141 29.9 Z',
    labelX: 145,
    labelY: 15.5,
  },
  {
    id: 'three_wing_l',
    label: 'Left Wing 3',
    isThree: true,
    baselinePct: 34,
    path: 'M 1 29.9 L 9 29.9 A 67.5 67.5 0 0 0 47.55 77.41 L 20.13 139 L 1 139 Z',
    labelX: 23,
    labelY: 96,
  },
  {
    id: 'three_top',
    label: 'Top of Key 3',
    isThree: true,
    baselinePct: 34,
    path: 'M 47.55 77.41 A 67.5 67.5 0 0 0 102.45 77.41 L 129.87 139 L 20.13 139 Z',
    labelX: 75,
    labelY: 108.5,
  },
  {
    id: 'three_wing_r',
    label: 'Right Wing 3',
    isThree: true,
    baselinePct: 34,
    path: 'M 102.45 77.41 A 67.5 67.5 0 0 0 141 29.9 L 149 29.9 L 149 139 L 129.87 139 Z',
    labelX: 127,
    labelY: 96,
  },
];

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

  if (shot.svgY <= 29.9) {
    return shot.svgX < 75 ? 'three_corner_l' : 'three_corner_r';
  }
  if (angle < -24) return 'three_wing_l';
  if (angle > 24) return 'three_wing_r';
  return 'three_top';
}

export function aggregateZones(shots: NormalizedShot[]): ZoneStats[] {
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
    return {
      zone,
      attempts: b.attempts,
      made: b.made,
      points: b.points,
      pct: b.attempts > 0 ? (b.made / b.attempts) * 100 : 0,
    };
  });
}

export function getZoneFillColor(
  stat: ZoneStats,
  metric: 'volume' | 'efficiency',
  maxPoints: number,
  maxAttempts = 1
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

  // Efficiency (FG%) hue with opacity scaled by relative shot volume
  const volRatio = Math.min(1, stat.attempts / Math.max(1, maxAttempts));
  const alpha = 0.2 + Math.pow(volRatio, 0.55) * 0.48;
  const diff = stat.pct - stat.zone.baselinePct;
  if (diff >= 10) return `rgba(239, 68, 68, ${alpha.toFixed(2)})`;
  if (diff >= 3) return `rgba(249, 115, 22, ${alpha.toFixed(2)})`;
  if (diff >= -5) return `rgba(245, 158, 11, ${alpha.toFixed(2)})`;
  if (diff >= -12) return `rgba(56, 189, 248, ${alpha.toFixed(2)})`;
  return `rgba(59, 130, 246, ${alpha.toFixed(2)})`;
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
  baselinePct: number;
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

export function aggregateHexbins(
  shots: NormalizedShot[],
  hexRadius = 5.4
): HexBin[] {
  const sqrt3 = Math.sqrt(3);
  const map = new Map<
    string,
    {
      cx: number;
      cy: number;
      attempts: number;
      made: number;
      points: number;
      threeCount: number;
    }
  >();

  for (const s of shots) {
    const qf = ((sqrt3 / 3) * s.svgX - (1 / 3) * s.svgY) / hexRadius;
    const rf = ((2 / 3) * s.svgY) / hexRadius;
    const [q, r] = axialRound(qf, rf);
    const key = `${q},${r}`;
    let bin = map.get(key);
    if (!bin) {
      const cx = hexRadius * sqrt3 * (q + r / 2);
      const cy = hexRadius * 1.5 * r;
      bin = {
        cx: Math.max(4, Math.min(146, cx)),
        cy: Math.max(4, Math.min(136, cy)),
        attempts: 0,
        made: 0,
        points: 0,
        threeCount: 0,
      };
      map.set(key, bin);
    }
    bin.attempts += 1;
    if (s.isThree) bin.threeCount += 1;
    if (s.made) {
      bin.made += 1;
      bin.points += s.isThree ? 3 : 2;
    }
  }

  return Array.from(map.entries()).map(([id, b]) => ({
    id,
    cx: b.cx,
    cy: b.cy,
    attempts: b.attempts,
    made: b.made,
    points: b.points,
    threeCount: b.threeCount,
    pct: b.attempts > 0 ? (b.made / b.attempts) * 100 : 0,
    baselinePct: b.threeCount > b.attempts / 2 ? 35 : 50,
  }));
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
  metric: 'volume' | 'efficiency',
  maxPoints: number
): string {
  if (metric === 'volume') {
    if (bin.points === 0) return 'rgba(100, 116, 139, 0.35)';
    const ratio = Math.min(1, bin.points / Math.max(1, maxPoints));
    const r = Math.round(234 + ratio * 12);
    const g = Math.round(165 - ratio * 97);
    const b = Math.round(32 + ratio * 36);
    return `rgba(${r}, ${g}, ${b}, 0.88)`;
  }

  const diff = bin.pct - bin.baselinePct;
  if (diff >= 10) return 'rgba(239, 68, 68, 0.90)';
  if (diff >= 3) return 'rgba(249, 115, 22, 0.86)';
  if (diff >= -5) return 'rgba(245, 158, 11, 0.82)';
  if (diff >= -12) return 'rgba(56, 189, 248, 0.82)';
  return 'rgba(59, 130, 246, 0.86)';
}
