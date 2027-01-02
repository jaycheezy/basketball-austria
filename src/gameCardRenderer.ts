import {
  selectShotCastArcShots,
  type PlayerGameCardData,
} from './gameCardMetrics';
import { formatSignedNumber, type NormalizedShot } from './shotZones';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

export type GameCardVariant = 'takeover' | 'arcs' | 'floorGeneral' | 'paintGlass';

export interface RenderGameCardOptions {
  variant?: GameCardVariant;
  portraitImage?: HTMLImageElement | null;
  homeLogoImage?: HTMLImageElement | null;
  awayLogoImage?: HTMLImageElement | null;
}

/**
 * Physically natural parabolic apex height: high majestic arcs for 3PT shots,
 * medium arcs for mid-range jumpers, and compact teardrop arcs for close paint finishes.
 */
export function computeShotArcApexBoost(
  svgX: number,
  svgY: number,
  isThree: boolean,
  extraLift = 0
): number {
  const dist = Math.hypot(svgX - 75, svgY - 15.2);
  const base = isThree
    ? Math.max(128, Math.min(170, 78 + dist * 1.08))
    : Math.max(52, Math.min(132, 44 + dist * 1.55));
  return base + extraLift;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [239, 68, 68];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function rgba(rgb: [number, number, number], a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
}

/** Boost dark/muted team colors so accents stay vivid on dark OLED backgrounds */
export function vividAccent(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum < 75) {
    return [
      Math.min(255, Math.round(r * 1.45 + 65)),
      Math.min(255, Math.round(g * 1.45 + 45)),
      Math.min(255, Math.round(b * 1.45 + 45)),
    ];
  }
  return [r, g, b];
}

/** Ensure opponent color on the Game Flow ribbon stays visually distinct from the player's team color */
export function distinctOpponentRgb(
  teamRgb: [number, number, number],
  oppHex: string
): [number, number, number] {
  const opp = vividAccent(oppHex);
  const dist = Math.hypot(
    teamRgb[0] - opp[0],
    teamRgb[1] - opp[1],
    teamRgb[2] - opp[2]
  );
  if (dist >= 95) return opp;
  // If team is warm (red/orange/yellow), default opponent ribbon to electric cyan-blue; else cool violet
  return teamRgb[0] >= teamRgb[2] ? [56, 189, 248] : [249, 115, 22];
}

/** Draw a crisp vector flame icon (used beside a hot takeover quarter on the canvas) */
export function drawFlameIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  h = 22,
  scale = 1,
  glowBoost = 1
) {
  ctx.save();
  if (scale !== 1) {
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
  }
  const w = h * 0.68;
  const top = cy - h * 0.54;
  const bot = cy + h * 0.46;

  ctx.shadowColor = `rgba(251, 146, 60, ${Math.min(1, 0.85 * glowBoost)})`;
  ctx.shadowBlur = 10 * glowBoost;
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.bezierCurveTo(cx + w * 0.65, cy - h * 0.1, cx + w * 0.72, bot, cx, bot);
  ctx.bezierCurveTo(cx - w * 0.72, bot, cx - w * 0.65, cy - h * 0.1, cx, top);
  ctx.closePath();

  const outerGrad = ctx.createLinearGradient(cx, top, cx, bot);
  outerGrad.addColorStop(0, '#fde047');
  outerGrad.addColorStop(0.45, '#fb923c');
  outerGrad.addColorStop(1, '#ef4444');
  ctx.fillStyle = outerGrad;
  ctx.fill();

  // Inner bright yellow core
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.moveTo(cx, cy - h * 0.1);
  ctx.bezierCurveTo(cx + w * 0.32, cy + h * 0.14, cx + w * 0.34, bot - 2, cx, bot - 2);
  ctx.bezierCurveTo(cx - w * 0.34, bot - 2, cx - w * 0.32, cy + h * 0.14, cx, cy - h * 0.1);
  ctx.closePath();
  ctx.fillStyle = '#fef9c3';
  ctx.fill();
  ctx.restore();
}

/** Draw a team logo cleanly inside a square box, or a sleek dark crest badge fallback */
export function drawTeamCrest(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null | undefined,
  code: string,
  cx: number,
  cy: number,
  size: number,
  tintRgb: [number, number, number]
) {
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.save();
    ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
    ctx.restore();
    return;
  }

  const r = size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = rgba(tintRgb, 0.18);
  ctx.fill();
  ctx.strokeStyle = rgba(tintRgb, 0.55);
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 ${Math.round(size * 0.34)}px 'Inter', -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code.slice(0, 3).toUpperCase(), cx, cy + 1);
  ctx.restore();
}

/**
 * 2.5D Isometric projection of the 150x140 FIBA half-court onto the 1080x1350 poster.
 * Backboard sits upper-right, half-court sits lower-left, z lifts vertically off the floor.
 */
export function project3D(svgX: number, svgY: number, z = 0): [number, number] {
  const cx = 540;
  const cy = 720;
  const x = (svgX - 75) / 75; // -1 (left sideline) .. +1 (right sideline)
  const y = (svgY - 70) / 70; // -1 (baseline) .. +1 (half-court)
  const sx = cx + x * 244 - y * 222;
  const sy = cy + x * 134 + y * 128 - z;
  return [sx, sy];
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function drawProjectedPolyline(
  ctx: CanvasRenderingContext2D,
  points: Array<[number, number, number?]>,
  close = false
) {
  if (!points.length) return;
  ctx.beginPath();
  const [x0, y0] = project3D(points[0][0], points[0][1], points[0][2] ?? 0);
  ctx.moveTo(x0, y0);
  for (let i = 1; i < points.length; i++) {
    const [xi, yi] = project3D(points[i][0], points[i][1], points[i][2] ?? 0);
    ctx.lineTo(xi, yi);
  }
  if (close) ctx.closePath();
}

export function sampleArc(
  cx: number,
  cy: number,
  radius: number,
  startRad: number,
  endRad: number,
  steps = 48,
  z = 0
): Array<[number, number, number]> {
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = startRad + (endRad - startRad) * t;
    pts.push([cx + radius * Math.cos(a), cy + radius * Math.sin(a), z]);
  }
  return pts;
}

/** Draw an isometric circle lying flat on the floor at (svgX, svgY) with radius `r` in SVG units */
export function drawFloorRing(
  ctx: CanvasRenderingContext2D,
  svgX: number,
  svgY: number,
  r: number,
  stroke: string,
  lineWidth: number,
  glowColor?: string,
  fill?: string,
  alpha = 1
) {
  const pts = sampleArc(svgX, svgY, r, 0, Math.PI * 2, 28, 0);
  ctx.save();
  if (alpha < 1) {
    ctx.globalAlpha = Math.max(0, alpha);
  }
  if (glowColor) {
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 18;
  }
  drawProjectedPolyline(ctx, pts, true);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

/** Draw a subtle flat isometric X on the court floor for missed attempts */
export function drawFloorMiss(
  ctx: CanvasRenderingContext2D,
  svgX: number,
  svgY: number,
  alpha = 1
) {
  const d = 2.6;
  const [x1, y1] = project3D(svgX - d, svgY - d, 0);
  const [x2, y2] = project3D(svgX + d, svgY + d, 0);
  const [x3, y3] = project3D(svgX + d, svgY - d, 0);
  const [x4, y4] = project3D(svgX - d, svgY + d, 0);

  ctx.save();
  if (alpha < 1) {
    ctx.globalAlpha = Math.max(0, alpha);
  }
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
  ctx.lineWidth = 3.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.moveTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.stroke();
  ctx.restore();
}

/** Draw a luminous 3D parabolic shot trajectory soaring from (svgX, svgY, 0) into the rim */
function drawShotArc(
  ctx: CanvasRenderingContext2D,
  shot: NormalizedShot,
  rimZ: number,
  arcRgb: [number, number, number]
) {
  const rimX = 75;
  const rimY = 15.2;
  const apexBoost = computeShotArcApexBoost(shot.svgX, shot.svgY, shot.isThree);

  const steps = 40;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = shot.svgX + (rimX - shot.svgX) * t;
    const y = shot.svgY + (rimY - shot.svgY) * t;
    const z = rimZ * t + 4 * t * (1 - t) * apexBoost;
    pts.push(project3D(x, y, z));
  }

  // Launch beacon ring on the hardwood floor
  drawFloorRing(
    ctx,
    shot.svgX,
    shot.svgY,
    2.4,
    rgba(arcRgb, 0.85),
    2.2,
    rgba(arcRgb, 0.9),
    rgba(arcRgb, 0.25)
  );

  const tracePath = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
  };

  // Pass 1: Wide soft outer bloom
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = rgba(arcRgb, 0.18);
  ctx.shadowColor = rgba(arcRgb, 0.9);
  ctx.shadowBlur = 24;
  ctx.lineWidth = 15;
  tracePath();
  ctx.stroke();

  // Pass 2: Medium luminous body
  ctx.shadowBlur = 12;
  ctx.strokeStyle = rgba(arcRgb, 0.62);
  ctx.lineWidth = 6.5;
  tracePath();
  ctx.stroke();

  // Pass 3: Crisp incandescent core (warm gold-white for 3PT, pure white for 2PT)
  ctx.shadowBlur = 4;
  ctx.strokeStyle = shot.isThree ? '#fef3c7' : '#ffffff';
  ctx.lineWidth = 2.6;
  tracePath();
  ctx.stroke();
  ctx.restore();
}

/** Draw the 3D basketball hoop, translucent glass backboard, stanchion, and net */
export function draw3DHoopAndBackboard(
  ctx: CanvasRenderingContext2D,
  rimZ: number,
  netRipple = 0,
  isClutchSplash = false
) {
  const rimX = 75;
  const rimY = 15.2;
  const bbY = 11.5;

  // 1) Support stanchion anchored behind baseline (y = -6) rising up behind glass
  const [baseL_x, baseL_y] = project3D(72.5, -5.5, 0);
  const [baseR_x, baseR_y] = project3D(77.5, -5.5, 0);
  const [postTopL_x, postTopL_y] = project3D(72.8, -5.5, rimZ + 38);
  const [postTopR_x, postTopR_y] = project3D(77.2, -5.5, rimZ + 38);
  const [armEnd_x, armEnd_y] = project3D(75, bbY, rimZ + 22);

  ctx.save();
  // Base pad on floor behind baseline
  drawProjectedPolyline(
    ctx,
    [
      [69, -11, 0],
      [81, -11, 0],
      [81, -2, 0],
      [69, -2, 0],
    ],
    true
  );
  ctx.fillStyle = '#181c26';
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();

  // Vertical stanchion pillar
  ctx.beginPath();
  ctx.moveTo(baseL_x, baseL_y);
  ctx.lineTo(postTopL_x, postTopL_y);
  ctx.lineTo(postTopR_x, postTopR_y);
  ctx.lineTo(baseR_x, baseR_y);
  ctx.closePath();
  const postGrad = ctx.createLinearGradient(postTopL_x, postTopL_y, baseR_x, baseR_y);
  postGrad.addColorStop(0, '#303647');
  postGrad.addColorStop(1, '#141720');
  ctx.fillStyle = postGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Cantilever boom arm to backboard
  ctx.beginPath();
  ctx.moveTo((postTopL_x + postTopR_x) / 2, (postTopL_y + postTopR_y) / 2 + 6);
  ctx.lineTo(armEnd_x, armEnd_y);
  ctx.strokeStyle = '#3b4254';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.stroke();

  // 2) Translucent Glass Backboard (width: 18 SVG units = 1.8m, height: 62px)
  const bbBottomZ = rimZ - 6;
  const bbTopZ = rimZ + 56;
  const bbCorners: Array<[number, number, number]> = [
    [65.5, bbY, bbBottomZ],
    [84.5, bbY, bbBottomZ],
    [84.5, bbY, bbTopZ],
    [65.5, bbY, bbTopZ],
  ];

  drawProjectedPolyline(ctx, bbCorners, true);
  const glassGrad = ctx.createLinearGradient(
    ...project3D(65.5, bbY, bbTopZ),
    ...project3D(84.5, bbY, bbBottomZ)
  );
  glassGrad.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
  glassGrad.addColorStop(0.55, 'rgba(203, 213, 225, 0.08)');
  glassGrad.addColorStop(1, 'rgba(255, 255, 255, 0.14)');
  ctx.fillStyle = glassGrad;
  ctx.fill();
  ctx.strokeStyle = isClutchSplash
    ? 'rgba(254, 240, 138, 0.9)'
    : 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Inner target rectangle on glass
  drawProjectedPolyline(
    ctx,
    [
      [71.6, bbY, rimZ + 2],
      [78.4, bbY, rimZ + 2],
      [78.4, bbY, rimZ + 26],
      [71.6, bbY, rimZ + 26],
    ],
    true
  );
  ctx.strokeStyle = isClutchSplash
    ? 'rgba(251, 191, 36, 0.8)'
    : 'rgba(255, 255, 255, 0.52)';
  ctx.lineWidth = 1.7;
  ctx.stroke();

  // 3) Subtle White Net hanging beneath the rim (reacts gently when a shot splashes)
  const netExpand = 1 + netRipple * (isClutchSplash ? 0.65 : 0.46);
  const netLift = netRipple * (isClutchSplash ? 8 : 6);
  const rimPts = sampleArc(rimX, rimY, 3.1, 0, Math.PI * 2, 14, rimZ);
  const netBottomPts = sampleArc(
    rimX,
    rimY,
    1.85 * netExpand,
    0,
    Math.PI * 2,
    14,
    rimZ - 26 + netLift
  );
  ctx.strokeStyle = isClutchSplash
    ? `rgba(254, 243, 199, ${0.52 + netRipple * 0.45})`
    : `rgba(241, 245, 249, ${0.44 + netRipple * 0.4})`;
  ctx.lineWidth = 1.15 + netRipple * 0.5;
  for (let i = 0; i < 14; i++) {
    const [tx, ty] = project3D(rimPts[i][0], rimPts[i][1], rimPts[i][2]);
    const nextIdx = (i + 2) % 14;
    const prevIdx = (i + 12) % 14;
    const [b1x, b1y] = project3D(
      netBottomPts[nextIdx][0],
      netBottomPts[nextIdx][1],
      netBottomPts[nextIdx][2]
    );
    const [b2x, b2y] = project3D(
      netBottomPts[prevIdx][0],
      netBottomPts[prevIdx][1],
      netBottomPts[prevIdx][2]
    );
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(b1x, b1y);
    ctx.moveTo(tx, ty);
    ctx.lineTo(b2x, b2y);
    ctx.stroke();
  }

  // 4) Orange Steel Rim
  const rimFull = sampleArc(rimX, rimY, 3.1, 0, Math.PI * 2, 28, rimZ);
  ctx.shadowColor = isClutchSplash
    ? 'rgba(251, 191, 36, 0.98)'
    : 'rgba(249, 115, 22, 0.85)';
  ctx.shadowBlur = 12 + netRipple * (isClutchSplash ? 24 : 14);
  drawProjectedPolyline(ctx, rimFull, true);
  ctx.strokeStyle = isClutchSplash
    ? '#fef08a'
    : netRipple > 0.2
    ? '#fed7aa'
    : '#fb923c';
  ctx.lineWidth = isClutchSplash ? 4.2 : 3.6;
  ctx.stroke();
  ctx.restore();
}

export function drawIsometricCourt(
  ctx: CanvasRenderingContext2D,
  accentRgb: [number, number, number]
) {
  const cTL = project3D(0, 0, 0);
  const cTR = project3D(150, 0, 0);
  const cBR = project3D(150, 140, 0);
  const cBL = project3D(0, 140, 0);
  const thickness = 16;

  // 1) Drop shadow beneath floating court slab
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = 55;
  ctx.shadowOffsetY = 22;
  ctx.beginPath();
  ctx.moveTo(cTL[0], cTL[1]);
  ctx.lineTo(cTR[0], cTR[1]);
  ctx.lineTo(cBR[0], cBR[1] + thickness);
  ctx.lineTo(cBL[0], cBL[1] + thickness);
  ctx.closePath();
  ctx.fillStyle = '#090b10';
  ctx.fill();
  ctx.restore();

  // 2) Extruded 3D side bevels (front-left & front-right)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cBL[0], cBL[1]);
  ctx.lineTo(cBR[0], cBR[1]);
  ctx.lineTo(cBR[0], cBR[1] + thickness);
  ctx.lineTo(cBL[0], cBL[1] + thickness);
  ctx.closePath();
  ctx.fillStyle = '#0d1017';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cBR[0], cBR[1]);
  ctx.lineTo(cTR[0], cTR[1]);
  ctx.lineTo(cTR[0], cTR[1] + thickness);
  ctx.lineTo(cBR[0], cBR[1] + thickness);
  ctx.closePath();
  ctx.fillStyle = '#151924';
  ctx.fill();
  ctx.restore();

  // 3) Clipped dark hardwood floor surface with subtle plank grain
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cTL[0], cTL[1]);
  ctx.lineTo(cTR[0], cTR[1]);
  ctx.lineTo(cBR[0], cBR[1]);
  ctx.lineTo(cBL[0], cBL[1]);
  ctx.closePath();
  ctx.clip();

  const floorGrad = ctx.createLinearGradient(cTL[0], cTL[1], cBR[0], cBR[1]);
  floorGrad.addColorStop(0, '#171b26');
  floorGrad.addColorStop(0.5, '#12151f');
  floorGrad.addColorStop(1, '#0d1017');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, 350, CARD_WIDTH, 660);

  // Subtle alternating isometric hardwood planks running lengthwise (along Y)
  const plankCount = 26;
  const stepX = 150 / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const x0 = i * stepX;
    const x1 = x0 + stepX;
    drawProjectedPolyline(
      ctx,
      [
        [x0, 0],
        [x1, 0],
        [x1, 140],
        [x0, 140],
      ],
      true
    );
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(255, 255, 255, 0.022)' : 'rgba(0, 0, 0, 0.07)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.022)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // Subtle warm court spotlight centered near the paint/hoop
  const [paintCx, paintCy] = project3D(75, 36, 0);
  const paintGlow = ctx.createRadialGradient(paintCx, paintCy, 10, paintCx, paintCy, 250);
  paintGlow.addColorStop(0, rgba(accentRgb, 0.14));
  paintGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = paintGlow;
  ctx.fillRect(0, 350, CARD_WIDTH, 660);
  ctx.restore();

  // 4) Crisp Glowing White FIBA Court Markings
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 2.1;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Outer perimeter
  drawProjectedPolyline(
    ctx,
    [
      [1, 1],
      [149, 1],
      [149, 139],
      [1, 139],
    ],
    true
  );
  ctx.stroke();

  // Painted key box (subtle dark tint + crisp outline)
  drawProjectedPolyline(
    ctx,
    [
      [50.5, 1],
      [99.5, 1],
      [99.5, 58],
      [50.5, 58],
    ],
    true
  );
  ctx.fillStyle = rgba(accentRgb, 0.08);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.lineWidth = 2.1;
  ctx.stroke();

  // Lane hash ticks
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 1.6;
  for (const ty of [17.5, 26, 34.5, 43]) {
    drawProjectedPolyline(ctx, [
      [48.2, ty],
      [50.5, ty],
    ]);
    ctx.stroke();
    drawProjectedPolyline(ctx, [
      [99.5, ty],
      [101.8, ty],
    ]);
    ctx.stroke();
  }

  // Free throw solid half-circle (toward half-court)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 1.9;
  drawProjectedPolyline(ctx, sampleArc(75, 58, 18, 0, Math.PI, 36));
  ctx.stroke();

  // Free throw dashed half-circle (inside paint)
  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  drawProjectedPolyline(ctx, sampleArc(75, 58, 18, Math.PI, Math.PI * 2, 36));
  ctx.stroke();
  ctx.restore();

  // Restricted area arc
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.lineWidth = 1.8;
  drawProjectedPolyline(ctx, sampleArc(75, 15.75, 12.5, 0, Math.PI, 28));
  ctx.stroke();

  // 6.75m FIBA 3-point arc + straight corner lines
  const startAngle = Math.acos((141 - 75) / 67.5); // ~0.211 rad
  const endAngle = Math.PI - startAngle;
  const threeArcPts: Array<[number, number, number]> = [
    [141, 1, 0],
    ...sampleArc(75, 15.75, 67.5, startAngle, endAngle, 64, 0),
    [9, 1, 0],
  ];
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.lineWidth = 2.4;
  drawProjectedPolyline(ctx, threeArcPts, false);
  ctx.stroke();

  // Half-court center circle arc
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.lineWidth = 1.9;
  drawProjectedPolyline(ctx, sampleArc(75, 139, 18, Math.PI, Math.PI * 2, 36));
  ctx.stroke();

  ctx.restore();
}

export function drawBasketballBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color = '#e13b2d'
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#0a0c12';
  ctx.lineWidth = Math.max(1.5, r * 0.14);
  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx, cy + r);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx - r * 0.72, cy, r * 0.76, -Math.PI * 0.42, Math.PI * 0.42);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + r * 0.72, cy, r * 0.76, Math.PI * 0.58, Math.PI * 1.42);
  ctx.stroke();
  ctx.restore();
}

export function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxSize: number,
  minSize: number,
  weight = 800
): number {
  const family = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
  for (let size = maxSize; size >= minSize; size -= 2) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  return minSize;
}

/**
 * Renders Option A ("Game Takeover" — 2D Shot Map + Clutch Callout + Synced Game Flow)
 * onto a 1080x1350 (4:5) HTML5 Canvas.
 */
function renderGameTakeoverCard(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  options: RenderGameCardOptions
): void {
  const fontSans = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif";
  const fontDisplay = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";

  const accentRgb = vividAccent(data.teamColor);
  const accentCss = rgba(accentRgb, 1);
  const oppRgb = distinctOpponentRgb(accentRgb, data.oppColor);
  const oppCss = rgba(oppRgb, 1);
  const homeRgb = data.isHome ? accentRgb : oppRgb;
  const awayRgb = data.isHome ? oppRgb : accentRgb;

  // =========================================================================
  // 1. DEEP OBSIDIAN BACKGROUND + AMBIENT SCOREBOARD GLOW
  // =========================================================================
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const topWarmGlow = ctx.createRadialGradient(540, 115, 24, 540, 145, 520);
  topWarmGlow.addColorStop(0, rgba(accentRgb, 0.30));
  topWarmGlow.addColorStop(0.55, rgba(accentRgb, 0.08));
  topWarmGlow.addColorStop(1, 'rgba(7, 9, 13, 0)');
  ctx.fillStyle = topWarmGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, 560);

  const botAmbient = ctx.createRadialGradient(840, 1180, 10, 840, 1180, 420);
  botAmbient.addColorStop(0, rgba(oppRgb, 0.07));
  botAmbient.addColorStop(1, 'rgba(7, 9, 13, 0)');
  ctx.fillStyle = botAmbient;
  ctx.fillRect(0, 820, CARD_WIDTH, 530);

  // =========================================================================
  // 2. TOP SCOREBOARD CAPSULE + OVERLAPPING IMPACT PILL
  // =========================================================================
  const capW = 750;
  const capH = 148;
  const capX = (CARD_WIDTH - capW) / 2;
  const capY = 46;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 10;
  drawRoundedRect(ctx, capX, capY, capW, capH, capH / 2);
  const capGrad = ctx.createLinearGradient(capX, capY, capX, capY + capH);
  capGrad.addColorStop(0, 'rgba(30, 34, 46, 0.86)');
  capGrad.addColorStop(1, 'rgba(14, 17, 24, 0.90)');
  ctx.fillStyle = capGrad;
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, capX, capY, capW, capH, capH / 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Micro competition & status label
  ctx.font = `600 19px ${fontSans}`;
  ctx.fillStyle = '#a1a1aa';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `${data.leagueShortLabel}  ·  ${data.statusBadge}`,
    CARD_WIDTH / 2,
    capY + 34,
    capW - 140
  );

  // Main Scoreboard Row: [Home Logo] HOME 92 — 85 AWAY [Away Logo]
  const scoreRowY = capY + 86;
  const homeWon = data.isFinished && data.homeScore > data.awayScore;
  const awayWon = data.isFinished && data.awayScore > data.homeScore;

  // Logos
  drawTeamCrest(ctx, options.homeLogoImage, data.homeCode, capX + 70, scoreRowY, 54, homeRgb);
  drawTeamCrest(ctx, options.awayLogoImage, data.awayCode, capX + capW - 70, scoreRowY, 54, awayRgb);

  // Center dash
  ctx.font = `700 34px ${fontDisplay}`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.textAlign = 'center';
  ctx.fillText('—', CARD_WIDTH / 2, scoreRowY);

  // Scores
  ctx.font = `800 54px ${fontDisplay}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = awayWon ? '#cbd5e1' : '#ffffff';
  ctx.fillText(String(data.homeScore), CARD_WIDTH / 2 - 28, scoreRowY + 2, 106);

  ctx.textAlign = 'left';
  ctx.fillStyle = homeWon ? '#cbd5e1' : '#ffffff';
  ctx.fillText(String(data.awayScore), CARD_WIDTH / 2 + 28, scoreRowY + 2, 106);

  // Team codes
  ctx.font = `800 28px ${fontDisplay}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(data.homeCode, CARD_WIDTH / 2 - 144, scoreRowY + 2, 122);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(data.awayCode, CARD_WIDTH / 2 + 144, scoreRowY + 2, 122);
  ctx.restore();

  // Overlapping Contribution Impact Pill
  const badgeParts: string[] = [];
  if (data.isWin === true) badgeParts.push('W');
  else if (data.isWin === false) badgeParts.push('L');
  else if (data.isLive) badgeParts.push('LIVE');

  if (data.teamScore > 0) {
    badgeParts.push(`${Math.round(data.scoredSharePct)}% OF TEAM PTS`);
  }
  if (data.plusMinus != null) {
    badgeParts.push(`${data.plusMinus > 0 ? '+' : ''}${data.plusMinus} +/-`);
  } else if (data.fgAtt > 0) {
    badgeParts.push(`${data.pps.toFixed(2)} PPS`);
  }

  const badgeText = badgeParts.join('  ·  ') || `${data.points} PTS`;
  ctx.save();
  ctx.font = `700 18.5px ${fontSans}`;
  const badgeTextW = ctx.measureText(badgeText).width;
  const badgeW = Math.max(240, Math.min(560, badgeTextW + 52));
  const badgeH = 42;
  const badgeX = (CARD_WIDTH - badgeW) / 2;
  const badgeY = capY + capH - badgeH / 2 + 1;

  const isWinTone = data.isWin === true;
  const isLossTone = data.isWin === false;
  ctx.shadowColor = isWinTone
    ? 'rgba(34, 197, 94, 0.5)'
    : isLossTone
    ? 'rgba(249, 115, 22, 0.38)'
    : 'rgba(56, 189, 248, 0.32)';
  ctx.shadowBlur = 22;

  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, badgeH / 2);
  ctx.fillStyle = isWinTone
    ? 'rgba(22, 101, 52, 0.86)'
    : isLossTone
    ? 'rgba(124, 45, 18, 0.86)'
    : 'rgba(30, 41, 59, 0.9)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = isWinTone
    ? 'rgba(74, 222, 128, 0.65)'
    : isLossTone
    ? 'rgba(251, 146, 60, 0.58)'
    : 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = isWinTone ? '#dcfce7' : isLossTone ? '#ffedd5' : '#f1f5f9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, CARD_WIDTH / 2, badgeY + badgeH / 2 + 1, badgeW - 28);
  ctx.restore();

  // =========================================================================
  // 3. PLAYER IDENTITY & HEADLINE POINTS ROW
  // =========================================================================
  const avCx = 114;
  const avCy = 312;
  const avR = 52;

  ctx.save();
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR + 4, 0, Math.PI * 2);
  ctx.shadowColor = rgba(accentRgb, 0.9);
  ctx.shadowBlur = 24;
  ctx.strokeStyle = accentCss;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR, 0, Math.PI * 2);
  ctx.clip();
  const avBg = ctx.createRadialGradient(avCx, avCy - 14, 6, avCx, avCy, avR + 8);
  avBg.addColorStop(0, '#272c3a');
  avBg.addColorStop(1, '#0e1118');
  ctx.fillStyle = avBg;
  ctx.fillRect(avCx - avR, avCy - avR, avR * 2, avR * 2);

  if (options.portraitImage && options.portraitImage.naturalWidth > 0) {
    const img = options.portraitImage;
    const scale = Math.max((avR * 2) / img.naturalWidth, (avR * 2) / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    ctx.drawImage(img, avCx - drawW / 2, avCy - drawH * 0.42, drawW, drawH);
  } else {
    ctx.fillStyle = rgba(accentRgb, 0.16);
    ctx.fillRect(avCx - avR, avCy - avR, avR * 2, avR * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 34px ${fontDisplay}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(data.bib || data.lastName.slice(0, 2).toUpperCase(), avCx, avCy + 2);
  }
  ctx.restore();

  // Left: Name + Team / Bib / Pos / Minutes
  const nameX = 186;
  const maxNameW = 490;
  const upperName = data.playerName.toUpperCase();
  const nameSize = fitFontSize(ctx, upperName, maxNameW, 44, 28, 800);

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${nameSize}px ${fontDisplay}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(upperName, nameX, 308, maxNameW);

  const metaSub = [data.teamName, data.bib, data.position, data.minutesCompact]
    .filter(Boolean)
    .join('  ·  ');
  ctx.font = `500 20px ${fontSans}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(metaSub, nameX, 344, maxNameW);

  // Right: Giant Points Hero + REB / AST / eFG%
  const rightX = CARD_WIDTH - 56;
  ctx.font = `700 26px ${fontDisplay}`;
  const ptsUnitW = ctx.measureText('PTS').width;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('PTS', rightX, 310);

  ctx.font = `800 62px ${fontDisplay}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(data.points), rightX - ptsUnitW - 10, 312);

  const rightSubParts = [`${data.rebounds} REB`, `${data.assists} AST`];
  if (data.fgAtt > 0) {
    rightSubParts.push(`${data.efgPct.toFixed(1)}% eFG`);
  }
  ctx.font = `500 20px ${fontSans}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(rightSubParts.join('  ·  '), rightX, 346, 310);
  ctx.restore();

  // =========================================================================
  // 4. 2D BROADCAST HALF-COURT + CLUTCH SHOT MAP + SPOTLIGHT CALLOUT
  // =========================================================================
  const cardX = 56;
  const cardY = 394;
  const cardW = CARD_WIDTH - 112; // 968
  const cardH = 618;

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
  const panelGrad = ctx.createRadialGradient(
    CARD_WIDTH / 2,
    cardY + 130,
    30,
    CARD_WIDTH / 2,
    cardY + cardH * 0.55,
    620
  );
  panelGrad.addColorStop(0, '#131824');
  panelGrad.addColorStop(0.6, '#0d1018');
  panelGrad.addColorStop(1, '#090b10');
  ctx.fillStyle = panelGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Inner FIBA court coordinate mapping (150 x 140 -> 892 x 552)
  const courtX = cardX + 38;
  const courtY = cardY + 32;
  const courtW = cardW - 76; // 892
  const courtH = cardH - 64; // 554
  const mapCourt = (svgX: number, svgY: number): [number, number] => [
    courtX + (Math.max(0, Math.min(150, svgX)) / 150) * courtW,
    courtY + (Math.max(0, Math.min(140, svgY)) / 140) * courtH,
  ];
  const traceCourtPts = (pts: Array<[number, number, number?]>, close = false) => {
    if (!pts.length) return;
    ctx.beginPath();
    const [x0, y0] = mapCourt(pts[0][0], pts[0][1]);
    ctx.moveTo(x0, y0);
    for (let i = 1; i < pts.length; i++) {
      const [xi, yi] = mapCourt(pts[i][0], pts[i][1]);
      ctx.lineTo(xi, yi);
    }
    if (close) ctx.closePath();
  };

  // Warm radial paint glow beneath the basket
  const [rimPx, rimPy] = mapCourt(75, 18);
  const paintSpotlight = ctx.createRadialGradient(rimPx, rimPy + 36, 12, rimPx, rimPy + 45, 220);
  paintSpotlight.addColorStop(0, rgba(accentRgb, 0.16));
  paintSpotlight.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = paintSpotlight;
  ctx.fillRect(courtX, courtY, courtW, courtH);

  // Outer court perimeter
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeRect(courtX, courtY, courtW, courtH);

  // Painted key box
  const [keyL, keyT] = mapCourt(50.5, 0);
  const [keyR, keyB] = mapCourt(99.5, 58);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.fillRect(keyL, keyT, keyR - keyL, keyB - keyT);
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
  ctx.lineWidth = 2.6;
  ctx.strokeRect(keyL, keyT, keyR - keyL, keyB - keyT);

  // Lane hash marks + sideline coaching ticks
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
  ctx.lineWidth = 2.2;
  for (const ty of [17.5, 26, 34.5, 43]) {
    traceCourtPts([[48.2, ty], [50.5, ty]]);
    ctx.stroke();
    traceCourtPts([[99.5, ty], [101.8, ty]]);
    ctx.stroke();
  }
  traceCourtPts([[0, 86], [3.5, 86]]);
  ctx.stroke();
  traceCourtPts([[146.5, 86], [150, 86]]);
  ctx.stroke();

  // Free throw solid arc (toward half-court) & dashed arc (inside paint)
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.38)';
  ctx.lineWidth = 2.4;
  traceCourtPts(sampleArc(75, 58, 18, 0, Math.PI, 44));
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([10, 10]);
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.24)';
  traceCourtPts(sampleArc(75, 58, 18, Math.PI, Math.PI * 2, 44));
  ctx.stroke();
  ctx.restore();

  // Restricted area arc
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
  ctx.lineWidth = 2.2;
  traceCourtPts(sampleArc(75, 15.75, 12.5, 0, Math.PI, 32));
  ctx.stroke();

  // FIBA 6.75m 3-point arc + straight corners
  const startAngle = Math.acos((141 - 75) / 67.5);
  const endAngle = Math.PI - startAngle;
  const threePts: Array<[number, number, number]> = [
    [141, 0, 0],
    ...sampleArc(75, 15.75, 67.5, startAngle, endAngle, 72, 0),
    [9, 0, 0],
  ];
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.46)';
  ctx.lineWidth = 2.8;
  traceCourtPts(threePts);
  ctx.stroke();

  // Half-court center circle arc
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.36)';
  ctx.lineWidth = 2.4;
  traceCourtPts(sampleArc(75, 140, 18, Math.PI, Math.PI * 2, 44));
  ctx.stroke();

  // Backboard & glowing orange rim
  const [bbL, bbY] = mapCourt(66, 11.5);
  const [bbR] = mapCourt(84, 11.5);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(bbL, bbY);
  ctx.lineTo(bbR, bbY);
  ctx.stroke();

  const [hoopX, hoopY] = mapCourt(75, 16);
  ctx.save();
  ctx.shadowColor = 'rgba(249, 115, 22, 0.85)';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.arc(hoopX, hoopY, 13.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Subtle top-right court key for golden Q4/OT clutch rings (only when clutch makes exist)
  const hasClutchMakes = data.shots.some((s) => s.made && s.periodId >= 4);
  if (hasClutchMakes) {
    ctx.save();
    const legY = courtY + 20;
    const legRight = courtX + courtW - 14;
    ctx.font = `600 14.5px ${fontSans}`;
    ctx.fillStyle = 'rgba(253, 224, 71, 0.78)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('Q4/OT Clutch', legRight, legY);
    const labelW = ctx.measureText('Q4/OT Clutch').width;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(legRight - labelW - 14, legY, 6.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = accentCss;
    ctx.beginPath();
    ctx.arc(legRight - labelW - 14, legY, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Layer 4a: Missed shots (subtle X marks)
  for (const s of data.shots) {
    if (s.made) continue;
    const [mx, my] = mapCourt(s.svgX, s.svgY);
    const arm = 8.5;
    ctx.save();
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.44)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mx - arm, my - arm);
    ctx.lineTo(mx + arm, my + arm);
    ctx.moveTo(mx + arm, my - arm);
    ctx.lineTo(mx - arm, my + arm);
    ctx.stroke();
    ctx.restore();
  }

  // Layer 4b: Made shots (Q1-Q3 first, Q4/OT clutch & spotlight on top)
  const madeOrdered = data.shots
    .filter((s) => s.made)
    .sort((a, b) => {
      const aSpot = data.spotlightShot?.eventId === a.eventId ? 2 : a.periodId >= 4 ? 1 : 0;
      const bSpot = data.spotlightShot?.eventId === b.eventId ? 2 : b.periodId >= 4 ? 1 : 0;
      return aSpot - bSpot;
    });

  for (const s of madeOrdered) {
    const [sx, sy] = mapCourt(s.svgX, s.svgY);
    const isClutch = s.periodId >= 4;
    const isSpot = data.spotlightShot?.eventId === s.eventId;

    // Golden halo ring on Q4/OT clutch makes (or the spotlight shot)
    if (isClutch || isSpot) {
      ctx.save();
      ctx.shadowColor = isClutch
        ? 'rgba(251, 191, 36, 0.88)'
        : 'rgba(254, 240, 138, 0.72)';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = isClutch ? '#fbbf24' : 'rgba(253, 224, 71, 0.85)';
      ctx.lineWidth = isClutch ? 3.2 : 2.6;
      ctx.beginPath();
      ctx.arc(sx, sy, 20.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Glowing luminous shot orb
    ctx.save();
    ctx.shadowColor = rgba(accentRgb, 0.92);
    ctx.shadowBlur = 22;
    const orbGrad = ctx.createRadialGradient(sx - 3, sy - 3, 1.5, sx, sy, 13);
    orbGrad.addColorStop(0, '#fed7aa');
    orbGrad.addColorStop(0.35, '#fb923c');
    orbGrad.addColorStop(1, accentCss);
    ctx.fillStyle = orbGrad;
    ctx.beginPath();
    ctx.arc(sx, sy, 12.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(254, 243, 199, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  // Layer 4c: Frosted Spotlight Play Callout Pill
  if (data.spotlightShot && data.spotlightShot.calloutText) {
    const [sx, sy] = mapCourt(data.spotlightShot.svgX, data.spotlightShot.svgY);
    const text = data.spotlightShot.calloutText;

    ctx.save();
    ctx.font = `600 18.5px ${fontSans}`;
    const textW = ctx.measureText(text).width;
    const pillW = Math.min(440, Math.max(220, textW + 40));
    const pillH = 44;

    const placeBelow = sy < courtY + courtH * 0.68;
    const pillX = Math.max(
      courtX + 16,
      Math.min(courtX + courtW - pillW - 16, sx - pillW / 2)
    );
    const pillY = placeBelow
      ? Math.min(courtY + courtH - pillH - 16, sy + 52)
      : Math.max(courtY + 18, sy - 52 - pillH);

    // Connector stem from shot ring to callout pill
    const stemStartY = placeBelow ? sy + 22 : sy - 22;
    const stemEndY = placeBelow ? pillY : pillY + pillH;
    const stemX = Math.max(pillX + 20, Math.min(pillX + pillW - 20, sx));

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(sx, stemStartY);
    ctx.lineTo(stemX, stemEndY);
    ctx.stroke();

    ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 16);
    ctx.fillStyle = 'rgba(17, 22, 33, 0.94)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, pillX + pillW / 2, pillY + pillH / 2 + 1, pillW - 24);
    ctx.restore();
  }

  // Graceful fallback if no shot coordinates exist
  if (data.shots.length === 0) {
    ctx.save();
    ctx.font = `600 21px ${fontSans}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Shot coordinates unavailable for this fixture', CARD_WIDTH / 2, cardY + cardH / 2);
    ctx.restore();
  }
  ctx.restore(); // end court card section

  // =========================================================================
  // 5. SYNCED GAME FLOW RIBBON + PLAYER SCORING PINS + QUARTER BURSTS
  // =========================================================================
  const flowX = 56;
  const flowW = CARD_WIDTH - 112; // 968
  const flowY = 1072;
  const flowH = 114;
  const flowMidY = flowY + flowH / 2;
  const flow = data.gameFlow;

  if (flow.points.length >= 2) {
    const scaleX = (t: number) =>
      flowX + 12 + (Math.max(0, Math.min(flow.totalDuration, t)) / flow.totalDuration) * (flowW - 24);
    const maxAbs = Math.max(8, flow.maxTeamLead, flow.maxOppLead);
    const halfSpan = flowH / 2 - 14;
    const scaleY = (margin: number) =>
      Math.max(
        flowY + 12,
        Math.min(flowY + flowH - 12, flowMidY - (margin / maxAbs) * halfSpan)
      );

    // Quarter labels centered above each column
    ctx.save();
    ctx.font = `600 18.5px ${fontSans}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const b of flow.boundaries) {
      const midX = (scaleX(b.startT) + scaleX(b.endT)) / 2;
      ctx.fillText(b.label, midX, flowY - 14);
    }
    ctx.restore();

    // Ribbon outer card
    ctx.save();
    drawRoundedRect(ctx, flowX, flowY, flowW, flowH, 14);
    ctx.fillStyle = '#0a0d14';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Clip ribbon interiors
    drawRoundedRect(ctx, flowX, flowY, flowW, flowH, 14);
    ctx.clip();

    // Dashed vertical quarter boundaries
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 5]);
    for (const b of flow.boundaries) {
      if (b.startT <= 0) continue;
      const bx = scaleX(b.startT);
      ctx.beginPath();
      ctx.moveTo(bx, flowY + 6);
      ctx.lineTo(bx, flowY + flowH - 6);
      ctx.stroke();
    }
    ctx.restore();

    // Horizontal tie baseline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(flowX, flowMidY);
    ctx.lineTo(flowX + flowW, flowMidY);
    ctx.stroke();

    const traceStepLine = () => {
      ctx.beginPath();
      ctx.moveTo(scaleX(flow.points[0].t), scaleY(flow.points[0].margin));
      for (let i = 1; i < flow.points.length; i++) {
        const prevY = scaleY(flow.points[i - 1].margin);
        const curX = scaleX(flow.points[i].t);
        const curY = scaleY(flow.points[i].margin);
        ctx.lineTo(curX, prevY);
        ctx.lineTo(curX, curY);
      }
    };

    const traceStepArea = () => {
      traceStepLine();
      ctx.lineTo(scaleX(flow.points[flow.points.length - 1].t), flowMidY);
      ctx.lineTo(scaleX(flow.points[0].t), flowMidY);
      ctx.closePath();
    };

    // Positive half (Player's team leading)
    ctx.save();
    ctx.beginPath();
    ctx.rect(flowX, flowY, flowW, flowMidY - flowY);
    ctx.clip();
    const posGrad = ctx.createLinearGradient(0, flowY, 0, flowMidY);
    posGrad.addColorStop(0, rgba(accentRgb, 0.42));
    posGrad.addColorStop(1, rgba(accentRgb, 0.06));
    traceStepArea();
    ctx.fillStyle = posGrad;
    ctx.fill();
    traceStepLine();
    ctx.strokeStyle = accentCss;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.restore();

    // Negative half (Opponent leading)
    ctx.save();
    ctx.beginPath();
    ctx.rect(flowX, flowMidY, flowW, flowY + flowH - flowMidY);
    ctx.clip();
    const negGrad = ctx.createLinearGradient(0, flowMidY, 0, flowY + flowH);
    negGrad.addColorStop(0, rgba(oppRgb, 0.06));
    negGrad.addColorStop(1, rgba(oppRgb, 0.42));
    traceStepArea();
    ctx.fillStyle = negGrad;
    ctx.fill();
    traceStepLine();
    ctx.strokeStyle = oppCss;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.restore();

    // Synced Player Scoring Pins on the timeline
    for (const pin of flow.scoringPins) {
      const px = scaleX(pin.t);
      const py = scaleY(pin.margin);

      if (pin.isClutch) {
        ctx.save();
        ctx.shadowColor = 'rgba(251, 191, 36, 0.85)';
        ctx.shadowBlur = 14;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(px, py, 14.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.shadowColor = 'rgba(254, 240, 138, 0.92)';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#fffbeb';
      ctx.beginPath();
      ctx.arc(px, py, pin.isClutch ? 7.8 : 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  } else {
    // Graceful ribbon placeholder if PBP game flow isn't available yet
    ctx.save();
    drawRoundedRect(ctx, flowX, flowY, flowW, flowH, 14);
    ctx.fillStyle = '#0a0d14';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.font = `600 19px ${fontSans}`;
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Game flow timeline unavailable for this fixture', CARD_WIDTH / 2, flowMidY);
    ctx.restore();
  }

  // Quarter Burst Strip (e.g. Q1: 4  ·  Q2: 6  ·  Q3: 11 [flame]  ·  Q4: 7)
  const burstY = 1230;
  ctx.save();
  if (data.quarterPoints.length > 0) {
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const isDenseOt = data.quarterPoints.length > 4;
    const lblSize = isDenseOt ? 19 : 22;
    const valSize = isDenseOt ? 20 : 23;
    const sep = isDenseOt ? '  ·  ' : '   ·   ';
    ctx.font = `600 ${lblSize}px ${fontSans}`;
    const sepW = ctx.measureText(sep).width;

    const segments = data.quarterPoints.map((q) => {
      const lbl = `${q.label}: `;
      const val = String(q.points);
      ctx.font = `500 ${lblSize}px ${fontSans}`;
      const lblW = ctx.measureText(lbl).width;
      ctx.font = `800 ${valSize}px ${fontDisplay}`;
      const valW = ctx.measureText(val).width;
      const flameW = q.isHot ? 26 : 0;
      return { q, lbl, val, lblW, valW, flameW, totalW: lblW + valW + flameW };
    });

    const rowTotalW =
      segments.reduce((acc, seg) => acc + seg.totalW, 0) +
      Math.max(0, segments.length - 1) * sepW;
    let curX = Math.max(56, (CARD_WIDTH - rowTotalW) / 2);

    segments.forEach((seg, idx) => {
      if (idx > 0) {
        ctx.font = `600 ${lblSize}px ${fontSans}`;
        ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.fillText(sep, curX, burstY);
        curX += sepW;
      }
      ctx.font = `500 ${lblSize}px ${fontSans}`;
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(seg.lbl, curX, burstY);
      curX += seg.lblW;

      ctx.font = `800 ${valSize}px ${fontDisplay}`;
      ctx.fillStyle = seg.q.isHot ? '#fef3c7' : '#f8fafc';
      ctx.fillText(seg.val, curX, burstY);
      curX += seg.valW;

      if (seg.q.isHot) {
        drawFlameIcon(ctx, curX + 13, burstY - 1, isDenseOt ? 19 : 22);
        curX += seg.flameW;
      }
    });
  } else {
    const ppsPart = data.fgAtt > 0 ? ` · ${data.pps.toFixed(2)} PPS` : '';
    const fallbackLine = `Scored ${data.points} of ${data.teamScore} team points (${Math.round(data.scoredSharePct)}%)${ppsPart}`;
    ctx.font = `700 22px ${fontDisplay}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fallbackLine, CARD_WIDTH / 2, burstY, CARD_WIDTH - 112);
  }
  ctx.restore();

  // =========================================================================
  // 6. CLEAN SPLITS FOOTER & BRAND MARK
  // =========================================================================
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(56, 1266);
  ctx.lineTo(CARD_WIDTH - 56, 1266);
  ctx.stroke();

  const footerSplits = [
    `${data.fgMade}-${data.fgAtt} FG`,
    `${data.twoMade}-${data.twoAtt} 2PT`,
    `${data.threeMade}-${data.threeAtt} 3PT`,
    `${data.ftMade}-${data.ftAtt} FT`,
  ];
  if (data.pointsOverExpected != null) {
    footerSplits.push(`${formatSignedNumber(data.pointsOverExpected, 1)} vs Exp`);
  }

  ctx.font = `500 19.5px ${fontSans}`;
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(footerSplits.join('  ·  '), 56, 1304, 650);

  const rightFooterText = data.gameDateLabel
    ? `basketball-austria  ·  ${data.gameDateLabel}`
    : 'basketball-austria';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(rightFooterText, CARD_WIDTH - 56, 1304, 310);
  const rfW = Math.min(310, ctx.measureText(rightFooterText).width);
  drawBasketballBadge(ctx, CARD_WIDTH - 56 - rfW - 18, 1304, 11, '#e13b2d');
  ctx.restore();
}

/**
 * Renders Floor General ("Broadcast Dime Map"):
 * Frosted scoreboard capsule, 2D top-down FIBA court with glowing teal (2PT) & gold (3PT)
 * pass rays to exact assisted shot coordinates, #bib tags, spotlight assist callout,
 * and Top Connections recipient cards.
 */
function renderFloorGeneralDimeMapCard(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  options: RenderGameCardOptions
): void {
  const fontSans = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif";
  const fontDisplay = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";

  const tealRgb: [number, number, number] = [20, 184, 166]; // #14b8a6
  const tealBrightRgb: [number, number, number] = [45, 212, 191]; // #2dd4bf
  const goldRgb: [number, number, number] = [251, 191, 36]; // #fbbf24
  const accentRgb = vividAccent(data.teamColor);
  const oppRgb = distinctOpponentRgb(accentRgb, data.oppColor);
  const homeRgb = data.isHome ? accentRgb : oppRgb;
  const awayRgb = data.isHome ? oppRgb : accentRgb;

  // 1. DEEP OBSIDIAN BACKGROUND + EMERALD-TEAL AMBIENT GLOW
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const topGlow = ctx.createRadialGradient(540, 118, 24, 540, 150, 520);
  topGlow.addColorStop(0, rgba(tealRgb, 0.28));
  topGlow.addColorStop(0.55, rgba(tealRgb, 0.08));
  topGlow.addColorStop(1, 'rgba(7, 9, 13, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, 560);

  const botGlow = ctx.createRadialGradient(780, 1180, 10, 780, 1180, 420);
  botGlow.addColorStop(0, rgba(goldRgb, 0.06));
  botGlow.addColorStop(1, 'rgba(7, 9, 13, 0)');
  ctx.fillStyle = botGlow;
  ctx.fillRect(0, 820, CARD_WIDTH, 530);

  // 2. TOP SCOREBOARD CAPSULE + OVERLAPPING FLOOR GENERAL IMPACT PILL
  const capW = 750;
  const capH = 148;
  const capX = (CARD_WIDTH - capW) / 2;
  const capY = 46;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 10;
  drawRoundedRect(ctx, capX, capY, capW, capH, capH / 2);
  const capGrad = ctx.createLinearGradient(capX, capY, capX, capY + capH);
  capGrad.addColorStop(0, 'rgba(26, 35, 44, 0.88)');
  capGrad.addColorStop(1, 'rgba(13, 18, 24, 0.92)');
  ctx.fillStyle = capGrad;
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, capX, capY, capW, capH, capH / 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.font = `600 19px ${fontSans}`;
  ctx.fillStyle = '#a1a1aa';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `${data.leagueShortLabel}  ·  ${data.statusBadge}`,
    CARD_WIDTH / 2,
    capY + 34,
    capW - 140
  );

  const scoreRowY = capY + 86;
  const homeWon = data.isFinished && data.homeScore > data.awayScore;
  const awayWon = data.isFinished && data.awayScore > data.homeScore;

  drawTeamCrest(ctx, options.homeLogoImage, data.homeCode, capX + 70, scoreRowY, 54, homeRgb);
  drawTeamCrest(ctx, options.awayLogoImage, data.awayCode, capX + capW - 70, scoreRowY, 54, awayRgb);

  ctx.font = `700 34px ${fontDisplay}`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.textAlign = 'center';
  ctx.fillText('—', CARD_WIDTH / 2, scoreRowY);

  ctx.font = `800 54px ${fontDisplay}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = awayWon ? '#cbd5e1' : '#ffffff';
  ctx.fillText(String(data.homeScore), CARD_WIDTH / 2 - 28, scoreRowY + 2, 106);

  ctx.textAlign = 'left';
  ctx.fillStyle = homeWon ? '#cbd5e1' : '#ffffff';
  ctx.fillText(String(data.awayScore), CARD_WIDTH / 2 + 28, scoreRowY + 2, 106);

  ctx.font = `800 28px ${fontDisplay}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(data.homeCode, CARD_WIDTH / 2 - 144, scoreRowY + 2, 122);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(data.awayCode, CARD_WIDTH / 2 + 144, scoreRowY + 2, 122);
  ctx.restore();

  // Overlapping Teal Contribution Pill
  const pillParts: string[] = [];
  if (data.isWin === true) pillParts.push('W');
  else if (data.isWin === false) pillParts.push('L');
  else if (data.isLive) pillParts.push('LIVE');

  if (data.assistedPoints > 0) {
    const prefix = data.isPartialAssistPair ? '≥' : '';
    pillParts.push(`${prefix}${data.totalCreatedPoints} PTS CREATED`);
  } else {
    pillParts.push('FLOOR GENERAL');
  }
  pillParts.push(`${data.assists} AST`);
  pillParts.push(`${data.turnovers} TO`);

  const badgeText = pillParts.join('  ·  ');
  ctx.save();
  ctx.font = `700 18px ${fontSans}`;
  const badgeW = Math.max(260, Math.min(600, ctx.measureText(badgeText).width + 52));
  const badgeH = 42;
  const badgeX = (CARD_WIDTH - badgeW) / 2;
  const badgeY = capY + capH - badgeH / 2 + 1;

  ctx.shadowColor = rgba(tealRgb, 0.55);
  ctx.shadowBlur = 22;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, badgeH / 2);
  ctx.fillStyle = 'rgba(13, 74, 72, 0.9)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = rgba(tealBrightRgb, 0.68);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#ccfbf1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, CARD_WIDTH / 2, badgeY + badgeH / 2 + 1, badgeW - 28);
  ctx.restore();

  // 3. PLAYER IDENTITY & HEADLINE ASSISTS ROW
  const avCx = 114;
  const avCy = 312;
  const avR = 52;

  ctx.save();
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR + 4, 0, Math.PI * 2);
  ctx.shadowColor = rgba(tealBrightRgb, 0.85);
  ctx.shadowBlur = 24;
  ctx.strokeStyle = '#2dd4bf';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR, 0, Math.PI * 2);
  ctx.clip();
  const avBg = ctx.createRadialGradient(avCx, avCy - 14, 6, avCx, avCy, avR + 8);
  avBg.addColorStop(0, '#1e2c35');
  avBg.addColorStop(1, '#0c1117');
  ctx.fillStyle = avBg;
  ctx.fillRect(avCx - avR, avCy - avR, avR * 2, avR * 2);

  if (options.portraitImage && options.portraitImage.naturalWidth > 0) {
    const img = options.portraitImage;
    const scale = Math.max((avR * 2) / img.naturalWidth, (avR * 2) / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    ctx.drawImage(img, avCx - drawW / 2, avCy - drawH * 0.42, drawW, drawH);
  } else {
    ctx.fillStyle = rgba(tealRgb, 0.18);
    ctx.fillRect(avCx - avR, avCy - avR, avR * 2, avR * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 34px ${fontDisplay}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(data.bib || data.lastName.slice(0, 2).toUpperCase(), avCx, avCy + 2);
  }
  ctx.restore();

  const nameX = 186;
  const maxNameW = 490;
  const upperName = data.playerName.toUpperCase();
  const nameSize = fitFontSize(ctx, upperName, maxNameW, 44, 28, 800);

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${nameSize}px ${fontDisplay}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(upperName, nameX, 308, maxNameW);

  const metaSub = [data.teamName, data.bib, data.position, data.minutesCompact]
    .filter(Boolean)
    .join('  ·  ');
  ctx.font = `500 20px ${fontSans}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(metaSub, nameX, 344, maxNameW);

  // Right: Giant Assists Hero + PTS / AST PTS / A/TO
  const rightX = CARD_WIDTH - 56;
  ctx.font = `700 26px ${fontDisplay}`;
  const unitW = ctx.measureText('AST').width;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5eead4';
  ctx.fillText('AST', rightX, 310);

  ctx.font = `800 62px ${fontDisplay}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(data.assists), rightX - unitW - 10, 312);

  const rightSubParts = [`${data.points} PTS`];
  if (data.assistedPoints > 0) {
    rightSubParts.push(
      `${data.isPartialAssistPair ? '≥' : ''}${data.assistedPoints} AST PTS`
    );
  }
  if (data.astToRatioLabel !== '—') {
    rightSubParts.push(data.astToRatioLabel);
  }
  ctx.font = `500 20px ${fontSans}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(rightSubParts.join('  ·  '), rightX, 346, 330);
  ctx.restore();

  // 4. 2D BROADCAST HALF-COURT DIME MAP
  const cardX = 56;
  const cardY = 394;
  const cardW = CARD_WIDTH - 112;
  const cardH = 618;

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
  const panelGrad = ctx.createRadialGradient(
    CARD_WIDTH / 2,
    cardY + 140,
    30,
    CARD_WIDTH / 2,
    cardY + cardH * 0.55,
    620
  );
  panelGrad.addColorStop(0, '#101a24');
  panelGrad.addColorStop(0.6, '#0c1119');
  panelGrad.addColorStop(1, '#080b10');
  ctx.fillStyle = panelGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const courtX = cardX + 38;
  const courtY = cardY + 32;
  const courtW = cardW - 76;
  const courtH = cardH - 64;
  const mapCourt = (svgX: number, svgY: number): [number, number] => [
    courtX + (Math.max(0, Math.min(150, svgX)) / 150) * courtW,
    courtY + (Math.max(0, Math.min(140, svgY)) / 140) * courtH,
  ];
  const traceCourtPts = (pts: Array<[number, number, number?]>, close = false) => {
    if (!pts.length) return;
    ctx.beginPath();
    const [x0, y0] = mapCourt(pts[0][0], pts[0][1]);
    ctx.moveTo(x0, y0);
    for (let i = 1; i < pts.length; i++) {
      const [xi, yi] = mapCourt(pts[i][0], pts[i][1]);
      ctx.lineTo(xi, yi);
    }
    if (close) ctx.closePath();
  };

  // Subtle teal key spotlight
  const [rimPx, rimPy] = mapCourt(75, 18);
  const paintGlow = ctx.createRadialGradient(rimPx, rimPy + 36, 12, rimPx, rimPy + 45, 220);
  paintGlow.addColorStop(0, rgba(tealRgb, 0.14));
  paintGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = paintGlow;
  ctx.fillRect(courtX, courtY, courtW, courtH);

  // FIBA court geometry
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeRect(courtX, courtY, courtW, courtH);

  const [keyL, keyT] = mapCourt(50.5, 0);
  const [keyR, keyB] = mapCourt(99.5, 58);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.fillRect(keyL, keyT, keyR - keyL, keyB - keyT);
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
  ctx.lineWidth = 2.6;
  ctx.strokeRect(keyL, keyT, keyR - keyL, keyB - keyT);

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
  ctx.lineWidth = 2.2;
  for (const ty of [17.5, 26, 34.5, 43]) {
    traceCourtPts([[48.2, ty], [50.5, ty]]);
    ctx.stroke();
    traceCourtPts([[99.5, ty], [101.8, ty]]);
    ctx.stroke();
  }
  traceCourtPts([[0, 86], [3.5, 86]]);
  ctx.stroke();
  traceCourtPts([[146.5, 86], [150, 86]]);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.38)';
  ctx.lineWidth = 2.4;
  traceCourtPts(sampleArc(75, 58, 18, 0, Math.PI, 44));
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([10, 10]);
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.24)';
  traceCourtPts(sampleArc(75, 58, 18, Math.PI, Math.PI * 2, 44));
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
  ctx.lineWidth = 2.2;
  traceCourtPts(sampleArc(75, 15.75, 12.5, 0, Math.PI, 32));
  ctx.stroke();

  const startAngle = Math.acos((141 - 75) / 67.5);
  const endAngle = Math.PI - startAngle;
  traceCourtPts([
    [141, 0, 0],
    ...sampleArc(75, 15.75, 67.5, startAngle, endAngle, 72, 0),
    [9, 0, 0],
  ]);
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.46)';
  ctx.lineWidth = 2.8;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.36)';
  ctx.lineWidth = 2.4;
  traceCourtPts(sampleArc(75, 140, 18, Math.PI, Math.PI * 2, 44));
  ctx.stroke();

  const [bbL, bbY] = mapCourt(66, 11.5);
  const [bbR] = mapCourt(84, 11.5);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(bbL, bbY);
  ctx.lineTo(bbR, bbY);
  ctx.stroke();

  const [hoopX, hoopY] = mapCourt(75, 16);
  ctx.save();
  ctx.shadowColor = 'rgba(249, 115, 22, 0.85)';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.arc(hoopX, hoopY, 13.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Top-right mini legend inside court (2PT teal / 3PT gold)
  ctx.save();
  const legY = courtY + 20;
  ctx.font = `600 14.5px ${fontSans}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fde68a';
  ctx.fillText('3PT AST', courtX + courtW - 14, legY);
  const w3 = ctx.measureText('3PT AST').width;
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.arc(courtX + courtW - 14 - w3 - 12, legY, 5, 0, Math.PI * 2);
  ctx.fill();

  const x2Right = courtX + courtW - 14 - w3 - 34;
  ctx.fillStyle = '#99f6e4';
  ctx.fillText('2PT AST', x2Right, legY);
  const w2 = ctx.measureText('2PT AST').width;
  ctx.fillStyle = '#2dd4bf';
  ctx.beginPath();
  ctx.arc(x2Right - w2 - 12, legY, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Assisted shot coordinates
  const plottedAssists = data.assistedShots.filter(
    (a) => a.svgX != null && a.svgY != null
  );

  if (plottedAssists.length > 0) {
    // Symbolic playmaker hub near top of key (slightly offset left/center for natural curves)
    const [hubX, hubY] = mapCourt(64, 102);

    // Layer A: Curved glowing pass rays from playmaker hub to each assisted spot
    for (const a of plottedAssists) {
      const [tx, ty] = mapCourt(a.svgX!, a.svgY!);
      const rayRgb = a.isThree ? goldRgb : tealBrightRgb;
      const dx = tx - hubX;
      const dy = ty - hubY;
      // Subtle perpendicular bow for organic broadcast trajectories
      const bend = a.isThree ? (tx < hubX ? -0.22 : 0.22) : (tx < hubX ? -0.14 : 0.14);
      const cx = (hubX + tx) / 2 - dy * bend;
      const cy = (hubY + ty) / 2 + dx * bend * 0.65;

      const grad = ctx.createLinearGradient(hubX, hubY, tx, ty);
      grad.addColorStop(0, rgba(tealBrightRgb, 0.18));
      grad.addColorStop(0.55, rgba(rayRgb, 0.52));
      grad.addColorStop(1, rgba(rayRgb, 0.92));

      ctx.save();
      ctx.strokeStyle = grad;
      ctx.lineWidth = a.eventId === data.spotlightAssist?.eventId ? 3.4 : 2.3;
      ctx.lineCap = 'round';
      ctx.shadowColor = rgba(rayRgb, 0.65);
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(hubX, hubY);
      ctx.quadraticCurveTo(cx, cy, tx, ty);
      ctx.stroke();
      ctx.restore();
    }

    // Playmaker hub node
    ctx.save();
    ctx.shadowColor = rgba(tealBrightRgb, 0.9);
    ctx.shadowBlur = 22;
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 3;
    ctx.fillStyle = 'rgba(13, 74, 72, 0.92)';
    ctx.beginPath();
    ctx.arc(hubX, hubY, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ccfbf1';
    ctx.font = `800 15px ${fontDisplay}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(data.bib || 'PG', hubX, hubY + 1);
    ctx.restore();

    // Layer B: Luminous assisted target orbs
    const orderedAssists = [...plottedAssists].sort((a, b) => {
      const aSpot = a.eventId === data.spotlightAssist?.eventId ? 1 : 0;
      const bSpot = b.eventId === data.spotlightAssist?.eventId ? 1 : 0;
      return aSpot - bSpot;
    });

    for (const a of orderedAssists) {
      const [tx, ty] = mapCourt(a.svgX!, a.svgY!);
      const orbRgb = a.isThree ? goldRgb : tealBrightRgb;
      const isSpot = a.eventId === data.spotlightAssist?.eventId;

      if (isSpot) {
        ctx.save();
        ctx.shadowColor = rgba(orbRgb, 0.9);
        ctx.shadowBlur = 18;
        ctx.strokeStyle = a.isThree ? '#fde047' : '#5eead4';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(tx, ty, 20, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.shadowColor = rgba(orbRgb, 0.92);
      ctx.shadowBlur = 20;
      const orbGrad = ctx.createRadialGradient(tx - 3, ty - 3, 1.5, tx, ty, 13);
      if (a.isThree) {
        orbGrad.addColorStop(0, '#fef9c3');
        orbGrad.addColorStop(0.4, '#fbbf24');
        orbGrad.addColorStop(1, '#d97706');
      } else {
        orbGrad.addColorStop(0, '#ccfbf1');
        orbGrad.addColorStop(0.4, '#2dd4bf');
        orbGrad.addColorStop(1, '#0d9488');
      }
      ctx.fillStyle = orbGrad;
      ctx.beginPath();
      ctx.arc(tx, ty, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = a.isThree ? 'rgba(254, 249, 195, 0.8)' : 'rgba(204, 251, 241, 0.8)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // Track bounding boxes to keep #bib tags & spotlight callout collision-free
    const occupiedRects: Array<{ x: number; y: number; w: number; h: number }> = [];
    const overlapsAny = (x: number, y: number, w: number, h: number) =>
      occupiedRects.some(
        (r) => x < r.x + r.w + 6 && x + w + 6 > r.x && y < r.y + r.h + 6 && y + h + 6 > r.y
      );

    // Layer C: Frosted Spotlight Assist Callout Pill (reserve its box first)
    if (data.spotlightAssist && data.spotlightAssist.svgX != null && data.spotlightAssist.svgY != null) {
      const [sx, sy] = mapCourt(data.spotlightAssist.svgX, data.spotlightAssist.svgY);
      const text = data.spotlightAssist.calloutText;

      ctx.save();
      ctx.font = `600 18px ${fontSans}`;
      const pillW = Math.min(440, Math.max(220, ctx.measureText(text).width + 38));
      const pillH = 44;
      const placeBelow = sy < courtY + courtH * 0.66;
      const pillX = Math.max(
        courtX + 16,
        Math.min(courtX + courtW - pillW - 16, sx - pillW / 2)
      );
      const pillY = placeBelow
        ? Math.min(courtY + courtH - pillH - 16, sy + 50)
        : Math.max(courtY + 18, sy - 50 - pillH);

      occupiedRects.push({ x: pillX, y: pillY, w: pillW, h: pillH });

      const stemStartY = placeBelow ? sy + 21 : sy - 21;
      const stemEndY = placeBelow ? pillY : pillY + pillH;
      const stemX = Math.max(pillX + 20, Math.min(pillX + pillW - 20, sx));

      ctx.strokeStyle = 'rgba(226, 232, 240, 0.38)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(sx, stemStartY);
      ctx.lineTo(stemX, stemEndY);
      ctx.stroke();

      ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 16);
      ctx.fillStyle = 'rgba(15, 22, 31, 0.94)';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = data.spotlightAssist.isThree
        ? 'rgba(251, 191, 36, 0.45)'
        : 'rgba(45, 212, 191, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, pillX + pillW / 2, pillY + pillH / 2 + 1, pillW - 24);
      ctx.restore();
    }

    // Layer D: Crisp #bib tags for up to 4 distinct recipients (collision-checked)
    const taggedRecipients = new Set<string>();
    if (data.spotlightAssist) taggedRecipients.add(data.spotlightAssist.recipientId);

    for (const a of plottedAssists) {
      if (!a.recipientBib || taggedRecipients.has(a.recipientId)) continue;
      if (taggedRecipients.size >= 4) break;
      const [tx, ty] = mapCourt(a.svgX!, a.svgY!);
      const tagW = 46;
      const tagH = 24;
      const candidates: Array<[number, number]> = [
        [tx - tagW / 2, ty - 38],
        [tx + 18, ty - tagH / 2],
        [tx - tagW - 18, ty - tagH / 2],
        [tx - tagW / 2, ty + 18],
      ];
      for (const [cx, cy] of candidates) {
        if (
          cx < courtX + 8 ||
          cx + tagW > courtX + courtW - 8 ||
          cy < courtY + 8 ||
          cy + tagH > courtY + courtH - 8
        ) {
          continue;
        }
        if (overlapsAny(cx, cy, tagW, tagH)) continue;

        occupiedRects.push({ x: cx, y: cy, w: tagW, h: tagH });
        taggedRecipients.add(a.recipientId);

        ctx.save();
        drawRoundedRect(ctx, cx, cy, tagW, tagH, 8);
        ctx.fillStyle = 'rgba(13, 18, 27, 0.9)';
        ctx.fill();
        ctx.strokeStyle = a.isThree
          ? 'rgba(251, 191, 36, 0.45)'
          : 'rgba(45, 212, 191, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.font = `700 13.5px ${fontDisplay}`;
        ctx.fillStyle = '#f1f5f9';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(a.recipientBib, cx + tagW / 2, cy + tagH / 2 + 0.5);
        ctx.restore();
        break;
      }
    }
  } else {
    ctx.save();
    ctx.font = `600 21px ${fontSans}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      data.assists > 0
        ? 'Assisted shot coordinates unavailable for this fixture'
        : `No assists recorded for ${data.playerName}`,
      CARD_WIDTH / 2,
      cardY + cardH / 2
    );
    ctx.restore();
  }
  ctx.restore(); // end court card

  // 5. TOP CONNECTIONS STRIP (3 frosted cards below court)
  const connX = 56;
  const connW = CARD_WIDTH - 112;
  const top3 = data.assistRecipients.slice(0, 3);

  ctx.save();
  ctx.font = `700 16px ${fontSans}`;
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('TOP CONNECTIONS', connX, 1068);

  const rowY = 1086;
  const rowH = 114;

  if (top3.length > 0) {
    const gap = 16;
    const cardCount = top3.length;
    const itemW = (connW - gap * (cardCount - 1)) / cardCount;
    const maxPts = Math.max(1, ...top3.map((r) => r.points));

    top3.forEach((rec, idx) => {
      const ix = connX + idx * (itemW + gap);
      const mostlyThree = rec.threeAssists > rec.twoAssists;
      const barColor = mostlyThree ? '#fbbf24' : '#2dd4bf';

      drawRoundedRect(ctx, ix, rowY, itemW, rowH, 16);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Glowing vertical left accent bar
      drawRoundedRect(ctx, ix + 12, rowY + 18, 5, rowH - 36, 3);
      ctx.fillStyle = barColor;
      ctx.fill();

      const label = [rec.bib, rec.lastName].filter(Boolean).join(' ');
      ctx.font = `800 22px ${fontDisplay}`;
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(label, ix + 28, rowY + 46, itemW - 42);

      ctx.font = `600 18.5px ${fontSans}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(
        `${rec.assists} AST  ·  ${rec.points} PTS`,
        ix + 28,
        rowY + 76,
        itemW - 42
      );

      // Subtle proportional progress track at bottom
      const trackX = ix + 28;
      const trackY = rowY + rowH - 18;
      const trackW = itemW - 44;
      drawRoundedRect(ctx, trackX, trackY, trackW, 5, 3);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fill();
      drawRoundedRect(
        ctx,
        trackX,
        trackY,
        Math.max(16, (rec.points / maxPts) * trackW),
        5,
        3
      );
      ctx.fillStyle = barColor;
      ctx.fill();
    });
  } else {
    drawRoundedRect(ctx, connX, rowY, connW, rowH, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.font = `600 21px ${fontDisplay}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `${data.assists} AST · ${data.turnovers} TO · ${data.points} PTS (${data.astToRatioLabel})`,
      CARD_WIDTH / 2,
      rowY + rowH / 2
    );
  }
  ctx.restore();

  // 6. FOOTER DIVIDER & ASSIST SPLITS
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(56, 1256);
  ctx.lineTo(CARD_WIDTH - 56, 1256);
  ctx.stroke();

  const footerParts: string[] = [];
  if (data.pairedAssists > 0) {
    footerParts.push(`${data.assistedTwoCount}× 2PT AST`);
    footerParts.push(`${data.assistedThreeCount}× 3PT AST`);
  } else {
    footerParts.push(`${data.assists} AST`);
    footerParts.push(`${data.turnovers} TO`);
  }
  if (data.teamScore > 0) {
    const sharePct = Math.round(
      data.assistedPoints > 0 ? data.totalCreatedSharePct : data.scoredSharePct
    );
    footerParts.push(
      `${sharePct}% OF TEAM PTS`
    );
  }

  ctx.font = `500 19.5px ${fontSans}`;
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(footerParts.join('  ·  '), 56, 1298, 650);

  const rightFooterText = data.gameDateLabel
    ? `basketball-austria  ·  ${data.gameDateLabel}`
    : 'basketball-austria';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(rightFooterText, CARD_WIDTH - 56, 1298, 310);
  const rfW = Math.min(310, ctx.measureText(rightFooterText).width);
  drawBasketballBadge(ctx, CARD_WIDTH - 56 - rfW - 18, 1298, 11, '#e13b2d');
  ctx.restore();
}

/**
 * Renders Paint & Glass ("2.5D Rim Pulse"):
 * Combines obsidian studio grid & dramatic violet portrait header
 * with 2.5D isometric dark hardwood paint (violet BLK pillars & OREB floor ripples)
 * and the Quarter Glass & Paint Pulse grouped bar chart.
 */
function renderPaintGlassRimPulseCard(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  options: RenderGameCardOptions
): void {
  const fontSans = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif";
  const fontDisplay = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";

  const violetRgb: [number, number, number] = [168, 85, 247]; // #a855f7
  const violetBrightRgb: [number, number, number] = [192, 132, 252]; // #c084fc
  const indigoRgb: [number, number, number] = [99, 102, 241]; // #6366f1
  const amberRgb: [number, number, number] = [251, 146, 60]; // #fb923c

  // 1. STUDIO BACKGROUND + ARCHITECTURAL GRID + VIOLET & AMBER AMBIENT LIGHTING (Option 2B)
  ctx.fillStyle = '#080a0f';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.026)';
  ctx.lineWidth = 1;
  for (let gx = 54; gx < CARD_WIDTH; gx += 54) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, CARD_HEIGHT);
    ctx.stroke();
  }
  for (let gy = 54; gy < CARD_HEIGHT; gy += 54) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(CARD_WIDTH, gy);
    ctx.stroke();
  }
  ctx.restore();

  const topGlow = ctx.createRadialGradient(200, 232, 20, 250, 248, 500);
  topGlow.addColorStop(0, rgba(violetRgb, 0.3));
  topGlow.addColorStop(0.55, rgba(violetRgb, 0.09));
  topGlow.addColorStop(1, 'rgba(8, 10, 15, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, 720);

  const hoopGlow = ctx.createRadialGradient(670, 520, 20, 650, 540, 420);
  hoopGlow.addColorStop(0, rgba(violetRgb, 0.16));
  hoopGlow.addColorStop(0.55, rgba(amberRgb, 0.07));
  hoopGlow.addColorStop(1, 'rgba(8, 10, 15, 0)');
  ctx.fillStyle = hoopGlow;
  ctx.fillRect(0, 240, CARD_WIDTH, 720);

  // 2. TOP LEAGUE & SCOREBOARD PILLS (Option 2B)
  const topY = 48;
  const pillH = 52;

  const winPrefix =
    data.isWin === true ? 'W · ' : data.isWin === false ? 'L · ' : '';
  const scoreText = `${winPrefix}${data.homeCode} ${data.homeScore} – ${data.awayScore} ${data.awayCode}`;
  ctx.font = `800 21.5px ${fontDisplay}`;
  const rightPillW = Math.min(400, ctx.measureText(scoreText).width + 52);
  const rightPillX = CARD_WIDTH - 56 - rightPillW;

  const leaguePillText = `${data.leagueLabel} · ${data.statusBadge}`;
  ctx.font = `600 20.5px ${fontSans}`;
  const maxLeftPillW = Math.max(240, rightPillX - 56 - 18);
  const leftPillW = Math.min(maxLeftPillW, ctx.measureText(leaguePillText).width + 74);

  drawRoundedRect(ctx, 56, topY, leftPillW, pillH, 26);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawBasketballBadge(ctx, 88, topY + pillH / 2, 13, '#e13b2d');
  ctx.fillStyle = '#d1d5db';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(leaguePillText, 112, topY + pillH / 2 + 1, leftPillW - 70);

  drawRoundedRect(ctx, rightPillX, topY, rightPillW, pillH, 26);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.065)';
  ctx.fill();
  ctx.strokeStyle =
    data.isWin === true
      ? 'rgba(74, 222, 128, 0.42)'
      : 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `800 21.5px ${fontDisplay}`;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.fillText(
    scoreText,
    rightPillX + rightPillW / 2,
    topY + pillH / 2 + 1,
    rightPillW - 28
  );

  // 3. DRAMATIC PLAYER SPOTLIGHT HEADER (Option 2B)
  const avatarCx = 160;
  const avatarCy = 232;
  const avatarR = 84;

  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR + 5, 0, Math.PI * 2);
  ctx.shadowColor = rgba(violetBrightRgb, 0.92);
  ctx.shadowBlur = 32;
  ctx.strokeStyle = '#c084fc';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR, 0, Math.PI * 2);
  ctx.clip();
  const avBg = ctx.createRadialGradient(avatarCx, avatarCy - 22, 10, avatarCx, avatarCy, avatarR + 10);
  avBg.addColorStop(0, '#2c223e');
  avBg.addColorStop(1, '#0e0c17');
  ctx.fillStyle = avBg;
  ctx.fillRect(avatarCx - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);

  if (options.portraitImage && options.portraitImage.naturalWidth > 0) {
    const img = options.portraitImage;
    const scale = Math.max((avatarR * 2) / img.naturalWidth, (avatarR * 2) / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    ctx.drawImage(img, avatarCx - drawW / 2, avatarCy - drawH * 0.42, drawW, drawH);
  } else {
    ctx.fillStyle = rgba(violetRgb, 0.2);
    ctx.fillRect(avatarCx - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 52px ${fontDisplay}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(data.bib || data.lastName.slice(0, 2).toUpperCase(), avatarCx, avatarCy + 3);
  }
  ctx.restore();

  const infoX = 284;
  const maxNameW = CARD_WIDTH - infoX - 56;
  const displayName = data.playerName.toUpperCase();
  const nameSize = fitFontSize(ctx, displayName, maxNameW, 56, 36, 800);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${nameSize}px ${fontDisplay}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(displayName, infoX, 198, maxNameW);

  const teamSub = [data.bib, data.teamName.toUpperCase(), 'PAINT & GLASS']
    .filter(Boolean)
    .join(' · ');
  ctx.font = `700 22px ${fontSans}`;
  ctx.fillStyle = '#c084fc';
  ctx.fillText(teamSub, infoX, 236, maxNameW);

  const statTokens: Array<{ text: string; color: string }> = [
    { text: `${data.points} PTS`, color: '#ffffff' },
    { text: `${data.rebounds} REB`, color: '#e9d5ff' },
  ];
  if (data.blocks > 0) {
    statTokens.push({ text: `${data.blocks} BLK`, color: '#c084fc' });
  } else if (data.steals > 0) {
    statTokens.push({ text: `${data.steals} STL`, color: '#38bdf8' });
  }
  if (data.efficiency != null) {
    statTokens.push({ text: `${data.efficiency} EFF`, color: '#fbbf24' });
  } else if (data.plusMinus != null) {
    statTokens.push({
      text: `${data.plusMinus > 0 ? '+' : ''}${data.plusMinus}`,
      color: data.plusMinus > 0 ? '#4ade80' : '#cbd5e1',
    });
  }

  let statFontSize = 33;
  for (const candidateSize of [33, 30, 27, 24]) {
    ctx.font = `800 ${candidateSize}px ${fontDisplay}`;
    const totalW =
      statTokens.reduce((acc, tok) => acc + ctx.measureText(tok.text).width, 0) +
      Math.max(0, statTokens.length - 1) * 32;
    if (totalW <= maxNameW) {
      statFontSize = candidateSize;
      break;
    }
    statFontSize = candidateSize;
  }

  let statX = infoX;
  const statY = 294;
  ctx.font = `800 ${statFontSize}px ${fontDisplay}`;
  statTokens.forEach((tok, idx) => {
    if (idx > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.fillRect(
        statX + 14,
        statY - Math.round(statFontSize * 0.76),
        2,
        Math.round(statFontSize * 0.82)
      );
      statX += 32;
    }
    ctx.fillStyle = tok.color;
    ctx.fillText(tok.text, statX, statY);
    statX += ctx.measureText(tok.text).width;
  });

  // 4. 2.5D ISOMETRIC DARK HARDWOOD PAINT + BLK PILLARS + OREB PULSES (Option 2C)
  const projPaint = (svgX: number, svgY: number, z = 0): [number, number] => {
    const cx = 540;
    const cy = 666;
    const x = (svgX - 75) / 75;
    const y = (svgY - 70) / 70;
    return [
      cx + x * 238 - y * 214,
      cy + x * 124 + y * 118 - z,
    ];
  };
  const tracePaintPoly = (pts: Array<[number, number, number?]>, close = false) => {
    if (!pts.length) return;
    ctx.beginPath();
    const [x0, y0] = projPaint(pts[0][0], pts[0][1], pts[0][2] ?? 0);
    ctx.moveTo(x0, y0);
    for (let i = 1; i < pts.length; i++) {
      const [xi, yi] = projPaint(pts[i][0], pts[i][1], pts[i][2] ?? 0);
      ctx.lineTo(xi, yi);
    }
    if (close) ctx.closePath();
  };

  // Floating hardwood slab & 3D bevel
  const cTL = projPaint(0, 0);
  const cTR = projPaint(150, 0);
  const cBR = projPaint(150, 140);
  const cBL = projPaint(0, 140);
  const slabThick = 14;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = 48;
  ctx.shadowOffsetY = 18;
  ctx.beginPath();
  ctx.moveTo(cTL[0], cTL[1]);
  ctx.lineTo(cTR[0], cTR[1]);
  ctx.lineTo(cBR[0], cBR[1] + slabThick);
  ctx.lineTo(cBL[0], cBL[1] + slabThick);
  ctx.closePath();
  ctx.fillStyle = '#090a10';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cBL[0], cBL[1]);
  ctx.lineTo(cBR[0], cBR[1]);
  ctx.lineTo(cBR[0], cBR[1] + slabThick);
  ctx.lineTo(cBL[0], cBL[1] + slabThick);
  ctx.closePath();
  ctx.fillStyle = '#11111a';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cBR[0], cBR[1]);
  ctx.lineTo(cTR[0], cTR[1]);
  ctx.lineTo(cTR[0], cTR[1] + slabThick);
  ctx.lineTo(cBR[0], cBR[1] + slabThick);
  ctx.closePath();
  ctx.fillStyle = '#1a1826';
  ctx.fill();
  ctx.restore();

  // Clipped dark stained hardwood planks + violet/amber key glow
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cTL[0], cTL[1]);
  ctx.lineTo(cTR[0], cTR[1]);
  ctx.lineTo(cBR[0], cBR[1]);
  ctx.lineTo(cBL[0], cBL[1]);
  ctx.closePath();
  ctx.clip();

  const floorGrad = ctx.createLinearGradient(cTL[0], cTL[1], cBR[0], cBR[1]);
  floorGrad.addColorStop(0, '#1e1918');
  floorGrad.addColorStop(0.5, '#171416');
  floorGrad.addColorStop(1, '#100f14');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(40, 380, CARD_WIDTH - 80, 560);

  const plankCount = 26;
  const stepX = 150 / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const x0 = i * stepX;
    const x1 = x0 + stepX;
    tracePaintPoly([[x0, 0], [x1, 0], [x1, 140], [x0, 140]], true);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.022)' : 'rgba(0, 0, 0, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.022)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  const [pCx, pCy] = projPaint(75, 30);
  const keyGlow = ctx.createRadialGradient(pCx, pCy, 10, pCx, pCy, 240);
  keyGlow.addColorStop(0, rgba(violetRgb, 0.2));
  keyGlow.addColorStop(0.6, rgba(amberRgb, 0.06));
  keyGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = keyGlow;
  ctx.fillRect(40, 380, CARD_WIDTH - 80, 560);
  ctx.restore();

  // Crisp glowing white FIBA lines
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  tracePaintPoly([[1, 1], [149, 1], [149, 139], [1, 139]], true);
  ctx.stroke();

  tracePaintPoly([[50.5, 1], [99.5, 1], [99.5, 58], [50.5, 58]], true);
  ctx.fillStyle = rgba(violetRgb, 0.12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(233, 213, 255, 0.55)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.lineWidth = 1.8;
  tracePaintPoly(sampleArc(75, 58, 18, 0, Math.PI, 36));
  ctx.stroke();
  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  tracePaintPoly(sampleArc(75, 58, 18, Math.PI, Math.PI * 2, 36));
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  tracePaintPoly(sampleArc(75, 15.75, 12.5, 0, Math.PI, 28));
  ctx.stroke();

  const sAng = Math.acos((141 - 75) / 67.5);
  tracePaintPoly([
    [141, 1, 0],
    ...sampleArc(75, 15.75, 67.5, sAng, Math.PI - sAng, 60, 0),
    [9, 1, 0],
  ]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 2;
  ctx.stroke();

  tracePaintPoly(sampleArc(75, 139, 18, Math.PI, Math.PI * 2, 32));
  ctx.stroke();
  ctx.restore();

  // Concentric indigo-violet OREB floor ripple on low block when reboundsOffensive > 0
  if (data.reboundsOffensive > 0) {
    const orebSpot: [number, number] = [94, 34];
    for (const [rad, alpha] of [
      [13, 0.22],
      [9, 0.42],
      [5.2, 0.78],
    ] as Array<[number, number]>) {
      ctx.save();
      ctx.shadowColor = rgba(indigoRgb, 0.85);
      ctx.shadowBlur = 14;
      tracePaintPoly(sampleArc(orebSpot[0], orebSpot[1], rad, 0, Math.PI * 2, 28, 0), true);
      ctx.strokeStyle = rgba(violetBrightRgb, alpha);
      ctx.lineWidth = rad === 5.2 ? 2.4 : 1.6;
      ctx.stroke();
      ctx.restore();
    }
    const [ox, oy] = projPaint(orebSpot[0], orebSpot[1], 0);
    const oLabel = `${data.reboundsOffensive} OREB`;
    ctx.save();
    ctx.font = `700 16px ${fontDisplay}`;
    const ow = ctx.measureText(oLabel).width + 24;
    const oh = 32;
    const oxBox = Math.min(CARD_WIDTH - 64 - ow, ox + 42);
    const oyBox = oy + 14;
    ctx.strokeStyle = rgba(violetBrightRgb, 0.55);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ox + 16, oy + 4);
    ctx.lineTo(oxBox, oyBox + oh / 2);
    ctx.stroke();

    drawRoundedRect(ctx, oxBox, oyBox, ow, oh, 10);
    ctx.fillStyle = 'rgba(18, 16, 32, 0.92)';
    ctx.fill();
    ctx.strokeStyle = rgba(violetBrightRgb, 0.52);
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = '#e9d5ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(oLabel, oxBox + ow / 2, oyBox + oh / 2 + 0.5);
    ctx.restore();
  }

  // Real shots plotted on the 2.5D hardwood (misses as X, makes as glowing amber-violet rings)
  for (const s of data.shots) {
    if (s.made) continue;
    const d = 2.6;
    const [x1, y1] = projPaint(s.svgX - d, s.svgY - d);
    const [x2, y2] = projPaint(s.svgX + d, s.svgY + d);
    const [x3, y3] = projPaint(s.svgX + d, s.svgY - d);
    const [x4, y4] = projPaint(s.svgX - d, s.svgY + d);
    ctx.save();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.moveTo(x3, y3);
    ctx.lineTo(x4, y4);
    ctx.stroke();
    ctx.restore();
  }

  for (const s of data.shots) {
    if (!s.made) continue;
    ctx.save();
    ctx.shadowColor = rgba(amberRgb, 0.9);
    ctx.shadowBlur = 16;
    tracePaintPoly(sampleArc(s.svgX, s.svgY, 3.8, 0, Math.PI * 2, 26, 0), true);
    ctx.fillStyle = rgba(violetRgb, 0.25);
    ctx.fill();
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 3;
    ctx.stroke();
    tracePaintPoly(sampleArc(s.svgX, s.svgY, 1.5, 0, Math.PI * 2, 18, 0), true);
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  // Rising vertical translucent violet energy pillars for rim blocks (Option 2C)
  if (data.blocks > 0) {
    const pillarSpots: Array<[number, number]> = [
      [62, 22],
      [86, 26],
      [67, 17],
      [82, 20],
      [75, 29],
    ];
    const count = Math.min(pillarSpots.length, data.blocks);
    for (let i = 0; i < count; i++) {
      const [pxSvg, pySvg] = pillarSpots[i];
      const [bx, by] = projPaint(pxSvg, pySvg, 0);
      const pillarH = 115 + (i % 2) * 24;
      const topY = by - pillarH;

      ctx.save();
      const beamGrad = ctx.createLinearGradient(bx, by, bx, topY);
      beamGrad.addColorStop(0, rgba(violetBrightRgb, 0.65));
      beamGrad.addColorStop(0.55, rgba(violetRgb, 0.34));
      beamGrad.addColorStop(1, rgba(violetRgb, 0));
      ctx.fillStyle = beamGrad;
      ctx.fillRect(bx - 7, topY, 14, pillarH);

      // Luminous central core filament
      const coreGrad = ctx.createLinearGradient(bx, by, bx, topY);
      coreGrad.addColorStop(0, 'rgba(243, 232, 255, 0.9)');
      coreGrad.addColorStop(0.6, rgba(violetBrightRgb, 0.45));
      coreGrad.addColorStop(1, 'rgba(192, 132, 252, 0)');
      ctx.fillStyle = coreGrad;
      ctx.fillRect(bx - 2, topY + 12, 4, pillarH - 12);

      // Floor launch ring
      tracePaintPoly(sampleArc(pxSvg, pySvg, 3.2, 0, Math.PI * 2, 20, 0), true);
      ctx.strokeStyle = rgba(violetBrightRgb, 0.85);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Crisp BLK badge anchored cleanly left of leftmost pillar (clear of backboard stanchion)
    const [refX, refY] = projPaint(62, 22, 84);
    const blkText = `${data.blocks} BLK`;
    ctx.save();
    ctx.font = `700 16px ${fontDisplay}`;
    const bw = ctx.measureText(blkText).width + 24;
    const bh = 32;
    const bxBox = Math.max(64, refX - bw - 56);
    const byBox = Math.max(384, refY - 16);
    ctx.strokeStyle = rgba(violetBrightRgb, 0.55);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(refX - 8, refY);
    ctx.lineTo(bxBox + bw, byBox + bh / 2);
    ctx.stroke();

    drawRoundedRect(ctx, bxBox, byBox, bw, bh, 10);
    ctx.fillStyle = 'rgba(24, 16, 40, 0.92)';
    ctx.fill();
    ctx.strokeStyle = rgba(violetBrightRgb, 0.58);
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = '#f3e8ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(blkText, bxBox + bw / 2, byBox + bh / 2 + 0.5);
    ctx.restore();
  }

  // 3D Glass Backboard, Stanchion, Net & Rim (matching projPaint coordinates)
  const RIM_Z = 92;
  const rimX = 75;
  const rimY = 15.2;
  const bbY = 11.5;

  ctx.save();
  const [bL, bLy] = projPaint(72.6, -5.5, 0);
  const [bR, bRy] = projPaint(77.4, -5.5, 0);
  const [tL, tLy] = projPaint(72.8, -5.5, RIM_Z + 34);
  const [tR, tRy] = projPaint(77.2, -5.5, RIM_Z + 34);
  const [armX, armY] = projPaint(75, bbY, RIM_Z + 20);

  ctx.beginPath();
  ctx.moveTo(bL, bLy);
  ctx.lineTo(tL, tLy);
  ctx.lineTo(tR, tRy);
  ctx.lineTo(bR, bRy);
  ctx.closePath();
  ctx.fillStyle = '#252938';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo((tL + tR) / 2, (tLy + tRy) / 2 + 5);
  ctx.lineTo(armX, armY);
  ctx.strokeStyle = '#3b4254';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.stroke();

  const bbBotZ = RIM_Z - 6;
  const bbTopZ = RIM_Z + 52;
  tracePaintPoly(
    [
      [65.5, bbY, bbBotZ],
      [84.5, bbY, bbBotZ],
      [84.5, bbY, bbTopZ],
      [65.5, bbY, bbTopZ],
    ],
    true
  );
  ctx.fillStyle = 'rgba(226, 232, 240, 0.12)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  tracePaintPoly(
    [
      [71.6, bbY, RIM_Z + 2],
      [78.4, bbY, RIM_Z + 2],
      [78.4, bbY, RIM_Z + 24],
      [71.6, bbY, RIM_Z + 24],
    ],
    true
  );
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const rPts = sampleArc(rimX, rimY, 3.1, 0, Math.PI * 2, 12, RIM_Z);
  const nPts = sampleArc(rimX, rimY, 1.85, 0, Math.PI * 2, 12, RIM_Z - 24);
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.44)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 12; i++) {
    const [tx, ty] = projPaint(rPts[i][0], rPts[i][1], rPts[i][2]);
    const [b1x, b1y] = projPaint(nPts[(i + 2) % 12][0], nPts[(i + 2) % 12][1], nPts[(i + 2) % 12][2]);
    const [b2x, b2y] = projPaint(nPts[(i + 10) % 12][0], nPts[(i + 10) % 12][1], nPts[(i + 10) % 12][2]);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(b1x, b1y);
    ctx.moveTo(tx, ty);
    ctx.lineTo(b2x, b2y);
    ctx.stroke();
  }

  ctx.shadowColor = 'rgba(249, 115, 22, 0.85)';
  ctx.shadowBlur = 12;
  tracePaintPoly(sampleArc(rimX, rimY, 3.1, 0, Math.PI * 2, 26, RIM_Z), true);
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.restore();

  // 5. QUARTER GLASS & PAINT PULSE CARD (Option 2C)
  const pulseX = 56;
  const pulseY = 948;
  const pulseW = CARD_WIDTH - 112; // 968
  const pulseH = 272;

  ctx.save();
  drawRoundedRect(ctx, pulseX, pulseY, pulseW, pulseH, 20);
  const pCardGrad = ctx.createLinearGradient(pulseX, pulseY, pulseX, pulseY + pulseH);
  pCardGrad.addColorStop(0, 'rgba(21, 20, 32, 0.92)');
  pCardGrad.addColorStop(1, 'rgba(12, 13, 20, 0.96)');
  ctx.fillStyle = pCardGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Header & Legend
  ctx.font = `700 17px ${fontSans}`;
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('QUARTER GLASS & PAINT PULSE', pulseX + 28, pulseY + 34);

  ctx.font = `600 14.5px ${fontSans}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fdba74';
  ctx.fillText('PAINT PTS', pulseX + pulseW - 28, pulseY + 34);
  const pwPaint = ctx.measureText('PAINT PTS').width;
  ctx.fillStyle = '#fb923c';
  ctx.beginPath();
  ctx.arc(pulseX + pulseW - 28 - pwPaint - 10, pulseY + 34, 4.5, 0, Math.PI * 2);
  ctx.fill();

  const xRebR = pulseX + pulseW - 28 - pwPaint - 30;
  ctx.fillStyle = '#d8b4fe';
  ctx.fillText('REB', xRebR, pulseY + 34);
  const pwReb = ctx.measureText('REB').width;
  ctx.fillStyle = '#a855f7';
  ctx.beginPath();
  ctx.arc(xRebR - pwReb - 10, pulseY + 34, 4.5, 0, Math.PI * 2);
  ctx.fill();

  const baseLineY = pulseY + 174;
  const maxBarH = 92;

  if (data.quarterPaintPulse.length > 0) {
    const qList = data.quarterPaintPulse;
    const maxVal = Math.max(
      4,
      ...qList.flatMap((q) => [q.rebounds, q.paintPoints])
    );
    const chartL = pulseX + 64;
    const chartW = pulseW - 128;
    const slotW = chartW / qList.length;
    const barW = Math.min(46, slotW * 0.24);
    const barGap = 8;

    // Subtle baseline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(chartL, baseLineY);
    ctx.lineTo(chartL + chartW, baseLineY);
    ctx.stroke();

    qList.forEach((q, idx) => {
      const centerX = chartL + slotW * idx + slotW / 2;
      const rebH = q.rebounds > 0 ? Math.max(12, (q.rebounds / maxVal) * maxBarH) : 4;
      const paintH = q.paintPoints > 0 ? Math.max(12, (q.paintPoints / maxVal) * maxBarH) : 4;

      const rebX = centerX - barGap / 2 - barW;
      const paintX = centerX + barGap / 2;

      // Rebound bar (violet)
      ctx.save();
      if (q.rebounds > 0) {
        ctx.shadowColor = rgba(violetRgb, 0.45);
        ctx.shadowBlur = 12;
      }
      drawRoundedRect(ctx, rebX, baseLineY - rebH, barW, rebH, 8);
      const rGrad = ctx.createLinearGradient(0, baseLineY - rebH, 0, baseLineY);
      rGrad.addColorStop(0, q.rebounds > 0 ? '#c084fc' : 'rgba(255,255,255,0.08)');
      rGrad.addColorStop(1, q.rebounds > 0 ? '#7c3aed' : 'rgba(255,255,255,0.04)');
      ctx.fillStyle = rGrad;
      ctx.fill();
      ctx.restore();

      // Paint points bar (amber)
      ctx.save();
      if (q.paintPoints > 0) {
        ctx.shadowColor = rgba(amberRgb, 0.45);
        ctx.shadowBlur = 12;
      }
      drawRoundedRect(ctx, paintX, baseLineY - paintH, barW, paintH, 8);
      const pGrad = ctx.createLinearGradient(0, baseLineY - paintH, 0, baseLineY);
      pGrad.addColorStop(0, q.paintPoints > 0 ? '#fde047' : 'rgba(255,255,255,0.08)');
      pGrad.addColorStop(1, q.paintPoints > 0 ? '#ea580c' : 'rgba(255,255,255,0.04)');
      ctx.fillStyle = pGrad;
      ctx.fill();
      ctx.restore();

      // Crisp numeric labels above non-zero bars
      ctx.font = `700 14.5px ${fontDisplay}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      if (q.rebounds > 0) {
        ctx.fillStyle = '#e9d5ff';
        ctx.fillText(String(q.rebounds), rebX + barW / 2, baseLineY - rebH - 6);
      }
      if (q.paintPoints > 0) {
        ctx.fillStyle = '#fed7aa';
        ctx.fillText(String(q.paintPoints), paintX + barW / 2, baseLineY - paintH - 6);
      }

      // Flame above peak quarter's taller bar
      if (q.isPeak) {
        const tallBarTop = baseLineY - Math.max(rebH, paintH);
        const flameX = q.paintPoints >= q.rebounds ? paintX + barW / 2 : rebX + barW / 2;
        drawFlameIcon(ctx, flameX, tallBarTop - 30, 19);
      }

      // Quarter label
      ctx.font = `600 16px ${fontSans}`;
      ctx.fillStyle = q.isPeak ? '#f8fafc' : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(q.label, centerX, baseLineY + 22);
    });
  } else {
    ctx.font = `600 18.5px ${fontSans}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      data.teamRebounds > 0
        ? `Controlled ${Math.round(data.reboundSharePct)}% of team glass (${data.rebounds} of ${data.teamRebounds} REB)`
        : `${data.rebounds} REB · ${data.pointsInThePaint} Paint PTS · ${data.stocks} Stocks`,
      CARD_WIDTH / 2,
      pulseY + 122
    );
  }

  // Bottom 4 Summary Chips inside Pulse Card
  const chips: Array<{ text: string; bg: string; border: string; color: string }> = [
    {
      text: `${data.reboundsOffensive} OFF REB`,
      bg: 'rgba(192, 132, 252, 0.12)',
      border: 'rgba(192, 132, 252, 0.35)',
      color: '#e9d5ff',
    },
    {
      text: `${data.reboundsDefensive} DEF REB`,
      bg: 'rgba(99, 102, 241, 0.12)',
      border: 'rgba(129, 140, 248, 0.35)',
      color: '#c7d2fe',
    },
    {
      text: `${data.pointsInThePaint} PAINT PTS`,
      bg: 'rgba(251, 146, 60, 0.14)',
      border: 'rgba(251, 146, 60, 0.4)',
      color: '#fed7aa',
    },
    {
      text: data.blocks > 0 ? `${data.blocks} BLK` : `${data.stocks} STOCKS`,
      bg: 'rgba(168, 85, 247, 0.14)',
      border: 'rgba(168, 85, 247, 0.4)',
      color: '#d8b4fe',
    },
  ];
  const chipGap = 12;
  const chipY = pulseY + pulseH - 52;
  const chipH = 36;
  const chipW = (pulseW - 56 - chipGap * 3) / 4;
  chips.forEach((ch, idx) => {
    const cx = pulseX + 28 + idx * (chipW + chipGap);
    drawRoundedRect(ctx, cx, chipY, chipW, chipH, 18);
    ctx.fillStyle = ch.bg;
    ctx.fill();
    ctx.strokeStyle = ch.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.font = `700 15.5px ${fontDisplay}`;
    ctx.fillStyle = ch.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch.text, cx + chipW / 2, chipY + chipH / 2 + 0.5, chipW - 14);
  });
  ctx.restore();

  // 6. STUDIO FOOTER & BRAND MARK
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(64, 1248);
  ctx.lineTo(CARD_WIDTH - 64, 1248);
  ctx.stroke();

  const footerParts = [`${data.fgMade}-${data.fgAtt} FG`];
  if (data.ftAtt > 0) footerParts.push(`${data.ftMade}-${data.ftAtt} FT`);
  if (data.foulsDrawn > 0) footerParts.push(`${data.foulsDrawn} Fouls Drawn`);
  if (data.isTripleDouble) footerParts.push('TRIPLE-DOUBLE');
  else if (data.isDoubleDouble) footerParts.push('DOUBLE-DOUBLE');
  else if (data.teamRebounds > 0) {
    footerParts.push(`${Math.round(data.reboundSharePct)}% Team REB`);
  }

  ctx.font = `600 19.5px ${fontSans}`;
  ctx.fillStyle = '#9ca3af';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(footerParts.join('  ·  '), 64, 1298, 770);

  const brandRightX = CARD_WIDTH - 64;
  ctx.textAlign = 'right';
  ctx.font = `800 17px ${fontDisplay}`;
  ctx.fillStyle = '#e5e7eb';
  ctx.fillText('BASKETBALL', brandRightX, 1288);
  ctx.font = `700 17px ${fontDisplay}`;
  ctx.fillStyle = '#9ca3af';
  ctx.fillText('AUSTRIA', brandRightX, 1308);

  drawBasketballBadge(ctx, brandRightX - 134, 1298, 17, '#e13b2d');
  ctx.restore();
}

/**
 * Renders a 1080x1350 (4:5) single-game share poster onto a Canvas:
 * - variant === 'takeover' (Game Takeover): 2D Broadcast Shot Map + Clutch Callout + Synced Game Flow
 * - variant === 'arcs' (Shot Cast): 2.5D Isometric Shot Arcs + Team Scoreboard Share Bar
 * - variant === 'floorGeneral' (Floor General): 2D Broadcast Dime Map + Top Connections
 * - variant === 'paintGlass' (Paint & Glass): Studio Portrait + 2.5D Rim Pulse & Quarter Glass Chart
 */
export function renderPlayerGameCard(
  canvas: HTMLCanvasElement,
  data: PlayerGameCardData,
  options: RenderGameCardOptions = {}
): void {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const variant = options.variant ?? 'takeover';
  if (variant === 'takeover') {
    renderGameTakeoverCard(ctx, data, options);
    return;
  }
  if (variant === 'floorGeneral') {
    renderFloorGeneralDimeMapCard(ctx, data, options);
    return;
  }
  if (variant === 'paintGlass') {
    renderPaintGlassRimPulseCard(ctx, data, options);
    return;
  }

  const fontSans = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif";
  const fontDisplay = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";

  const accentRgb = vividAccent(data.teamColor);
  const accentCss = rgba(accentRgb, 1);
  const goldRgb: [number, number, number] = [251, 191, 36]; // #fbbf24

  // =========================================================================
  // 1. STUDIO BACKGROUND + SUBTLE GRID + AMBIENT TEAM GLOW
  // =========================================================================
  ctx.fillStyle = '#080a0f';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle architectural dark studio grid
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.026)';
  ctx.lineWidth = 1;
  for (let gx = 54; gx < CARD_WIDTH; gx += 54) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, CARD_HEIGHT);
    ctx.stroke();
  }
  for (let gy = 54; gy < CARD_HEIGHT; gy += 54) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(CARD_WIDTH, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Warm ambient team-color rim lighting behind portrait & backboard
  const topGlow = ctx.createRadialGradient(210, 240, 20, 260, 260, 480);
  topGlow.addColorStop(0, rgba(accentRgb, 0.28));
  topGlow.addColorStop(0.55, rgba(accentRgb, 0.08));
  topGlow.addColorStop(1, 'rgba(8, 10, 15, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, 760);

  const hoopGlow = ctx.createRadialGradient(690, 520, 20, 660, 540, 430);
  hoopGlow.addColorStop(0, rgba(accentRgb, 0.16));
  hoopGlow.addColorStop(0.6, rgba(goldRgb, 0.05));
  hoopGlow.addColorStop(1, 'rgba(8, 10, 15, 0)');
  ctx.fillStyle = hoopGlow;
  ctx.fillRect(0, 220, CARD_WIDTH, 760);

  // =========================================================================
  // 2. TOP LEAGUE & SCOREBOARD BAR
  // =========================================================================
  const topY = 50;
  const pillH = 54;

  // Measure right scoreboard pill first so left league pill always leaves a clean gap
  const winPrefix =
    data.isWin === true ? 'W · ' : data.isWin === false ? 'L · ' : '';
  const scoreText = `${winPrefix}${data.homeCode} ${data.homeScore} – ${data.awayScore} ${data.awayCode}`;
  ctx.font = `800 22px ${fontDisplay}`;
  const scoreTextW = ctx.measureText(scoreText).width;
  const rightPillW = Math.min(400, scoreTextW + 52);
  const rightPillX = CARD_WIDTH - 56 - rightPillW;

  // Left league pill
  const leaguePillText = `${data.leagueLabel} · ${data.statusBadge}`;
  ctx.font = `600 21px ${fontSans}`;
  const leftTextW = ctx.measureText(leaguePillText).width;
  const maxLeftPillW = Math.max(240, rightPillX - 56 - 18);
  const leftPillW = Math.min(maxLeftPillW, leftTextW + 76);

  drawRoundedRect(ctx, 56, topY, leftPillW, pillH, 27);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawBasketballBadge(ctx, 88, topY + pillH / 2, 13, '#e13b2d');
  ctx.fillStyle = '#d1d5db';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(leaguePillText, 112, topY + pillH / 2 + 1, leftPillW - 72);

  // Right scoreboard pill
  drawRoundedRect(ctx, rightPillX, topY, rightPillW, pillH, 27);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.065)';
  ctx.fill();
  ctx.strokeStyle =
    data.isWin === true
      ? 'rgba(74, 222, 128, 0.35)'
      : 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `800 22px ${fontDisplay}`;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.fillText(
    scoreText,
    rightPillX + rightPillW / 2,
    topY + pillH / 2 + 1,
    rightPillW - 28
  );

  // =========================================================================
  // 3. DRAMATIC PLAYER SPOTLIGHT HEADER
  // =========================================================================
  const avatarCx = 160;
  const avatarCy = 242;
  const avatarR = 88;

  // Outer glowing team-color portrait ring
  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR + 5, 0, Math.PI * 2);
  ctx.shadowColor = rgba(accentRgb, 0.9);
  ctx.shadowBlur = 32;
  ctx.strokeStyle = accentCss;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();

  // Inner dark studio circle + portrait or jersey badge
  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR, 0, Math.PI * 2);
  ctx.clip();

  const avBg = ctx.createRadialGradient(
    avatarCx,
    avatarCy - 24,
    10,
    avatarCx,
    avatarCy,
    avatarR + 10
  );
  avBg.addColorStop(0, '#272b38');
  avBg.addColorStop(1, '#0e1017');
  ctx.fillStyle = avBg;
  ctx.fillRect(avatarCx - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);

  if (options.portraitImage && options.portraitImage.naturalWidth > 0) {
    const img = options.portraitImage;
    const scale = Math.max(
      (avatarR * 2) / img.naturalWidth,
      (avatarR * 2) / img.naturalHeight
    );
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const dx = avatarCx - drawW / 2;
    const dy = avatarCy - drawH * 0.42; // Bias slightly upward for headshots
    ctx.drawImage(img, dx, dy, drawW, drawH);
  } else {
    // Crisp studio jersey number fallback
    ctx.fillStyle = rgba(accentRgb, 0.16);
    ctx.fillRect(avatarCx - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 54px ${fontDisplay}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const badge = data.bib || data.lastName.slice(0, 2).toUpperCase();
    ctx.fillText(badge, avatarCx, avatarCy + 3);
  }
  ctx.restore();

  // Player Name, Team Subhead & Headline Stats
  const infoX = 286;
  const maxNameW = CARD_WIDTH - infoX - 56;
  const displayName = data.playerName.toUpperCase();
  const nameSize = fitFontSize(ctx, displayName, maxNameW, 60, 38, 800);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${nameSize}px ${fontDisplay}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(displayName, infoX, 206, maxNameW);

  // Subtitle: #3 · SWANS GMUNDEN
  const teamSub = [data.bib, data.teamName.toUpperCase()]
    .filter(Boolean)
    .join(' · ');
  ctx.font = `700 24px ${fontSans}`;
  ctx.fillStyle = accentCss;
  ctx.fillText(teamSub, infoX, 246, maxNameW);

  // Bold pipe-separated headline stat line: 28 PTS | 7 REB | 5 AST | +14
  const statTokens: Array<{ text: string; color?: string }> = [
    { text: `${data.points} PTS`, color: '#ffffff' },
    { text: `${data.rebounds} REB`, color: '#f1f5f9' },
    { text: `${data.assists} AST`, color: '#f1f5f9' },
  ];
  if (data.plusMinus != null) {
    statTokens.push({
      text: `${data.plusMinus > 0 ? '+' : ''}${data.plusMinus}`,
      color:
        data.plusMinus > 0
          ? '#4ade80'
          : data.plusMinus < 0
          ? '#f87171'
          : '#e2e8f0',
    });
  } else if (data.efficiency != null) {
    statTokens.push({ text: `${data.efficiency} EFF`, color: '#fbbf24' });
  }

  let statFontSize = 34;
  for (const candidateSize of [34, 31, 28, 25]) {
    ctx.font = `800 ${candidateSize}px ${fontDisplay}`;
    const totalW =
      statTokens.reduce((acc, tok) => acc + ctx.measureText(tok.text).width, 0) +
      Math.max(0, statTokens.length - 1) * 36;
    if (totalW <= maxNameW) {
      statFontSize = candidateSize;
      break;
    }
    statFontSize = candidateSize;
  }

  let statX = infoX;
  const statY = 304;
  ctx.font = `800 ${statFontSize}px ${fontDisplay}`;
  statTokens.forEach((tok, idx) => {
    if (idx > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.fillRect(statX + 16, statY - Math.round(statFontSize * 0.76), 2, Math.round(statFontSize * 0.82));
      statX += 36;
    }
    ctx.fillStyle = tok.color || '#ffffff';
    ctx.fillText(tok.text, statX, statY);
    statX += ctx.measureText(tok.text).width;
  });

  // =========================================================================
  // 4. 2.5D ISOMETRIC HARDWOOD COURT + SHOT ARCS + PAINT RINGS + MISSES
  // =========================================================================
  const RIM_Z = 96;
  drawIsometricCourt(ctx, accentRgb);

  const missedShots = data.shots.filter((s) => !s.made);
  const arcSelection = selectShotCastArcShots(data.shots);
  const { arcShots, ringShots, strategy, arcThreeCount, arcTwoCount, ringTwoCount } =
    arcSelection;

  // Layer 4a: Subtle muted X marks on hardwood for misses
  for (const s of missedShots) {
    drawFloorMiss(ctx, s.svgX, s.svgY);
  }

  // Layer 4b: Glowing isometric floor rings for un-arced made 2PT shots
  for (const s of ringShots) {
    drawFloorRing(
      ctx,
      s.svgX,
      s.svgY,
      3.5,
      '#fb923c',
      3.2,
      rgba(accentRgb, 0.95),
      rgba(accentRgb, 0.18)
    );
    drawFloorRing(ctx, s.svgX, s.svgY, 1.35, '#fef3c7', 1.8);
  }

  // Layer 4c: 3D Backboard, Stanchion, Net & Orange Rim
  draw3DHoopAndBackboard(ctx, RIM_Z);

  // Layer 4d: Luminous 3D Parabolic Shot Arcs curving into the rim
  // Sort back-to-front by distance so nearer arcs layer cleanly in front
  const sortedArcShots = [...arcShots].sort((a, b) => a.svgY - b.svgY);
  for (const s of sortedArcShots) {
    drawShotArc(ctx, s, RIM_Z, s.isThree ? goldRgb : accentRgb);
  }

  // Rim splash highlight when at least one arc enters the hoop
  if (sortedArcShots.length > 0) {
    const [rx, ry] = project3D(75, 15.2, RIM_Z);
    ctx.save();
    const splash = ctx.createRadialGradient(rx, ry, 2, rx, ry, 34);
    splash.addColorStop(0, 'rgba(254, 243, 199, 0.9)');
    splash.addColorStop(0.4, 'rgba(251, 191, 36, 0.35)');
    splash.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = splash;
    ctx.beginPath();
    ctx.arc(rx, ry, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Fallback message if a game has zero tracked coordinates for this player
  if (data.shots.length === 0) {
    ctx.save();
    ctx.font = `600 22px ${fontSans}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.textAlign = 'center';
    ctx.fillText('Shot coordinates unavailable for this fixture', 540, 710);
    ctx.restore();
  }

  // Minimalist court legend (bottom-right beneath court)
  let legendText = '';
  if (data.shots.length > 0) {
    if (strategy === 'threes') {
      legendText =
        ringTwoCount > 0
          ? `Arcs = Made 3PT (${data.trackedThreeMade}-${data.trackedThreeAtt}) · Rings = Made 2PT (${data.trackedTwoMade}-${data.trackedTwoAtt}) · × Miss`
          : `Arcs = Made 3PT (${data.trackedThreeMade}-${data.trackedThreeAtt}) · × Miss`;
    } else if (strategy === 'jumpers') {
      legendText =
        arcThreeCount > 0
          ? `Gold = 3PT (${data.trackedThreeMade}-${data.trackedThreeAtt}) · Arcs = Mid 2PT (${arcTwoCount}) · Rings = Rim (${ringTwoCount}) · × Miss`
          : `Arcs = Jumpers (${arcTwoCount}) · Rings = Rim (${ringTwoCount}) · × Miss`;
    } else if (arcThreeCount > 0 && arcTwoCount > 0) {
      legendText = `Gold = 3PT (${data.trackedThreeMade}-${data.trackedThreeAtt}) · Arcs = 2PT (${data.trackedTwoMade}-${data.trackedTwoAtt}) · × Miss`;
    } else if (arcTwoCount > 0) {
      legendText = `Arcs = Made 2PT (${data.trackedTwoMade}-${data.trackedTwoAtt}) · × Miss`;
    } else {
      legendText = `Arcs = Made 3PT (${data.trackedThreeMade}-${data.trackedThreeAtt}) · × Miss`;
    }
  }

  if (legendText) {
    ctx.save();
    ctx.font = `600 18px ${fontSans}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.68)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(legendText, CARD_WIDTH - 56, 1004, 620);
    ctx.restore();
  }

  // =========================================================================
  // 5. TEAM SCOREBOARD CONTRIBUTION BAR ("SHARE OF TEAM'S X POINTS")
  // =========================================================================
  const barX = 64;
  const barW = CARD_WIDTH - 128;
  const barY = 1120;
  const barH = 26;

  // Section header
  const teamShortDisplay =
    data.teamName.length <= 16
      ? data.teamName.toUpperCase()
      : data.teamCode.toUpperCase();
  const teamPossessive = teamShortDisplay.endsWith('S')
    ? `${teamShortDisplay}'`
    : `${teamShortDisplay}'S`;

  ctx.save();
  ctx.font = `800 22px ${fontDisplay}`;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(
    `SHARE OF ${teamPossessive} ${data.teamScore} POINTS`,
    CARD_WIDTH / 2,
    1052
  );

  // Compute arithmetically consistent rounded percentages summing to 100%
  const hasAssisted = data.assistedPoints > 0;
  const totalCreatedDisp =
    data.teamScore > 0 ? Math.round(data.totalCreatedSharePct) : 0;
  const scoredDisp =
    data.teamScore > 0 ? Math.min(totalCreatedDisp, Math.round(data.scoredSharePct)) : 0;
  const assistedDisp = hasAssisted ? Math.max(0, totalCreatedDisp - scoredDisp) : 0;
  const restDisp = data.teamScore > 0 ? Math.max(0, 100 - totalCreatedDisp) : 0;

  // Compute pixel segment widths
  const scoredW = Math.max(
    data.points > 0 ? 18 : 0,
    Math.round((data.scoredSharePct / 100) * barW)
  );
  const assistedW = hasAssisted
    ? Math.max(16, Math.round((data.assistedSharePct / 100) * barW))
    : 0;
  const clampedScoredW = Math.min(barW, scoredW);
  const clampedAssistedW = Math.min(barW - clampedScoredW, assistedW);
  const restW = Math.max(0, barW - clampedScoredW - clampedAssistedW);

  // Segment labels row directly above the bar
  const labelY = 1094;
  ctx.font = `600 19px ${fontSans}`;
  const shortLast =
    data.lastName.length > 13 ? `${data.lastName.slice(0, 12)}…` : data.lastName;

  // Left: Scored label
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(
    `${shortLast} Scored · ${data.points} PTS (${scoredDisp}%)`,
    barX,
    labelY,
    hasAssisted ? 340 : 480
  );

  // Middle: Assisted label (only when PBP paired assists exist)
  if (hasAssisted) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fcd34d';
    const astPrefix = data.isPartialAssistPair ? 'Assisted ≥' : 'Assisted · ';
    ctx.fillText(
      `${astPrefix}${data.assistedPoints} PTS (${assistedDisp}%)`,
      CARD_WIDTH / 2 + 12,
      labelY,
      280
    );
  }

  // Right: Rest of team label
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(
    `Rest of Team · ${data.restOfTeamPoints} PTS (${restDisp}%)`,
    barX + barW,
    labelY,
    hasAssisted ? 320 : 460
  );

  // Outer glossy bar track
  drawRoundedRect(ctx, barX - 2, barY - 2, barW + 4, barH + 4, barH / 2 + 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Clip inner segments to rounded capsule
  ctx.save();
  drawRoundedRect(ctx, barX, barY, barW, barH, barH / 2);
  ctx.clip();

  // Segment 3 background: Rest of Team
  ctx.fillStyle = '#232836';
  ctx.fillRect(barX, barY, barW, barH);

  // Segment 1: Player Scored (glowing team crimson/orange gradient)
  if (clampedScoredW > 0) {
    const sGrad = ctx.createLinearGradient(barX, barY, barX + clampedScoredW, barY);
    sGrad.addColorStop(0, rgba(accentRgb, 0.92));
    sGrad.addColorStop(1, '#fb923c');
    ctx.fillStyle = sGrad;
    ctx.fillRect(barX, barY, clampedScoredW, barH);
  }

  // Segment 2: Assisted by Player (warm golden gradient)
  if (clampedAssistedW > 0) {
    const gap = clampedScoredW > 0 ? 2 : 0;
    const aX = barX + clampedScoredW + gap;
    const aGrad = ctx.createLinearGradient(aX, barY, aX + clampedAssistedW, barY);
    aGrad.addColorStop(0, '#f59e0b');
    aGrad.addColorStop(1, '#fde047');
    ctx.fillStyle = aGrad;
    ctx.fillRect(aX, barY, Math.max(0, clampedAssistedW - gap), barH);
  }

  // Subtle top glass sheen across entire bar
  const sheen = ctx.createLinearGradient(barX, barY, barX, barY + barH);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
  sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.02)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
  ctx.fillStyle = sheen;
  ctx.fillRect(barX, barY, barW, barH);
  ctx.restore();

  // Small crisp anchor dots under each active segment center
  const drawTickDot = (cx: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, barY + barH / 2, 3.5, 0, Math.PI * 2);
    ctx.fill();
  };
  if (clampedScoredW > 28) drawTickDot(barX + clampedScoredW / 2, '#ffffff');
  if (clampedAssistedW > 24) {
    drawTickDot(barX + clampedScoredW + clampedAssistedW / 2, '#0b0c10');
  }
  if (restW > 60) {
    drawTickDot(barX + clampedScoredW + clampedAssistedW + restW / 2, 'rgba(255,255,255,0.45)');
  }

  // Punchline summary right beneath the bar
  const ppsPart = data.fgAtt > 0 ? ` · ${data.pps.toFixed(2)} PPS` : '';
  const summaryLine = hasAssisted
    ? `Directly created ${data.totalCreatedPoints} of ${data.teamScore} team points (${totalCreatedDisp}%)${ppsPart}`
    : `Scored ${data.points} of ${data.teamScore} team points (${scoredDisp}%)${ppsPart}`;

  ctx.font = `700 24px ${fontDisplay}`;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.fillText(summaryLine, CARD_WIDTH / 2, 1190);
  ctx.restore();

  // =========================================================================
  // 6. FOOTER DIVIDER, SHOOTING SPLITS & BRAND MARK
  // =========================================================================
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(64, 1246);
  ctx.lineTo(CARD_WIDTH - 64, 1246);
  ctx.stroke();

  const footerParts = [`${data.fgMade}-${data.fgAtt} FG`];
  if (data.fgAtt > 0) footerParts.push(`${data.efgPct.toFixed(1)}% eFG`);
  if (data.ftAtt > 0) footerParts.push(`${data.ftMade}-${data.ftAtt} FT`);
  if (data.pointsOverExpected != null) {
    footerParts.push(`${formatSignedNumber(data.pointsOverExpected, 1)} vs Exp`);
  }
  if (data.gameDateLabel) footerParts.push(data.gameDateLabel);

  ctx.font = `600 20px ${fontSans}`;
  ctx.fillStyle = '#9ca3af';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(footerParts.join('  ·  '), 64, 1296, 770);

  // Right brand mark
  const brandRightX = CARD_WIDTH - 64;
  ctx.textAlign = 'right';
  ctx.font = `800 17px ${fontDisplay}`;
  ctx.fillStyle = '#e5e7eb';
  ctx.fillText('BASKETBALL', brandRightX, 1286);
  ctx.font = `700 17px ${fontDisplay}`;
  ctx.fillStyle = '#9ca3af';
  ctx.fillText('AUSTRIA', brandRightX, 1306);

  drawBasketballBadge(ctx, brandRightX - 134, 1296, 17, '#e13b2d');
  ctx.restore();
}
