import {
  selectShotCastArcShots,
  type GameCardAssistedShot,
  type PlayerGameCardData,
} from './gameCardMetrics';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  computeShotArcApexBoost,
  distinctOpponentRgb,
  draw3DHoopAndBackboard,
  drawBasketballBadge,
  drawFlameIcon,
  drawFloorMiss,
  drawFloorRing,
  drawIsometricCourt,
  drawRoundedRect,
  drawTeamCrest,
  fitFontSize,
  project3D,
  rgba,
  sampleArc,
  vividAccent,
  type GameCardVariant,
  type RenderGameCardOptions,
} from './gameCardRenderer';
import { formatSignedNumber, type NormalizedShot } from './shotZones';

export const ANIMATED_CARD_DURATION_MS = 6500;

const SWEEP_START_SEC = 0.35;
const SWEEP_END_SEC = 3.75;
const CLUTCH_POWER = 1.35; // Brisk Q1–Q3, extra dramatic breathing room in Q4/OT
const RIM_Z = 96;

const FONT_SANS =
  "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif";
const FONT_DISPLAY =
  "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";

const GOLD_RGB: [number, number, number] = [251, 191, 36];

const TAKEOVER_COURT = {
  cardX: 56,
  cardY: 394,
  cardW: CARD_WIDTH - 112,
  cardH: 618,
  courtX: 94,
  courtY: 426,
  courtW: 892,
  courtH: 554,
};

const TAKEOVER_FLOW = {
  x: 56,
  w: CARD_WIDTH - 112,
  y: 1072,
  h: 114,
};

export interface AnimatedCardSession {
  readonly durationMs: number;
  readonly variant: GameCardVariant;
  renderFrame: (canvas: HTMLCanvasElement, timeMs: number) => void;
  renderFrameToContext: (ctx: CanvasRenderingContext2D, timeMs: number) => void;
  dispose: () => void;
}

interface TimedShot {
  shot: NormalizedShot;
  t: number;
  isClutch: boolean;
  isSpotlight: boolean;
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function win(t: number, start: number, end: number): number {
  return clamp01((t - start) / Math.max(0.0001, end - start));
}

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - clamp01(x), 3);
}

function easeOutQuart(x: number): number {
  return 1 - Math.pow(1 - clamp01(x), 4);
}

function easeInOutCubic(x: number): number {
  const c = clamp01(x);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutBack(x: number): number {
  const c = clamp01(x);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

function parseClockRemainingSec(clock?: string | null): number | null {
  if (!clock) return null;
  const trimmed = clock.trim();
  const mmss = trimmed.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (mmss) return Math.round(Number(mmss[1]) * 60 + Number(mmss[2]));
  const iso = trimmed.match(/^PT(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (iso && (iso[1] != null || iso[2] != null)) {
    return Math.round(Number(iso[1] || 0) * 60 + Number(iso[2] || 0));
  }
  return null;
}

/** Whether a card variant supports the live animated timeline & clip export */
export function supportsCardAnimation(
  variant: GameCardVariant
): variant is GameCardVariant {
  return (
    variant === 'takeover' ||
    variant === 'arcs' ||
    variant === 'floorGeneral' ||
    variant === 'paintGlass'
  );
}

function resolveSweepDurationSec(data: PlayerGameCardData): number {
  const flowTotal = Math.max(600, data.gameFlow.totalDuration || 2400);
  if (data.isLive && data.gameFlow.boundaries.length > 0) {
    const lastBoundaryEnd =
      data.gameFlow.boundaries[data.gameFlow.boundaries.length - 1].endT;
    if (lastBoundaryEnd > 0) {
      return Math.max(600, Math.min(flowTotal, lastBoundaryEnd));
    }
  }
  return flowTotal;
}

function resolveShotElapsedSec(
  shot: NormalizedShot,
  idx: number,
  totalShots: number,
  data: PlayerGameCardData,
  sweepDurationSec: number
): number {
  const direct = data.shotElapsedSec?.[shot.eventId];
  if (typeof direct === 'number' && Number.isFinite(direct)) {
    return Math.max(0, Math.min(sweepDurationSec, direct));
  }

  // Fallback: compute from period boundary + clock
  const boundary = data.gameFlow.boundaries.find((b) => b.periodId === shot.periodId);
  const rem = parseClockRemainingSec(shot.clock);
  if (boundary && rem != null) {
    const dur = Math.max(60, boundary.endT - boundary.startT);
    const elapsedInP = Math.max(0, Math.min(dur, dur - rem));
    return Math.max(0, Math.min(sweepDurationSec, boundary.startT + elapsedInP));
  }
  if (shot.periodId >= 1 && rem != null) {
    const isOt = shot.periodId > 4;
    const dur = isOt ? 300 : 600;
    const startT = isOt ? 2400 + (shot.periodId - 5) * 300 : (shot.periodId - 1) * 600;
    const elapsedInP = Math.max(0, Math.min(dur, dur - rem));
    return Math.max(0, Math.min(sweepDurationSec, startT + elapsedInP));
  }

  // Final fallback: smooth chronological spread across the active game window
  const frac = totalShots <= 1 ? 0.5 : (idx + 0.5) / totalShots;
  return sweepDurationSec * (0.06 + frac * 0.88);
}

function secToGameT(sec: number, sweepDurationSec: number): number {
  const u = win(sec, SWEEP_START_SEC, SWEEP_END_SEC);
  const frac = 1 - Math.pow(1 - u, CLUTCH_POWER);
  return frac * sweepDurationSec;
}

function gameTToSec(gt: number, sweepDurationSec: number): number {
  const frac = clamp01(gt / Math.max(1, sweepDurationSec));
  const u = 1 - Math.pow(1 - frac, 1 / CLUTCH_POWER);
  return SWEEP_START_SEC + u * (SWEEP_END_SEC - SWEEP_START_SEC);
}

function mapCourt2D(svgX: number, svgY: number): [number, number] {
  const c = TAKEOVER_COURT;
  return [
    c.courtX + (Math.max(0, Math.min(150, svgX)) / 150) * c.courtW,
    c.courtY + (Math.max(0, Math.min(140, svgY)) / 140) * c.courtH,
  ];
}

function sampleShotArcPoint(
  svgX: number,
  svgY: number,
  rimZ: number,
  t: number,
  isThree = true,
  extraLift = 0
): [number, number] {
  const rimX = 75;
  const rimY = 15.2;
  const apexBoost = computeShotArcApexBoost(svgX, svgY, isThree, extraLift);
  const x = svgX + (rimX - svgX) * t;
  const y = svgY + (rimY - svgY) * t;
  const z = rimZ * t + 4 * t * (1 - t) * apexBoost;
  return project3D(x, y, z);
}

function createOffscreenLayer(
  draw: (ctx: CanvasRenderingContext2D) => void
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  try {
    const off = document.createElement('canvas');
    off.width = CARD_WIDTH;
    off.height = CARD_HEIGHT;
    const ctx = off.getContext('2d');
    if (!ctx) return null;
    draw(ctx);
    return off;
  } catch {
    return null;
  }
}

// ===========================================================================
// TAKEOVER ANIMATED RENDERER (2D Broadcast Shot Map + Synced Game Flow)
// ===========================================================================
function drawTakeoverStaticBase(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  options: RenderGameCardOptions
): void {
  const accentRgb = vividAccent(data.teamColor);
  const accentCss = rgba(accentRgb, 1);
  const oppRgb = distinctOpponentRgb(accentRgb, data.oppColor);
  const homeRgb = data.isHome ? accentRgb : oppRgb;
  const awayRgb = data.isHome ? oppRgb : accentRgb;

  // 1. Background + radial glows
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

  // 2. Top Scoreboard Capsule + Impact Pill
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

  ctx.font = `600 19px ${FONT_SANS}`;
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

  ctx.font = `700 34px ${FONT_DISPLAY}`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.textAlign = 'center';
  ctx.fillText('—', CARD_WIDTH / 2, scoreRowY);

  ctx.font = `800 54px ${FONT_DISPLAY}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = awayWon ? '#cbd5e1' : '#ffffff';
  ctx.fillText(String(data.homeScore), CARD_WIDTH / 2 - 28, scoreRowY + 2, 106);

  ctx.textAlign = 'left';
  ctx.fillStyle = homeWon ? '#cbd5e1' : '#ffffff';
  ctx.fillText(String(data.awayScore), CARD_WIDTH / 2 + 28, scoreRowY + 2, 106);

  ctx.font = `800 28px ${FONT_DISPLAY}`;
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
  ctx.font = `700 18.5px ${FONT_SANS}`;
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

  // 3. Player Identity Row (Hero PTS value is rendered dynamically!)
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
    ctx.font = `800 34px ${FONT_DISPLAY}`;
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
  ctx.font = `800 ${nameSize}px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(upperName, nameX, 308, maxNameW);

  const metaSub = [data.teamName, data.bib, data.position, data.minutesCompact]
    .filter(Boolean)
    .join('  ·  ');
  ctx.font = `500 20px ${FONT_SANS}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(metaSub, nameX, 344, maxNameW);

  const rightX = CARD_WIDTH - 56;
  const rightSubParts = [`${data.rebounds} REB`, `${data.assists} AST`];
  if (data.fgAtt > 0) {
    rightSubParts.push(`${data.efgPct.toFixed(1)}% eFG`);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(rightSubParts.join('  ·  '), rightX, 346, 310);
  ctx.restore();

  // 4. 2D Broadcast Half-Court Panel
  const { cardX, cardY, cardW, cardH, courtX, courtY, courtW, courtH } = TAKEOVER_COURT;
  const traceCourtPts = (pts: Array<[number, number, number?]>, close = false) => {
    if (!pts.length) return;
    ctx.beginPath();
    const [x0, y0] = mapCourt2D(pts[0][0], pts[0][1]);
    ctx.moveTo(x0, y0);
    for (let i = 1; i < pts.length; i++) {
      const [xi, yi] = mapCourt2D(pts[i][0], pts[i][1]);
      ctx.lineTo(xi, yi);
    }
    if (close) ctx.closePath();
  };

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

  const [rimPx, rimPy] = mapCourt2D(75, 18);
  const paintSpotlight = ctx.createRadialGradient(rimPx, rimPy + 36, 12, rimPx, rimPy + 45, 220);
  paintSpotlight.addColorStop(0, rgba(accentRgb, 0.16));
  paintSpotlight.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = paintSpotlight;
  ctx.fillRect(courtX, courtY, courtW, courtH);

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeRect(courtX, courtY, courtW, courtH);

  const [keyL, keyT] = mapCourt2D(50.5, 0);
  const [keyR, keyB] = mapCourt2D(99.5, 58);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.fillRect(keyL, keyT, keyR - keyL, keyB - keyT);
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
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
  const threePts: Array<[number, number, number]> = [
    [141, 0, 0],
    ...sampleArc(75, 15.75, 67.5, startAngle, endAngle, 72, 0),
    [9, 0, 0],
  ];
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.46)';
  ctx.lineWidth = 2.8;
  traceCourtPts(threePts);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.36)';
  ctx.lineWidth = 2.4;
  traceCourtPts(sampleArc(75, 140, 18, Math.PI, Math.PI * 2, 44));
  ctx.stroke();

  const [bbL, bbY] = mapCourt2D(66, 11.5);
  const [bbR] = mapCourt2D(84, 11.5);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(bbL, bbY);
  ctx.lineTo(bbR, bbY);
  ctx.stroke();

  const [hoopX, hoopY] = mapCourt2D(75, 16);
  ctx.save();
  ctx.shadowColor = 'rgba(249, 115, 22, 0.85)';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.arc(hoopX, hoopY, 13.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  if (data.shots.length === 0) {
    ctx.save();
    ctx.font = `600 21px ${FONT_SANS}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      'Shot coordinates unavailable for this fixture',
      CARD_WIDTH / 2,
      cardY + cardH / 2
    );
    ctx.restore();
  }
  ctx.restore();

  // 5. Game Flow Outer Frame & Labels
  const f = TAKEOVER_FLOW;
  const flowMidY = f.y + f.h / 2;
  const flow = data.gameFlow;

  if (flow.points.length >= 2) {
    const scaleX = (t: number) =>
      f.x + 12 + (Math.max(0, Math.min(flow.totalDuration, t)) / flow.totalDuration) * (f.w - 24);

    ctx.save();
    ctx.font = `600 18.5px ${FONT_SANS}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const b of flow.boundaries) {
      const midX = (scaleX(b.startT) + scaleX(b.endT)) / 2;
      ctx.fillText(b.label, midX, f.y - 14);
    }
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, f.x, f.y, f.w, f.h, 14);
    ctx.fillStyle = '#0a0d14';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    drawRoundedRect(ctx, f.x, f.y, f.w, f.h, 14);
    ctx.clip();

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 5]);
    for (const b of flow.boundaries) {
      if (b.startT <= 0) continue;
      const bx = scaleX(b.startT);
      ctx.beginPath();
      ctx.moveTo(bx, f.y + 6);
      ctx.lineTo(bx, f.y + f.h - 6);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(f.x, flowMidY);
    ctx.lineTo(f.x + f.w, flowMidY);
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.save();
    drawRoundedRect(ctx, f.x, f.y, f.w, f.h, 14);
    ctx.fillStyle = '#0a0d14';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.font = `600 19px ${FONT_SANS}`;
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Game flow timeline unavailable for this fixture', CARD_WIDTH / 2, flowMidY);
    ctx.restore();
  }

  // 6. Footer divider & brand mark
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(56, 1266);
  ctx.lineTo(CARD_WIDTH - 56, 1266);
  ctx.stroke();

  const rightFooterText = data.gameDateLabel
    ? `basketball-austria  ·  ${data.gameDateLabel}`
    : 'basketball-austria';
  ctx.font = `500 19.5px ${FONT_SANS}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(rightFooterText, CARD_WIDTH - 56, 1304, 310);
  const rfW = Math.min(310, ctx.measureText(rightFooterText).width);
  drawBasketballBadge(ctx, CARD_WIDTH - 56 - rfW - 18, 1304, 11, '#e13b2d');
  ctx.restore();
}

function drawTakeoverDynamicFrame(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  timedShots: TimedShot[],
  sweepDurationSec: number,
  ms: number
): void {
  const sec = ms / 1000;
  const accentRgb = vividAccent(data.teamColor);
  const accentCss = rgba(accentRgb, 1);
  const oppRgb = distinctOpponentRgb(accentRgb, data.oppColor);
  const oppCss = rgba(oppRgb, 1);

  const sweepU = win(sec, SWEEP_START_SEC, SWEEP_END_SEC);
  const currentGameT = secToGameT(sec, sweepDurationSec);
  const flow = data.gameFlow;
  const f = TAKEOVER_FLOW;
  const flowMidY = f.y + f.h / 2;
  const flowDuration = Math.max(600, flow.totalDuration || sweepDurationSec);
  const scaleX = (t: number) =>
    f.x + 12 + (Math.max(0, Math.min(flowDuration, t)) / flowDuration) * (f.w - 24);
  const maxAbs = Math.max(8, flow.maxTeamLead, flow.maxOppLead);
  const halfSpan = f.h / 2 - 14;
  const scaleY = (m: number) =>
    Math.max(f.y + 12, Math.min(f.y + f.h - 12, flowMidY - (m / maxAbs) * halfSpan));

  // Live points & per-period counts synced to scoring pins
  let livePts = 0;
  const liveQuarterPts = new Map<number, number>();
  let lastScoreFlash = 0;
  const hotPeriod = data.quarterPoints.find((q) => q.isHot)?.periodId ?? null;
  let hotIgniteSec: number | null = null;

  if (flow.scoringPins.length > 0) {
    for (const pin of flow.scoringPins) {
      const prevQ = liveQuarterPts.get(pin.periodId) || 0;
      const nextQ = prevQ + pin.points;
      if (hotPeriod === pin.periodId && prevQ < 8 && nextQ >= 8 && hotIgniteSec == null) {
        hotIgniteSec = gameTToSec(pin.t, sweepDurationSec);
      }
      if (currentGameT >= pin.t) {
        livePts += pin.points;
        liveQuarterPts.set(pin.periodId, nextQ);
        const age = sec - gameTToSec(pin.t, sweepDurationSec);
        if (age >= 0 && age < 0.28) {
          lastScoreFlash = Math.max(lastScoreFlash, 1 - age / 0.28);
        }
      }
    }
    // Reconcile to exact official box score once the sweep completes
    if (sweepU >= 0.999) {
      livePts = data.points;
      for (const q of data.quarterPoints) {
        liveQuarterPts.set(q.periodId, q.points);
      }
    }
  } else {
    livePts = Math.round(data.points * easeOutCubic(sweepU));
    for (const q of data.quarterPoints) {
      liveQuarterPts.set(q.periodId, Math.round(q.points * easeOutCubic(sweepU)));
    }
  }

  // Dynamic Hero PTS Counter
  const rightX = CARD_WIDTH - 56;
  ctx.save();
  ctx.font = `700 26px ${FONT_DISPLAY}`;
  const ptsUnitW = ctx.measureText('PTS').width;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('PTS', rightX, 310);

  const popScale = 1 + lastScoreFlash * 0.085;
  ctx.translate(rightX - ptsUnitW - 10, 312);
  ctx.scale(popScale, popScale);
  ctx.font = `800 62px ${FONT_DISPLAY}`;
  ctx.shadowColor = lastScoreFlash > 0.05 ? rgba(accentRgb, lastScoreFlash * 0.85) : 'transparent';
  ctx.shadowBlur = 18 * lastScoreFlash;
  ctx.fillStyle = lastScoreFlash > 0.35 ? '#fef3c7' : '#ffffff';
  ctx.fillText(String(livePts), 0, 0);
  ctx.restore();

  // Q4/OT Clutch Legend fades in when Q4 starts (only when clutch makes exist)
  const hasClutchMakes = timedShots.some((s) => s.shot.made && s.isClutch);
  if (hasClutchMakes) {
    const q4Boundary = flow.boundaries.find((b) => b.periodId >= 4);
    const q4StartT = q4Boundary ? q4Boundary.startT : 1800;
    const q4StartSec = gameTToSec(Math.min(q4StartT, sweepDurationSec), sweepDurationSec);
    const clutchLegendAlpha = easeOutCubic(win(sec, q4StartSec, q4StartSec + 0.35));
    if (clutchLegendAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = clutchLegendAlpha;
      const legY = TAKEOVER_COURT.courtY + 20;
      const legRight = TAKEOVER_COURT.courtX + TAKEOVER_COURT.courtW - 14;
      ctx.font = `600 14.5px ${FONT_SANS}`;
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
  }

  // Missed shots
  for (const item of timedShots) {
    if (item.shot.made) continue;
    const hitSec = gameTToSec(item.t, sweepDurationSec);
    const u = easeOutCubic(win(sec, hitSec, hitSec + 0.24));
    if (u <= 0) continue;
    const [mx, my] = mapCourt2D(item.shot.svgX, item.shot.svgY);
    const arm = 8.5 * (0.6 + 0.4 * u);
    ctx.save();
    ctx.globalAlpha = u;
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

  // Made shots (Q1-Q3 first, clutch & spotlight on top)
  const madeOrdered = timedShots
    .filter((item) => item.shot.made)
    .sort((a, b) => {
      const aRank = a.isSpotlight ? 2 : a.isClutch ? 1 : 0;
      const bRank = b.isSpotlight ? 2 : b.isClutch ? 1 : 0;
      return aRank - bRank;
    });

  for (const item of madeOrdered) {
    const hitSec = gameTToSec(item.t, sweepDurationSec);
    const age = sec - hitSec;
    if (age < 0) continue;
    const popU = easeOutBack(clamp01(age / 0.32));
    const [sx, sy] = mapCourt2D(item.shot.svgX, item.shot.svgY);

    if (age < 0.6) {
      const rU = easeOutQuart(age / 0.6);
      ctx.save();
      ctx.strokeStyle = item.isClutch
        ? rgba(GOLD_RGB, (1 - rU) * 0.92)
        : rgba(accentRgb, (1 - rU) * 0.85);
      ctx.lineWidth = (item.isSpotlight ? 3.8 : 3) * (1 - rU * 0.5);
      ctx.beginPath();
      ctx.arc(
        sx,
        sy,
        12 + rU * (item.isSpotlight ? 58 : item.isClutch ? 44 : 32),
        0,
        Math.PI * 2
      );
      ctx.stroke();
      ctx.restore();
    }

    if (item.isClutch || item.isSpotlight) {
      const breathe = 1 + 0.065 * Math.sin(age * 4.8);
      const ringR = 20.5 * clamp01(popU) * breathe;
      ctx.save();
      ctx.shadowColor = item.isClutch
        ? 'rgba(251, 191, 36, 0.9)'
        : 'rgba(254, 240, 138, 0.75)';
      ctx.shadowBlur = item.isSpotlight ? 20 : 16;
      ctx.strokeStyle = item.isClutch ? '#fbbf24' : 'rgba(253, 224, 71, 0.85)';
      ctx.lineWidth = item.isSpotlight ? 3.6 : 3.0;
      ctx.beginPath();
      ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const orbR = Math.max(0.5, 12.2 * popU);
    ctx.save();
    ctx.shadowColor = rgba(accentRgb, 0.92);
    ctx.shadowBlur = 22;
    const orbGrad = ctx.createRadialGradient(
      sx - 3,
      sy - 3,
      1.5,
      sx,
      sy,
      Math.max(2, orbR + 1)
    );
    orbGrad.addColorStop(0, '#fed7aa');
    orbGrad.addColorStop(0.35, '#fb923c');
    orbGrad.addColorStop(1, accentCss);
    ctx.fillStyle = orbGrad;
    ctx.beginPath();
    ctx.arc(sx, sy, orbR, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(254, 243, 199, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  // Spotlight Callout Pill springs in after the spotlight shot (or sweep end)
  if (data.spotlightShot && data.spotlightShot.calloutText) {
    const spotT =
      data.spotlightShot.t ??
      timedShots.find((s) => s.isSpotlight)?.t ??
      sweepDurationSec * 0.92;
    const spotHitSec = gameTToSec(spotT, sweepDurationSec);
    const pillStartSec = Math.max(spotHitSec + 0.3, SWEEP_END_SEC - 0.15);
    const pillU = win(sec, pillStartSec, pillStartSec + 0.62);
    if (pillU > 0) {
      const stemU = easeOutCubic(clamp01(pillU / 0.4));
      const boxU = easeOutBack(clamp01((pillU - 0.22) / 0.78));
      const [sx, sy] = mapCourt2D(data.spotlightShot.svgX, data.spotlightShot.svgY);
      const text = data.spotlightShot.calloutText;

      ctx.save();
      ctx.font = `600 18.5px ${FONT_SANS}`;
      const textW = ctx.measureText(text).width;
      const pillW = Math.min(440, Math.max(220, textW + 40));
      const pillH = 44;

      const placeBelow = sy < TAKEOVER_COURT.courtY + TAKEOVER_COURT.courtH * 0.68;
      const pillX = Math.max(
        TAKEOVER_COURT.courtX + 16,
        Math.min(TAKEOVER_COURT.courtX + TAKEOVER_COURT.courtW - pillW - 16, sx - pillW / 2)
      );
      const pillY = placeBelow
        ? Math.min(TAKEOVER_COURT.courtY + TAKEOVER_COURT.courtH - pillH - 16, sy + 52)
        : Math.max(TAKEOVER_COURT.courtY + 18, sy - 52 - pillH);

      const stemStartY = placeBelow ? sy + 22 : sy - 22;
      const stemEndY = placeBelow ? pillY : pillY + pillH;
      const stemX = Math.max(pillX + 20, Math.min(pillX + pillW - 20, sx));

      ctx.strokeStyle = data.spotlightShot.isClutch
        ? 'rgba(251, 191, 36, 0.55)'
        : 'rgba(226, 232, 240, 0.42)';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(sx, stemStartY);
      ctx.lineTo(
        sx + (stemX - sx) * stemU,
        stemStartY + (stemEndY - stemStartY) * stemU
      );
      ctx.stroke();

      if (boxU > 0.01) {
        const cx = pillX + pillW / 2;
        const cy = pillY + pillH / 2;
        ctx.translate(cx, cy);
        ctx.scale(0.85 + 0.15 * boxU, 0.85 + 0.15 * boxU);
        ctx.globalAlpha = clamp01(boxU);
        ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
        drawRoundedRect(ctx, -pillW / 2, -pillH / 2, pillW, pillH, 16);
        ctx.fillStyle = 'rgba(17, 22, 33, 0.94)';
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.strokeStyle = data.spotlightShot.isClutch
          ? 'rgba(251, 191, 36, 0.52)'
          : 'rgba(255, 255, 255, 0.24)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, 0, 1, pillW - 24);
      }
      ctx.restore();
    }
  }

  // Game Flow Stepped Area + Line revealed up to playhead
  if (flow.points.length >= 2 && sweepU > 0.002) {
    const playheadX = scaleX(currentGameT);
    const pts = flow.points;
    const traceStepLine = () => {
      ctx.beginPath();
      ctx.moveTo(scaleX(pts[0].t), scaleY(pts[0].margin));
      for (let i = 1; i < pts.length; i++) {
        const prevY = scaleY(pts[i - 1].margin);
        const curX = scaleX(pts[i].t);
        const curY = scaleY(pts[i].margin);
        ctx.lineTo(curX, prevY);
        ctx.lineTo(curX, curY);
      }
    };
    const traceStepArea = () => {
      traceStepLine();
      ctx.lineTo(scaleX(pts[pts.length - 1].t), flowMidY);
      ctx.lineTo(scaleX(pts[0].t), flowMidY);
      ctx.closePath();
    };

    ctx.save();
    drawRoundedRect(ctx, f.x, f.y, f.w, f.h, 14);
    ctx.clip();

    ctx.beginPath();
    ctx.rect(
      f.x,
      f.y,
      sweepU >= 0.999 ? f.w : Math.max(0, playheadX - f.x + 2),
      f.h
    );
    ctx.clip();

    ctx.save();
    ctx.beginPath();
    ctx.rect(f.x, f.y, f.w, flowMidY - f.y);
    ctx.clip();
    const posGrad = ctx.createLinearGradient(0, f.y, 0, flowMidY);
    posGrad.addColorStop(0, rgba(accentRgb, 0.44));
    posGrad.addColorStop(1, rgba(accentRgb, 0.06));
    traceStepArea();
    ctx.fillStyle = posGrad;
    ctx.fill();
    traceStepLine();
    ctx.strokeStyle = accentCss;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(f.x, flowMidY, f.w, f.y + f.h - flowMidY);
    ctx.clip();
    const negGrad = ctx.createLinearGradient(0, flowMidY, 0, f.y + f.h);
    negGrad.addColorStop(0, rgba(oppRgb, 0.06));
    negGrad.addColorStop(1, rgba(oppRgb, 0.44));
    traceStepArea();
    ctx.fillStyle = negGrad;
    ctx.fill();
    traceStepLine();
    ctx.strokeStyle = oppCss;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.restore();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, f.x, f.y, f.w, f.h, 14);
    ctx.clip();
    for (const pin of flow.scoringPins) {
      if (currentGameT < pin.t && sweepU < 0.999) continue;
      const hitSec = gameTToSec(pin.t, sweepDurationSec);
      const pU = easeOutBack(clamp01((sec - hitSec) / 0.25));
      const px = scaleX(pin.t);
      const py = scaleY(pin.margin);

      if (pin.isClutch) {
        ctx.save();
        ctx.shadowColor = 'rgba(251, 191, 36, 0.85)';
        ctx.shadowBlur = 14;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(px, py, 14.5 * clamp01(pU), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.shadowColor = 'rgba(254, 240, 138, 0.92)';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#fffbeb';
      ctx.beginPath();
      ctx.arc(px, py, (pin.isClutch ? 7.8 : 7) * Math.max(0.1, pU), 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    const beamAlpha =
      sweepU < 0.999 ? 0.85 : Math.max(0, 1 - (sec - SWEEP_END_SEC) / 0.35);
    if (beamAlpha > 0.01) {
      let curMargin = 0;
      for (let i = 0; i < pts.length; i++) {
        if (pts[i].t <= currentGameT) curMargin = pts[i].margin;
      }
      ctx.save();
      ctx.strokeStyle = `rgba(254, 243, 199, ${beamAlpha * 0.55})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(playheadX, f.y + 4);
      ctx.lineTo(playheadX, f.y + f.h - 4);
      ctx.stroke();

      ctx.shadowColor = 'rgba(254, 243, 199, 0.95)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = `rgba(255, 255, 255, ${beamAlpha})`;
      ctx.beginPath();
      ctx.arc(playheadX, scaleY(curMargin), 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // Quarter Burst Strip
  const burstY = 1230;
  ctx.save();
  if (data.quarterPoints.length > 0) {
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const isDenseOt = data.quarterPoints.length > 4;
    const lblSize = isDenseOt ? 19 : 22;
    const valSize = isDenseOt ? 20 : 23;
    const sep = isDenseOt ? '  ·  ' : '   ·   ';
    ctx.font = `600 ${lblSize}px ${FONT_SANS}`;
    const sepW = ctx.measureText(sep).width;

    const segments = data.quarterPoints.map((q) => {
      const valNum = liveQuarterPts.get(q.periodId) || 0;
      const lbl = `${q.label}: `;
      const val = String(valNum);
      ctx.font = `500 ${lblSize}px ${FONT_SANS}`;
      const lblW = ctx.measureText(lbl).width;
      ctx.font = `800 ${valSize}px ${FONT_DISPLAY}`;
      const valW = ctx.measureText(String(q.points)).width;
      const flameW = q.isHot ? 26 : 0;
      const boundary = flow.boundaries.find((b) => b.periodId === q.periodId);
      const startT = boundary ? boundary.startT : (q.periodId - 1) * 600;
      return { q, valNum, lbl, val, lblW, valW, flameW, startT, totalW: lblW + valW + flameW };
    });

    const rowTotalW =
      segments.reduce((acc, seg) => acc + seg.totalW, 0) +
      Math.max(0, segments.length - 1) * sepW;
    let curX = Math.max(56, (CARD_WIDTH - rowTotalW) / 2);

    segments.forEach((seg, idx) => {
      if (idx > 0) {
        ctx.font = `600 ${lblSize}px ${FONT_SANS}`;
        ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.fillText(sep, curX, burstY);
        curX += sepW;
      }
      const qStarted = (currentGameT >= seg.startT && sec >= SWEEP_START_SEC) || sweepU >= 0.999;
      ctx.font = `500 ${lblSize}px ${FONT_SANS}`;
      ctx.fillStyle = qStarted ? '#94a3b8' : 'rgba(148, 163, 184, 0.35)';
      ctx.fillText(seg.lbl, curX, burstY);
      curX += seg.lblW;

      const flameHot = seg.q.isHot && seg.valNum >= 8;
      ctx.font = `800 ${valSize}px ${FONT_DISPLAY}`;
      ctx.fillStyle = flameHot
        ? '#fef3c7'
        : qStarted
        ? '#f8fafc'
        : 'rgba(248, 250, 252, 0.32)';
      ctx.fillText(seg.val, curX, burstY);
      curX += seg.valW;

      if (seg.q.isHot) {
        if (flameHot) {
          const igniteBase = hotIgniteSec ?? gameTToSec(seg.startT + 300, sweepDurationSec);
          const igniteU = easeOutBack(clamp01((sec - igniteBase) / 0.32));
          const flicker = 1 + 0.08 * Math.sin(sec * 11);
          drawFlameIcon(
            ctx,
            curX + 13,
            burstY - 1,
            isDenseOt ? 19 : 22,
            Math.max(0.1, igniteU * flicker),
            1 + 0.25 * Math.sin(sec * 8)
          );
        }
        curX += seg.flameW;
      }
    });
  } else {
    const ppsPart = data.fgAtt > 0 ? ` · ${data.pps.toFixed(2)} PPS` : '';
    const fallbackLine = `Scored ${data.points} of ${data.teamScore} team points (${Math.round(data.scoredSharePct)}%)${ppsPart}`;
    ctx.globalAlpha = easeOutCubic(win(sec, 0.4, 1.1));
    ctx.font = `700 22px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fallbackLine, CARD_WIDTH / 2, burstY, CARD_WIDTH - 112);
  }
  ctx.restore();

  // Footer splits fade in cleanly
  const splitsAlpha = easeOutCubic(win(sec, 3.55, 4.25));
  if (splitsAlpha > 0.01) {
    const footerSplits = [
      `${data.fgMade}-${data.fgAtt} FG`,
      `${data.twoMade}-${data.twoAtt} 2PT`,
      `${data.threeMade}-${data.threeAtt} 3PT`,
      `${data.ftMade}-${data.ftAtt} FT`,
    ];
    if (data.pointsOverExpected != null) {
      footerSplits.push(`${formatSignedNumber(data.pointsOverExpected, 1)} vs Exp`);
    }
    ctx.save();
    ctx.globalAlpha = splitsAlpha;
    ctx.font = `500 19.5px ${FONT_SANS}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(footerSplits.join('  ·  '), 56, 1304, 650);
    ctx.restore();
  }
}

// ===========================================================================
// SHOT CAST ANIMATED RENDERER (Chronological 2.5D Arcs + Clutch Spotlight)
// ===========================================================================
function drawShotCastStaticBase(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  options: RenderGameCardOptions
): void {
  const accentRgb = vividAccent(data.teamColor);
  const accentCss = rgba(accentRgb, 1);

  // 1. Studio background + grid + ambient glows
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

  const topGlow = ctx.createRadialGradient(210, 240, 20, 260, 260, 480);
  topGlow.addColorStop(0, rgba(accentRgb, 0.28));
  topGlow.addColorStop(0.55, rgba(accentRgb, 0.08));
  topGlow.addColorStop(1, 'rgba(8, 10, 15, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, 760);

  const hoopGlow = ctx.createRadialGradient(690, 520, 20, 660, 540, 430);
  hoopGlow.addColorStop(0, rgba(accentRgb, 0.16));
  hoopGlow.addColorStop(0.6, rgba(GOLD_RGB, 0.05));
  hoopGlow.addColorStop(1, 'rgba(8, 10, 15, 0)');
  ctx.fillStyle = hoopGlow;
  ctx.fillRect(0, 220, CARD_WIDTH, 760);

  // 2. Top League & Scoreboard Bar
  const topY = 50;
  const pillH = 54;
  const winPrefix =
    data.isWin === true ? 'W · ' : data.isWin === false ? 'L · ' : '';
  const scoreText = `${winPrefix}${data.homeCode} ${data.homeScore} – ${data.awayScore} ${data.awayCode}`;
  ctx.font = `800 22px ${FONT_DISPLAY}`;
  const scoreTextW = ctx.measureText(scoreText).width;
  const rightPillW = Math.min(400, scoreTextW + 52);
  const rightPillX = CARD_WIDTH - 56 - rightPillW;

  const leaguePillText = `${data.leagueLabel} · ${data.statusBadge}`;
  ctx.font = `600 21px ${FONT_SANS}`;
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

  drawRoundedRect(ctx, rightPillX, topY, rightPillW, pillH, 27);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.065)';
  ctx.fill();
  ctx.strokeStyle =
    data.isWin === true
      ? 'rgba(74, 222, 128, 0.35)'
      : 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `800 22px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.fillText(
    scoreText,
    rightPillX + rightPillW / 2,
    topY + pillH / 2 + 1,
    rightPillW - 28
  );

  // 3. Dramatic Player Spotlight Header (headline stat tokens rendered dynamically)
  const avatarCx = 160;
  const avatarCy = 242;
  const avatarR = 88;

  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR + 5, 0, Math.PI * 2);
  ctx.shadowColor = rgba(accentRgb, 0.9);
  ctx.shadowBlur = 32;
  ctx.strokeStyle = accentCss;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();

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
    ctx.drawImage(img, avatarCx - drawW / 2, avatarCy - drawH * 0.42, drawW, drawH);
  } else {
    ctx.fillStyle = rgba(accentRgb, 0.16);
    ctx.fillRect(avatarCx - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 54px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const badge = data.bib || data.lastName.slice(0, 2).toUpperCase();
    ctx.fillText(badge, avatarCx, avatarCy + 3);
  }
  ctx.restore();

  const infoX = 286;
  const maxNameW = CARD_WIDTH - infoX - 56;
  const displayName = data.playerName.toUpperCase();
  const nameSize = fitFontSize(ctx, displayName, maxNameW, 60, 38, 800);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${nameSize}px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(displayName, infoX, 206, maxNameW);

  const teamSub = [data.bib, data.teamName.toUpperCase()]
    .filter(Boolean)
    .join(' · ');
  ctx.font = `700 24px ${FONT_SANS}`;
  ctx.fillStyle = accentCss;
  ctx.fillText(teamSub, infoX, 246, maxNameW);

  // 4. Static 2.5D Isometric Court Slab
  drawIsometricCourt(ctx, accentRgb);

  if (data.shots.length === 0) {
    ctx.save();
    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.textAlign = 'center';
    ctx.fillText('Shot coordinates unavailable for this fixture', 540, 710);
    ctx.restore();
  }

  // 5. Team Scoreboard Contribution Bar Header & Outer Track
  const barX = 64;
  const barW = CARD_WIDTH - 128;
  const barY = 1120;
  const barH = 26;

  const teamShortDisplay =
    data.teamName.length <= 16
      ? data.teamName.toUpperCase()
      : data.teamCode.toUpperCase();
  const teamPossessive = teamShortDisplay.endsWith('S')
    ? `${teamShortDisplay}'`
    : `${teamShortDisplay}'S`;

  ctx.save();
  ctx.font = `800 22px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(
    `SHARE OF ${teamPossessive} ${data.teamScore} POINTS`,
    CARD_WIDTH / 2,
    1052
  );

  drawRoundedRect(ctx, barX - 2, barY - 2, barW + 4, barH + 4, barH / 2 + 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 6. Footer Divider & Brand Mark
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(64, 1246);
  ctx.lineTo(CARD_WIDTH - 64, 1246);
  ctx.stroke();

  const brandRightX = CARD_WIDTH - 64;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = `800 17px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#e5e7eb';
  ctx.fillText('BASKETBALL', brandRightX, 1286);
  ctx.font = `700 17px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#9ca3af';
  ctx.fillText('AUSTRIA', brandRightX, 1306);

  drawBasketballBadge(ctx, brandRightX - 134, 1296, 17, '#e13b2d');
  ctx.restore();
}

interface ScheduledArc {
  shot: NormalizedShot;
  launchSec: number;
  landSec: number;
  flightU: number;
  ageAfterLaunch: number;
  isClutch: boolean;
  isSpotlight: boolean;
}

function drawAnimatedShotArc(
  ctx: CanvasRenderingContext2D,
  item: ScheduledArc,
  accentRgb: [number, number, number],
  sec: number,
  dimFactor: number
): void {
  const { shot, flightU, ageAfterLaunch, isClutch, isSpotlight } = item;
  const u = clamp01(flightU);
  if (u <= 0.001) return;

  const arcRgb: [number, number, number] = isSpotlight
    ? [253, 224, 71]
    : shot.isThree
    ? GOLD_RGB
    : accentRgb;
  const extraLift = isSpotlight ? 18 : 0;
  const alphaMul = isSpotlight ? 1 : dimFactor;

  // Launch floor shockwave ring
  const shockDur = isSpotlight ? 0.78 : 0.55;
  if (ageAfterLaunch < shockDur) {
    const shockU = easeOutQuart(ageAfterLaunch / shockDur);
    drawFloorRing(
      ctx,
      shot.svgX,
      shot.svgY,
      2.4 + shockU * (isSpotlight ? 13 : isClutch ? 9.5 : 7.5),
      isClutch ? rgba(GOLD_RGB, 0.96) : rgba(arcRgb, 0.9),
      isSpotlight ? 3.2 : 2.2,
      isClutch ? 'rgba(251, 191, 36, 0.95)' : rgba(arcRgb, 0.8),
      undefined,
      (1 - shockU) * alphaMul
    );
    if (isSpotlight && ageAfterLaunch > 0.12 && ageAfterLaunch < shockDur) {
      const s2 = easeOutQuart((ageAfterLaunch - 0.12) / (shockDur - 0.12));
      drawFloorRing(
        ctx,
        shot.svgX,
        shot.svgY,
        2.8 + s2 * 10,
        '#fef08a',
        2.2,
        'rgba(253, 224, 71, 0.85)',
        undefined,
        (1 - s2) * 0.8
      );
    }
  }

  // Launch floor beacon (+ golden pulsing outer halo for Q4/OT clutch)
  drawFloorRing(
    ctx,
    shot.svgX,
    shot.svgY,
    isSpotlight ? 2.8 : 2.4,
    rgba(arcRgb, 0.9),
    isSpotlight ? 2.6 : 2.2,
    rgba(arcRgb, 0.9),
    rgba(arcRgb, 0.28),
    Math.min(1, u * 4) * alphaMul
  );
  if (isClutch) {
    const pulse = 1 + 0.08 * Math.sin(sec * 5.2);
    drawFloorRing(
      ctx,
      shot.svgX,
      shot.svgY,
      (isSpotlight ? 5.6 : 4.5) * pulse,
      isSpotlight ? '#fde047' : '#fbbf24',
      isSpotlight ? 2.6 : 2.0,
      'rgba(251, 191, 36, 0.9)',
      isSpotlight ? 'rgba(251, 191, 36, 0.12)' : undefined,
      Math.min(1, u * 3) * (isSpotlight ? 1 : Math.max(0.75, alphaMul))
    );
  }

  // Sample arc up to current flight progress u
  const steps = 42;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * u;
    pts.push(
      sampleShotArcPoint(shot.svgX, shot.svgY, RIM_Z, t, shot.isThree, extraLift)
    );
  }

  const tracePath = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
  };

  const isFlying = u < 0.995;
  const spotBoost = isSpotlight ? 1.32 : isClutch ? 1.12 : 1.0;

  ctx.save();
  ctx.globalAlpha = alphaMul;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Pass 1: Wide outer bloom
  ctx.strokeStyle = rgba(arcRgb, (isSpotlight ? 0.28 : 0.18) * (isFlying ? 1.15 : 0.95));
  ctx.shadowColor = isSpotlight ? 'rgba(253, 224, 71, 0.98)' : rgba(arcRgb, 0.9);
  ctx.shadowBlur = (isFlying ? 28 : 22) * spotBoost;
  ctx.lineWidth = (isFlying ? 17 : 14) * spotBoost;
  tracePath();
  ctx.stroke();

  // Pass 2: Medium luminous ribbon
  ctx.shadowBlur = 12 * spotBoost;
  ctx.strokeStyle = rgba(arcRgb, isSpotlight ? 0.82 : 0.65);
  ctx.lineWidth = isSpotlight ? 8.2 : 6.5;
  tracePath();
  ctx.stroke();

  // Pass 3: Crisp incandescent core
  ctx.shadowBlur = isSpotlight ? 8 : 4;
  ctx.strokeStyle = isSpotlight || !shot.isThree ? '#ffffff' : '#fef3c7';
  ctx.lineWidth = isSpotlight ? 3.8 : isFlying ? 3.1 : 2.5;
  tracePath();
  ctx.stroke();

  // Comet head + trailing sparks while flying
  if (isFlying) {
    const head = pts[pts.length - 1];
    ctx.shadowColor = isSpotlight ? '#fef08a' : '#fef3c7';
    ctx.shadowBlur = isSpotlight ? 32 : 22;
    const headR = isSpotlight ? 19 : 14;
    const headGrad = ctx.createRadialGradient(head[0], head[1], 1, head[0], head[1], headR);
    headGrad.addColorStop(0, '#ffffff');
    headGrad.addColorStop(0.42, isSpotlight ? '#fde047' : '#fde68a');
    headGrad.addColorStop(1, rgba(arcRgb, 0));
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.arc(head[0], head[1], headR, 0, Math.PI * 2);
    ctx.fill();

    if (isSpotlight) {
      for (let k = 1; k <= 10; k++) {
        const backIdx = Math.max(0, pts.length - 1 - k * 2);
        const sp = pts[backIdx];
        const spread = k * 2.1;
        const ox = Math.sin(k * 2.7 + sec * 18) * spread;
        const oy = Math.cos(k * 3.1 + sec * 15) * spread + k * 0.9;
        const sa = Math.max(0, (1 - k / 11) * 0.85);
        ctx.shadowBlur = 8;
        ctx.fillStyle = `rgba(254, 240, 138, ${sa})`;
        ctx.beginPath();
        ctx.arc(sp[0] + ox, sp[1] + oy, Math.max(1.2, 3.6 - k * 0.25), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (sec > 4.65) {
    // Subtle traveling light glint along settled arcs during finale hold
    const speed = isSpotlight ? 0.95 : 0.65;
    const phase = ((sec - 4.65) * speed + shot.svgX * 0.013) % 1;
    const idx = Math.floor(phase * (pts.length - 1));
    const p = pts[idx];
    ctx.shadowColor = isSpotlight ? '#fde047' : '#fef3c7';
    ctx.shadowBlur = isSpotlight ? 18 : 12;
    ctx.fillStyle = isSpotlight ? 'rgba(255, 255, 255, 0.95)' : 'rgba(255, 251, 235, 0.72)';
    ctx.beginPath();
    ctx.arc(p[0], p[1], isSpotlight ? 5.6 : 4.0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawShotCastDynamicFrame(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  timedShots: TimedShot[],
  sweepDurationSec: number,
  ms: number
): void {
  const sec = ms / 1000;
  const accentRgb = vividAccent(data.teamColor);
  const accentCss = rgba(accentRgb, 1);

  const sweepU = win(sec, SWEEP_START_SEC, SWEEP_END_SEC);
  const currentGameT = secToGameT(sec, sweepDurationSec);

  // Live PTS counter synced chronologically with scoring pins (or shot timestamps)
  let livePts = 0;
  let ptsFlash = 0;
  if (data.gameFlow.scoringPins.length > 0) {
    for (const pin of data.gameFlow.scoringPins) {
      if (currentGameT >= pin.t) {
        livePts += pin.points;
        const age = sec - gameTToSec(pin.t, sweepDurationSec);
        if (age >= 0 && age < 0.28) {
          ptsFlash = Math.max(ptsFlash, 1 - age / 0.28);
        }
      }
    }
    if (sweepU >= 0.999) livePts = data.points;
  } else {
    livePts = Math.round(data.points * easeOutCubic(sweepU));
  }

  // Headline stat tokens (fixed width slot for PTS prevents horizontal jitter!)
  const infoX = 286;
  const maxNameW = CARD_WIDTH - infoX - 56;
  const finalStatTokens: Array<{ text: string; liveText?: string; color?: string; glow?: number }> = [
    {
      text: `${data.points} PTS`,
      liveText: `${livePts} PTS`,
      color: ptsFlash > 0.3 ? '#fef08a' : '#ffffff',
      glow: ptsFlash,
    },
    { text: `${data.rebounds} REB`, color: '#f1f5f9' },
    { text: `${data.assists} AST`, color: '#f1f5f9' },
  ];
  if (data.plusMinus != null) {
    finalStatTokens.push({
      text: `${data.plusMinus > 0 ? '+' : ''}${data.plusMinus}`,
      color:
        data.plusMinus > 0
          ? '#4ade80'
          : data.plusMinus < 0
          ? '#f87171'
          : '#e2e8f0',
    });
  } else if (data.efficiency != null) {
    finalStatTokens.push({ text: `${data.efficiency} EFF`, color: '#fbbf24' });
  }

  let statFontSize = 34;
  for (const candidateSize of [34, 31, 28, 25]) {
    ctx.font = `800 ${candidateSize}px ${FONT_DISPLAY}`;
    const totalW =
      finalStatTokens.reduce((acc, tok) => acc + ctx.measureText(tok.text).width, 0) +
      Math.max(0, finalStatTokens.length - 1) * 36;
    if (totalW <= maxNameW) {
      statFontSize = candidateSize;
      break;
    }
    statFontSize = candidateSize;
  }

  let statX = infoX;
  const statY = 304;
  ctx.save();
  ctx.font = `800 ${statFontSize}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  finalStatTokens.forEach((tok, idx) => {
    if (idx > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.fillRect(
        statX + 16,
        statY - Math.round(statFontSize * 0.76),
        2,
        Math.round(statFontSize * 0.82)
      );
      statX += 36;
    }
    ctx.shadowColor =
      tok.glow && tok.glow > 0.05 ? rgba(GOLD_RGB, tok.glow * 0.9) : 'transparent';
    ctx.shadowBlur = (tok.glow || 0) * 16;
    ctx.fillStyle = tok.color || '#ffffff';
    ctx.fillText(tok.liveText ?? tok.text, statX, statY);
    statX += ctx.measureText(tok.text).width;
  });
  ctx.restore();

  // Partition shots chronologically using smart 2PT arc selection;
  // also promote a Q4/OT clutch spotlight 2PT into a golden 3D arc even in 3PT mode!
  const missedShots = timedShots.filter((s) => !s.shot.made);
  const madeShots = timedShots.filter((s) => s.shot.made);
  const arcSelection = selectShotCastArcShots(data.shots);
  const selectedArcIds = new Set(arcSelection.arcShots.map((s) => s.eventId));

  const spotlightItem =
    madeShots.find(
      (s) =>
        s.isSpotlight &&
        (s.isClutch || selectedArcIds.has(s.shot.eventId))
    ) ?? null;

  if (spotlightItem && spotlightItem.isClutch) {
    selectedArcIds.add(spotlightItem.shot.eventId);
  }

  const arcItems = madeShots.filter((s) => selectedArcIds.has(s.shot.eventId));
  const arcIds = new Set(arcItems.map((s) => s.shot.eventId));
  const ringItems = madeShots.filter((s) => !arcIds.has(s.shot.eventId));

  // Spotlight Focus Dim-Back window while the big clutch shot is airborne
  const daggerFlightDur = 0.88;
  let earlierDim = 1;
  let spotlightLandSec = SWEEP_END_SEC;
  if (spotlightItem && spotlightItem.isClutch) {
    const spotLaunchSec = gameTToSec(spotlightItem.t, sweepDurationSec);
    spotlightLandSec = spotLaunchSec + daggerFlightDur;
    const focusIn = easeOutCubic(win(sec, spotLaunchSec - 0.05, spotLaunchSec + 0.25));
    const focusOut = easeInOutCubic(
      win(sec, spotlightLandSec + 0.35, spotlightLandSec + 0.95)
    );
    const focusAmt = focusIn * (1 - focusOut * 0.72);
    earlierDim = 1 - focusAmt * 0.48;
  } else if (spotlightItem) {
    spotlightLandSec = gameTToSec(spotlightItem.t, sweepDurationSec) + 0.72;
  }

  // 4a. Muted floor misses appear chronologically
  for (const item of missedShots) {
    const hitSec = gameTToSec(item.t, sweepDurationSec);
    const u = easeOutCubic(win(sec, hitSec, hitSec + 0.24));
    if (u > 0) drawFloorMiss(ctx, item.shot.svgX, item.shot.svgY, u * earlierDim);
  }

  // 4b. Glowing 2PT floor rings ripple in chronologically (with golden Q4 clutch outer halo)
  for (const item of ringItems) {
    const hitSec = gameTToSec(item.t, sweepDurationSec);
    const age = sec - hitSec;
    if (age < 0) continue;
    const popU = easeOutBack(clamp01(age / 0.28));
    const ringAlpha =
      clamp01(popU) * (item.isClutch ? Math.max(0.8, earlierDim) : earlierDim);

    if (age < 0.52) {
      const rU = easeOutQuart(age / 0.52);
      drawFloorRing(
        ctx,
        item.shot.svgX,
        item.shot.svgY,
        3.5 + rU * (item.isClutch ? 9.5 : 6.5),
        item.isClutch ? '#fbbf24' : '#fb923c',
        item.isClutch ? 2.8 : 2.4,
        item.isClutch ? 'rgba(251, 191, 36, 0.9)' : rgba(accentRgb, 0.8),
        undefined,
        (1 - rU) * ringAlpha
      );
    }

    if (item.isClutch) {
      const pulse = 1 + 0.07 * Math.sin(sec * 5);
      drawFloorRing(
        ctx,
        item.shot.svgX,
        item.shot.svgY,
        5.4 * pulse,
        '#fbbf24',
        2.2,
        'rgba(251, 191, 36, 0.85)',
        undefined,
        ringAlpha
      );
    }

    drawFloorRing(
      ctx,
      item.shot.svgX,
      item.shot.svgY,
      3.5 * Math.max(0.2, popU),
      '#fb923c',
      3.2,
      rgba(accentRgb, 0.95),
      rgba(accentRgb, 0.18),
      ringAlpha
    );
    drawFloorRing(
      ctx,
      item.shot.svgX,
      item.shot.svgY,
      1.35 * Math.max(0.2, popU),
      '#fef3c7',
      1.8,
      undefined,
      undefined,
      ringAlpha
    );
  }

  // Schedule every 3D arc at its exact chronological game timestamp
  const scheduled: ScheduledArc[] = arcItems.map((item) => {
    const isSpot = Boolean(spotlightItem && item.shot.eventId === spotlightItem.shot.eventId);
    const launchSec = gameTToSec(item.t, sweepDurationSec);
    const flightDur = isSpot && item.isClutch ? daggerFlightDur : item.isClutch ? 0.72 : 0.62;
    const landSec = launchSec + flightDur;
    const flightU = easeInOutCubic(clamp01((sec - launchSec) / flightDur));
    return {
      shot: item.shot,
      launchSec,
      landSec,
      flightU,
      ageAfterLaunch: sec - launchSec,
      isClutch: item.isClutch,
      isSpotlight: isSpot,
    };
  });

  // Compute rim splash & reactive net swish
  let splashIntensity = 0;
  let netRipple = 0;
  let isClutchSplash = false;
  let landedCount = 0;

  for (const item of scheduled) {
    if (sec >= item.landSec - 0.04) {
      landedCount++;
      const after = sec - (item.landSec - 0.04);
      const dur = item.isSpotlight ? 0.85 : 0.52;
      if (after >= 0 && after < dur) {
        const decay = Math.exp(-after * (item.isSpotlight ? 4.5 : 6.5));
        if (decay > splashIntensity) {
          splashIntensity = decay;
          isClutchSplash = item.isSpotlight || item.isClutch;
        }
        netRipple = Math.max(netRipple, Math.abs(Math.sin(after * 22)) * decay);
      }
    }
  }

  // 4c. 3D Hoop & Backboard with dynamic net swish
  draw3DHoopAndBackboard(ctx, RIM_Z, netRipple, isClutchSplash);

  // 4d. Soaring 3D Shot Arcs (back-to-front depth sort, spotlight always on top)
  const sortedRender = [...scheduled].sort((a, b) => {
    if (a.isSpotlight !== b.isSpotlight) return a.isSpotlight ? 1 : -1;
    return a.shot.svgY - b.shot.svgY;
  });
  for (const item of sortedRender) {
    if (item.ageAfterLaunch < 0) continue;
    drawAnimatedShotArc(ctx, item, accentRgb, sec, earlierDim);
  }

  // Rim splash burst & ambient hoop glow
  if (landedCount > 0 || splashIntensity > 0) {
    const [rx, ry] = project3D(75, 15.2, RIM_Z);
    const baseRadius = 34 + splashIntensity * (isClutchSplash ? 52 : 30);
    ctx.save();
    const splash = ctx.createRadialGradient(rx, ry, 2, rx, ry, baseRadius);
    splash.addColorStop(
      0,
      `rgba(255, 251, 235, ${Math.min(1, 0.72 + splashIntensity * 0.28)})`
    );
    splash.addColorStop(
      0.4,
      `rgba(251, 191, 36, ${0.28 + splashIntensity * (isClutchSplash ? 0.58 : 0.42)})`
    );
    splash.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = splash;
    ctx.beginPath();
    ctx.arc(rx, ry, baseRadius, 0, Math.PI * 2);
    ctx.fill();

    if (splashIntensity > 0.08) {
      const shockR = 14 + (1 - splashIntensity) * (isClutchSplash ? 66 : 44);
      ctx.strokeStyle = isClutchSplash
        ? `rgba(254, 240, 138, ${splashIntensity * 0.98})`
        : `rgba(254, 243, 199, ${splashIntensity * 0.85})`;
      ctx.lineWidth = (isClutchSplash ? 4.2 : 3) * splashIntensity;
      ctx.beginPath();
      ctx.arc(rx, ry, shockR, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4e. Spotlight Late-Game Shot Callout Pill anchored cleanly in the open studio band
  if (
    spotlightItem &&
    data.spotlightShot &&
    data.spotlightShot.calloutText &&
    arcIds.has(spotlightItem.shot.eventId)
  ) {
    const calloutStart = Math.max(spotlightLandSec - 0.18, SWEEP_END_SEC - 0.1);
    const calloutU = win(sec, calloutStart, calloutStart + 0.6);
    if (calloutU > 0) {
      const stemU = easeOutCubic(clamp01(calloutU / 0.42));
      const boxU = easeOutBack(clamp01((calloutU - 0.2) / 0.8));
      const [anchorX, anchorY] = sampleShotArcPoint(
        spotlightItem.shot.svgX,
        spotlightItem.shot.svgY,
        RIM_Z,
        0.34,
        spotlightItem.shot.isThree,
        18
      );
      const pillText = data.spotlightShot.calloutText;

      ctx.save();
      ctx.font = `700 18.5px ${FONT_SANS}`;
      const textW = ctx.measureText(pillText).width;
      const pillW = Math.min(430, Math.max(210, textW + 56));
      const pillH = 46;
      const pillY = 382;
      const placeLeft = anchorX < 580;
      const pillX = placeLeft ? 64 : CARD_WIDTH - 64 - pillW;

      // Connect cleanly to bottom edge (or horizontal side edge if anchor rises above bottom)
      const connectSide = anchorY <= pillY + pillH + 10;
      const targetX = connectSide
        ? placeLeft
          ? pillX + pillW
          : pillX
        : Math.max(pillX + 26, Math.min(pillX + pillW - 26, anchorX));
      const targetY = connectSide ? pillY + pillH / 2 : pillY + pillH;

      ctx.strokeStyle = spotlightItem.isClutch
        ? 'rgba(253, 224, 71, 0.72)'
        : 'rgba(226, 232, 240, 0.5)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(anchorX, anchorY);
      ctx.lineTo(
        anchorX + (targetX - anchorX) * stemU,
        anchorY + (targetY - anchorY) * stemU
      );
      ctx.stroke();

      ctx.shadowColor = 'rgba(253, 224, 71, 0.95)';
      ctx.shadowBlur = 12;
      ctx.fillStyle = spotlightItem.isClutch ? '#fef08a' : '#ffffff';
      ctx.beginPath();
      ctx.arc(anchorX, anchorY, 5.2 * stemU, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      if (boxU > 0.01) {
        const cx = pillX + pillW / 2;
        const cy = pillY + pillH / 2;
        ctx.translate(cx, cy);
        ctx.scale(0.86 + 0.14 * boxU, 0.86 + 0.14 * boxU);
        ctx.globalAlpha = clamp01(boxU);

        ctx.shadowColor = spotlightItem.isClutch
          ? 'rgba(251, 191, 36, 0.32)'
          : 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = 24;
        drawRoundedRect(ctx, -pillW / 2, -pillH / 2, pillW, pillH, 16);
        ctx.fillStyle = 'rgba(17, 20, 30, 0.94)';
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = spotlightItem.isClutch
          ? 'rgba(251, 191, 36, 0.72)'
          : 'rgba(255, 255, 255, 0.28)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.fillStyle = spotlightItem.isClutch ? '#fbbf24' : accentCss;
        ctx.beginPath();
        ctx.arc(-pillW / 2 + 20, 0, 5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fefce8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, -pillW / 2 + 34, 1, pillW - 44);
      }
      ctx.restore();
    }
  }

  // 4f. Sleek Synchronized Quarter Timeline Strip (bottom-left beneath court)
  const boundaries =
    data.gameFlow.boundaries.length > 0
      ? data.gameFlow.boundaries
      : [
          { periodId: 1, startT: 0, endT: 600, label: 'Q1' },
          { periodId: 2, startT: 600, endT: 1200, label: 'Q2' },
          { periodId: 3, startT: 1200, endT: 1800, label: 'Q3' },
          { periodId: 4, startT: 1800, endT: 2400, label: 'Q4' },
        ];
  const qTrackX = 56;
  const qTrackW = Math.min(280, Math.max(200, boundaries.length * 58));
  const qTrackY = 1002;
  const gameFrac = clamp01(currentGameT / Math.max(1, sweepDurationSec));

  ctx.save();
  ctx.font = `700 ${boundaries.length > 4 ? 14.5 : 16}px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  boundaries.forEach((b, i) => {
    const qx = qTrackX + (i + 0.5) * (qTrackW / boundaries.length);
    const reached = (currentGameT >= b.startT && sec >= SWEEP_START_SEC) || sweepU >= 0.999;
    const isActive =
      reached &&
      currentGameT < b.endT &&
      sec < SWEEP_END_SEC + 0.5;
    const isLate = b.periodId >= 4;
    ctx.fillStyle =
      isLate && reached
        ? '#fde047'
        : isActive
        ? '#ffffff'
        : reached
        ? 'rgba(226, 232, 240, 0.75)'
        : 'rgba(148, 163, 184, 0.34)';
    ctx.fillText(b.label, qx, qTrackY - 8);
  });

  drawRoundedRect(ctx, qTrackX, qTrackY, qTrackW, 4, 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fill();
  if (gameFrac > 0.005) {
    drawRoundedRect(ctx, qTrackX, qTrackY, qTrackW * gameFrac, 4, 2);
    const tGrad = ctx.createLinearGradient(qTrackX, 0, qTrackX + qTrackW, 0);
    tGrad.addColorStop(0, accentCss);
    tGrad.addColorStop(0.72, '#fb923c');
    tGrad.addColorStop(1, '#fde047');
    ctx.fillStyle = tGrad;
    ctx.fill();
  }
  ctx.restore();

  // Minimalist court legend (bottom-right beneath court)
  const hasClutch = madeShots.some((s) => s.isClutch);
  const { strategy, arcThreeCount, arcTwoCount, ringTwoCount } = arcSelection;
  let legendText = '';
  if (data.shots.length > 0) {
    const clutchSuffix = hasClutch ? ' · Gold = Clutch' : '';
    if (strategy === 'threes') {
      legendText =
        ringTwoCount > 0
          ? `Arcs = 3PT (${data.trackedThreeMade}-${data.trackedThreeAtt}) · Rings = 2PT (${data.trackedTwoMade}-${data.trackedTwoAtt})${
              hasClutch ? ' · Gold = Clutch' : ' · × Miss'
            }`
          : `Arcs = 3PT (${data.trackedThreeMade}-${data.trackedThreeAtt})${clutchSuffix} · × Miss`;
    } else if (strategy === 'jumpers') {
      legendText =
        arcThreeCount > 0
          ? `Gold = 3PT (${data.trackedThreeMade}-${data.trackedThreeAtt}) · Arcs = Mid (${arcTwoCount}) · Rings = Rim (${ringTwoCount}) · × Miss`
          : `Arcs = Jumpers (${arcTwoCount}) · Rings = Rim (${ringTwoCount})${clutchSuffix} · × Miss`;
    } else if (arcThreeCount > 0 && arcTwoCount > 0) {
      legendText = `Gold = 3PT (${data.trackedThreeMade}-${data.trackedThreeAtt}) · Arcs = 2PT (${data.trackedTwoMade}-${data.trackedTwoAtt}) · × Miss`;
    } else if (arcTwoCount > 0) {
      legendText = `Arcs = Made 2PT (${data.trackedTwoMade}-${data.trackedTwoAtt})${clutchSuffix} · × Miss`;
    } else {
      legendText = `Arcs = Made 3PT (${data.trackedThreeMade}-${data.trackedThreeAtt})${clutchSuffix} · × Miss`;
    }
  }

  const legendAlpha = easeOutCubic(win(sec, 0.45, 1.0));
  if (legendText && legendAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = legendAlpha;
    ctx.font = `600 17.5px ${FONT_SANS}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.68)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(legendText, CARD_WIDTH - 56, 1004, 650);
    ctx.restore();
  }

  // 5. Team Scoreboard Contribution Bar (Scored grows live with shots; Assisted sweeps in at Q4 finish)
  const barX = 64;
  const barW = CARD_WIDTH - 128;
  const barY = 1120;
  const barH = 26;

  const hasAssisted = data.assistedPoints > 0;
  const totalCreatedDisp =
    data.teamScore > 0 ? Math.round(data.totalCreatedSharePct) : 0;
  const scoredDispFinal =
    data.teamScore > 0
      ? Math.min(totalCreatedDisp, Math.round(data.scoredSharePct))
      : 0;
  const assistedDispFinal = hasAssisted
    ? Math.max(0, totalCreatedDisp - scoredDispFinal)
    : 0;
  const restDisp =
    data.teamScore > 0 ? Math.max(0, 100 - totalCreatedDisp) : 0;

  const scoredFullW = Math.min(
    barW,
    Math.max(data.points > 0 ? 18 : 0, Math.round((data.scoredSharePct / 100) * barW))
  );
  const assistedFullW = hasAssisted
    ? Math.min(
        barW - scoredFullW,
        Math.max(16, Math.round((data.assistedSharePct / 100) * barW))
      )
    : 0;

  const scoredLiveFrac =
    data.points > 0 ? clamp01(livePts / data.points) : easeOutCubic(sweepU);
  const curScoredW = Math.round(scoredFullW * scoredLiveFrac);
  const astU = hasAssisted
    ? easeOutQuart(win(sec, SWEEP_END_SEC + 0.08, SWEEP_END_SEC + 0.85))
    : 0;
  const curAssistedW = Math.round(assistedFullW * astU);

  ctx.save();
  drawRoundedRect(ctx, barX, barY, barW, barH, barH / 2);
  ctx.clip();
  ctx.fillStyle = '#232836';
  ctx.fillRect(barX, barY, barW, barH);

  if (curScoredW > 0) {
    const sGrad = ctx.createLinearGradient(
      barX,
      barY,
      barX + Math.max(1, scoredFullW),
      barY
    );
    sGrad.addColorStop(0, rgba(accentRgb, 0.92));
    sGrad.addColorStop(1, '#fb923c');
    ctx.fillStyle = sGrad;
    ctx.fillRect(barX, barY, curScoredW, barH);
  }
  if (curAssistedW > 0) {
    const gap = curScoredW > 0 ? 2 : 0;
    const aX = barX + curScoredW + gap;
    const aGrad = ctx.createLinearGradient(
      aX,
      barY,
      aX + Math.max(1, assistedFullW),
      barY
    );
    aGrad.addColorStop(0, '#f59e0b');
    aGrad.addColorStop(1, '#fde047');
    ctx.fillStyle = aGrad;
    ctx.fillRect(aX, barY, Math.max(0, curAssistedW - gap), barH);
  }

  const sheen = ctx.createLinearGradient(barX, barY, barX, barY + barH);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
  sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.02)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
  ctx.fillStyle = sheen;
  ctx.fillRect(barX, barY, barW, barH);
  ctx.restore();

  // Labels above bar + punchline beneath
  const labelY = 1094;
  const shortLast =
    data.lastName.length > 13 ? `${data.lastName.slice(0, 12)}…` : data.lastName;
  const shownScoredPct =
    sweepU >= 0.999
      ? scoredDispFinal
      : data.teamScore > 0
      ? Math.round((livePts / data.teamScore) * 100)
      : 0;

  ctx.save();
  ctx.font = `600 19px ${FONT_SANS}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(
    `${shortLast} Scored · ${livePts} PTS (${shownScoredPct}%)`,
    barX,
    labelY,
    hasAssisted ? 340 : 480
  );

  if (hasAssisted && astU > 0.02) {
    const shownAstPts = Math.round(data.assistedPoints * astU);
    const shownAstPct = Math.round(assistedDispFinal * astU);
    const astPrefix = data.isPartialAssistPair ? 'Assisted ≥' : 'Assisted · ';
    ctx.save();
    ctx.globalAlpha = clamp01(astU * 1.4);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fcd34d';
    ctx.fillText(
      `${astPrefix}${shownAstPts} PTS (${shownAstPct}%)`,
      CARD_WIDTH / 2 + 12,
      labelY,
      280
    );
    ctx.restore();
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(
    `Rest of Team · ${data.restOfTeamPoints} PTS (${restDisp}%)`,
    barX + barW,
    labelY,
    hasAssisted ? 320 : 460
  );

  const punchStart = hasAssisted ? SWEEP_END_SEC + 0.45 : SWEEP_END_SEC + 0.1;
  const punchAlpha = easeOutCubic(win(sec, punchStart, punchStart + 0.5));
  if (punchAlpha > 0.01) {
    const ppsPart = data.fgAtt > 0 ? ` · ${data.pps.toFixed(2)} PPS` : '';
    const summaryLine = hasAssisted
      ? `Directly created ${data.totalCreatedPoints} of ${data.teamScore} team points (${totalCreatedDisp}%)${ppsPart}`
      : `Scored ${data.points} of ${data.teamScore} team points (${scoredDispFinal}%)${ppsPart}`;
    ctx.globalAlpha = punchAlpha;
    ctx.font = `700 24px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.fillText(summaryLine, CARD_WIDTH / 2, 1190);
  }
  ctx.restore();

  // 6. Footer shooting splits
  const footerAlpha = easeOutCubic(win(sec, 3.65, 4.35));
  if (footerAlpha > 0.01) {
    const footerParts = [`${data.fgMade}-${data.fgAtt} FG`];
    if (data.fgAtt > 0) footerParts.push(`${data.efgPct.toFixed(1)}% eFG`);
    if (data.ftAtt > 0) footerParts.push(`${data.ftMade}-${data.ftAtt} FT`);
    if (data.pointsOverExpected != null) {
      footerParts.push(`${formatSignedNumber(data.pointsOverExpected, 1)} vs Exp`);
    }
    if (data.gameDateLabel) footerParts.push(data.gameDateLabel);

    ctx.save();
    ctx.globalAlpha = footerAlpha;
    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.fillStyle = '#9ca3af';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(footerParts.join('  ·  '), 64, 1296, 770);
    ctx.restore();
  }
}

// ===========================================================================
// FLOOR GENERAL ANIMATED RENDERER (Chronological Curved Dimes + Live Connections)
// ===========================================================================
const TEAL_RGB: [number, number, number] = [20, 184, 166];
const TEAL_BRIGHT_RGB: [number, number, number] = [45, 212, 191];

interface TimedAssist {
  assist: GameCardAssistedShot;
  t: number;
  isSpotlight: boolean;
}

interface FloorGeneralBibTag {
  recipientId: string;
  bib: string;
  x: number;
  y: number;
  w: number;
  h: number;
  isThree: boolean;
  firstT: number;
}

function resolveAssistElapsedSec(
  assist: GameCardAssistedShot,
  idx: number,
  total: number,
  data: PlayerGameCardData,
  sweepDurationSec: number
): number {
  if (typeof assist.t === 'number' && Number.isFinite(assist.t)) {
    return Math.max(0, Math.min(sweepDurationSec, assist.t));
  }
  const boundary = data.gameFlow.boundaries.find((b) => b.periodId === assist.periodId);
  const rem = parseClockRemainingSec(assist.clock);
  if (boundary && rem != null) {
    const dur = Math.max(60, boundary.endT - boundary.startT);
    const elapsedInP = Math.max(0, Math.min(dur, dur - rem));
    return Math.max(0, Math.min(sweepDurationSec, boundary.startT + elapsedInP));
  }
  if (assist.periodId >= 1 && rem != null) {
    const isOt = assist.periodId > 4;
    const dur = isOt ? 300 : 600;
    const startT = isOt ? 2400 + (assist.periodId - 5) * 300 : (assist.periodId - 1) * 600;
    const elapsedInP = Math.max(0, Math.min(dur, dur - rem));
    return Math.max(0, Math.min(sweepDurationSec, startT + elapsedInP));
  }
  const frac = total <= 1 ? 0.5 : (idx + 0.5) / total;
  return sweepDurationSec * (0.08 + frac * 0.84);
}

function computeFloorGeneralBibTags(
  data: PlayerGameCardData,
  timedAssists: TimedAssist[]
): FloorGeneralBibTag[] {
  const { courtX, courtY, courtW, courtH } = TAKEOVER_COURT;
  const occupiedRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const overlapsAny = (x: number, y: number, w: number, h: number) =>
    occupiedRects.some(
      (r) =>
        x < r.x + r.w + 6 &&
        x + w + 6 > r.x &&
        y < r.y + r.h + 6 &&
        y + h + 6 > r.y
    );

  // Reserve spotlight assist callout pill bounding box first so bib tags never collide with it
  if (
    data.spotlightAssist &&
    data.spotlightAssist.svgX != null &&
    data.spotlightAssist.svgY != null
  ) {
    const [sx, sy] = mapCourt2D(
      data.spotlightAssist.svgX,
      data.spotlightAssist.svgY
    );
    const estTextW = data.spotlightAssist.calloutText.length * 10.2;
    const pillW = Math.min(440, Math.max(220, estTextW + 38));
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
  }

  const tags: FloorGeneralBibTag[] = [];
  const taggedRecipients = new Set<string>();
  if (data.spotlightAssist) {
    taggedRecipients.add(data.spotlightAssist.recipientId);
  }

  for (const item of timedAssists) {
    const a = item.assist;
    if (a.svgX == null || a.svgY == null) continue;
    if (!a.recipientBib || taggedRecipients.has(a.recipientId)) continue;
    if (taggedRecipients.size >= 4) break;
    const [tx, ty] = mapCourt2D(a.svgX, a.svgY);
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
      tags.push({
        recipientId: a.recipientId,
        bib: a.recipientBib,
        x: cx,
        y: cy,
        w: tagW,
        h: tagH,
        isThree: a.isThree,
        firstT: item.t,
      });
      break;
    }
  }
  return tags;
}

function drawFloorGeneralStaticBase(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  options: RenderGameCardOptions
): void {
  const accentRgb = vividAccent(data.teamColor);
  const oppRgb = distinctOpponentRgb(accentRgb, data.oppColor);
  const homeRgb = data.isHome ? accentRgb : oppRgb;
  const awayRgb = data.isHome ? oppRgb : accentRgb;

  // 1. Deep obsidian background + emerald-teal ambient glow
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const topGlow = ctx.createRadialGradient(540, 118, 24, 540, 150, 520);
  topGlow.addColorStop(0, rgba(TEAL_RGB, 0.28));
  topGlow.addColorStop(0.55, rgba(TEAL_RGB, 0.08));
  topGlow.addColorStop(1, 'rgba(7, 9, 13, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, 560);

  const botGlow = ctx.createRadialGradient(780, 1180, 10, 780, 1180, 420);
  botGlow.addColorStop(0, rgba(GOLD_RGB, 0.06));
  botGlow.addColorStop(1, 'rgba(7, 9, 13, 0)');
  ctx.fillStyle = botGlow;
  ctx.fillRect(0, 820, CARD_WIDTH, 530);

  // 2. Top scoreboard capsule + overlapping teal contribution pill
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

  ctx.font = `600 19px ${FONT_SANS}`;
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

  ctx.font = `700 34px ${FONT_DISPLAY}`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.textAlign = 'center';
  ctx.fillText('—', CARD_WIDTH / 2, scoreRowY);

  ctx.font = `800 54px ${FONT_DISPLAY}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = awayWon ? '#cbd5e1' : '#ffffff';
  ctx.fillText(String(data.homeScore), CARD_WIDTH / 2 - 28, scoreRowY + 2, 106);

  ctx.textAlign = 'left';
  ctx.fillStyle = homeWon ? '#cbd5e1' : '#ffffff';
  ctx.fillText(String(data.awayScore), CARD_WIDTH / 2 + 28, scoreRowY + 2, 106);

  ctx.font = `800 28px ${FONT_DISPLAY}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(data.homeCode, CARD_WIDTH / 2 - 144, scoreRowY + 2, 122);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(data.awayCode, CARD_WIDTH / 2 + 144, scoreRowY + 2, 122);
  ctx.restore();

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
  ctx.font = `700 18px ${FONT_SANS}`;
  const badgeW = Math.max(260, Math.min(600, ctx.measureText(badgeText).width + 52));
  const badgeH = 42;
  const badgeX = (CARD_WIDTH - badgeW) / 2;
  const badgeY = capY + capH - badgeH / 2 + 1;

  ctx.shadowColor = rgba(TEAL_RGB, 0.55);
  ctx.shadowBlur = 22;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, badgeH / 2);
  ctx.fillStyle = 'rgba(13, 74, 72, 0.9)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = rgba(TEAL_BRIGHT_RGB, 0.68);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#ccfbf1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, CARD_WIDTH / 2, badgeY + badgeH / 2 + 1, badgeW - 28);
  ctx.restore();

  // 3. Player Identity Row (Hero AST counter drawn dynamically!)
  const avCx = 114;
  const avCy = 312;
  const avR = 52;

  ctx.save();
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR + 4, 0, Math.PI * 2);
  ctx.shadowColor = rgba(TEAL_BRIGHT_RGB, 0.85);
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
    ctx.fillStyle = rgba(TEAL_RGB, 0.18);
    ctx.fillRect(avCx - avR, avCy - avR, avR * 2, avR * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 34px ${FONT_DISPLAY}`;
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
  ctx.font = `800 ${nameSize}px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(upperName, nameX, 308, maxNameW);

  const metaSub = [data.teamName, data.bib, data.position, data.minutesCompact]
    .filter(Boolean)
    .join('  ·  ');
  ctx.font = `500 20px ${FONT_SANS}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(metaSub, nameX, 344, maxNameW);

  const rightX = CARD_WIDTH - 56;
  const rightSubParts = [`${data.points} PTS`];
  if (data.assistedPoints > 0) {
    rightSubParts.push(
      `${data.isPartialAssistPair ? '≥' : ''}${data.assistedPoints} AST PTS`
    );
  }
  if (data.astToRatioLabel !== '—') {
    rightSubParts.push(data.astToRatioLabel);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(rightSubParts.join('  ·  '), rightX, 346, 330);
  ctx.restore();

  // 4. 2D Broadcast Half-Court Panel
  const { cardX, cardY, cardW, cardH, courtX, courtY, courtW, courtH } = TAKEOVER_COURT;
  const traceCourtPts = (pts: Array<[number, number, number?]>, close = false) => {
    if (!pts.length) return;
    ctx.beginPath();
    const [x0, y0] = mapCourt2D(pts[0][0], pts[0][1]);
    ctx.moveTo(x0, y0);
    for (let i = 1; i < pts.length; i++) {
      const [xi, yi] = mapCourt2D(pts[i][0], pts[i][1]);
      ctx.lineTo(xi, yi);
    }
    if (close) ctx.closePath();
  };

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

  const [rimPx, rimPy] = mapCourt2D(75, 18);
  const paintGlow = ctx.createRadialGradient(rimPx, rimPy + 36, 12, rimPx, rimPy + 45, 220);
  paintGlow.addColorStop(0, rgba(TEAL_RGB, 0.14));
  paintGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = paintGlow;
  ctx.fillRect(courtX, courtY, courtW, courtH);

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeRect(courtX, courtY, courtW, courtH);

  const [keyL, keyT] = mapCourt2D(50.5, 0);
  const [keyR, keyB] = mapCourt2D(99.5, 58);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.fillRect(keyL, keyT, keyR - keyL, keyB - keyT);
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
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

  const [bbL, bbY] = mapCourt2D(66, 11.5);
  const [bbR] = mapCourt2D(84, 11.5);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(bbL, bbY);
  ctx.lineTo(bbR, bbY);
  ctx.stroke();

  const [hoopX, hoopY] = mapCourt2D(75, 16);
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
  ctx.font = `600 14.5px ${FONT_SANS}`;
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

  const hasPlotted = data.assistedShots.some((a) => a.svgX != null && a.svgY != null);
  if (!hasPlotted) {
    ctx.save();
    ctx.font = `600 21px ${FONT_SANS}`;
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
  ctx.restore();

  // 5. TOP CONNECTIONS header
  ctx.save();
  ctx.font = `700 16px ${FONT_SANS}`;
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('TOP CONNECTIONS', 56, 1068);
  ctx.restore();

  // 6. Footer divider & brand mark
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(56, 1256);
  ctx.lineTo(CARD_WIDTH - 56, 1256);
  ctx.stroke();

  const rightFooterText = data.gameDateLabel
    ? `basketball-austria  ·  ${data.gameDateLabel}`
    : 'basketball-austria';
  ctx.font = `500 19.5px ${FONT_SANS}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(rightFooterText, CARD_WIDTH - 56, 1298, 310);
  const rfW = Math.min(310, ctx.measureText(rightFooterText).width);
  drawBasketballBadge(ctx, CARD_WIDTH - 56 - rfW - 18, 1298, 11, '#e13b2d');
  ctx.restore();
}

function sampleQuadBezier(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number
): [number, number] {
  const mt = 1 - t;
  return [
    mt * mt * x0 + 2 * mt * t * cx + t * t * x1,
    mt * mt * y0 + 2 * mt * t * cy + t * t * y1,
  ];
}

function drawFloorGeneralDynamicFrame(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  timedAssists: TimedAssist[],
  bibTags: FloorGeneralBibTag[],
  sweepDurationSec: number,
  ms: number
): void {
  const sec = ms / 1000;
  const sweepU = win(sec, SWEEP_START_SEC, SWEEP_END_SEC);
  const currentGameT = secToGameT(sec, sweepDurationSec);

  // Schedule each assist's pass flight chronologically
  const scheduled = timedAssists.map((item) => {
    const launchSec = gameTToSec(item.t, sweepDurationSec);
    const passDur = item.isSpotlight ? 0.62 : 0.42;
    const landSec = launchSec + passDur;
    const passU = easeInOutCubic(clamp01((sec - launchSec) / passDur));
    return {
      ...item,
      launchSec,
      landSec,
      passU,
      ageAfterLaunch: sec - launchSec,
      ageAfterLand: sec - landSec,
    };
  });

  // Live assist counter + per-recipient tallies synced to pass arrivals
  let liveAssists = 0;
  let astFlash = 0;
  const recCounts = new Map<string, { assists: number; points: number; lastHitAge: number }>();

  if (scheduled.length > 0) {
    for (const item of scheduled) {
      if (item.ageAfterLand >= -0.02) {
        liveAssists += 1;
        const hitAge = Math.max(0, item.ageAfterLand + 0.02);
        if (hitAge < 0.32) {
          astFlash = Math.max(astFlash, 1 - hitAge / 0.32);
        }
        const cur = recCounts.get(item.assist.recipientId);
        if (cur) {
          cur.assists += 1;
          cur.points += item.assist.points;
          cur.lastHitAge = Math.min(cur.lastHitAge, hitAge);
        } else {
          recCounts.set(item.assist.recipientId, {
            assists: 1,
            points: item.assist.points,
            lastHitAge: hitAge,
          });
        }
      }
    }
    if (sweepU >= 0.999) {
      liveAssists = data.assists;
    }
  } else {
    liveAssists = Math.round(data.assists * easeOutCubic(sweepU));
  }

  // Dynamic Hero AST Counter (top-right)
  const rightX = CARD_WIDTH - 56;
  ctx.save();
  ctx.font = `700 26px ${FONT_DISPLAY}`;
  const unitW = ctx.measureText('AST').width;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#5eead4';
  ctx.fillText('AST', rightX, 310);

  const popScale = 1 + astFlash * 0.085;
  ctx.translate(rightX - unitW - 10, 312);
  ctx.scale(popScale, popScale);
  ctx.font = `800 62px ${FONT_DISPLAY}`;
  ctx.shadowColor = astFlash > 0.05 ? rgba(TEAL_BRIGHT_RGB, astFlash * 0.9) : 'transparent';
  ctx.shadowBlur = 18 * astFlash;
  ctx.fillStyle = astFlash > 0.35 ? '#ccfbf1' : '#ffffff';
  ctx.fillText(String(liveAssists), 0, 0);
  ctx.restore();

  // Spotlight Focus Dim-Back while the clutch/spotlight dime zips across the court
  const spotItem = scheduled.find((s) => s.isSpotlight && s.assist.svgX != null && s.assist.svgY != null) ?? null;
  let earlierDim = 1;
  if (spotItem) {
    const focusIn = easeOutCubic(win(sec, spotItem.launchSec - 0.05, spotItem.launchSec + 0.2));
    const focusOut = easeInOutCubic(win(sec, spotItem.landSec + 0.35, spotItem.landSec + 0.9));
    const focusAmt = focusIn * (1 - focusOut * 0.72);
    earlierDim = 1 - focusAmt * 0.42;
  }

  // Plotted court animations
  const plotted = scheduled.filter(
    (s) => s.assist.svgX != null && s.assist.svgY != null
  );

  if (plotted.length > 0) {
    const [hubX, hubY] = mapCourt2D(64, 102);

    // Hub launch pulse when any pass leaves the playmaker
    let hubPulse = 0;
    for (const item of plotted) {
      if (item.ageAfterLaunch >= 0 && item.ageAfterLaunch < 0.42) {
        hubPulse = Math.max(hubPulse, 1 - item.ageAfterLaunch / 0.42);
      }
    }

    // Layer A: Chronological Curved Pass Rays
    const orderedRays = [...plotted].sort((a, b) =>
      a.isSpotlight === b.isSpotlight ? 0 : a.isSpotlight ? 1 : -1
    );

    for (const item of orderedRays) {
      if (item.ageAfterLaunch < 0 || item.passU <= 0.002) continue;
      const a = item.assist;
      const [tx, ty] = mapCourt2D(a.svgX!, a.svgY!);
      const rayRgb = a.isThree ? GOLD_RGB : TEAL_BRIGHT_RGB;
      const dx = tx - hubX;
      const dy = ty - hubY;
      const bend = a.isThree ? (tx < hubX ? -0.22 : 0.22) : (tx < hubX ? -0.14 : 0.14);
      const cx = (hubX + tx) / 2 - dy * bend;
      const cy = (hubY + ty) / 2 + dx * bend * 0.65;

      const steps = 26;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= steps; i++) {
        pts.push(sampleQuadBezier(hubX, hubY, cx, cy, tx, ty, (i / steps) * item.passU));
      }

      const alphaMul = item.isSpotlight ? 1 : earlierDim;
      const isZipping = item.passU < 0.995;
      const grad = ctx.createLinearGradient(hubX, hubY, tx, ty);
      grad.addColorStop(0, rgba(TEAL_BRIGHT_RGB, 0.2));
      grad.addColorStop(0.55, rgba(rayRgb, item.isSpotlight ? 0.72 : 0.56));
      grad.addColorStop(1, rgba(rayRgb, 0.96));

      ctx.save();
      ctx.globalAlpha = alphaMul;
      ctx.strokeStyle = grad;
      ctx.lineWidth = item.isSpotlight ? 3.8 : isZipping ? 3.0 : 2.3;
      ctx.lineCap = 'round';
      ctx.shadowColor = rgba(rayRgb, item.isSpotlight ? 0.9 : 0.65);
      ctx.shadowBlur = item.isSpotlight ? 16 : 10;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();

      // Leading pass comet head while zipping across the floor
      if (isZipping) {
        const head = pts[pts.length - 1];
        const headR = item.isSpotlight ? 14 : 10;
        ctx.shadowColor = a.isThree ? '#fef08a' : '#99f6e4';
        ctx.shadowBlur = item.isSpotlight ? 24 : 16;
        const hGrad = ctx.createRadialGradient(head[0], head[1], 1, head[0], head[1], headR);
        hGrad.addColorStop(0, '#ffffff');
        hGrad.addColorStop(0.45, a.isThree ? '#fde047' : '#5eead4');
        hGrad.addColorStop(1, rgba(rayRgb, 0));
        ctx.fillStyle = hGrad;
        ctx.beginPath();
        ctx.arc(head[0], head[1], headR, 0, Math.PI * 2);
        ctx.fill();
      } else if (sec > 4.65) {
        // Subtle outgoing pass pulse gliding along settled rays during finale hold
        const phase = ((sec - 4.65) * (item.isSpotlight ? 0.95 : 0.62) + (a.svgX! * 0.011)) % 1;
        const [gx, gy] = sampleQuadBezier(hubX, hubY, cx, cy, tx, ty, phase);
        ctx.shadowColor = a.isThree ? '#fde047' : '#5eead4';
        ctx.shadowBlur = 12;
        ctx.fillStyle = a.isThree ? 'rgba(254, 249, 195, 0.9)' : 'rgba(204, 251, 241, 0.85)';
        ctx.beginPath();
        ctx.arc(gx, gy, item.isSpotlight ? 4.8 : 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Playmaker Hub Node + outgoing pulse ring
    if (hubPulse > 0.02) {
      const rU = 1 - hubPulse;
      ctx.save();
      ctx.strokeStyle = rgba(TEAL_BRIGHT_RGB, hubPulse * 0.85);
      ctx.lineWidth = 2.6 * hubPulse;
      ctx.beginPath();
      ctx.arc(hubX, hubY, 21 + rU * 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    const hubPop = 1 + hubPulse * 0.08;
    ctx.translate(hubX, hubY);
    ctx.scale(hubPop, hubPop);
    ctx.shadowColor = rgba(TEAL_BRIGHT_RGB, 0.92);
    ctx.shadowBlur = 22 + hubPulse * 10;
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 3;
    ctx.fillStyle = 'rgba(13, 74, 72, 0.92)';
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ccfbf1';
    ctx.font = `800 15px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(data.bib || 'PG', 0, 1);
    ctx.restore();

    // Layer B: Target Catch Orbs + Arrival Ripples
    for (const item of orderedRays) {
      if (item.ageAfterLand < -0.02) continue;
      const a = item.assist;
      const catchAge = Math.max(0, item.ageAfterLand + 0.02);
      const popU = easeOutBack(clamp01(catchAge / 0.28));
      const [tx, ty] = mapCourt2D(a.svgX!, a.svgY!);
      const orbRgb = a.isThree ? GOLD_RGB : TEAL_BRIGHT_RGB;
      const alphaMul = item.isSpotlight ? 1 : Math.max(0.65, earlierDim);

      // Catch sonar ripple
      if (catchAge < 0.58) {
        const rU = easeOutQuart(catchAge / 0.58);
        ctx.save();
        ctx.strokeStyle = rgba(orbRgb, (1 - rU) * 0.92 * alphaMul);
        ctx.lineWidth = (item.isSpotlight ? 3.4 : 2.6) * (1 - rU * 0.45);
        ctx.beginPath();
        ctx.arc(tx, ty, 12 + rU * (item.isSpotlight ? 50 : 32), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (item.isSpotlight || a.isClutch) {
        const breathe = 1 + 0.065 * Math.sin(catchAge * 4.8);
        ctx.save();
        ctx.globalAlpha = alphaMul;
        ctx.shadowColor = rgba(orbRgb, 0.92);
        ctx.shadowBlur = item.isSpotlight ? 20 : 14;
        ctx.strokeStyle = a.isThree ? '#fde047' : '#5eead4';
        ctx.lineWidth = item.isSpotlight ? 3.2 : 2.4;
        ctx.beginPath();
        ctx.arc(tx, ty, 20 * clamp01(popU) * breathe, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const orbR = Math.max(0.5, 12 * popU);
      ctx.save();
      ctx.globalAlpha = alphaMul;
      ctx.shadowColor = rgba(orbRgb, 0.92);
      ctx.shadowBlur = 20;
      const orbGrad = ctx.createRadialGradient(
        tx - 3,
        ty - 3,
        1.5,
        tx,
        ty,
        Math.max(2, orbR + 1)
      );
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
      ctx.arc(tx, ty, orbR, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = a.isThree
        ? 'rgba(254, 249, 195, 0.8)'
        : 'rgba(204, 251, 241, 0.8)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // Layer C: Frosted Spotlight Assist Callout Pill
    if (spotItem && data.spotlightAssist) {
      const pillStart = Math.max(spotItem.landSec + 0.08, SWEEP_END_SEC - 0.15);
      const pillU = win(sec, pillStart, pillStart + 0.6);
      if (pillU > 0) {
        const stemU = easeOutCubic(clamp01(pillU / 0.4));
        const boxU = easeOutBack(clamp01((pillU - 0.22) / 0.78));
        const [sx, sy] = mapCourt2D(spotItem.assist.svgX!, spotItem.assist.svgY!);
        const text = data.spotlightAssist.calloutText;

        ctx.save();
        ctx.font = `600 18px ${FONT_SANS}`;
        const pillW = Math.min(440, Math.max(220, ctx.measureText(text).width + 38));
        const pillH = 44;
        const { courtX, courtY, courtW, courtH } = TAKEOVER_COURT;
        const placeBelow = sy < courtY + courtH * 0.66;
        const pillX = Math.max(
          courtX + 16,
          Math.min(courtX + courtW - pillW - 16, sx - pillW / 2)
        );
        const pillY = placeBelow
          ? Math.min(courtY + courtH - pillH - 16, sy + 50)
          : Math.max(courtY + 18, sy - 50 - pillH);

        const stemStartY = placeBelow ? sy + 21 : sy - 21;
        const stemEndY = placeBelow ? pillY : pillY + pillH;
        const stemX = Math.max(pillX + 20, Math.min(pillX + pillW - 20, sx));

        ctx.strokeStyle = data.spotlightAssist.isThree
          ? 'rgba(251, 191, 36, 0.6)'
          : 'rgba(45, 212, 191, 0.6)';
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(sx, stemStartY);
        ctx.lineTo(
          sx + (stemX - sx) * stemU,
          stemStartY + (stemEndY - stemStartY) * stemU
        );
        ctx.stroke();

        if (boxU > 0.01) {
          const cx = pillX + pillW / 2;
          const cy = pillY + pillH / 2;
          ctx.translate(cx, cy);
          ctx.scale(0.86 + 0.14 * boxU, 0.86 + 0.14 * boxU);
          ctx.globalAlpha = clamp01(boxU);
          ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
          ctx.shadowBlur = 18;
          ctx.shadowOffsetY = 6;
          drawRoundedRect(ctx, -pillW / 2, -pillH / 2, pillW, pillH, 16);
          ctx.fillStyle = 'rgba(15, 22, 31, 0.94)';
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.strokeStyle = data.spotlightAssist.isThree
            ? 'rgba(251, 191, 36, 0.55)'
            : 'rgba(45, 212, 191, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = '#e2e8f0';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, 0, 1, pillW - 24);
        }
        ctx.restore();
      }
    }

    // Layer D: Collision-checked #bib tags pop in on each recipient's first catch
    for (const tag of bibTags) {
      const hitSec = gameTToSec(tag.firstT, sweepDurationSec) + 0.42;
      const u = easeOutBack(win(sec, hitSec, hitSec + 0.28));
      if (u <= 0.01) continue;
      ctx.save();
      const cx = tag.x + tag.w / 2;
      const cy = tag.y + tag.h / 2;
      ctx.translate(cx, cy);
      ctx.scale(0.8 + 0.2 * u, 0.8 + 0.2 * u);
      ctx.globalAlpha = clamp01(u);
      drawRoundedRect(ctx, -tag.w / 2, -tag.h / 2, tag.w, tag.h, 8);
      ctx.fillStyle = 'rgba(13, 18, 27, 0.9)';
      ctx.fill();
      ctx.strokeStyle = tag.isThree
        ? 'rgba(251, 191, 36, 0.45)'
        : 'rgba(45, 212, 191, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.font = `700 13.5px ${FONT_DISPLAY}`;
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag.bib, 0, 0.5);
      ctx.restore();
    }
  }

  // Synchronized Quarter Progress Strip opposite "TOP CONNECTIONS"
  const boundaries =
    data.gameFlow.boundaries.length > 0
      ? data.gameFlow.boundaries
      : [
          { periodId: 1, startT: 0, endT: 600, label: 'Q1' },
          { periodId: 2, startT: 600, endT: 1200, label: 'Q2' },
          { periodId: 3, startT: 1200, endT: 1800, label: 'Q3' },
          { periodId: 4, startT: 1800, endT: 2400, label: 'Q4' },
        ];
  const qStripW = Math.min(240, Math.max(176, boundaries.length * 48));
  const qStripX = CARD_WIDTH - 56 - qStripW;
  const qStripY = 1072;
  const gameFrac = clamp01(currentGameT / Math.max(1, sweepDurationSec));

  ctx.save();
  ctx.font = `700 ${boundaries.length > 4 ? 13.5 : 14.5}px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  boundaries.forEach((b, i) => {
    const qx = qStripX + (i + 0.5) * (qStripW / boundaries.length);
    const reached = (currentGameT >= b.startT && sec >= SWEEP_START_SEC) || sweepU >= 0.999;
    const isLate = b.periodId >= 4;
    ctx.fillStyle =
      isLate && reached
        ? '#fde047'
        : reached
        ? '#5eead4'
        : 'rgba(148, 163, 184, 0.34)';
    ctx.fillText(b.label, qx, qStripY - 6);
  });
  drawRoundedRect(ctx, qStripX, qStripY, qStripW, 3.5, 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fill();
  if (gameFrac > 0.005) {
    drawRoundedRect(ctx, qStripX, qStripY, qStripW * gameFrac, 3.5, 2);
    const tGrad = ctx.createLinearGradient(qStripX, 0, qStripX + qStripW, 0);
    tGrad.addColorStop(0, '#14b8a6');
    tGrad.addColorStop(0.75, '#2dd4bf');
    tGrad.addColorStop(1, '#fde047');
    ctx.fillStyle = tGrad;
    ctx.fill();
  }
  ctx.restore();

  // 5. TOP CONNECTIONS live cards below court
  const connX = 56;
  const connW = CARD_WIDTH - 112;
  const top3 = data.assistRecipients.slice(0, 3);
  const rowY = 1086;
  const rowH = 114;

  ctx.save();
  if (top3.length > 0) {
    const gap = 16;
    const itemW = (connW - gap * (top3.length - 1)) / top3.length;
    const maxPts = Math.max(1, ...top3.map((r) => r.points));

    top3.forEach((rec, idx) => {
      const ix = connX + idx * (itemW + gap);
      const mostlyThree = rec.threeAssists > rec.twoAssists;
      const barColor = mostlyThree ? '#fbbf24' : '#2dd4bf';
      const liveRec = recCounts.get(rec.personId);
      const curAst = sweepU >= 0.999 ? rec.assists : liveRec?.assists ?? 0;
      const curPts = sweepU >= 0.999 ? rec.points : liveRec?.points ?? 0;
      const flash =
        liveRec && liveRec.lastHitAge < 0.42
          ? 1 - liveRec.lastHitAge / 0.42
          : 0;

      drawRoundedRect(ctx, ix, rowY, itemW, rowH, 16);
      ctx.fillStyle =
        flash > 0.05
          ? rgba(mostlyThree ? GOLD_RGB : TEAL_BRIGHT_RGB, 0.06 + flash * 0.1)
          : 'rgba(255, 255, 255, 0.04)';
      ctx.fill();
      ctx.strokeStyle =
        flash > 0.05
          ? rgba(mostlyThree ? GOLD_RGB : TEAL_BRIGHT_RGB, 0.35 + flash * 0.45)
          : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      drawRoundedRect(ctx, ix + 12, rowY + 18, 5, rowH - 36, 3);
      ctx.fillStyle = curAst > 0 ? barColor : 'rgba(255, 255, 255, 0.16)';
      ctx.fill();

      const label = [rec.bib, rec.lastName].filter(Boolean).join(' ');
      ctx.font = `800 22px ${FONT_DISPLAY}`;
      ctx.fillStyle = curAst > 0 ? '#f8fafc' : 'rgba(248, 250, 252, 0.45)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(label, ix + 28, rowY + 46, itemW - 42);

      ctx.font = `600 18.5px ${FONT_SANS}`;
      ctx.fillStyle = curAst > 0 ? '#cbd5e1' : 'rgba(203, 213, 225, 0.35)';
      ctx.fillText(
        `${curAst} AST  ·  ${curPts} PTS`,
        ix + 28,
        rowY + 76,
        itemW - 42
      );

      const trackX = ix + 28;
      const trackY = rowY + rowH - 18;
      const trackW = itemW - 44;
      drawRoundedRect(ctx, trackX, trackY, trackW, 5, 3);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fill();
      if (curPts > 0) {
        drawRoundedRect(
          ctx,
          trackX,
          trackY,
          Math.max(16, (curPts / maxPts) * trackW),
          5,
          3
        );
        ctx.fillStyle = barColor;
        ctx.fill();
      }
    });
  } else {
    drawRoundedRect(ctx, connX, rowY, connW, rowH, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.globalAlpha = easeOutCubic(win(sec, 0.4, 1.1));
    ctx.font = `600 21px ${FONT_DISPLAY}`;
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

  // 6. Footer Assist Splits
  const splitsAlpha = easeOutCubic(win(sec, 3.55, 4.25));
  if (splitsAlpha > 0.01) {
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
      footerParts.push(`${sharePct}% OF TEAM PTS`);
    }
    ctx.save();
    ctx.globalAlpha = splitsAlpha;
    ctx.font = `500 19.5px ${FONT_SANS}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(footerParts.join('  ·  '), 56, 1298, 650);
    ctx.restore();
  }
}

// ===========================================================================
// PAINT & GLASS ANIMATED RENDERER (2.5D Rim Pulse + Rising BLK Pillars + Live Bars)
// ===========================================================================
const VIOLET_RGB: [number, number, number] = [168, 85, 247];
const VIOLET_BRIGHT_RGB: [number, number, number] = [192, 132, 252];
const INDIGO_RGB: [number, number, number] = [99, 102, 241];
const AMBER_RGB: [number, number, number] = [251, 146, 60];

const PAINT_PILLAR_SPOTS: Array<[number, number]> = [
  [62, 22],
  [86, 26],
  [67, 17],
  [82, 20],
  [75, 29],
];

function projPaint(svgX: number, svgY: number, z = 0): [number, number] {
  const cx = 540;
  const cy = 666;
  const x = (svgX - 75) / 75;
  const y = (svgY - 70) / 70;
  return [cx + x * 238 - y * 214, cy + x * 124 + y * 118 - z];
}

function tracePaintPoly(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number, number?]>,
  close = false
): void {
  if (!pts.length) return;
  ctx.beginPath();
  const [x0, y0] = projPaint(pts[0][0], pts[0][1], pts[0][2] ?? 0);
  ctx.moveTo(x0, y0);
  for (let i = 1; i < pts.length; i++) {
    const [xi, yi] = projPaint(pts[i][0], pts[i][1], pts[i][2] ?? 0);
    ctx.lineTo(xi, yi);
  }
  if (close) ctx.closePath();
}

interface PaintSchedule {
  blockTimes: number[];
  orebTimes: number[];
  reboundEvents: Array<{ t: number; periodId: number }>;
  paintMakeEvents: Array<{ t: number; periodId: number }>;
}

function buildPaintAnimationSchedule(
  data: PlayerGameCardData,
  sweepDurationSec: number
): PaintSchedule {
  const rawEvents = data.paintTimelineEvents || [];
  const blockTimes = rawEvents
    .filter((e) => e.kind === 'block')
    .map((e) => Math.max(0, Math.min(sweepDurationSec, e.t)))
    .sort((a, b) => a - b);

  // Fill any un-timestamped box-score blocks proportionally across the game
  if (data.blocks > blockTimes.length) {
    const missing = data.blocks - blockTimes.length;
    for (let i = 0; i < missing; i++) {
      const frac = missing === 1 ? 0.58 : 0.22 + (i / (missing - 1)) * 0.66;
      blockTimes.push(sweepDurationSec * frac);
    }
    blockTimes.sort((a, b) => a - b);
  }

  const reboundEvents = rawEvents
    .filter((e) => e.kind === 'rebound' || e.kind === 'oreb' || e.kind === 'dreb')
    .map((e) => ({
      t: Math.max(0, Math.min(sweepDurationSec, e.t)),
      periodId: e.periodId,
    }))
    .sort((a, b) => a.t - b.t);

  const explicitOreb = rawEvents
    .filter((e) => e.kind === 'oreb')
    .map((e) => Math.max(0, Math.min(sweepDurationSec, e.t)))
    .sort((a, b) => a - b);

  const orebTimes: number[] = [...explicitOreb];
  if (data.reboundsOffensive > orebTimes.length) {
    const needed = data.reboundsOffensive - orebTimes.length;
    if (reboundEvents.length >= needed && reboundEvents.length > 0) {
      for (let i = 0; i < needed; i++) {
        const idx = Math.min(
          reboundEvents.length - 1,
          Math.floor(((i + 0.5) / needed) * reboundEvents.length)
        );
        orebTimes.push(reboundEvents[idx].t);
      }
    } else {
      for (let i = 0; i < needed; i++) {
        const frac = needed === 1 ? 0.45 : 0.14 + (i / (needed - 1)) * 0.74;
        orebTimes.push(sweepDurationSec * frac);
      }
    }
    orebTimes.sort((a, b) => a - b);
  }

  const paintMakeEvents = rawEvents
    .filter((e) => e.kind === 'paintMake')
    .map((e) => ({
      t: Math.max(0, Math.min(sweepDurationSec, e.t)),
      periodId: e.periodId,
    }))
    .sort((a, b) => a.t - b.t);

  return {
    blockTimes,
    orebTimes,
    reboundEvents,
    paintMakeEvents,
  };
}

function drawPaintGlassStaticBase(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  options: RenderGameCardOptions
): void {
  // 1. Studio background + architectural grid + violet/amber ambient lighting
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
  topGlow.addColorStop(0, rgba(VIOLET_RGB, 0.3));
  topGlow.addColorStop(0.55, rgba(VIOLET_RGB, 0.09));
  topGlow.addColorStop(1, 'rgba(8, 10, 15, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, 720);

  const hoopGlow = ctx.createRadialGradient(670, 520, 20, 650, 540, 420);
  hoopGlow.addColorStop(0, rgba(VIOLET_RGB, 0.16));
  hoopGlow.addColorStop(0.55, rgba(AMBER_RGB, 0.07));
  hoopGlow.addColorStop(1, 'rgba(8, 10, 15, 0)');
  ctx.fillStyle = hoopGlow;
  ctx.fillRect(0, 240, CARD_WIDTH, 720);

  // 2. Top league & scoreboard pills
  const topY = 48;
  const pillH = 52;
  const winPrefix =
    data.isWin === true ? 'W · ' : data.isWin === false ? 'L · ' : '';
  const scoreText = `${winPrefix}${data.homeCode} ${data.homeScore} – ${data.awayScore} ${data.awayCode}`;
  ctx.font = `800 21.5px ${FONT_DISPLAY}`;
  const rightPillW = Math.min(400, ctx.measureText(scoreText).width + 52);
  const rightPillX = CARD_WIDTH - 56 - rightPillW;

  const leaguePillText = `${data.leagueLabel} · ${data.statusBadge}`;
  ctx.font = `600 20.5px ${FONT_SANS}`;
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

  ctx.font = `800 21.5px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.fillText(
    scoreText,
    rightPillX + rightPillW / 2,
    topY + pillH / 2 + 1,
    rightPillW - 28
  );

  // 3. Dramatic violet portrait header (headline stat tokens drawn dynamically!)
  const avatarCx = 160;
  const avatarCy = 232;
  const avatarR = 84;

  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR + 5, 0, Math.PI * 2);
  ctx.shadowColor = rgba(VIOLET_BRIGHT_RGB, 0.92);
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
    ctx.fillStyle = rgba(VIOLET_RGB, 0.2);
    ctx.fillRect(avatarCx - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 52px ${FONT_DISPLAY}`;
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
  ctx.font = `800 ${nameSize}px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(displayName, infoX, 198, maxNameW);

  const teamSub = [data.bib, data.teamName.toUpperCase(), 'PAINT & GLASS']
    .filter(Boolean)
    .join(' · ');
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillStyle = '#c084fc';
  ctx.fillText(teamSub, infoX, 236, maxNameW);

  // 4. Static 2.5D Isometric Dark Hardwood Slab & FIBA Lines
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
    tracePaintPoly(ctx, [[x0, 0], [x1, 0], [x1, 140], [x0, 140]], true);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.022)' : 'rgba(0, 0, 0, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.022)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  const [pCx, pCy] = projPaint(75, 30);
  const keyGlow = ctx.createRadialGradient(pCx, pCy, 10, pCx, pCy, 240);
  keyGlow.addColorStop(0, rgba(VIOLET_RGB, 0.2));
  keyGlow.addColorStop(0.6, rgba(AMBER_RGB, 0.06));
  keyGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = keyGlow;
  ctx.fillRect(40, 380, CARD_WIDTH - 80, 560);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  tracePaintPoly(ctx, [[1, 1], [149, 1], [149, 139], [1, 139]], true);
  ctx.stroke();

  tracePaintPoly(ctx, [[50.5, 1], [99.5, 1], [99.5, 58], [50.5, 58]], true);
  ctx.fillStyle = rgba(VIOLET_RGB, 0.12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(233, 213, 255, 0.55)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.lineWidth = 1.8;
  tracePaintPoly(ctx, sampleArc(75, 58, 18, 0, Math.PI, 36));
  ctx.stroke();
  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  tracePaintPoly(ctx, sampleArc(75, 58, 18, Math.PI, Math.PI * 2, 36));
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  tracePaintPoly(ctx, sampleArc(75, 15.75, 12.5, 0, Math.PI, 28));
  ctx.stroke();

  const sAng = Math.acos((141 - 75) / 67.5);
  tracePaintPoly(ctx, [
    [141, 1, 0],
    ...sampleArc(75, 15.75, 67.5, sAng, Math.PI - sAng, 60, 0),
    [9, 1, 0],
  ]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 2;
  ctx.stroke();

  tracePaintPoly(ctx, sampleArc(75, 139, 18, Math.PI, Math.PI * 2, 32));
  ctx.stroke();
  ctx.restore();

  // 5. QUARTER GLASS & PAINT PULSE Outer Card Frame + Header + Legend
  const pulseX = 56;
  const pulseY = 948;
  const pulseW = CARD_WIDTH - 112;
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

  ctx.font = `700 17px ${FONT_SANS}`;
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('QUARTER GLASS & PAINT PULSE', pulseX + 28, pulseY + 34);

  ctx.font = `600 14.5px ${FONT_SANS}`;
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
  ctx.restore();

  // 6. Studio footer divider & brand mark
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(64, 1248);
  ctx.lineTo(CARD_WIDTH - 64, 1248);
  ctx.stroke();

  const brandRightX = CARD_WIDTH - 64;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = `800 17px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#e5e7eb';
  ctx.fillText('BASKETBALL', brandRightX, 1288);
  ctx.font = `700 17px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#9ca3af';
  ctx.fillText('AUSTRIA', brandRightX, 1308);
  drawBasketballBadge(ctx, brandRightX - 134, 1298, 17, '#e13b2d');
  ctx.restore();
}

function drawPaint3DHoop(
  ctx: CanvasRenderingContext2D,
  blockShieldPulse = 0
): void {
  const rimZ = 92;
  const rimX = 75;
  const rimY = 15.2;
  const bbY = 11.5;

  ctx.save();
  const [bL, bLy] = projPaint(72.6, -5.5, 0);
  const [bR, bRy] = projPaint(77.4, -5.5, 0);
  const [tL, tLy] = projPaint(72.8, -5.5, rimZ + 34);
  const [tR, tRy] = projPaint(77.2, -5.5, rimZ + 34);
  const [armX, armY] = projPaint(75, bbY, rimZ + 20);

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

  const bbBotZ = rimZ - 6;
  const bbTopZ = rimZ + 52;
  tracePaintPoly(
    ctx,
    [
      [65.5, bbY, bbBotZ],
      [84.5, bbY, bbBotZ],
      [84.5, bbY, bbTopZ],
      [65.5, bbY, bbTopZ],
    ],
    true
  );
  ctx.fillStyle =
    blockShieldPulse > 0.05
      ? rgba(VIOLET_BRIGHT_RGB, 0.12 + blockShieldPulse * 0.18)
      : 'rgba(226, 232, 240, 0.12)';
  ctx.fill();
  ctx.strokeStyle =
    blockShieldPulse > 0.05
      ? rgba(VIOLET_BRIGHT_RGB, 0.72 + blockShieldPulse * 0.25)
      : 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  tracePaintPoly(
    ctx,
    [
      [71.6, bbY, rimZ + 2],
      [78.4, bbY, rimZ + 2],
      [78.4, bbY, rimZ + 24],
      [71.6, bbY, rimZ + 24],
    ],
    true
  );
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const rPts = sampleArc(rimX, rimY, 3.1, 0, Math.PI * 2, 12, rimZ);
  const nPts = sampleArc(rimX, rimY, 1.85, 0, Math.PI * 2, 12, rimZ - 24);
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.44)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 12; i++) {
    const [tx, ty] = projPaint(rPts[i][0], rPts[i][1], rPts[i][2]);
    const [b1x, b1y] = projPaint(
      nPts[(i + 2) % 12][0],
      nPts[(i + 2) % 12][1],
      nPts[(i + 2) % 12][2]
    );
    const [b2x, b2y] = projPaint(
      nPts[(i + 10) % 12][0],
      nPts[(i + 10) % 12][1],
      nPts[(i + 10) % 12][2]
    );
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(b1x, b1y);
    ctx.moveTo(tx, ty);
    ctx.lineTo(b2x, b2y);
    ctx.stroke();
  }

  ctx.shadowColor =
    blockShieldPulse > 0.15
      ? rgba(VIOLET_BRIGHT_RGB, 0.95)
      : 'rgba(249, 115, 22, 0.85)';
  ctx.shadowBlur = 12 + blockShieldPulse * 14;
  tracePaintPoly(ctx, sampleArc(rimX, rimY, 3.1, 0, Math.PI * 2, 26, rimZ), true);
  ctx.strokeStyle = blockShieldPulse > 0.25 ? '#e9d5ff' : '#fb923c';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.restore();
}

function drawPaintGlassDynamicFrame(
  ctx: CanvasRenderingContext2D,
  data: PlayerGameCardData,
  timedShots: TimedShot[],
  schedule: PaintSchedule,
  sweepDurationSec: number,
  ms: number
): void {
  const sec = ms / 1000;
  const sweepU = win(sec, SWEEP_START_SEC, SWEEP_END_SEC);
  const currentGameT = secToGameT(sec, sweepDurationSec);

  // Live PTS, REB, OREB, DREB, PAINT PTS, BLK counters synced to chronological events
  let livePts = 0;
  let ptsFlash = 0;
  if (data.gameFlow.scoringPins.length > 0) {
    for (const pin of data.gameFlow.scoringPins) {
      if (currentGameT >= pin.t) {
        livePts += pin.points;
        const age = sec - gameTToSec(pin.t, sweepDurationSec);
        if (age >= 0 && age < 0.28) ptsFlash = Math.max(ptsFlash, 1 - age / 0.28);
      }
    }
    if (sweepU >= 0.999) livePts = data.points;
  } else {
    livePts = Math.round(data.points * easeOutCubic(sweepU));
  }

  let liveReb = 0;
  let rebFlash = 0;
  if (schedule.reboundEvents.length > 0) {
    for (const ev of schedule.reboundEvents) {
      if (currentGameT >= ev.t) {
        liveReb += 1;
        const age = sec - gameTToSec(ev.t, sweepDurationSec);
        if (age >= 0 && age < 0.28) rebFlash = Math.max(rebFlash, 1 - age / 0.28);
      }
    }
    if (sweepU >= 0.999) liveReb = data.rebounds;
  } else {
    liveReb = Math.round(data.rebounds * easeOutCubic(sweepU));
  }

  let liveOreb = 0;
  let orebFlash = 0;
  for (const ot of schedule.orebTimes) {
    if (currentGameT >= ot) {
      liveOreb += 1;
      const age = sec - gameTToSec(ot, sweepDurationSec);
      if (age >= 0 && age < 0.65) orebFlash = Math.max(orebFlash, 1 - age / 0.65);
    }
  }
  if (sweepU >= 0.999) liveOreb = data.reboundsOffensive;

  const liveDreb =
    sweepU >= 0.999
      ? data.reboundsDefensive
      : Math.min(data.reboundsDefensive, Math.max(0, liveReb - liveOreb));

  let liveBlk = 0;
  let blkFlash = 0;
  for (const bt of schedule.blockTimes) {
    if (currentGameT >= bt) {
      liveBlk += 1;
      const age = sec - gameTToSec(bt, sweepDurationSec);
      if (age >= 0 && age < 0.55) blkFlash = Math.max(blkFlash, 1 - age / 0.55);
    }
  }
  if (sweepU >= 0.999) liveBlk = data.blocks;

  let livePaintPts = 0;
  if (schedule.paintMakeEvents.length > 0) {
    for (const pm of schedule.paintMakeEvents) {
      if (currentGameT >= pm.t) livePaintPts += 2;
    }
    if (sweepU >= 0.999) livePaintPts = data.pointsInThePaint;
  } else {
    livePaintPts = Math.round(data.pointsInThePaint * easeOutCubic(sweepU));
  }

  // Headline Stat Row (fixed slot width using final text so tokens never jitter!)
  const infoX = 284;
  const maxNameW = CARD_WIDTH - infoX - 56;
  const statTokens: Array<{ text: string; liveText?: string; color: string; glow?: number }> = [
    {
      text: `${data.points} PTS`,
      liveText: `${livePts} PTS`,
      color: ptsFlash > 0.3 ? '#fef08a' : '#ffffff',
      glow: ptsFlash,
    },
    {
      text: `${data.rebounds} REB`,
      liveText: `${liveReb} REB`,
      color: rebFlash > 0.3 ? '#f3e8ff' : '#e9d5ff',
      glow: rebFlash,
    },
  ];
  if (data.blocks > 0) {
    statTokens.push({
      text: `${data.blocks} BLK`,
      liveText: `${liveBlk} BLK`,
      color: blkFlash > 0.25 ? '#f5d0fe' : '#c084fc',
      glow: blkFlash,
    });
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
    ctx.font = `800 ${candidateSize}px ${FONT_DISPLAY}`;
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
  ctx.save();
  ctx.font = `800 ${statFontSize}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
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
    ctx.shadowColor =
      tok.glow && tok.glow > 0.05 ? rgba(VIOLET_BRIGHT_RGB, tok.glow * 0.9) : 'transparent';
    ctx.shadowBlur = (tok.glow || 0) * 16;
    ctx.fillStyle = tok.color;
    ctx.fillText(tok.liveText ?? tok.text, statX, statY);
    statX += ctx.measureText(tok.text).width;
  });
  ctx.restore();

  // Concentric Indigo-Violet OREB Floor Ripple on Low Block (pulses on each OREB!)
  if (data.reboundsOffensive > 0 && liveOreb > 0) {
    const orebSpot: [number, number] = [94, 34];
    const breathe = 1 + 0.05 * Math.sin(sec * 3.8);
    const orebReveal = easeOutCubic(
      win(
        sec,
        gameTToSec(schedule.orebTimes[0] ?? 0, sweepDurationSec),
        gameTToSec(schedule.orebTimes[0] ?? 0, sweepDurationSec) + 0.35
      )
    );

    // Expanding shockwave ring on each OREB grab
    for (const ot of schedule.orebTimes) {
      const age = sec - gameTToSec(ot, sweepDurationSec);
      if (age >= 0 && age < 0.75) {
        const rU = easeOutQuart(age / 0.75);
        ctx.save();
        ctx.shadowColor = rgba(INDIGO_RGB, 0.9);
        ctx.shadowBlur = 16;
        tracePaintPoly(
          ctx,
          sampleArc(orebSpot[0], orebSpot[1], 5.2 + rU * 18, 0, Math.PI * 2, 28, 0),
          true
        );
        ctx.strokeStyle = rgba(VIOLET_BRIGHT_RGB, (1 - rU) * 0.92);
        ctx.lineWidth = 2.8 * (1 - rU * 0.4);
        ctx.stroke();
        ctx.restore();
      }
    }

    for (const [rad, alpha] of [
      [13 * breathe, 0.22],
      [9 * breathe, 0.42],
      [5.2, 0.82],
    ] as Array<[number, number]>) {
      ctx.save();
      ctx.globalAlpha = orebReveal;
      ctx.shadowColor = rgba(INDIGO_RGB, 0.85);
      ctx.shadowBlur = 14 + orebFlash * 10;
      tracePaintPoly(
        ctx,
        sampleArc(orebSpot[0], orebSpot[1], rad, 0, Math.PI * 2, 28, 0),
        true
      );
      ctx.strokeStyle = rgba(VIOLET_BRIGHT_RGB, Math.min(1, alpha + orebFlash * 0.2));
      ctx.lineWidth = rad === 5.2 ? 2.4 : 1.6;
      ctx.stroke();
      ctx.restore();
    }

    const [ox, oy] = projPaint(orebSpot[0], orebSpot[1], 0);
    const oLabel = `${liveOreb} OREB`;
    ctx.save();
    ctx.globalAlpha = orebReveal;
    ctx.font = `700 16px ${FONT_DISPLAY}`;
    const ow = ctx.measureText(`${data.reboundsOffensive} OREB`).width + 24;
    const oh = 32;
    const oxBox = Math.min(CARD_WIDTH - 64 - ow, ox + 42);
    const oyBox = oy + 14;
    ctx.strokeStyle = rgba(VIOLET_BRIGHT_RGB, 0.55);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ox + 16, oy + 4);
    ctx.lineTo(oxBox, oyBox + oh / 2);
    ctx.stroke();

    drawRoundedRect(ctx, oxBox, oyBox, ow, oh, 10);
    ctx.fillStyle = 'rgba(18, 16, 32, 0.92)';
    ctx.fill();
    ctx.strokeStyle = rgba(VIOLET_BRIGHT_RGB, 0.52 + orebFlash * 0.4);
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = orebFlash > 0.35 ? '#ffffff' : '#e9d5ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(oLabel, oxBox + ow / 2, oyBox + oh / 2 + 0.5);
    ctx.restore();
  }

  // Chronological misses & glowing made rings on the 2.5D hardwood
  const spotPaintId = data.spotlightPaintShot?.eventId ?? null;
  for (const item of timedShots) {
    if (item.shot.made) continue;
    const hitSec = gameTToSec(item.t, sweepDurationSec);
    const u = easeOutCubic(win(sec, hitSec, hitSec + 0.24));
    if (u <= 0) continue;
    const d = 2.6;
    const [x1, y1] = projPaint(item.shot.svgX - d, item.shot.svgY - d);
    const [x2, y2] = projPaint(item.shot.svgX + d, item.shot.svgY + d);
    const [x3, y3] = projPaint(item.shot.svgX + d, item.shot.svgY - d);
    const [x4, y4] = projPaint(item.shot.svgX - d, item.shot.svgY + d);
    ctx.save();
    ctx.globalAlpha = u;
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

  for (const item of timedShots) {
    if (!item.shot.made) continue;
    const hitSec = gameTToSec(item.t, sweepDurationSec);
    const age = sec - hitSec;
    if (age < 0) continue;
    const popU = easeOutBack(clamp01(age / 0.28));
    const isHighlight = item.isClutch || item.shot.eventId === spotPaintId;

    if (age < 0.52) {
      const rU = easeOutQuart(age / 0.52);
      ctx.save();
      tracePaintPoly(
        ctx,
        sampleArc(item.shot.svgX, item.shot.svgY, 3.8 + rU * (isHighlight ? 10 : 7), 0, Math.PI * 2, 24, 0),
        true
      );
      ctx.strokeStyle = isHighlight
        ? rgba(GOLD_RGB, (1 - rU) * 0.92)
        : rgba(AMBER_RGB, (1 - rU) * 0.85);
      ctx.lineWidth = 2.4 * (1 - rU * 0.4);
      ctx.stroke();
      ctx.restore();
    }

    if (isHighlight) {
      const pulse = 1 + 0.07 * Math.sin(age * 4.8);
      ctx.save();
      ctx.shadowColor = 'rgba(251, 191, 36, 0.85)';
      ctx.shadowBlur = 14;
      tracePaintPoly(
        ctx,
        sampleArc(item.shot.svgX, item.shot.svgY, 5.8 * clamp01(popU) * pulse, 0, Math.PI * 2, 24, 0),
        true
      );
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.1;
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.shadowColor = rgba(AMBER_RGB, 0.9);
    ctx.shadowBlur = 16;
    tracePaintPoly(
      ctx,
      sampleArc(item.shot.svgX, item.shot.svgY, 3.8 * Math.max(0.2, popU), 0, Math.PI * 2, 26, 0),
      true
    );
    ctx.fillStyle = rgba(VIOLET_RGB, 0.25);
    ctx.fill();
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 3;
    ctx.stroke();
    tracePaintPoly(
      ctx,
      sampleArc(item.shot.svgX, item.shot.svgY, 1.5 * Math.max(0.2, popU), 0, Math.PI * 2, 18, 0),
      true
    );
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  // Rising Vertical Translucent Violet BLK Energy Pillars (erupt chronologically!)
  const visiblePillars = Math.min(PAINT_PILLAR_SPOTS.length, data.blocks);
  if (visiblePillars > 0 && liveBlk > 0) {
    for (let i = 0; i < visiblePillars; i++) {
      const bt = schedule.blockTimes[i];
      if (bt == null) continue;
      const hitSec = gameTToSec(bt, sweepDurationSec);
      const age = sec - hitSec;
      if (age < 0) continue;

      const riseU = easeOutBack(clamp01(age / 0.42));
      const [pxSvg, pySvg] = PAINT_PILLAR_SPOTS[i];
      const [bx, by] = projPaint(pxSvg, pySvg, 0);
      const fullH = 115 + (i % 2) * 24;
      const curH = Math.max(4, fullH * riseU);
      const topY = by - curH;
      const shimmer = sec > 4.65 ? 0.08 * Math.sin(sec * 5 + i * 1.4) : 0;

      // Expanding violet rejection shockwave at floor base
      if (age < 0.6) {
        const sU = easeOutQuart(age / 0.6);
        ctx.save();
        tracePaintPoly(
          ctx,
          sampleArc(pxSvg, pySvg, 3.2 + sU * 11, 0, Math.PI * 2, 22, 0),
          true
        );
        ctx.strokeStyle = rgba(VIOLET_BRIGHT_RGB, (1 - sU) * 0.95);
        ctx.lineWidth = 2.8 * (1 - sU * 0.45);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      const beamGrad = ctx.createLinearGradient(bx, by, bx, topY);
      beamGrad.addColorStop(0, rgba(VIOLET_BRIGHT_RGB, Math.min(1, 0.68 + shimmer)));
      beamGrad.addColorStop(0.55, rgba(VIOLET_RGB, 0.36 + shimmer));
      beamGrad.addColorStop(1, rgba(VIOLET_RGB, 0));
      ctx.fillStyle = beamGrad;
      ctx.fillRect(bx - 7, topY, 14, curH);

      const coreGrad = ctx.createLinearGradient(bx, by, bx, topY);
      coreGrad.addColorStop(0, 'rgba(243, 232, 255, 0.95)');
      coreGrad.addColorStop(0.6, rgba(VIOLET_BRIGHT_RGB, 0.48));
      coreGrad.addColorStop(1, 'rgba(192, 132, 252, 0)');
      ctx.fillStyle = coreGrad;
      ctx.fillRect(bx - 2, topY + Math.min(12, curH * 0.2), 4, Math.max(0, curH - 12));

      tracePaintPoly(ctx, sampleArc(pxSvg, pySvg, 3.2, 0, Math.PI * 2, 20, 0), true);
      ctx.strokeStyle = rgba(VIOLET_BRIGHT_RGB, 0.88);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Crisp BLK badge anchored cleanly left of leftmost pillar (clear of backboard stanchion)
    const firstBlkSec = gameTToSec(schedule.blockTimes[0] ?? 0, sweepDurationSec);
    const blkBadgeU = easeOutBack(win(sec, firstBlkSec, firstBlkSec + 0.32));
    if (blkBadgeU > 0.01) {
      const [refX, refY] = projPaint(62, 22, 84);
      const blkText = `${liveBlk} BLK`;
      ctx.save();
      ctx.globalAlpha = clamp01(blkBadgeU);
      ctx.font = `700 16px ${FONT_DISPLAY}`;
      const bw = ctx.measureText(`${data.blocks} BLK`).width + 24;
      const bh = 32;
      const bxBox = Math.max(64, refX - bw - 56);
      const byBox = Math.max(384, refY - 16);

      ctx.strokeStyle = rgba(VIOLET_BRIGHT_RGB, 0.55 + blkFlash * 0.35);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(refX - 8, refY);
      ctx.lineTo(bxBox + bw, byBox + bh / 2);
      ctx.stroke();

      drawRoundedRect(ctx, bxBox, byBox, bw, bh, 10);
      ctx.fillStyle = 'rgba(24, 16, 40, 0.92)';
      ctx.fill();
      ctx.strokeStyle = rgba(VIOLET_BRIGHT_RGB, 0.58 + blkFlash * 0.38);
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = blkFlash > 0.3 ? '#ffffff' : '#f3e8ff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(blkText, bxBox + bw / 2, byBox + bh / 2 + 0.5);
      ctx.restore();
    }
  }

  // 3D Backboard, Stanchion, Net & Rim (with violet shield pulse on blocks!)
  drawPaint3DHoop(ctx, blkFlash);

  // 5. QUARTER GLASS & PAINT PULSE Grouped Bar Chart (bars grow live per quarter!)
  const pulseX = 56;
  const pulseY = 948;
  const pulseW = CARD_WIDTH - 112;
  const pulseH = 272;
  const baseLineY = pulseY + 174;
  const maxBarH = 92;

  ctx.save();
  if (data.quarterPaintPulse.length > 0) {
    const qList = data.quarterPaintPulse;
    const maxVal = Math.max(4, ...qList.flatMap((q) => [q.rebounds, q.paintPoints]));
    const chartL = pulseX + 64;
    const chartW = pulseW - 128;
    const slotW = chartW / qList.length;
    const barW = Math.min(46, slotW * 0.24);
    const barGap = 8;

    // Subtle baseline + live sweep progress beam
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(chartL, baseLineY);
    ctx.lineTo(chartL + chartW, baseLineY);
    ctx.stroke();

    const gameFrac = clamp01(currentGameT / Math.max(1, sweepDurationSec));
    if (gameFrac > 0.005) {
      const pGrad = ctx.createLinearGradient(chartL, 0, chartL + chartW, 0);
      pGrad.addColorStop(0, '#a855f7');
      pGrad.addColorStop(0.65, '#c084fc');
      pGrad.addColorStop(1, '#fb923c');
      ctx.strokeStyle = pGrad;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(chartL, baseLineY);
      ctx.lineTo(chartL + chartW * gameFrac, baseLineY);
      ctx.stroke();
    }

    qList.forEach((q, idx) => {
      const centerX = chartL + slotW * idx + slotW / 2;
      const boundary = data.gameFlow.boundaries.find((b) => b.periodId === q.periodId);
      const qStart = boundary ? boundary.startT : idx * 600;
      const qEnd = boundary ? boundary.endT : (idx + 1) * 600;
      const qProg =
        sweepU >= 0.999
          ? 1
          : clamp01((currentGameT - qStart) / Math.max(1, qEnd - qStart));

      // Count exact PBP events in this quarter up to currentGameT (reconciling cleanly when quarter ends)
      const qRebEvs = schedule.reboundEvents.filter((e) => e.periodId === q.periodId);
      const qPaintEvs = schedule.paintMakeEvents.filter((e) => e.periodId === q.periodId);

      const curReb =
        qProg >= 0.999
          ? q.rebounds
          : qRebEvs.length > 0
          ? Math.min(q.rebounds, qRebEvs.filter((e) => currentGameT >= e.t).length)
          : Math.round(q.rebounds * qProg);
      const curPaint =
        qProg >= 0.999
          ? q.paintPoints
          : qPaintEvs.length > 0
          ? Math.min(q.paintPoints, qPaintEvs.filter((e) => currentGameT >= e.t).length * 2)
          : Math.round((q.paintPoints * qProg) / 2) * 2;

      const rebH = curReb > 0 ? Math.max(12, (curReb / maxVal) * maxBarH) : 4;
      const paintH = curPaint > 0 ? Math.max(12, (curPaint / maxVal) * maxBarH) : 4;
      const rebX = centerX - barGap / 2 - barW;
      const paintX = centerX + barGap / 2;

      ctx.save();
      if (curReb > 0) {
        ctx.shadowColor = rgba(VIOLET_RGB, 0.45);
        ctx.shadowBlur = 12;
      }
      drawRoundedRect(ctx, rebX, baseLineY - rebH, barW, rebH, 8);
      const rGrad = ctx.createLinearGradient(0, baseLineY - rebH, 0, baseLineY);
      rGrad.addColorStop(0, curReb > 0 ? '#c084fc' : 'rgba(255,255,255,0.08)');
      rGrad.addColorStop(1, curReb > 0 ? '#7c3aed' : 'rgba(255,255,255,0.04)');
      ctx.fillStyle = rGrad;
      ctx.fill();
      ctx.restore();

      ctx.save();
      if (curPaint > 0) {
        ctx.shadowColor = rgba(AMBER_RGB, 0.45);
        ctx.shadowBlur = 12;
      }
      drawRoundedRect(ctx, paintX, baseLineY - paintH, barW, paintH, 8);
      const pGrad = ctx.createLinearGradient(0, baseLineY - paintH, 0, baseLineY);
      pGrad.addColorStop(0, curPaint > 0 ? '#fde047' : 'rgba(255,255,255,0.08)');
      pGrad.addColorStop(1, curPaint > 0 ? '#ea580c' : 'rgba(255,255,255,0.04)');
      ctx.fillStyle = pGrad;
      ctx.fill();
      ctx.restore();

      ctx.font = `700 14.5px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      if (curReb > 0) {
        ctx.fillStyle = '#e9d5ff';
        ctx.fillText(String(curReb), rebX + barW / 2, baseLineY - rebH - 6);
      }
      if (curPaint > 0) {
        ctx.fillStyle = '#fed7aa';
        ctx.fillText(String(curPaint), paintX + barW / 2, baseLineY - paintH - 6);
      }

      if (q.isPeak && qProg >= 0.72) {
        const flameStartSec = gameTToSec(qStart + (qEnd - qStart) * 0.72, sweepDurationSec);
        const igniteU = easeOutBack(clamp01((sec - flameStartSec) / 0.34));
        const flicker = 1 + 0.08 * Math.sin(sec * 11);
        const tallBarTop = baseLineY - Math.max(rebH, paintH);
        const flameX =
          q.paintPoints >= q.rebounds ? paintX + barW / 2 : rebX + barW / 2;
        drawFlameIcon(
          ctx,
          flameX,
          tallBarTop - 30,
          19,
          Math.max(0.1, igniteU * flicker),
          1 + 0.25 * Math.sin(sec * 8)
        );
      }

      ctx.font = `600 16px ${FONT_SANS}`;
      ctx.fillStyle =
        q.isPeak && qProg > 0.1
          ? '#f8fafc'
          : qProg > 0.02
          ? '#cbd5e1'
          : 'rgba(148, 163, 184, 0.38)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(q.label, centerX, baseLineY + 22);
    });
  } else {
    ctx.globalAlpha = easeOutCubic(win(sec, 0.4, 1.1));
    ctx.font = `600 18.5px ${FONT_SANS}`;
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

  // Bottom 4 Summary Chips ticking up live
  const chips: Array<{ text: string; bg: string; border: string; color: string }> = [
    {
      text: `${liveOreb} OFF REB`,
      bg: 'rgba(192, 132, 252, 0.12)',
      border: 'rgba(192, 132, 252, 0.35)',
      color: '#e9d5ff',
    },
    {
      text: `${liveDreb} DEF REB`,
      bg: 'rgba(99, 102, 241, 0.12)',
      border: 'rgba(129, 140, 248, 0.35)',
      color: '#c7d2fe',
    },
    {
      text: `${livePaintPts} PAINT PTS`,
      bg: 'rgba(251, 146, 60, 0.14)',
      border: 'rgba(251, 146, 60, 0.4)',
      color: '#fed7aa',
    },
    {
      text:
        data.blocks > 0
          ? `${liveBlk} BLK`
          : `${Math.round(data.stocks * easeOutCubic(sweepU))} STOCKS`,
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

    ctx.font = `700 15.5px ${FONT_DISPLAY}`;
    ctx.fillStyle = ch.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch.text, cx + chipW / 2, chipY + chipH / 2 + 0.5, chipW - 14);
  });
  ctx.restore();

  // 6. Footer Splits
  const footerAlpha = easeOutCubic(win(sec, 3.65, 4.35));
  if (footerAlpha > 0.01) {
    const footerParts = [`${data.fgMade}-${data.fgAtt} FG`];
    if (data.ftAtt > 0) footerParts.push(`${data.ftMade}-${data.ftAtt} FT`);
    if (data.foulsDrawn > 0) footerParts.push(`${data.foulsDrawn} Fouls Drawn`);
    if (data.isTripleDouble) footerParts.push('TRIPLE-DOUBLE');
    else if (data.isDoubleDouble) footerParts.push('DOUBLE-DOUBLE');
    else if (data.teamRebounds > 0) {
      footerParts.push(`${Math.round(data.reboundSharePct)}% Team REB`);
    }

    ctx.save();
    ctx.globalAlpha = footerAlpha;
    ctx.font = `600 19.5px ${FONT_SANS}`;
    ctx.fillStyle = '#9ca3af';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(footerParts.join('  ·  '), 64, 1298, 770);
    ctx.restore();
  }
}

// ===========================================================================
// PUBLIC SESSION FACTORY (caches static background once for fast 60fps / export)
// ===========================================================================
export function createAnimatedCardSession(
  data: PlayerGameCardData,
  options: RenderGameCardOptions & { variant: GameCardVariant }
): AnimatedCardSession {
  const variant = options.variant;
  const sweepDurationSec = resolveSweepDurationSec(data);

  const spotlightId = data.spotlightShot?.eventId ?? null;
  const timedShots: TimedShot[] = data.shots.map((shot, idx) => ({
    shot,
    t: resolveShotElapsedSec(shot, idx, data.shots.length, data, sweepDurationSec),
    isClutch: shot.periodId >= 4,
    isSpotlight: spotlightId != null && shot.eventId === spotlightId,
  }));

  const spotlightAssistId = data.spotlightAssist?.eventId ?? null;
  const timedAssists: TimedAssist[] =
    variant === 'floorGeneral'
      ? data.assistedShots.map((assist, idx) => ({
          assist,
          t: resolveAssistElapsedSec(
            assist,
            idx,
            data.assistedShots.length,
            data,
            sweepDurationSec
          ),
          isSpotlight:
            spotlightAssistId != null && assist.eventId === spotlightAssistId,
        }))
      : [];

  const floorBibTags: FloorGeneralBibTag[] =
    variant === 'floorGeneral'
      ? computeFloorGeneralBibTags(data, timedAssists)
      : [];

  const paintSchedule: PaintSchedule | null =
    variant === 'paintGlass'
      ? buildPaintAnimationSchedule(data, sweepDurationSec)
      : null;

  const drawStaticBase = (ctx: CanvasRenderingContext2D) => {
    if (variant === 'takeover') {
      drawTakeoverStaticBase(ctx, data, options);
    } else if (variant === 'floorGeneral') {
      drawFloorGeneralStaticBase(ctx, data, options);
    } else if (variant === 'paintGlass') {
      drawPaintGlassStaticBase(ctx, data, options);
    } else {
      drawShotCastStaticBase(ctx, data, options);
    }
  };

  let staticLayer = createOffscreenLayer(drawStaticBase);

  const renderFrameToContext = (
    ctx: CanvasRenderingContext2D,
    timeMs: number
  ) => {
    const clampedMs = Math.max(0, Math.min(ANIMATED_CARD_DURATION_MS, timeMs));
    ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    if (staticLayer) {
      ctx.drawImage(staticLayer, 0, 0);
    } else {
      drawStaticBase(ctx);
    }

    if (variant === 'takeover') {
      drawTakeoverDynamicFrame(ctx, data, timedShots, sweepDurationSec, clampedMs);
    } else if (variant === 'floorGeneral') {
      drawFloorGeneralDynamicFrame(
        ctx,
        data,
        timedAssists,
        floorBibTags,
        sweepDurationSec,
        clampedMs
      );
    } else if (variant === 'paintGlass' && paintSchedule) {
      drawPaintGlassDynamicFrame(
        ctx,
        data,
        timedShots,
        paintSchedule,
        sweepDurationSec,
        clampedMs
      );
    } else {
      drawShotCastDynamicFrame(
        ctx,
        data,
        timedShots,
        sweepDurationSec,
        clampedMs
      );
    }
  };

  const renderFrame = (canvas: HTMLCanvasElement, timeMs: number) => {
    if (canvas.width !== CARD_WIDTH) canvas.width = CARD_WIDTH;
    if (canvas.height !== CARD_HEIGHT) canvas.height = CARD_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderFrameToContext(ctx, timeMs);
  };

  return {
    durationMs: ANIMATED_CARD_DURATION_MS,
    variant,
    renderFrame,
    renderFrameToContext,
    dispose: () => {
      if (staticLayer) {
        staticLayer.width = 0;
        staticLayer.height = 0;
        staticLayer = null;
      }
    },
  };
}

/** Convenience one-shot helper for tests or single-frame capture */
export function renderAnimatedGameCardFrame(
  canvas: HTMLCanvasElement,
  data: PlayerGameCardData,
  options: RenderGameCardOptions & { variant: GameCardVariant },
  timeMs: number
): void {
  const session = createAnimatedCardSession(data, options);
  try {
    session.renderFrame(canvas, timeMs);
  } finally {
    session.dispose();
  }
}
