import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Share2, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { buildPlayerGameCardData, type PlayerGameCardData } from '../gameCardMetrics';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  renderPlayerGameCard,
  type GameCardArcMode,
  type GameCardVariant,
} from '../gameCardRenderer';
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
  initialArcMode?: GameCardArcMode;
  suggestionReason?: string | null;
  leagueName?: string;
  leagueShortName?: string;
  leagueBaseline?: LeagueBaseline;
  onClose: () => void;
}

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
  variant: GameCardVariant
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
  return `${playerSlug}-${data.points}pts-${teamSlug}-vs-${oppSlug}${suffix}.png`;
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
  initialArcMode = 'threes',
  suggestionReason = null,
  leagueName,
  leagueShortName,
  leagueBaseline,
  onClose,
}: GameShareCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [arcMode, setArcMode] = useState<GameCardArcMode>(initialArcMode);
  const [portraitImg, setPortraitImg] = useState<HTMLImageElement | null>(null);
  const [homeLogoImg, setHomeLogoImg] = useState<HTMLImageElement | null>(null);
  const [awayLogoImg, setAwayLogoImg] = useState<HTMLImageElement | null>(null);
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'share' | 'download' | 'copy' | null>(null);
  const { msg } = useI18n();

  const canNativeFileShare = useMemo(() => detectFileShareSupport(), []);
  const canCopyImage = useMemo(() => detectImageClipboardSupport(), []);

  useEffect(() => {
    if (!player) return;
    setArcMode(initialArcMode);
    setStatusMessage(null);
  }, [player?.personId, variant, initialArcMode]);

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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !cardData) return;
    renderPlayerGameCard(canvas, cardData, {
      variant,
      arcMode,
      portraitImage: portraitImg,
      homeLogoImage: homeLogoImg,
      awayLogoImage: awayLogoImg,
    });
  }, [
    cardData,
    variant,
    arcMode,
    portraitImg,
    homeLogoImg,
    awayLogoImg,
    fontsLoaded,
  ]);

  if (!player || !team || !cardData) return null;

  const showArcToggle =
    variant === 'arcs' &&
    cardData.trackedThreeMade > 0 &&
    cardData.trackedTwoMade > 0;
  const variantTitle = getVariantDisplayTitle(variant);
  const flashStatus = (text: string) => {
    setStatusMessage(text);
    window.setTimeout(() => {
      setStatusMessage((cur) => (cur === text ? null : cur));
    }, 2400);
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

  const handleDownload = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setBusyAction('download');
    try {
      const blob = await canvasToPngBlob(canvas);
      if (!blob) {
        flashStatus('Unable to export PNG');
        return;
      }
      triggerDownload(blob, buildShareFilename(cardData, variant));
      flashStatus(msg('Saved 4:5 PNG', '4:5 PNG gespeichert'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setBusyAction('share');
    try {
      const blob = await canvasToPngBlob(canvas);
      if (!blob) {
        flashStatus(msg('Unable to export PNG', 'PNG-Export fehlgeschlagen'));
        return;
      }
      const filename = buildShareFilename(cardData, variant);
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
      flashStatus('Copied image to clipboard');
    } catch {
      flashStatus('Copy blocked — use Save PNG');
    } finally {
      setBusyAction(null);
    }
  };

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
                4:5 Retina PNG · 1080×1350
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
        </div>

        <div className="share-card-controls">
          {showArcToggle && (
            <div className="share-card-toggle" role="group" aria-label="Shot arc display mode">
              <button
                type="button"
                className={`share-card-toggle-btn ${arcMode === 'threes' ? 'active' : ''}`}
                onClick={() => setArcMode('threes')}
              >
                3PT Arcs ({cardData.trackedThreeMade})
              </button>
              <button
                type="button"
                className={`share-card-toggle-btn ${arcMode === 'all' ? 'active' : ''}`}
                onClick={() => setArcMode('all')}
              >
                All Made Arcs ({cardData.trackedThreeMade + cardData.trackedTwoMade})
              </button>
            </div>
          )}

          <div className="share-card-actions">
            {canNativeFileShare ? (
              <>
                <button
                  type="button"
                  className="primary-btn share-card-action-btn"
                  disabled={busyAction !== null}
                  onClick={handleShare}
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
                  onClick={handleDownload}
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
                  onClick={handleDownload}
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
