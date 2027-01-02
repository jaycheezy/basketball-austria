import {
  drawBasketballBadge,
  drawRoundedRect,
  drawTeamCrest,
  fitFontSize,
  rgba,
  vividAccent,
} from './gameCardRenderer';
import type { AppLanguage } from './i18n';
import {
  SEASON_CARD_HEX_RADIUS,
  type PlayerSeasonCardData,
  type SeasonCardCalloutChip,
} from './seasonCardMetrics';
import {
  divergingThermalRgb,
  VS_AVG_COLOR_HALF_SPAN,
} from './shotZones';

export const SEASON_CARD_WIDTH = 1080;
export const SEASON_CARD_HEIGHT = 1350;

export interface RenderPlayerSeasonCardOptions {
  lang?: AppLanguage;
  portraitImage?: HTMLImageElement | null;
  teamLogoImage?: HTMLImageElement | null;
}

const FONT_SANS =
  "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif";
const FONT_DISPLAY =
  "'Barlow Condensed', 'Oswald', 'SF Pro Display', 'Inter', -apple-system, sans-serif";

function drawHexagonPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    const px = cx + r * Math.cos(angle);
    const py = cy + r * Math.sin(angle);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawPortraitWithGradientRing(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null | undefined,
  cx: number,
  cy: number,
  radius: number,
  accentRgb: [number, number, number],
  fallbackText: string
): void {
  // Subtle ambient glow
  ctx.save();
  const glow = ctx.createRadialGradient(cx, cy, radius * 0.6, cx, cy, radius * 1.4);
  glow.addColorStop(0, 'rgba(249, 115, 22, 0.25)');
  glow.addColorStop(0.55, rgba(accentRgb, 0.14));
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Clipped headshot
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 4, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  const bg = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  bg.addColorStop(0, '#252b3b');
  bg.addColorStop(1, '#111520');
  ctx.fillStyle = bg;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.max(
      (radius * 2) / img.naturalWidth,
      (radius * 2) / img.naturalHeight
    );
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, cx - dw / 2, cy - dh * 0.44, dw, dh);
  } else {
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 ${Math.round(radius * 0.72)}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fallbackText, cx, cy + 2);
  }
  ctx.restore();

  // Warm coral -> club accent outer ring (matches gallery JPG)
  ctx.save();
  const ring = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  ring.addColorStop(0, '#f97316');
  ring.addColorStop(0.5, '#ef4444');
  ring.addColorStop(1, rgba(accentRgb, 0.95));
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = ring;
  ctx.lineWidth = 4.6;
  ctx.stroke();
  ctx.restore();
}

function drawCalloutChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  chip: SeasonCardCalloutChip
): void {
  const styles =
    chip.tone === 'emerald'
      ? {
          bg: 'rgba(16, 185, 129, 0.14)',
          border: 'rgba(52, 211, 153, 0.48)',
          text: '#6ee7b7',
        }
      : chip.tone === 'amber'
      ? {
          bg: 'rgba(245, 158, 11, 0.14)',
          border: 'rgba(251, 191, 36, 0.46)',
          text: '#fcd34d',
        }
      : {
          bg: 'rgba(56, 189, 248, 0.14)',
          border: 'rgba(56, 189, 248, 0.44)',
          text: '#7dd3fc',
        };

  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = styles.bg;
  ctx.fill();
  ctx.strokeStyle = styles.border;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = styles.text;
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(chip.text, x + w / 2, y + h / 2 + 1);
  ctx.restore();
}

/**
 * Renders the 4:5 (1080×1350) Player Season Shot-Efficiency Card onto HTML5 Canvas,
 * modeled directly on the dark OLED gallery showcase (condensed hero name, 3 glass
 * stat tiles, efficiency strip, bottom-hoop FIBA honeycomb hex map vs league avg,
 * callout chips, and 3-segment shot distribution bar).
 */
export function renderPlayerSeasonCard(
  ctx: CanvasRenderingContext2D,
  data: PlayerSeasonCardData,
  options: RenderPlayerSeasonCardOptions = {}
): void {
  const lang = options.lang ?? 'de';
  const W = SEASON_CARD_WIDTH;
  const H = SEASON_CARD_HEIGHT;
  const accentRgb = vividAccent(data.teamColor);

  // =========================================================================
  // 1. DEEP OBSIDIAN BACKGROUND + WARM / CLUB AMBIENT BLOOM
  // =========================================================================
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0c0f17');
  bg.addColorStop(0.48, '#0a0c13');
  bg.addColorStop(1, '#080a10');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Warm upper-right editorial bloom (matching gallery JPG)
  const warmBloom = ctx.createRadialGradient(840, 210, 30, 840, 210, 560);
  warmBloom.addColorStop(0, 'rgba(234, 88, 12, 0.22)');
  warmBloom.addColorStop(0.5, rgba(accentRgb, 0.09));
  warmBloom.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = warmBloom;
  ctx.fillRect(0, 0, W, 760);

  // Cool subtle depth glow behind court bottom
  const courtGlow = ctx.createRadialGradient(540, 1020, 40, 540, 1020, 480);
  courtGlow.addColorStop(0, 'rgba(239, 68, 68, 0.09)');
  courtGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = courtGlow;
  ctx.fillRect(0, 540, W, 810);

  // =========================================================================
  // 2. TOP METADATA HEADER BAR
  // =========================================================================
  const topBarH = 68;
  const seasonText =
    lang === 'de'
      ? `SAISON ${data.seasonLabel}`
      : `${data.seasonLabel} SEASON`;
  const gpText =
    data.gamesPlayed != null
      ? `${data.gamesPlayed} ${lang === 'de' ? 'SP' : 'GP'}`
      : null;
  const headerLine = [data.leagueName, seasonText, gpText]
    .filter(Boolean)
    .join('   ·   ');

  ctx.save();
  ctx.fillStyle = 'rgba(203, 213, 225, 0.80)';
  ctx.font = `600 22px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(headerLine, W / 2, topBarH / 2 + 2);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, topBarH);
  ctx.lineTo(W, topBarH);
  ctx.stroke();
  ctx.restore();

  // =========================================================================
  // 3. PLAYER HERO IDENTITY (CIRCULAR PORTRAIT + CONDENSED UPPERCASE NAME)
  // =========================================================================
  const padX = 72;
  const contentW = W - padX * 2;
  const avatarR = 86;
  const avatarCx = padX + avatarR + 8;
  const avatarCy = topBarH + 114;

  drawPortraitWithGradientRing(
    ctx,
    options.portraitImage,
    avatarCx,
    avatarCy,
    avatarR,
    accentRgb,
    data.bib ? `#${data.bib}` : data.playerName.slice(0, 2).toUpperCase()
  );

  const nameX = avatarCx + avatarR + 36;
  const nameMaxW = W - padX - nameX;
  const upperName = data.playerName.toUpperCase();

  ctx.save();
  // Tall condensed editorial headline matching the gallery poster aesthetic
  const condensedScale = 0.86;
  const nameSize = fitFontSize(ctx, upperName, nameMaxW / condensedScale, 76, 42, 800);
  ctx.save();
  ctx.translate(nameX, avatarCy - 18);
  ctx.scale(condensedScale, 1);
  ctx.font = `800 ${nameSize}px ${FONT_DISPLAY}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(upperName, 0, 0);
  ctx.restore();

  // Meta line: [mini club crest] #5 · PG · Raiffeisen Swans Gmunden
  const metaY = avatarCy + 34;
  let metaCursorX = nameX;
  if (options.teamLogoImage && options.teamLogoImage.naturalWidth > 0) {
    drawTeamCrest(
      ctx,
      options.teamLogoImage,
      '',
      metaCursorX + 16,
      metaY,
      30,
      accentRgb
    );
    metaCursorX += 40;
  }
  const metaParts = [
    data.bib ? `#${data.bib}` : '',
    data.position,
    data.teamName,
  ].filter(Boolean);
  const metaText = metaParts.join('  ·  ');
  const metaSize = fitFontSize(ctx, metaText, W - padX - metaCursorX, 26, 18, 500);
  ctx.fillStyle = 'rgba(203, 213, 225, 0.78)';
  ctx.font = `500 ${metaSize}px ${FONT_SANS}`;
  ctx.fillText(metaText, metaCursorX, metaY);
  ctx.restore();

  // =========================================================================
  // 4. 3 GLASS HERO STAT TILES (PPG / RPG / APG)
  // =========================================================================
  const tilesY = avatarCy + avatarR + 32;
  const tileH = 128;
  const tileGap = 22;
  const tileW = (contentW - tileGap * 2) / 3;

  const headlineTiles = [
    { val: data.ppg, label: 'PPG' },
    { val: data.rpg, label: 'RPG' },
    { val: data.apg, label: 'APG' },
  ];

  headlineTiles.forEach((tile, idx) => {
    const tx = padX + idx * (tileW + tileGap);
    ctx.save();
    drawRoundedRect(ctx, tx, tilesY, tileW, tileH, 20);
    const tileGrad = ctx.createLinearGradient(tx, tilesY, tx, tilesY + tileH);
    tileGrad.addColorStop(0, 'rgba(34, 39, 54, 0.68)');
    tileGrad.addColorStop(1, 'rgba(18, 21, 31, 0.76)');
    ctx.fillStyle = tileGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 58px ${FONT_SANS}`;
    ctx.fillText(tile.val, tx + tileW / 2, tilesY + 50);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.80)';
    ctx.font = `600 21px ${FONT_SANS}`;
    ctx.fillText(tile.label, tx + tileW / 2, tilesY + 98);
    ctx.restore();
  });

  // =========================================================================
  // 5. EFFICIENCY SUB-STRIP
  // =========================================================================
  const stripY = tilesY + tileH + 34;
  if (data.efficiencyStrip.length > 0) {
    const stripText = data.efficiencyStrip.join('   ·   ');
    const stripSize = fitFontSize(ctx, stripText, contentW, 24, 18, 600);
    ctx.save();
    ctx.fillStyle = 'rgba(226, 232, 240, 0.86)';
    ctx.font = `600 ${stripSize}px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stripText, W / 2, stripY);
    ctx.restore();
  }

  // =========================================================================
  // 6. SHOT EFFICIENCY HEX MAP HEADER + COLD-TO-HOT LEGEND
  // =========================================================================
  const mapHeaderY = stripY + 54;
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const titleStrong = data.useHexMap
    ? lang === 'de'
      ? 'WURFEFFIZIENZ-HEXKARTE'
      : 'SHOT EFFICIENCY HEX MAP'
    : lang === 'de'
    ? 'SAISON-WURFKARTE'
    : 'SEASON SHOT MAP';
  const titleMuted = data.useHexMap
    ? ` vs ${data.comparatorShortLabel}`
    : data.shots.length > 0
    ? ` · ${data.shots.length} FGA`
    : '';

  ctx.font = `800 22px ${FONT_SANS}`;
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(titleStrong, padX, mapHeaderY);
  const strongW = ctx.measureText(titleStrong).width;
  if (titleMuted) {
    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.fillText(titleMuted, padX + strongW + 2, mapHeaderY);
  }

  // Right-side thermal legend (matching gallery JPG)
  if (data.useHexMap) {
    const rightEdge = W - padX;
    const hotLbl = lang === 'de' ? '+ HEISS (+)' : '+ HOT (+)';
    const coldLbl = lang === 'de' ? '(-) KALT' : '(-) COLD';
    ctx.font = `600 18px ${FONT_SANS}`;
    const hotW = ctx.measureText(hotLbl).width;
    const barW = 128;
    const barH = 14;
    const barX = rightEdge - hotW - 12 - barW;
    const barY = mapHeaderY - barH / 2;

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(203, 213, 225, 0.82)';
    ctx.fillText(hotLbl, rightEdge, mapHeaderY);

    const legGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    legGrad.addColorStop(0, '#38bdf8');
    legGrad.addColorStop(0.45, '#94a3b8');
    legGrad.addColorStop(0.75, '#fb923c');
    legGrad.addColorStop(1, '#ef4444');
    drawRoundedRect(ctx, barX, barY, barW, barH, barH / 2);
    ctx.fillStyle = legGrad;
    ctx.fill();

    ctx.fillStyle = 'rgba(203, 213, 225, 0.82)';
    ctx.fillText(coldLbl, barX - 12, mapHeaderY);
  } else if (data.shots.length > 0) {
    const rightEdge = W - padX;
    ctx.textAlign = 'right';
    ctx.font = `600 18px ${FONT_SANS}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.78)';
    ctx.fillText(
      lang === 'de' ? '● Treffer   × Fehlwurf' : '● Made   × Miss',
      rightEdge,
      mapHeaderY
    );
  }
  ctx.restore();

  // =========================================================================
  // 7. FIBA HALF-COURT WITH HOOP AT BOTTOM + HONEYCOMB HEX LATTICE
  // =========================================================================
  const courtBoxX = padX;
  const courtBoxY = mapHeaderY + 26;
  const courtBoxW = contentW; // 936
  const courtBoxH = 516;

  ctx.save();
  drawRoundedRect(ctx, courtBoxX, courtBoxY, courtBoxW, courtBoxH, 16);
  const courtBg = ctx.createLinearGradient(courtBoxX, courtBoxY, courtBoxX, courtBoxY + courtBoxH);
  courtBg.addColorStop(0, '#121622');
  courtBg.addColorStop(1, '#0d1019');
  ctx.fillStyle = courtBg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();

  // Uniform geometric court projection: baseline at bottom, 3PT arc sweeping upward
  const yMaxCourt = 95;
  const scale = Math.min((courtBoxW - 36) / 150, (courtBoxH - 20) / yMaxCourt);
  const courtLeft = courtBoxX + (courtBoxW - 150 * scale) / 2;
  const baselineY = courtBoxY + courtBoxH - 10;

  const toX = (sx: number) => courtLeft + sx * scale;
  const toY = (sy: number) => baselineY - Math.min(yMaxCourt - 2, Math.max(1, sy)) * scale;

  // Faint court perimeter + FIBA lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Painted key box (50.5..99.5, 0..58)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.fillRect(toX(50.5), toY(58), 49 * scale, 58 * scale);
  ctx.strokeRect(toX(50.5), toY(58), 49 * scale, 58 * scale);

  // Free throw circle centered at (75, 58), radius 18
  ctx.beginPath();
  ctx.arc(toX(75), toY(58), 18 * scale, Math.PI, Math.PI * 2); // top solid half (away from hoop)
  ctx.stroke();
  ctx.save();
  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)';
  ctx.beginPath();
  ctx.arc(toX(75), toY(58), 18 * scale, 0, Math.PI); // bottom dashed half (inside paint)
  ctx.stroke();
  ctx.restore();

  // Restricted area arc (centered at rim (75, 15.75), radius 12.5, arching UPWARD)
  ctx.beginPath();
  ctx.arc(toX(75), toY(15.75), 12.5 * scale, Math.PI, Math.PI * 2);
  ctx.stroke();

  // 6.75m FIBA 3-point arc + straight corner lines (arching UPWARD)
  const startA = Math.acos((141 - 75) / 67.5);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.44)';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(toX(9), baselineY);
  ctx.lineTo(toX(9), toY(29.9));
  ctx.arc(
    toX(75),
    toY(15.75),
    67.5 * scale,
    Math.PI + startA,
    Math.PI * 2 - startA
  );
  ctx.lineTo(toX(141), baselineY);
  ctx.stroke();

  // Render shots: dense honeycomb hex lattice OR low-sample dot fallback
  if (data.shots.length === 0) {
    ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.font = `600 24px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      lang === 'de'
        ? 'Keine erfassten Saison-Wurfkoordinaten verfügbar'
        : 'No tracked season shot coordinates available',
      courtBoxX + courtBoxW / 2,
      courtBoxY + courtBoxH / 2
    );
  } else if (data.useHexMap) {
    const maxAtt = Math.max(1, ...data.hexbins.map((b) => b.attempts));
    const maxHexPx = SEASON_CARD_HEX_RADIUS * scale * 0.94;
    const minHexPx = SEASON_CARD_HEX_RADIUS * scale * 0.58;

    // Pass 1: Soft ambient thermal glows beneath prominent clusters
    const visibleBins = data.hexbins.filter((bin) => bin.cy <= yMaxCourt - 2);
    for (const bin of visibleBins) {
      if (bin.attempts < 2) continue;
      const hx = toX(bin.cx);
      const hy = toY(bin.cy);
      const norm = bin.shrunkRelPct / VS_AVG_COLOR_HALF_SPAN;
      const [r, g, b] = divergingThermalRgb(norm);
      const glowR = maxHexPx * 2.1;
      const gRad = ctx.createRadialGradient(hx, hy, 2, hx, hy, glowR);
      gRad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.24)`);
      gRad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = gRad;
      ctx.beginPath();
      ctx.arc(hx, hy, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pass 2: Crisp interlocking hexagons on the axial honeycomb lattice
    for (const bin of visibleBins) {
      const hx = toX(bin.cx);
      const hy = toY(bin.cy);
      const volT = Math.min(1, Math.pow(bin.attempts / maxAtt, 0.45));
      const hexR = minHexPx + volT * (maxHexPx - minHexPx);

      const norm = bin.shrunkRelPct / VS_AVG_COLOR_HALF_SPAN;
      const [r, g, b] = divergingThermalRgb(norm);
      const fillAlpha = bin.attempts === 1 ? 0.68 : 0.92;

      ctx.save();
      drawHexagonPath(ctx, hx, hy, hexR);
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${fillAlpha})`;
      ctx.fill();
      ctx.strokeStyle = 'rgba(11, 14, 22, 0.85)';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Subtle inner glossy highlight rim on active hexes
      drawHexagonPath(ctx, hx, hy, Math.max(2, hexR - 1.6));
      ctx.strokeStyle = `rgba(255, 255, 255, ${bin.attempts >= 3 ? 0.24 : 0.12})`;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  } else {
    // Low-sample honest dot fallback (<14 shots)
    const visibleShots = data.shots.filter((s) => s.svgY <= yMaxCourt - 2);
    for (const s of visibleShots) {
      if (s.made) continue;
      const sx = toX(s.svgX);
      const sy = toY(s.svgY);
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.52)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx - 6.5, sy - 6.5);
      ctx.lineTo(sx + 6.5, sy + 6.5);
      ctx.moveTo(sx + 6.5, sy - 6.5);
      ctx.lineTo(sx - 6.5, sy + 6.5);
      ctx.stroke();
      ctx.restore();
    }
    for (const s of visibleShots) {
      if (!s.made) continue;
      const sx = toX(s.svgX);
      const sy = toY(s.svgY);
      const col = s.isThree ? '#f97316' : rgba(accentRgb, 1);
      ctx.save();
      ctx.shadowColor = col;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(sx, sy, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = '#0d1019';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Backboard & Glowing Orange Rim drawn on top of rim hexes (matching gallery JPG!)
  ctx.save();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(toX(66), toY(11.5));
  ctx.lineTo(toX(84), toY(11.5));
  ctx.stroke();

  ctx.shadowColor = 'rgba(249, 115, 22, 0.9)';
  ctx.shadowBlur = 12;
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(toX(75), toY(15.75), 3.2 * scale, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // end court clip

  // =========================================================================
  // 8. HIGHLIGHT CALLOUT PILLS (EMERALD & AMBER)
  // =========================================================================
  const chipY = courtBoxY + courtBoxH + 26;
  const chipH = 52;
  if (data.callouts.length > 0) {
    ctx.save();
    ctx.font = `700 22px ${FONT_SANS}`;
    const widths = data.callouts.map((c) =>
      Math.min(440, ctx.measureText(c.text).width + 52)
    );
    const chipGap = 18;
    const totalW =
      widths.reduce((a, b) => a + b, 0) + chipGap * (widths.length - 1);
    let cx = (W - totalW) / 2;
    data.callouts.forEach((chip, i) => {
      drawCalloutChip(ctx, cx, chipY, widths[i], chipH, chip);
      cx += widths[i] + chipGap;
    });
    ctx.restore();
  }

  // =========================================================================
  // 9. 3-SEGMENT SHOT DISTRIBUTION BAR (RIM / MID / 3PT)
  // =========================================================================
  const barY = chipY + chipH + 28;
  const barH = 16;

  if (data.diet.totalAtt > 0) {
    const gap = 8;
    const segs = [
      {
        pct: data.diet.rimPct,
        color: '#f59e0b',
        label: lang === 'de' ? 'Korb' : 'Rim',
        align: 'left' as const,
      },
      {
        pct: data.diet.midPct,
        color: '#3b82f6',
        label: lang === 'de' ? 'Mittel' : 'Mid',
        align: 'center' as const,
      },
      {
        pct: data.diet.threePct,
        color: '#ef4444',
        label: '3PT',
        align: 'right' as const,
      },
    ];

    const nonZeroCount = segs.filter((s) => s.pct > 0).length;
    const availW = contentW - gap * Math.max(0, nonZeroCount - 1);
    let sx = padX;
    for (const seg of segs) {
      if (seg.pct <= 0) continue;
      const sw = Math.max(12, (seg.pct / 100) * availW);
      drawRoundedRect(ctx, sx, barY, sw, barH, barH / 2);
      ctx.fillStyle = seg.color;
      ctx.fill();
      sx += sw + gap;
    }

    // Labels directly beneath the bar
    const lblY = barY + barH + 24;
    const drawDietLabel = (
      xPos: number,
      align: 'left' | 'center' | 'right',
      name: string,
      pct: number,
      color: string
    ) => {
      const nPart = `${name} `;
      const pPart = `${pct}%`;
      ctx.save();
      ctx.font = `600 22px ${FONT_SANS}`;
      const nw = ctx.measureText(nPart).width;
      ctx.font = `800 22px ${FONT_SANS}`;
      const pw = ctx.measureText(pPart).width;
      const start =
        align === 'left'
          ? xPos
          : align === 'right'
          ? xPos - (nw + pw)
          : xPos - (nw + pw) / 2;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(203, 213, 225, 0.80)';
      ctx.font = `600 22px ${FONT_SANS}`;
      ctx.fillText(nPart, start, lblY);
      ctx.fillStyle = color;
      ctx.font = `800 22px ${FONT_SANS}`;
      ctx.fillText(pPart, start + nw, lblY);
      ctx.restore();
    };

    drawDietLabel(padX, 'left', segs[0].label, segs[0].pct, segs[0].color);
    drawDietLabel(W / 2, 'center', segs[1].label, segs[1].pct, segs[1].color);
    drawDietLabel(W - padX, 'right', segs[2].label, segs[2].pct, segs[2].color);
  }

  // =========================================================================
  // 10. CENTERED FOOTER
  // =========================================================================
  const footerRuleY = H - 72;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, footerRuleY);
  ctx.lineTo(W, footerRuleY);
  ctx.stroke();

  const footerY = H - 36;
  const fText =
    lang === 'de'
      ? 'Basketball Austria  ·  Saison-Wurfprofil'
      : 'Basketball Austria  ·  Season Shot Profile';
  ctx.font = `600 22px ${FONT_SANS}`;
  const fw = ctx.measureText(fText).width;
  const iconR = 14;
  const totalW = iconR * 2 + 14 + fw;
  const fStartX = W / 2 - totalW / 2;

  drawBasketballBadge(ctx, fStartX + iconR, footerY, iconR, '#e13b2d');
  ctx.fillStyle = 'rgba(203, 213, 225, 0.78)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(fText, fStartX + iconR * 2 + 14, footerY + 1);
  ctx.restore();
}
