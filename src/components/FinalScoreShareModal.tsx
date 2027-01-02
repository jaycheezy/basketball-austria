import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  RectangleHorizontal,
  Share2,
  Smartphone,
  Trophy,
  X,
} from 'lucide-react';
import {
  canvasToPngBlob,
  detectFileShareSupport,
  detectImageClipboardSupport,
  loadCanvasSafeImage,
  slugifyFilenamePart,
  triggerBlobDownload,
} from '../canvasShareUtils';
import {
  buildFinalScoreCardData,
  type FinalScoreCardData,
} from '../finalScoreCardMetrics';
import {
  FINAL_FEED_HEIGHT,
  FINAL_FEED_WIDTH,
  FINAL_STORY_HEIGHT,
  FINAL_STORY_WIDTH,
  renderFinalScoreCard,
  type FinalScoreAspect,
} from '../finalScoreCardRenderer';
import { useI18n } from '../i18n';
import type { FixtureDetailData, FixtureSummary, StandingRow } from '../types';

export interface FinalScoreShareModalProps {
  open: boolean;
  detail?: FixtureDetailData | null;
  summary?: FixtureSummary | null;
  pbpDetail?: FixtureDetailData | null;
  pbpLoading?: boolean;
  onEnsurePbp?: () => void;
  standingsByEntity?: Record<string, StandingRow>;
  leagueName?: string;
  defaultAspect?: FinalScoreAspect;
  onClose: () => void;
}

function buildFilename(data: FinalScoreCardData, aspect: FinalScoreAspect): string {
  const top = slugifyFilenamePart(data.topTeam.code) || 'team1';
  const bot = slugifyFilenamePart(data.bottomTeam.code) || 'team2';
  const ratio = aspect === '9:16' ? 'story-9x16' : 'recap-4x5';
  return `${top}-${data.topTeam.score}-${data.bottomTeam.score}-${bot}-${ratio}.png`;
}

export function FinalScoreShareModal({
  open,
  detail,
  summary,
  pbpDetail = null,
  pbpLoading = false,
  onEnsurePbp,
  standingsByEntity = {},
  leagueName,
  defaultAspect = '9:16',
  onClose,
}: FinalScoreShareModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [aspect, setAspect] = useState<FinalScoreAspect>(defaultAspect);
  const [topLogoImg, setTopLogoImg] = useState<HTMLImageElement | null>(null);
  const [botLogoImg, setBotLogoImg] = useState<HTMLImageElement | null>(null);
  const [mvpPortraitImg, setMvpPortraitImg] = useState<HTMLImageElement | null>(null);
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
    if (open && !pbpDetail && onEnsurePbp) {
      onEnsurePbp();
    }
  }, [open, pbpDetail, onEnsurePbp]);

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
    return buildFinalScoreCardData({
      detail,
      summary,
      pbpDetail,
      standingsByEntity,
      leagueName,
      lang,
    });
  }, [open, detail, summary, pbpDetail, standingsByEntity, leagueName, lang]);

  useEffect(() => {
    if (!cardData) return;
    let active = true;
    setTopLogoImg(null);
    setBotLogoImg(null);
    setMvpPortraitImg(null);

    Promise.all([
      loadCanvasSafeImage(cardData.topTeam.logo),
      loadCanvasSafeImage(cardData.bottomTeam.logo),
      loadCanvasSafeImage(cardData.mvp?.portraitUrl),
    ]).then(([tLogo, bLogo, mvpImg]) => {
      if (!active) return;
      setTopLogoImg(tLogo);
      setBotLogoImg(bLogo);
      setMvpPortraitImg(mvpImg);
    });

    return () => {
      active = false;
    };
  }, [cardData?.topTeam.logo, cardData?.bottomTeam.logo, cardData?.mvp?.portraitUrl]);

  const canvasWidth = aspect === '9:16' ? FINAL_STORY_WIDTH : FINAL_FEED_WIDTH;
  const canvasHeight = aspect === '9:16' ? FINAL_STORY_HEIGHT : FINAL_FEED_HEIGHT;

  useEffect(() => {
    if (!open || !cardData || !canvasRef.current) return;
    const canvas = canvasRef.current;
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderFinalScoreCard(ctx, cardData, {
      aspect,
      lang,
      topLogoImage: topLogoImg,
      bottomLogoImage: botLogoImg,
      mvpPortraitImage: mvpPortraitImg,
    });
  }, [
    open,
    cardData,
    aspect,
    lang,
    canvasWidth,
    canvasHeight,
    topLogoImg,
    botLogoImg,
    mvpPortraitImg,
    fontsLoaded,
  ]);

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
      triggerBlobDownload(blob, buildFilename(cardData, aspect));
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
      const filename = buildFilename(cardData, aspect);
      const file = new File([blob], filename, { type: 'image/png' });
      const title = `${cardData.topTeam.shortName} ${cardData.topTeam.score}–${cardData.bottomTeam.score} ${cardData.bottomTeam.shortName}`;

      if (canNativeFileShare) {
        try {
          await navigator.share({
            files: [file],
            title,
            text: `${cardData.leagueName}: ${title}`,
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
      aria-label={msg('Share Final Score Card', 'Ergebniskarte teilen')}
      onClick={onClose}
    >
      <div
        className="sheet-panel share-card-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="share-card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className="share-card-header-badge takeover">
              <Trophy size={16} />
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
                {msg('Final Score Graphic', 'Ergebnis-Grafik')}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {aspect === '9:16'
                  ? '9:16 IG Story · 1080×1920'
                  : '4:5 Feed / WhatsApp · 1080×1350'}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="circle-btn"
            onClick={onClose}
            aria-label={msg('Close share graphic', 'Grafik schließen')}
          >
            <X size={18} />
          </button>
        </div>

        <div
          className="share-card-toggle"
          role="tablist"
          aria-label={msg('Graphic aspect ratio', 'Seitenverhältnis')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={aspect === '9:16'}
            className={`share-card-toggle-btn ${aspect === '9:16' ? 'active' : ''}`}
            onClick={() => setAspect('9:16')}
          >
            <Smartphone size={13} />
            <span>{msg('9:16 Story', '9:16 Story')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aspect === '4:5'}
            className={`share-card-toggle-btn ${aspect === '4:5' ? 'active' : ''}`}
            onClick={() => setAspect('4:5')}
          >
            <RectangleHorizontal size={13} />
            <span>{msg('4:5 Feed', '4:5 Feed')}</span>
          </button>
        </div>

        <div className="share-card-stage">
          <canvas
            ref={canvasRef}
            width={canvasWidth}
            height={canvasHeight}
            className={`share-card-canvas ${aspect === '9:16' ? 'story-9-16' : ''}`}
            aria-label={`${cardData.topTeam.shortName} vs ${cardData.bottomTeam.shortName} final score card`}
          />
          {pbpLoading && !pbpDetail && (
            <div className="share-card-loading-pill">
              {msg('Loading Game Flow & MVP shot chart…', 'Spielverlauf & MVP-Wurfkarte laden…')}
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
