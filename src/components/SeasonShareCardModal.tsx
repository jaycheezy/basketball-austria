import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Flame, Share2, X } from 'lucide-react';
import {
  canvasToPngBlob,
  detectFileShareSupport,
  detectImageClipboardSupport,
  loadCanvasSafeImage,
  slugifyFilenamePart,
  triggerBlobDownload,
} from '../canvasShareUtils';
import { useI18n } from '../i18n';
import {
  buildPlayerSeasonCardData,
  type PlayerSeasonCardData,
} from '../seasonCardMetrics';
import {
  renderPlayerSeasonCard,
  SEASON_CARD_HEIGHT,
  SEASON_CARD_WIDTH,
} from '../seasonCardRenderer';
import type { LeagueBaseline, NormalizedShot } from '../shotZones';
import type { PersonDetailData } from '../types';

export interface SeasonShareCardModalProps {
  open: boolean;
  personDetail: PersonDetailData | null | undefined;
  statisticsDetail?: PersonDetailData | null;
  shots: NormalizedShot[];
  shotsLoading?: boolean;
  shotsProgress?: { done: number; total: number };
  baseline?: LeagueBaseline | null;
  leagueShortName?: string;
  onEnsureData?: () => void;
  onClose: () => void;
}

function buildFilename(data: PlayerSeasonCardData): string {
  const playerSlug = slugifyFilenamePart(data.playerName) || 'player';
  const seasonSlug = slugifyFilenamePart(data.seasonLabel) || 'season';
  return `${playerSlug}-${seasonSlug}-shot-profile.png`;
}

export function SeasonShareCardModal({
  open,
  personDetail,
  statisticsDetail = null,
  shots,
  shotsLoading = false,
  shotsProgress,
  baseline = null,
  leagueShortName,
  onEnsureData,
  onClose,
}: SeasonShareCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [portraitImg, setPortraitImg] = useState<HTMLImageElement | null>(null);
  const [teamLogoImg, setTeamLogoImg] = useState<HTMLImageElement | null>(null);
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'share' | 'download' | 'copy' | null>(null);
  const { lang, msg } = useI18n();

  const canNativeFileShare = useMemo(() => detectFileShareSupport(), []);
  const canCopyImage = useMemo(() => detectImageClipboardSupport(), []);

  useEffect(() => {
    if (!open) return;
    setStatusMessage(null);
    setBusyAction(null);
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
  }, [open, onClose]);

  useEffect(() => {
    if (open && onEnsureData) {
      onEnsureData();
    }
  }, [open, onEnsureData]);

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
    if (!open) return null;
    return buildPlayerSeasonCardData({
      personDetail,
      statisticsDetail,
      shots,
      baseline,
      leagueShortName,
      lang,
    });
  }, [open, personDetail, statisticsDetail, shots, baseline, leagueShortName, lang]);

  useEffect(() => {
    if (!cardData) return;
    let active = true;
    setPortraitImg(null);
    setTeamLogoImg(null);

    Promise.all([
      loadCanvasSafeImage(cardData.portraitUrl),
      loadCanvasSafeImage(cardData.teamLogoUrl),
    ]).then(([pImg, tImg]) => {
      if (!active) return;
      setPortraitImg(pImg);
      setTeamLogoImg(tImg);
    });

    return () => {
      active = false;
    };
  }, [cardData?.portraitUrl, cardData?.teamLogoUrl]);

  useEffect(() => {
    if (!open || !cardData || !canvasRef.current) return;
    const canvas = canvasRef.current;
    canvas.width = SEASON_CARD_WIDTH;
    canvas.height = SEASON_CARD_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderPlayerSeasonCard(ctx, cardData, {
      lang,
      portraitImage: portraitImg,
      teamLogoImage: teamLogoImg,
    });
  }, [open, cardData, lang, portraitImg, teamLogoImg, fontsLoaded]);

  if (!open || !cardData) return null;

  const flashStatus = (text: string) => {
    setStatusMessage(text);
    window.setTimeout(() => {
      setStatusMessage((cur) => (cur === text ? null : cur));
    }, 2200);
  };

  const handleDownloadPng = async () => {
    if (!canvasRef.current) return;
    setBusyAction('download');
    try {
      const blob = await canvasToPngBlob(canvasRef.current);
      if (!blob) {
        flashStatus(msg('Unable to export PNG', 'PNG-Export fehlgeschlagen'));
        return;
      }
      triggerBlobDownload(blob, buildFilename(cardData));
      flashStatus(msg('Saved PNG', 'PNG gespeichert'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSharePng = async () => {
    if (!canvasRef.current) return;
    setBusyAction('share');
    try {
      const blob = await canvasToPngBlob(canvasRef.current);
      if (!blob) {
        flashStatus(msg('Unable to export PNG', 'PNG-Export fehlgeschlagen'));
        return;
      }
      const filename = buildFilename(cardData);
      const file = new File([blob], filename, { type: 'image/png' });
      const summaryLine = `${cardData.playerName} (${cardData.seasonLabel}): ${cardData.ppg} PPG · ${cardData.rpg} RPG · ${cardData.apg} APG`;

      if (canNativeFileShare) {
        try {
          await navigator.share({
            files: [file],
            title: `${cardData.playerName} · ${msg('Season Shot Profile', 'Saison-Wurfprofil')}`,
            text: summaryLine,
          });
          flashStatus(msg('Shared card', 'Karte geteilt'));
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') return;
        }
      }
      triggerBlobDownload(blob, filename);
      flashStatus(msg('Saved PNG', 'PNG gespeichert'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyImage = async () => {
    if (!canvasRef.current || !canCopyImage) return;
    setBusyAction('copy');
    try {
      const blob = await canvasToPngBlob(canvasRef.current);
      if (!blob) {
        flashStatus(msg('Unable to copy image', 'Kopieren fehlgeschlagen'));
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      flashStatus(msg('Copied PNG to clipboard', 'PNG in Zwischenablage kopiert'));
    } catch {
      flashStatus(msg('Clipboard blocked — use Save PNG', 'Zwischenablage blockiert — PNG speichern'));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="sheet-backdrop share-card-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={msg('Share Season Shot Card', 'Saison-Wurfkarte teilen')}
      onClick={onClose}
    >
      <div
        className="sheet-panel share-card-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="share-card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className="share-card-header-badge takeover">
              <Flame size={16} />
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
                {msg('Season Shot Profile Card', 'Saison-Wurfprofil-Karte')}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                4:5 Retina PNG · 1080×1350
                {cardData.shots.length > 0 ? ` · ${cardData.shots.length} FGA` : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="circle-btn"
            onClick={onClose}
            aria-label={msg('Close season share card', 'Saisonkarte schließen')}
          >
            <X size={18} />
          </button>
        </div>

        <div className="share-card-stage">
          <canvas
            ref={canvasRef}
            width={SEASON_CARD_WIDTH}
            height={SEASON_CARD_HEIGHT}
            className="share-card-canvas"
            aria-label={`${cardData.playerName} season shot efficiency profile`}
          />
          {shotsLoading && shots.length === 0 && (
            <div className="share-card-loading-pill">
              {shotsProgress && shotsProgress.total > 0
                ? msg(
                    `Loading season shot map… (${shotsProgress.done}/${shotsProgress.total})`,
                    `Saison-Wurfkarte laden… (${shotsProgress.done}/${shotsProgress.total})`
                  )
                : msg('Loading season shot map…', 'Saison-Wurfkarte laden…')}
            </div>
          )}
        </div>

        <div className="share-card-controls">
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
