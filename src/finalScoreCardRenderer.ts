import type {
  FinalScoreCardData,
  FinalScoreFlow,
  FinalScoreMvp,
} from './finalScoreCardMetrics';
import {
  distinctOpponentRgb,
  drawBasketballBadge,
  drawRoundedRect,
  drawTeamCrest,
  fitFontSize,
  rgba,
  vividAccent,
} from './gameCardRenderer';
import type { AppLanguage } from './i18n';
import type { NormalizedShot } from './shotZones';

export type FinalScoreAspect = '4:5' | '9:16';

export const FINAL_FEED_WIDTH = 1080;
export const FINAL_FEED_HEIGHT = 1350;
export const FINAL_STORY_WIDTH = 1080;
export const FINAL_STORY_HEIGHT = 1920;

export interface RenderFinalScoreCardOptions {
  aspect: FinalScoreAspect;
  lang?: AppLanguage;
  topLogoImage?: HTMLImageElement | null;
  bottomLogoImage?: HTMLImageElement | null;
  mvpPortraitImage?: HTMLImageElement | null;
}

const FONT_SANS =
  "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif";
const FONT_DISPLAY =
  "'Barlow Condensed', 'Oswald', 'SF Pro Display', 'Inter', -apple-system, sans-serif";

/**
 * Draws faint full-bleed basketball court markings in the background
 * (matching the broadcast poster texture of the gallery mockup).
 */
function drawAmbientBackgroundCourt(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.048)';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';

  const padX = 58;
  const courtW = w - padX * 2;
  const cx = w / 2;

  // Vertical sidelines
  ctx.beginPath();
  ctx.moveTo(padX, 0);
  ctx.lineTo(padX, h);
  ctx.moveTo(w - padX, 0);
  ctx.lineTo(w - padX, h);
  ctx.stroke();

  // Half-court line & center circle
  ctx.beginPath();
  ctx.moveTo(padX, h / 2);
  ctx.lineTo(w - padX, h / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, h / 2, 138, 0, Math.PI * 2);
  ctx.stroke();

  // Top key, FT circle, backboard, rim & 3PT arc (top safe zone)
  const keyW = courtW * 0.34;
  const keyH = Math.min(275, h * 0.165);
  const threeR = courtW * 0.44;
  const rimOffset = 82;

  // Top half markings
  ctx.strokeRect(cx - keyW / 2, 0, keyW, keyH);
  ctx.beginPath();
  ctx.arc(cx, keyH, keyW * 0.35, 0, Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, rimOffset, 68, 0, Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 48, rimOffset - 18);
  ctx.lineTo(cx + 48, rimOffset - 18);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, rimOffset, 18, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, rimOffset, threeR, 0.18, Math.PI - 0.18);
  ctx.stroke();

  // Bottom half markings (mirrored in bottom safe zone)
  ctx.strokeRect(cx - keyW / 2, h - keyH, keyW, keyH);
  ctx.beginPath();
  ctx.arc(cx, h - keyH, keyW * 0.35, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, h - rimOffset, 68, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 48, h - rimOffset + 18);
  ctx.lineTo(cx + 48, h - rimOffset + 18);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, h - rimOffset, 18, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, h - rimOffset, threeR, Math.PI + 0.18, Math.PI * 2 - 0.18);
  ctx.stroke();

  ctx.restore();
}

function drawGlassPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  options?: {
    fillTop?: string;
    fillBot?: string;
    stroke?: string | CanvasGradient;
    lineWidth?: number;
    shadowColor?: string;
    shadowBlur?: number;
  }
): void {
  ctx.save();
  if (options?.shadowColor) {
    ctx.shadowColor = options.shadowColor;
    ctx.shadowBlur = options.shadowBlur ?? 34;
    ctx.shadowOffsetY = 12;
  }
  drawRoundedRect(ctx, x, y, w, h, r);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, options?.fillTop ?? 'rgba(30, 35, 48, 0.78)');
  g.addColorStop(1, options?.fillBot ?? 'rgba(15, 18, 26, 0.86)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.strokeStyle = options?.stroke ?? 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = options?.lineWidth ?? 1.8;
  ctx.stroke();
  ctx.restore();
}

function drawCircularPortrait(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null | undefined,
  cx: number,
  cy: number,
  radius: number,
  ringColorA: string,
  ringColorB: string,
  fallbackText: string
): void {
  // Subtle ambient glow behind avatar
  ctx.save();
  const glow = ctx.createRadialGradient(cx, cy, radius * 0.5, cx, cy, radius * 1.45);
  glow.addColorStop(0, 'rgba(251, 191, 36, 0.25)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Clipped interior
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 3, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  const bgGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  bgGrad.addColorStop(0, '#242938');
  bgGrad.addColorStop(1, '#10131c');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.max(
      (radius * 2) / img.naturalWidth,
      (radius * 2) / img.naturalHeight
    );
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    // Slight upward framing so headshots center naturally on face
    ctx.drawImage(img, cx - dw / 2, cy - dh * 0.44, dw, dh);
  } else {
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `800 ${Math.round(radius * 0.68)}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fallbackText, cx, cy + 2);
  }
  ctx.restore();

  // Gradient ring border
  ctx.save();
  const ringGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  ringGrad.addColorStop(0, ringColorA);
  ringGrad.addColorStop(1, ringColorB);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 4.2;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws the embedded mini FIBA half-court shot chart inside the Game MVP card
 * (matching the 9:16 gallery mockup).
 */
function drawMiniMvpShotChart(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  shots: NormalizedShot[],
  accentRgb: [number, number, number]
): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = 'rgba(10, 13, 20, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.clip();

  // Uniform scale court (hoop at top inside mini box, crisp FIBA geometry)
  const pad = 10;
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;
  const scale = Math.min(innerW / 150, innerH / 106);
  const ox = x + (w - 150 * scale) / 2;
  const oy = y + pad;
  const toX = (sx: number) => ox + sx * scale;
  const toY = (sy: number) => oy + Math.min(104, sy) * scale;

  // Faint court markings
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.3;
  // Perimeter
  ctx.strokeRect(toX(1), toY(1), 148 * scale, 102 * scale);
  // Key
  ctx.strokeRect(toX(50.5), toY(1), 49 * scale, 57 * scale);
  // FT circle
  ctx.beginPath();
  ctx.arc(toX(75), toY(58), 18 * scale, 0, Math.PI);
  ctx.stroke();
  // Restricted arc
  ctx.beginPath();
  ctx.arc(toX(75), toY(15.75), 12.5 * scale, 0, Math.PI);
  ctx.stroke();
  // 3PT arc + corners
  const startA = Math.acos((141 - 75) / 67.5);
  ctx.beginPath();
  ctx.moveTo(toX(141), toY(1));
  ctx.lineTo(toX(141), toY(29.9));
  ctx.arc(toX(75), toY(15.75), 67.5 * scale, startA, Math.PI - startA);
  ctx.lineTo(toX(9), toY(1));
  ctx.stroke();
  // Rim
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(251, 146, 60, 0.75)';
  ctx.lineWidth = 1.6;
  ctx.arc(toX(75), toY(15.75), 3.6 * scale, 0, Math.PI * 2);
  ctx.stroke();

  // Missed shots first (subtle muted circles)
  for (const s of shots) {
    if (s.made) continue;
    ctx.beginPath();
    ctx.arc(toX(s.svgX), toY(s.svgY), 4.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.fill();
  }

  // Made shots on top (luminous gold for 3PT, team accent/emerald for 2PT)
  for (const s of shots) {
    if (!s.made) continue;
    const fill = s.isThree ? '#fbbf24' : rgba(accentRgb, 1);
    ctx.save();
    ctx.shadowColor = fill;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(toX(s.svgX), toY(s.svgY), s.isThree ? 5.8 : 5.2, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = '#0a0d14';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawGameFlowPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  flow: FinalScoreFlow | null,
  topRgb: [number, number, number],
  bottomRgb: [number, number, number],
  lang: AppLanguage,
  topCode: string,
  bottomCode: string
): void {
  drawGlassPanel(ctx, x, y, w, h, 26, {
    fillTop: 'rgba(26, 30, 42, 0.72)',
    fillBot: 'rgba(14, 17, 25, 0.84)',
    stroke: 'rgba(255, 255, 255, 0.13)',
  });

  // Header label
  ctx.save();
  ctx.fillStyle = 'rgba(203, 213, 225, 0.65)';
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(lang === 'de' ? 'SPIELVERLAUF' : 'GAME FLOW', x + 28, y + 22);
  ctx.restore();

  const plotX = x + 30;
  const plotY = y + 64;
  const plotW = w - 60;
  const plotH = h - 90;

  if (!flow || flow.samples.length < 2) {
    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      lang === 'de'
        ? 'Play-by-Play-Verlauf wird geladen…'
        : 'Loading play-by-play flow…',
      x + w / 2,
      y + h / 2 + 12
    );
    ctx.restore();
    return;
  }

  const maxAbs = Math.max(8, flow.maxTopLead, flow.maxBottomLead) * 1.15;
  const zeroY = plotY + plotH * 0.56;
  const scaleUp = (zeroY - (plotY + 14)) / maxAbs;
  const scaleDown = (plotY + plotH - 8 - zeroY) / maxAbs;

  const toPx = (t: number) => plotX + (Math.min(t, flow.totalDuration) / flow.totalDuration) * plotW;
  const toPy = (margin: number) =>
    margin >= 0 ? zeroY - margin * scaleUp : zeroY - margin * scaleDown;

  // Vertical quarter guide lines
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < flow.periodEndTimes.length - 1; i++) {
    const px = toPx(flow.periodEndTimes[i]);
    ctx.beginPath();
    ctx.moveTo(px, plotY + 4);
    ctx.lineTo(px, plotY + plotH);
    ctx.stroke();
  }

  // Zero centerline
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(plotX, zeroY);
  ctx.lineTo(plotX + plotW, zeroY);
  ctx.stroke();
  ctx.restore();

  // Build canvas coordinate polyline
  const pts: Array<[number, number]> = flow.samples.map((s) => [
    toPx(s.t),
    toPy(s.margin),
  ]);

  // Positive (topTeam) gradient fill clipped above zeroY
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotX, plotY, plotW, zeroY - plotY);
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(pts[0][0], zeroY);
  for (const [px, py] of pts) ctx.lineTo(px, py);
  ctx.lineTo(pts[pts.length - 1][0], zeroY);
  ctx.closePath();
  const topFill = ctx.createLinearGradient(0, plotY, 0, zeroY);
  topFill.addColorStop(0, rgba(topRgb, 0.56));
  topFill.addColorStop(1, rgba(topRgb, 0.06));
  ctx.fillStyle = topFill;
  ctx.fill();
  ctx.restore();

  // Negative (bottomTeam) gradient fill clipped below zeroY
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotX, zeroY, plotW, plotY + plotH - zeroY);
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(pts[0][0], zeroY);
  for (const [px, py] of pts) ctx.lineTo(px, py);
  ctx.lineTo(pts[pts.length - 1][0], zeroY);
  ctx.closePath();
  const botFill = ctx.createLinearGradient(0, zeroY, 0, plotY + plotH);
  botFill.addColorStop(0, rgba(bottomRgb, 0.06));
  botFill.addColorStop(1, rgba(bottomRgb, 0.45));
  ctx.fillStyle = botFill;
  ctx.fill();
  ctx.restore();

  // Crisp glowing flow curve
  ctx.save();
  ctx.shadowColor = rgba(topRgb, 0.65);
  ctx.shadowBlur = 12;
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.stroke();
  ctx.restore();

  // Peak Max Lead vertical hairline + glowing callout pill
  const showTopPeak = flow.maxTopLead >= flow.maxBottomLead && flow.maxTopLead > 0;
  const peakVal = showTopPeak ? flow.maxTopLead : flow.maxBottomLead;
  const peakT = showTopPeak ? flow.maxTopLeadT : flow.maxBottomLeadT;

  if (peakVal > 0) {
    const peakX = toPx(peakT);
    const peakY = toPy(showTopPeak ? peakVal : -peakVal);

    // Subtle vertical gold marker line
    ctx.save();
    const lineGrad = ctx.createLinearGradient(0, peakY, 0, plotY + plotH);
    lineGrad.addColorStop(0, 'rgba(251, 191, 36, 0.85)');
    lineGrad.addColorStop(1, 'rgba(251, 191, 36, 0.08)');
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(peakX, plotY + plotH);
    ctx.stroke();

    // Glowing peak dot
    ctx.shadowColor = 'rgba(251, 191, 36, 0.9)';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(peakX, peakY, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#fde68a';
    ctx.fill();
    ctx.restore();

    // Pill badge positioned cleanly near top right of the Game Flow box
    const pillLabel =
      lang === 'de'
        ? `+${peakVal} MAX. FÜHRUNG`
        : `+${peakVal} MAX LEAD`;
    ctx.save();
    ctx.font = `800 20px ${FONT_SANS}`;
    const tw = ctx.measureText(pillLabel).width;
    const pillW = tw + 34;
    const pillH = 38;
    const pillX = Math.max(
      x + 250,
      Math.min(x + w - 26 - pillW, peakX - pillW / 2)
    );
    const pillY = y + 16;

    const pillRgb = showTopPeak ? topRgb : bottomRgb;
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fillStyle = rgba(pillRgb, 0.24);
    ctx.fill();
    ctx.strokeStyle = rgba(pillRgb, 0.72);
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#f0fdf4';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillLabel, pillX + pillW / 2, pillY + pillH / 2 + 1);
    ctx.restore();
  }

  // Subtle side codes at left edge
  ctx.save();
  ctx.font = `700 15px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = rgba(topRgb, 0.85);
  ctx.fillText(topCode, plotX + 4, plotY + 12);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.fillText(bottomCode, plotX + 4, plotY + plotH - 6);
  ctx.restore();
}

function drawMvpCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  mvp: FinalScoreMvp,
  portraitImg: HTMLImageElement | null | undefined,
  accentRgb: [number, number, number],
  lang: AppLanguage
): void {
  // Subtle warm amber outer aura + gold gradient border (matches gallery JPG!)
  const borderGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  borderGrad.addColorStop(0, 'rgba(251, 191, 36, 0.82)');
  borderGrad.addColorStop(0.5, 'rgba(245, 158, 11, 0.34)');
  borderGrad.addColorStop(1, 'rgba(251, 191, 36, 0.62)');

  drawGlassPanel(ctx, x, y, w, h, 28, {
    fillTop: 'rgba(34, 30, 24, 0.84)',
    fillBot: 'rgba(16, 17, 24, 0.90)',
    stroke: borderGrad,
    lineWidth: 2.4,
    shadowColor: 'rgba(245, 158, 11, 0.22)',
    shadowBlur: 34,
  });

  const avatarR = Math.min(58, Math.round(h * 0.31));
  const avatarCx = x + 32 + avatarR;
  const avatarCy = y + h / 2;

  drawCircularPortrait(
    ctx,
    portraitImg,
    avatarCx,
    avatarCy,
    avatarR,
    '#fbbf24',
    rgba(accentRgb, 1),
    mvp.bib ? `#${mvp.bib}` : mvp.shortName.slice(0, 2).toUpperCase()
  );

  const hasMiniShots = mvp.shots.length > 0;
  const miniW = hasMiniShots ? Math.round(Math.min(228, w * 0.245)) : 0;
  const miniH = hasMiniShots ? Math.round(h - 34) : 0;
  const miniX = x + w - 24 - miniW;
  const miniY = y + (h - miniH) / 2;

  const textX = avatarCx + avatarR + 26;
  const textMaxW = hasMiniShots ? miniX - textX - 20 : x + w - 28 - textX;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // Gold Kicker
  ctx.fillStyle = '#fbbf24';
  ctx.font = `800 20px ${FONT_SANS}`;
  ctx.fillText(
    lang === 'de' ? 'SPIELER DES SPIELS' : 'GAME MVP',
    textX,
    y + h * 0.26
  );

  // Player Name
  const nameSize = fitFontSize(ctx, mvp.shortName, textMaxW, 44, 28, 800);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${nameSize}px ${FONT_SANS}`;
  ctx.fillText(mvp.shortName, textX, y + h * 0.52);

  // Stat Line: 27 PTS · 9 REB · 5 AST · 31 EFF
  const parts = [
    `${mvp.points} PTS`,
    `${mvp.rebounds} REB`,
    `${mvp.assists} AST`,
  ];
  if (mvp.efficiency != null) {
    parts.push(`${mvp.efficiency} EFF`);
  }
  const statStr = parts.join('  ·  ');
  const statSize = fitFontSize(ctx, statStr, textMaxW, 24, 17, 700);
  ctx.fillStyle = 'rgba(226, 232, 240, 0.86)';
  ctx.font = `700 ${statSize}px ${FONT_SANS}`;
  ctx.fillText(statStr, textX, y + h * 0.77);
  ctx.restore();

  if (hasMiniShots) {
    drawMiniMvpShotChart(ctx, miniX, miniY, miniW, miniH, mvp.shots, accentRgb);
  }
}

/**
 * Renders the Final Score Recap Card in either 9:16 IG Story (1080×1920)
 * or 4:5 Feed / WhatsApp (1080×1350) aspect ratio, faithfully styled after
 * the dark OLED broadcast gallery showcase.
 */
export function renderFinalScoreCard(
  ctx: CanvasRenderingContext2D,
  data: FinalScoreCardData,
  options: RenderFinalScoreCardOptions
): void {
  const isStory = options.aspect === '9:16';
  const lang = options.lang ?? 'de';
  const W = isStory ? FINAL_STORY_WIDTH : FINAL_FEED_WIDTH;
  const H = isStory ? FINAL_STORY_HEIGHT : FINAL_FEED_HEIGHT;

  const topRgb = vividAccent(data.topTeam.color);
  const botRgb = distinctOpponentRgb(topRgb, data.bottomTeam.color);

  // =========================================================================
  // 1. DEEP OBSIDIAN BACKGROUND + AMBIENT COURT TEXTURE + CLUB GLOWS
  // =========================================================================
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#07090e');
  bg.addColorStop(0.5, '#0b0e16');
  bg.addColorStop(1, '#06080d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  drawAmbientBackgroundCourt(ctx, W, H);

  // Ambient glow behind top (winner) club crest and glowing score
  const boardCenterY = isStory ? 690 : 395;
  const leftGlow = ctx.createRadialGradient(250, boardCenterY - 80, 20, 250, boardCenterY - 80, 420);
  leftGlow.addColorStop(0, rgba(topRgb, 0.28));
  leftGlow.addColorStop(0.55, rgba(topRgb, 0.08));
  leftGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = leftGlow;
  ctx.fillRect(0, 0, W, H);

  const scoreGlow = ctx.createRadialGradient(820, boardCenterY - 75, 20, 820, boardCenterY - 75, 340);
  scoreGlow.addColorStop(0, 'rgba(251, 191, 36, 0.22)');
  scoreGlow.addColorStop(0.6, rgba(topRgb, 0.07));
  scoreGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = scoreGlow;
  ctx.fillRect(0, 0, W, H);

  const botGlow = ctx.createRadialGradient(260, boardCenterY + 150, 10, 260, boardCenterY + 150, 320);
  botGlow.addColorStop(0, rgba(botRgb, 0.14));
  botGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = botGlow;
  ctx.fillRect(0, 0, W, H);

  // =========================================================================
  // 2. TOP LEAGUE + STATUS PILL & EDITORIAL DATE
  // =========================================================================
  const marginX = 64;
  const contentW = W - marginX * 2;
  const pillY = isStory ? 236 : 52;
  const pillH = 54;

  const leagueUpper = data.leagueName.length > 26
    ? `${data.leagueName.slice(0, 25)}…`
    : data.leagueName;
  const pillLeft = leagueUpper;
  const pillSep = '  ·  ';
  const pillRight = data.statusPill;

  ctx.save();
  ctx.font = `700 24px ${FONT_SANS}`;
  const wLeft = ctx.measureText(pillLeft).width;
  const wSep = ctx.measureText(pillSep).width;
  ctx.font = `800 24px ${FONT_SANS}`;
  const wRight = ctx.measureText(pillRight).width;
  const pillW = Math.min(contentW, wLeft + wSep + wRight + 64);
  const pillX = (W - pillW) / 2;

  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  const pillFill = ctx.createLinearGradient(pillX, pillY, pillX + pillW, pillY);
  pillFill.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  pillFill.addColorStop(1, 'rgba(251, 191, 36, 0.13)');
  ctx.fillStyle = pillFill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.38)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const textStartX = W / 2 - (wLeft + wSep + wRight) / 2;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = `700 24px ${FONT_SANS}`;
  ctx.fillText(pillLeft, textStartX, pillY + pillH / 2 + 1);
  ctx.fillStyle = 'rgba(251, 191, 36, 0.65)';
  ctx.fillText(pillSep, textStartX + wLeft, pillY + pillH / 2 + 1);
  ctx.fillStyle = data.isLive ? '#4ade80' : '#fbbf24';
  ctx.font = `800 24px ${FONT_SANS}`;
  ctx.fillText(pillRight, textStartX + wLeft + wSep, pillY + pillH / 2 + 1);
  ctx.restore();

  if (data.dateLabel) {
    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.82)';
    ctx.font = `600 24px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(data.dateLabel, W / 2, pillY + pillH + 18);
    ctx.restore();
  }

  // =========================================================================
  // 3. UNIFIED FROSTED GLASS SCOREBOARD PANEL (GALLERY SIGNATURE PIECE)
  // =========================================================================
  const boardY = isStory ? 388 : 162;
  const boardH = isStory ? 548 : 374;
  const midY = boardY + boardH / 2;

  drawGlassPanel(ctx, marginX, boardY, contentW, boardH, 34, {
    fillTop: 'rgba(30, 36, 48, 0.80)',
    fillBot: 'rgba(15, 18, 26, 0.88)',
    stroke: 'rgba(255, 255, 255, 0.16)',
    lineWidth: 2,
    shadowColor: 'rgba(0, 0, 0, 0.68)',
    shadowBlur: 46,
  });

  // Subtle winner ambient wash inside top half of scoreboard card
  ctx.save();
  drawRoundedRect(ctx, marginX, boardY, contentW, boardH, 34);
  ctx.clip();
  const topWash = ctx.createRadialGradient(
    marginX + 210,
    boardY + boardH * 0.25,
    10,
    marginX + 210,
    boardY + boardH * 0.25,
    460
  );
  topWash.addColorStop(0, rgba(topRgb, 0.22));
  topWash.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topWash;
  ctx.fillRect(marginX, boardY, contentW, boardH / 2);
  ctx.restore();

  // Horizontal club-to-club gradient divider
  ctx.save();
  const divGrad = ctx.createLinearGradient(marginX + 42, midY, marginX + contentW - 42, midY);
  divGrad.addColorStop(0, 'rgba(255, 255, 255, 0.04)');
  divGrad.addColorStop(0.28, '#fbbf24');
  divGrad.addColorStop(0.62, rgba(topRgb, 0.95));
  divGrad.addColorStop(1, 'rgba(255, 255, 255, 0.06)');
  ctx.strokeStyle = divGrad;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(marginX + 42, midY);
  ctx.lineTo(marginX + contentW - 42, midY);
  ctx.stroke();
  ctx.restore();

  const drawScoreRow = (
    team: FinalScoreCardData['topTeam'],
    logoImg: HTMLImageElement | null | undefined,
    rgb: [number, number, number],
    rowCenterY: number,
    isTop: boolean
  ) => {
    const crestSize = isStory ? 148 : 112;
    const crestCx = marginX + 48 + crestSize / 2;
    drawTeamCrest(ctx, logoImg, team.code, crestCx, rowCenterY, crestSize, rgb);

    const scoreFontSize = isStory ? 168 : 124;
    const scoreX = marginX + contentW - 50;
    const nameX = crestCx + crestSize / 2 + 28;
    const maxNameW = scoreX - 200 - nameX;

    // Club name + record + WIN/SIEG pill
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const displayName = team.shortName;
    const nameSize = fitFontSize(
      ctx,
      displayName,
      Math.max(180, maxNameW),
      isStory ? 44 : 36,
      24,
      800
    );
    ctx.fillStyle = isTop || !data.isFinished ? '#f8fafc' : 'rgba(226, 232, 240, 0.72)';
    ctx.font = `800 ${nameSize}px ${FONT_SANS}`;
    const hasMetaRow = Boolean(team.record || team.isWinner);
    ctx.fillText(
      displayName,
      nameX,
      hasMetaRow ? rowCenterY - (isStory ? 24 : 18) : rowCenterY
    );

    if (hasMetaRow) {
      let badgeX = nameX;
      const metaY = rowCenterY + (isStory ? 26 : 20);
      if (team.isWinner) {
        const winText = lang === 'de' ? 'SIEG' : 'WIN';
        ctx.font = `800 21px ${FONT_SANS}`;
        const wt = ctx.measureText(winText).width;
        const bw = wt + 34;
        const bh = 38;

        ctx.save();
        ctx.shadowColor = 'rgba(34, 197, 94, 0.55)';
        ctx.shadowBlur = 16;
        drawRoundedRect(ctx, badgeX, metaY - bh / 2, bw, bh, bh / 2);
        ctx.fillStyle = '#16a34a';
        ctx.fill();
        ctx.strokeStyle = 'rgba(134, 239, 172, 0.7)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(winText, badgeX + bw / 2, metaY + 1);
        ctx.textAlign = 'left';
        badgeX += bw + 14;
      }

      if (team.record) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
        ctx.font = `700 23px ${FONT_SANS}`;
        ctx.fillText(team.record, badgeX, metaY + 1);
      }
    }
    ctx.restore();

    // Giant Condensed Broadcast Score (luminous warm glow for winner, calm slate for loser)
    ctx.save();
    ctx.translate(scoreX, rowCenterY + 6);
    ctx.scale(0.86, 1);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${scoreFontSize}px ${FONT_DISPLAY}`;
    if (team.isWinner || (isTop && !data.isFinished)) {
      ctx.shadowColor = 'rgba(251, 191, 36, 0.45)';
      ctx.shadowBlur = 32;
      ctx.fillStyle = '#fffdf5';
    } else {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.82)';
    }
    ctx.fillText(String(team.score), 0, 0);
    ctx.restore();
  };

  drawScoreRow(
    data.topTeam,
    options.topLogoImage,
    topRgb,
    boardY + boardH * 0.25,
    true
  );
  drawScoreRow(
    data.bottomTeam,
    options.bottomLogoImage,
    botRgb,
    boardY + boardH * 0.75,
    false
  );

  // =========================================================================
  // 4. SINGLE-ROW QUARTER LINESCORE BAR
  // =========================================================================
  let cursorY = boardY + boardH + (isStory ? 28 : 20);
  if (data.quarters.length > 0) {
    const qH = isStory ? 84 : 66;
    drawGlassPanel(ctx, marginX, cursorY, contentW, qH, 22, {
      fillTop: 'rgba(24, 28, 40, 0.78)',
      fillBot: 'rgba(14, 17, 25, 0.86)',
    });

    const cols = data.quarters.slice(0, 6);
    const colW = contentW / cols.length;
    ctx.save();
    ctx.textBaseline = 'middle';
    cols.forEach((q, idx) => {
      const cx = marginX + colW * (idx + 0.5);
      if (idx > 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(marginX + colW * idx, cursorY + 18);
        ctx.lineTo(marginX + colW * idx, cursorY + qH - 18);
        ctx.stroke();
      }

      const lbl = `${q.label} `;
      const val = `${q.topScore}-${q.bottomScore}`;
      const fs = cols.length > 4 ? (isStory ? 23 : 20) : isStory ? 28 : 24;
      ctx.font = `600 ${fs}px ${FONT_SANS}`;
      const lw = ctx.measureText(lbl).width;
      ctx.font = `800 ${fs}px ${FONT_SANS}`;
      const vw = ctx.measureText(val).width;
      const startX = cx - (lw + vw) / 2;

      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
      ctx.font = `600 ${fs}px ${FONT_SANS}`;
      ctx.fillText(lbl, startX, cursorY + qH / 2 + 1);
      ctx.fillStyle = '#f8fafc';
      ctx.font = `800 ${fs}px ${FONT_SANS}`;
      ctx.fillText(val, startX + lw, cursorY + qH / 2 + 1);
    });
    ctx.restore();
    cursorY += qH + (isStory ? 26 : 18);
  }

  // =========================================================================
  // 5. GAME FLOW PANEL (+ 4:5 FOUR FACTORS COMPARISON STRIP)
  // =========================================================================
  const flowH = isStory ? 276 : data.fourFactors.length ? 210 : 284;
  drawGameFlowPanel(
    ctx,
    marginX,
    cursorY,
    contentW,
    flowH,
    data.flow,
    topRgb,
    botRgb,
    lang,
    data.topTeam.code,
    data.bottomTeam.code
  );
  cursorY += flowH + (isStory ? 28 : 18);

  if (!isStory && data.fourFactors.length > 0) {
    const ffH = 88;
    const gap = 14;
    const count = data.fourFactors.length;
    const tileW = (contentW - gap * (count - 1)) / count;

    data.fourFactors.forEach((f, idx) => {
      const tx = marginX + idx * (tileW + gap);
      drawGlassPanel(ctx, tx, cursorY, tileW, ffH, 20, {
        fillTop: 'rgba(24, 28, 40, 0.76)',
        fillBot: 'rgba(13, 16, 24, 0.86)',
      });
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
      ctx.font = `700 18px ${FONT_SANS}`;
      ctx.fillText(f.label, tx + tileW / 2, cursorY + 26);

      const sep = ' · ';
      ctx.font = `800 24px ${FONT_SANS}`;
      const wt = ctx.measureText(f.topDisplay).width;
      ctx.font = `600 20px ${FONT_SANS}`;
      const ws = ctx.measureText(sep).width;
      const wb = ctx.measureText(f.bottomDisplay).width;
      const sx = tx + tileW / 2 - (wt + ws + wb) / 2;

      ctx.textAlign = 'left';
      ctx.fillStyle = f.topBetter ? rgba(topRgb, 1) : '#e2e8f0';
      ctx.font = `800 24px ${FONT_SANS}`;
      ctx.fillText(f.topDisplay, sx, cursorY + 60);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.font = `600 20px ${FONT_SANS}`;
      ctx.fillText(sep, sx + wt, cursorY + 60);
      ctx.fillStyle = !f.topBetter ? '#f8fafc' : 'rgba(148, 163, 184, 0.72)';
      ctx.font = `${!f.topBetter ? 800 : 600} 22px ${FONT_SANS}`;
      ctx.fillText(f.bottomDisplay, sx + wt + ws, cursorY + 60);
      ctx.restore();
    });

    cursorY += ffH + 18;
  }

  // =========================================================================
  // 6. GOLD-TRIMMED GAME MVP CARD + EMBEDDED MINI SHOT CHART
  // =========================================================================
  if (data.mvp) {
    const mvpH = isStory ? 214 : 176;
    drawMvpCard(
      ctx,
      marginX,
      cursorY,
      contentW,
      mvpH,
      data.mvp,
      options.mvpPortraitImage,
      topRgb,
      lang
    );
    cursorY += mvpH;
  }

  // =========================================================================
  // 7. CENTERED BASKETBALL AUSTRIA FOOTER MARK
  // =========================================================================
  const footerY = isStory ? Math.min(H - 252, cursorY + 76) : H - 46;
  const brandLabel = 'Basketball Austria';
  ctx.save();
  ctx.font = `700 ${isStory ? 29 : 25}px ${FONT_SANS}`;
  const bw = ctx.measureText(brandLabel).width;
  const iconR = isStory ? 19 : 16;
  const totalW = iconR * 2 + 16 + bw;
  const startX = W / 2 - totalW / 2;

  drawBasketballBadge(ctx, startX + iconR, footerY, iconR, '#e13b2d');
  ctx.fillStyle = 'rgba(241, 245, 249, 0.90)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(brandLabel, startX + iconR * 2 + 16, footerY + 1);
  ctx.restore();
}
