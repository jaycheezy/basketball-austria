import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Pause,
  Play,
  RotateCcw,
  Share2,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import {
  ANIMATED_CARD_DURATION_MS,
  createAnimatedCardSession,
  supportsCardAnimation,
  type AnimatedCardSession,
} from '../gameCardAnimator';
import { buildPlayerGameCardData, type PlayerGameCardData } from '../gameCardMetrics';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  renderPlayerGameCard,
  type GameCardVariant,
} from '../gameCardRenderer';
import {
  detectAnimatedExportCapabilities,
  exportAnimatedGameCard,
  type AnimatedExportCapabilities,
  type AnimatedExportFormat,
  type ExportAnimatedCardResult,
} from '../gameCardVideoExport';
import type { LeagueBaseline } from '../shotZones';
import type { Competitor, FixtureDetailData, PlayerBoxRow } from '../types';
import {
  FloorGeneralGlyph,
  PaintGlassGlyph,
  ShotCastGlyph,
  TakeoverGlyph,
} from './GameCardGlyphs';

export interface GameShareCardModalProps {
  player: PlayerBoxRow | null;
  team: Competitor | null;
  fixtureDetail: FixtureDetailData | null;
  pbpDetail: FixtureDetailData | null;
  pbpLoading: boolean;
  onEnsurePbp: () => void;
  variant?: GameCardVariant;
  suggestionReason?: string | null;
  leagueName?: string;
  leagueShortName?: string;
  leagueBaseline?: LeagueBaseline;
  onClose: () => void;
}

type CardDisplayMode = 'static' | 'animated';

function loadImageElement(
  src: string,
  useCrossOrigin: boolean
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (useCrossOrigin) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';
    img.onload = () => {
      if (img.naturalWidth > 0) {
        resolve(img);
      } else {
        reject(new Error('Empty image'));
      }
    };
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

/**
 * Loads an external portrait or team logo safely for canvas export without tainting the canvas.
 * Tries direct CORS first, then falls back to same-origin /api/img-proxy.
 */
async function loadCanvasSafeImage(
  rawUrl: string | null
): Promise<HTMLImageElement | null> {
  if (!rawUrl) return null;
  try {
    return await loadImageElement(rawUrl, true);
  } catch {
    // Fall through to allowlisted same-origin proxy
  }
  try {
    const proxyUrl = `/api/img-proxy?url=${encodeURIComponent(rawUrl)}`;
    return await loadImageElement(proxyUrl, false);
  } catch {
    return null;
  }
}

function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function buildShareFilename(
  data: PlayerGameCardData,
  variant: GameCardVariant,
  ext: 'png' | 'mp4' | 'gif' = 'png'
): string {
  const playerSlug = slugify(data.playerName) || 'player';
  const teamSlug = slugify(data.teamCode) || 'team';
  const oppSlug = slugify(data.oppCode) || 'opp';
  const suffix =
    variant === 'arcs'
      ? '-shot-cast'
      : variant === 'floorGeneral'
      ? '-floor-general'
      : variant === 'paintGlass'
      ? '-paint-glass'
      : '';
  return `${playerSlug}-${data.points}pts-${teamSlug}-vs-${oppSlug}${suffix}.${ext}`;
}

function getVariantDisplayTitle(variant: GameCardVariant): string {
  if (variant === 'takeover') return 'Game Takeover';
  if (variant === 'floorGeneral') return 'Floor General';
  if (variant === 'paintGlass') return 'Paint & Glass';
  return 'Shot Cast';
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

function detectFileShareSupport(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare !== 'function') return false;
  try {
    const probe = new File([new Uint8Array([1])], 'card.png', { type: 'image/png' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

function detectImageClipboardSupport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.ClipboardItem !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  );
}

export function GameShareCardModal({
  player,
  team,
  fixtureDetail,
  pbpDetail,
  pbpLoading,
  onEnsurePbp,
  variant = 'arcs',
  suggestionReason = null,
  leagueName,
  leagueShortName,
  leagueBaseline,
  onClose,
}: GameShareCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sessionRef = useRef<AnimatedCardSession | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const playTimeMsRef = useRef<number>(0);

  const [displayMode, setDisplayMode] = useState<CardDisplayMode>('static');
  const [isPlaying, setIsPlaying] = useState(true);
  const [playTimeMs, setPlayTimeMs] = useState(0);

  const [portraitImg, setPortraitImg] = useState<HTMLImageElement | null>(null);
  const [homeLogoImg, setHomeLogoImg] = useState<HTMLImageElement | null>(null);
  const [awayLogoImg, setAwayLogoImg] = useState<HTMLImageElement | null>(null);
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    'share' | 'download' | 'copy' | 'mp4' | 'gif' | null
  >(null);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportCaps, setExportCaps] = useState<AnimatedExportCapabilities>({
    canExportMp4: false,
    canShareMp4: false,
    canShareGif: false,
    preferredFormat: 'gif',
  });
  const [cachedClip, setCachedClip] = useState<{
    key: string;
    result: ExportAnimatedCardResult;
  } | null>(null);
  const { msg } = useI18n();

  const canAnimate = supportsCardAnimation(variant);
  const canNativeFileShare = useMemo(() => detectFileShareSupport(), []);
  const canCopyImage = useMemo(() => detectImageClipboardSupport(), []);

  useEffect(() => {
    if (!player) return;
    exportAbortRef.current?.abort();
    exportAbortRef.current = null;
    setDisplayMode('static');
    setIsPlaying(true);
    playTimeMsRef.current = 0;
    setPlayTimeMs(0);
    setStatusMessage(null);
    setBusyAction(null);
    setCachedClip(null);
    setExportProgress(null);
  }, [player?.personId, variant]);

  useEffect(() => {
    if (!player || !canAnimate || displayMode !== 'animated') return;
    let cancelled = false;
    detectAnimatedExportCapabilities().then((caps) => {
      if (!cancelled) setExportCaps(caps);
    });
    return () => {
      cancelled = true;
    };
  }, [player, canAnimate, displayMode]);

  useEffect(() => {
    if (!player) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [player, onClose]);

  // Cancel any in-flight video/GIF export when unmounting or switching card inputs
  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
      exportAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (player && !pbpDetail) {
      onEnsurePbp();
    }
  }, [player, pbpDetail, onEnsurePbp]);

  useEffect(() => {
    let active = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (active) setFontsLoaded(true);
      });
    } else {
      setFontsLoaded(true);
    }
    return () => {
      active = false;
    };
  }, []);

  const cardData = useMemo(() => {
    if (!player || !team) return null;
    return buildPlayerGameCardData({
      player,
      team,
      fixtureDetail,
      pbpDetail,
      leagueName,
      leagueShortName,
      leagueBaseline,
    });
  }, [player, team, fixtureDetail, pbpDetail, leagueName, leagueShortName, leagueBaseline]);

  useEffect(() => {
    let cancelled = false;
    const portraitUrl = cardData?.personImage || null;
    const homeLogoUrl = cardData?.homeLogo || null;
    const awayLogoUrl = cardData?.awayLogo || null;

    setPortraitImg(null);
    setHomeLogoImg(null);
    setAwayLogoImg(null);

    if (portraitUrl) {
      loadCanvasSafeImage(portraitUrl).then((img) => {
        if (!cancelled) setPortraitImg(img);
      });
    }
    if (homeLogoUrl) {
      loadCanvasSafeImage(homeLogoUrl).then((img) => {
        if (!cancelled) setHomeLogoImg(img);
      });
    }
    if (awayLogoUrl) {
      loadCanvasSafeImage(awayLogoUrl).then((img) => {
        if (!cancelled) setAwayLogoImg(img);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [cardData?.personImage, cardData?.homeLogo, cardData?.awayLogo]);

  const clipSignature = useMemo(() => {
    if (!cardData) return '';
    return [
      cardData.playerId,
      variant,
      cardData.shots.length,
      cardData.gameFlow.points.length,
      cardData.assistedShots.length,
      cardData.quarterPaintPulse.length,
      cardData.paintTimelineEvents?.length ?? 0,
      portraitImg ? 1 : 0,
      homeLogoImg ? 1 : 0,
      awayLogoImg ? 1 : 0,
      fontsLoaded ? 1 : 0,
    ].join('|');
  }, [cardData, variant, portraitImg, homeLogoImg, awayLogoImg, fontsLoaded]);

  // Clear stale cached video/GIF when card visuals or PBP change
  useEffect(() => {
    setCachedClip((cur) => (cur && cur.key.startsWith(`${clipSignature}|`) ? cur : null));
  }, [clipSignature]);

  // Render static poster when in static mode
  useEffect(() => {
    if (displayMode !== 'static') return;
    const canvas = canvasRef.current;
    if (!canvas || !cardData) return;
    renderPlayerGameCard(canvas, cardData, {
      variant,
      portraitImage: portraitImg,
      homeLogoImage: homeLogoImg,
      awayLogoImage: awayLogoImg,
    });
  }, [
    displayMode,
    cardData,
    variant,
    portraitImg,
    homeLogoImg,
    awayLogoImg,
    fontsLoaded,
  ]);

  // Build cached offscreen static-layer session when in animated mode
  useEffect(() => {
    if (displayMode !== 'animated' || !canAnimate || !cardData) {
      sessionRef.current?.dispose();
      sessionRef.current = null;
      return;
    }

    const session = createAnimatedCardSession(cardData, {
      variant,
      portraitImage: portraitImg,
      homeLogoImage: homeLogoImg,
      awayLogoImage: awayLogoImg,
    });
    sessionRef.current = session;

    const canvas = canvasRef.current;
    if (canvas) {
      session.renderFrame(canvas, playTimeMsRef.current);
    }

    return () => {
      session.dispose();
      if (sessionRef.current === session) {
        sessionRef.current = null;
      }
    };
  }, [
    displayMode,
    canAnimate,
    cardData,
    variant,
    portraitImg,
    homeLogoImg,
    awayLogoImg,
    fontsLoaded,
  ]);

  // 60fps requestAnimationFrame loop in animated mode
  useEffect(() => {
    if (displayMode !== 'animated' || !canAnimate || !isPlaying || !cardData) {
      return;
    }
    let rafId = 0;
    let lastTs: number | null = null;
    let lastUiSyncTs = 0;

    const tick = (ts: number) => {
      if (lastTs === null) lastTs = ts;
      const dt = Math.min(80, ts - lastTs);
      lastTs = ts;

      const session = sessionRef.current;
      const canvas = canvasRef.current;
      if (session && canvas) {
        const nextMs = (playTimeMsRef.current + dt) % session.durationMs;
        playTimeMsRef.current = nextMs;
        session.renderFrame(canvas, nextMs);
        // Throttle React scrubber state updates to ~20Hz while canvas renders at full 60fps
        if (ts - lastUiSyncTs >= 48) {
          lastUiSyncTs = ts;
          setPlayTimeMs(nextMs);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [displayMode, canAnimate, isPlaying, cardData]);

  if (!player || !team || !cardData) return null;

  const variantTitle = getVariantDisplayTitle(variant);
  const preferredAnimatedFormat: AnimatedExportFormat = exportCaps.preferredFormat;
  const canNativeShareAnimated =
    preferredAnimatedFormat === 'mp4'
      ? exportCaps.canShareMp4
      : exportCaps.canShareGif;

  const preferredClipKey = `${clipSignature}|${preferredAnimatedFormat}`;
  const isPreferredClipReady = cachedClip?.key === preferredClipKey;

  const flashStatus = (text: string) => {
    setStatusMessage(text);
    window.setTimeout(() => {
      setStatusMessage((cur) => (cur === text ? null : cur));
    }, 2800);
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  };

  const handleModeSwitch = (nextMode: CardDisplayMode) => {
    if (nextMode === displayMode) return;
    exportAbortRef.current?.abort();
    exportAbortRef.current = null;
    setBusyAction(null);
    setExportProgress(null);
    setDisplayMode(nextMode);
    if (nextMode === 'animated') {
      playTimeMsRef.current = 0;
      setPlayTimeMs(0);
      setIsPlaying(true);
    }
  };

  const handleScrub = (ms: number) => {
    setIsPlaying(false);
    playTimeMsRef.current = ms;
    setPlayTimeMs(ms);
    const canvas = canvasRef.current;
    if (canvas && sessionRef.current) {
      sessionRef.current.renderFrame(canvas, ms);
    }
  };

  const handleReplay = () => {
    playTimeMsRef.current = 0;
    setPlayTimeMs(0);
    setIsPlaying(true);
    const canvas = canvasRef.current;
    if (canvas && sessionRef.current) {
      sessionRef.current.renderFrame(canvas, 0);
    }
  };

  const handleDownloadPng = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setBusyAction('download');
    try {
      const blob = await canvasToPngBlob(canvas);
      if (!blob) {
        flashStatus('Unable to export PNG');
        return;
      }
      triggerDownload(blob, buildShareFilename(cardData, variant, 'png'));
      flashStatus(msg('Saved 4:5 PNG', '4:5 PNG gespeichert'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSharePng = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setBusyAction('share');
    try {
      const blob = await canvasToPngBlob(canvas);
      if (!blob) {
        flashStatus(msg('Unable to export PNG', 'PNG-Export fehlgeschlagen'));
        return;
      }
      const filename = buildShareFilename(cardData, variant, 'png');
      const file = new File([blob], filename, { type: 'image/png' });
      const shareText = `${cardData.playerName}: ${cardData.points} PTS, ${cardData.rebounds} REB, ${cardData.assists} AST (${cardData.homeCode} ${cardData.homeScore}–${cardData.awayScore} ${cardData.awayCode})`;

      if (canNativeFileShare) {
        try {
          await navigator.share({
            files: [file],
            title: `${cardData.playerName} · ${variantTitle}`,
            text: shareText,
          });
          flashStatus(msg('Shared card', 'Karte geteilt'));
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return;
          }
          // Fall through to PNG download if native share failed unexpectedly
        }
      }

      triggerDownload(blob, filename);
      flashStatus(msg('Saved 4:5 PNG', '4:5 PNG gespeichert'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !canCopyImage) return;
    setBusyAction('copy');
    try {
      const blob = await canvasToPngBlob(canvas);
      if (!blob) {
        flashStatus('Unable to copy PNG');
        return;
      }
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
      flashStatus(msg('Copied image to clipboard', 'Bild in Zwischenablage kopiert'));
    } catch {
      flashStatus(msg('Copy blocked — use Save PNG', 'Kopieren blockiert — PNG speichern'));
    } finally {
      setBusyAction(null);
    }
  };

  const ensureAnimatedClip = async (
    format: AnimatedExportFormat
  ): Promise<ExportAnimatedCardResult | null> => {
    if (!canAnimate) return null;
    const key = `${clipSignature}|${format}`;
    if (cachedClip?.key === key) {
      return cachedClip.result;
    }

    exportAbortRef.current?.abort();
    const controller = new AbortController();
    exportAbortRef.current = controller;

    setBusyAction(format);
    setExportProgress(0);
    try {
      const result = await exportAnimatedGameCard(cardData, {
        variant,
        format,
        portraitImage: portraitImg,
        homeLogoImage: homeLogoImg,
        awayLogoImage: awayLogoImg,
        onProgress: (p) => setExportProgress(p),
        signal: controller.signal,
      });
      const resolvedKey = `${clipSignature}|${result.format}`;
      setCachedClip({ key: resolvedKey, result });
      return result;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return null;
      }
      flashStatus(
        msg('Unable to render animation clip', 'Video-Export fehlgeschlagen')
      );
      return null;
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
      }
      setBusyAction(null);
      setExportProgress(null);
    }
  };

  const handleDownloadAnimated = async (format: AnimatedExportFormat) => {
    const result = await ensureAnimatedClip(format);
    if (!result) return;
    const filename = buildShareFilename(cardData, variant, result.extension);
    triggerDownload(result.blob, filename);
    const sizeMb = (result.blob.size / (1024 * 1024)).toFixed(1);
    flashStatus(
      result.format === 'mp4'
        ? msg(`Saved MP4 (${sizeMb} MB)`, `MP4 gespeichert (${sizeMb} MB)`)
        : msg(`Saved GIF (${sizeMb} MB)`, `GIF gespeichert (${sizeMb} MB)`)
    );
  };

  const handleShareAnimated = async () => {
    const format = preferredAnimatedFormat;
    const key = `${clipSignature}|${format}`;
    const alreadyReady = cachedClip?.key === key ? cachedClip.result : null;
    const result = alreadyReady ?? (await ensureAnimatedClip(format));
    if (!result) return;

    const filename = buildShareFilename(cardData, variant, result.extension);
    const file = new File([result.blob], filename, { type: result.mimeType });
    const shareText = `${cardData.playerName}: ${cardData.points} PTS, ${cardData.rebounds} REB, ${cardData.assists} AST (${cardData.homeCode} ${cardData.homeScore}–${cardData.awayScore} ${cardData.awayCode})`;

    if (canNativeShareAnimated) {
      try {
        await navigator.share({
          files: [file],
          title: `${cardData.playerName} · ${variantTitle}`,
          text: shareText,
        });
        flashStatus(
          result.format === 'mp4'
            ? msg('Shared MP4 clip', 'MP4-Clip geteilt')
            : msg('Shared GIF clip', 'GIF-Clip geteilt')
        );
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        // iOS Safari may expire the transient user gesture if encoding took >1s:
        // keep the rendered clip cached so the next tap opens the share sheet instantly.
        if (err instanceof Error && err.name === 'NotAllowedError') {
          flashStatus(
            result.format === 'mp4'
              ? msg('MP4 ready — tap Share again', 'MP4 bereit — erneut auf Teilen tippen')
              : msg('GIF ready — tap Share again', 'GIF bereit — erneut auf Teilen tippen')
          );
          return;
        }
      }
    }

    triggerDownload(result.blob, filename);
    flashStatus(
      result.format === 'mp4'
        ? msg('Saved MP4 clip', 'MP4-Clip gespeichert')
        : msg('Saved GIF clip', 'GIF-Clip gespeichert')
    );
  };

  const progressPct =
    exportProgress != null ? Math.round(exportProgress * 100) : null;

  return (
    <div
      className="sheet-backdrop share-card-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Share game shot card for ${cardData.playerName}`}
      onClick={onClose}
    >
      <div
        className="sheet-panel share-card-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="share-card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className={`share-card-header-badge ${variant}`}>
              {variant === 'takeover' ? (
                <TakeoverGlyph size={16} />
              ) : variant === 'floorGeneral' ? (
                <FloorGeneralGlyph size={16} />
              ) : variant === 'paintGlass' ? (
                <PaintGlassGlyph size={16} />
              ) : (
                <ShotCastGlyph size={16} />
              )}
            </span>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 15.5,
                  fontWeight: 800,
                  lineHeight: 1.2,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {variantTitle}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {displayMode === 'animated'
                  ? exportCaps.canExportMp4
                    ? '4:5 Animated · 6.5s MP4 / GIF'
                    : '4:5 Animated · 6.5s GIF'
                  : '4:5 Retina PNG · 1080×1350'}
                {suggestionReason ? (
                  <span
                    style={{
                      color:
                        variant === 'arcs'
                          ? '#7dd3fc'
                          : variant === 'floorGeneral'
                          ? '#5eead4'
                          : variant === 'paintGlass'
                          ? '#d8b4fe'
                          : '#fcd34d',
                      fontWeight: 600,
                    }}
                  >
                    {' '}· {suggestionReason}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="circle-btn"
            onClick={onClose}
            aria-label={msg('Close share game card', 'Spielkarte schließen')}
          >
            <X size={18} />
          </button>
        </div>

        {canAnimate && (
          <div
            className="share-card-toggle"
            role="tablist"
            aria-label={msg('Card format mode', 'Kartenformat')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={displayMode === 'static'}
              className={`share-card-toggle-btn ${displayMode === 'static' ? 'active' : ''}`}
              onClick={() => handleModeSwitch('static')}
            >
              <ImageIcon size={13} />
              <span>{msg('Static PNG', 'Statisch PNG')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={displayMode === 'animated'}
              className={`share-card-toggle-btn ${displayMode === 'animated' ? 'active' : ''}`}
              onClick={() => handleModeSwitch('animated')}
            >
              <Film size={13} />
              <span>{msg('Animated', 'Animiert')}</span>
            </button>
          </div>
        )}

        <div className="share-card-stage">
          <canvas
            ref={canvasRef}
            width={CARD_WIDTH}
            height={CARD_HEIGHT}
            className="share-card-canvas"
            aria-label={`${cardData.playerName} ${variantTitle} contribution card`}
          />
          {pbpLoading && !pbpDetail && (
            <div className="share-card-loading-pill">
              {variant === 'takeover'
                ? msg('Loading shot map & game flow…', 'Wurfkarte & Spielverlauf laden…')
                : variant === 'floorGeneral'
                ? msg('Loading assist network & dime locations…', 'Assist-Netzwerk & Passziele laden…')
                : variant === 'paintGlass'
                ? msg('Loading paint finishes & quarter pulse…', 'Zonen-Abschlüsse & Viertel-Puls laden…')
                : msg('Loading Shot Cast arcs & assist data…', 'Shot-Cast-Bögen & Assist-Daten laden…')}
            </div>
          )}
          {progressPct != null && (
            <div className="share-card-loading-pill share-card-export-pill" role="status">
              {busyAction === 'gif'
                ? msg(`Rendering GIF… ${progressPct}%`, `GIF wird erstellt… ${progressPct}%`)
                : msg(`Rendering MP4… ${progressPct}%`, `MP4 wird erstellt… ${progressPct}%`)}
            </div>
          )}
        </div>

        <div className="share-card-controls">
          {displayMode === 'animated' && canAnimate && (
            <div className="share-card-playback-bar">
              <button
                type="button"
                className="share-card-playback-btn"
                onClick={() => setIsPlaying((p) => !p)}
                aria-label={isPlaying ? msg('Pause animation', 'Animation pausieren') : msg('Play animation', 'Animation abspielen')}
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <button
                type="button"
                className="share-card-playback-btn"
                onClick={handleReplay}
                aria-label={msg('Restart animation', 'Animation neu starten')}
              >
                <RotateCcw size={13} />
              </button>
              <input
                type="range"
                min={0}
                max={ANIMATED_CARD_DURATION_MS}
                step={16}
                value={Math.round(playTimeMs)}
                onChange={(e) => handleScrub(Number(e.target.value))}
                className="share-card-scrubber"
                aria-label={msg('Animation timeline', 'Animations-Zeitleiste')}
              />
              <span className="share-card-time-readout">
                {(playTimeMs / 1000).toFixed(1)}s
              </span>
            </div>
          )}

          {displayMode === 'static' ? (
            <div className="share-card-actions">
              {canNativeFileShare ? (
                <>
                  <button
                    type="button"
                    className="primary-btn share-card-action-btn"
                    disabled={busyAction !== null}
                    onClick={handleSharePng}
                  >
                    <Share2 size={15} />
                    <span>
                      {busyAction === 'share'
                        ? msg('Preparing…', 'Wird erstellt…')
                        : msg('Share Card', 'Karte teilen')}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="secondary-btn share-card-action-btn"
                    disabled={busyAction !== null}
                    onClick={handleDownloadPng}
                  >
                    <Download size={15} />
                    <span>{msg('Save PNG', 'PNG speichern')}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="primary-btn share-card-action-btn"
                    disabled={busyAction !== null}
                    onClick={handleDownloadPng}
                  >
                    <Download size={15} />
                    <span>
                      {busyAction === 'download'
                        ? msg('Saving…', 'Speichert…')
                        : msg('Save PNG', 'PNG speichern')}
                    </span>
                  </button>
                  {canCopyImage && (
                    <button
                      type="button"
                      className="secondary-btn share-card-action-btn"
                      disabled={busyAction !== null}
                      onClick={handleCopyImage}
                    >
                      <Copy size={15} />
                      <span>
                        {busyAction === 'copy'
                          ? msg('Copying…', 'Kopiert…')
                          : msg('Copy Image', 'Bild kopieren')}
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="share-card-actions">
              {canNativeShareAnimated ? (
                <>
                  <button
                    type="button"
                    className="primary-btn share-card-action-btn"
                    disabled={busyAction !== null}
                    onClick={handleShareAnimated}
                  >
                    <Share2 size={15} />
                    <span>
                      {busyAction === preferredAnimatedFormat
                        ? `${progressPct ?? 0}%`
                        : isPreferredClipReady
                        ? preferredAnimatedFormat === 'mp4'
                          ? msg('Tap to Share MP4', 'MP4 jetzt teilen')
                          : msg('Tap to Share GIF', 'GIF jetzt teilen')
                        : preferredAnimatedFormat === 'mp4'
                        ? msg('Share MP4', 'MP4 teilen')
                        : msg('Share GIF', 'GIF teilen')}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="secondary-btn share-card-action-btn"
                    disabled={busyAction !== null}
                    onClick={() => handleDownloadAnimated(preferredAnimatedFormat)}
                  >
                    <Download size={15} />
                    <span>
                      {preferredAnimatedFormat === 'mp4'
                        ? msg('Save MP4', 'MP4')
                        : msg('Save GIF', 'GIF')}
                    </span>
                  </button>
                  {exportCaps.canExportMp4 && (
                    <button
                      type="button"
                      className="secondary-btn share-card-action-btn share-card-action-compact"
                      disabled={busyAction !== null}
                      onClick={() => handleDownloadAnimated('gif')}
                      title={msg('Save looping GIF', 'Loop-GIF speichern')}
                    >
                      <span>{busyAction === 'gif' ? `${progressPct ?? 0}%` : 'GIF'}</span>
                    </button>
                  )}
                </>
              ) : exportCaps.canExportMp4 ? (
                <>
                  <button
                    type="button"
                    className="primary-btn share-card-action-btn"
                    disabled={busyAction !== null}
                    onClick={() => handleDownloadAnimated('mp4')}
                  >
                    <Download size={15} />
                    <span>
                      {busyAction === 'mp4'
                        ? msg(`Rendering ${progressPct ?? 0}%`, `Erstellt ${progressPct ?? 0}%`)
                        : msg('Save MP4', 'MP4 speichern')}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="secondary-btn share-card-action-btn"
                    disabled={busyAction !== null}
                    onClick={() => handleDownloadAnimated('gif')}
                  >
                    <Download size={15} />
                    <span>
                      {busyAction === 'gif'
                        ? msg(`Rendering ${progressPct ?? 0}%`, `Erstellt ${progressPct ?? 0}%`)
                        : msg('Save GIF', 'GIF speichern')}
                    </span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="primary-btn share-card-action-btn"
                  disabled={busyAction !== null}
                  onClick={() => handleDownloadAnimated('gif')}
                >
                  <Download size={15} />
                  <span>
                    {busyAction === 'gif'
                      ? msg(`Rendering ${progressPct ?? 0}%`, `Erstellt ${progressPct ?? 0}%`)
                      : msg('Save Animated GIF', 'Animiertes GIF speichern')}
                  </span>
                </button>
              )}
            </div>
          )}

          {statusMessage && (
            <div className="share-card-toast" role="status">
              <Check size={13} />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
