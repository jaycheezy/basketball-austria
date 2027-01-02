import { useState } from 'react';
import { ExternalLink, Play, X } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  BASKETBALL_AUSTRIA_YT_URL,
  formatHighlightDate,
  highlightKindBadge,
  type YouTubeHighlightVideo,
} from '../youtubeHighlights';

function buildEmbedUrl(videoId: string): string {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
    videoId
  )}?autoplay=1&rel=0&modestbranding=1`;
}

interface GameHighlightCardProps {
  videos: YouTubeHighlightVideo[];
}

/**
 * Featured inline video highlight + official game recap card for GamecastView.
 */
export function GameHighlightCard({ videos }: GameHighlightCardProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const { lang, dateLocale, msg } = useI18n();

  if (!videos.length) return null;
  const active = videos[selectedIdx] || videos[0];
  const badge = highlightKindBadge(active, lang);
  const dateLabel = formatHighlightDate(active.publishedAt, lang);

  return (
    <div className="card yt-featured-card">
      <div className="yt-card-header">
        <div className="yt-header-left">
          <span className="yt-badge-icon" aria-hidden="true">
            <Play size={10} fill="currentColor" />
          </span>
          <h3 className="card-title" style={{ margin: 0 }}>
            {msg('Game Highlights', 'Spiel-Highlights')}
          </h3>
        </div>
        <a
          href={active.watchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="yt-ext-link"
        >
          YouTube <ExternalLink size={11} />
        </a>
      </div>

      {videos.length > 1 && (
        <div className="yt-clip-tabs">
          {videos.map((v, idx) => (
            <button
              key={v.videoId}
              type="button"
              className={`quarter-pill ${idx === selectedIdx ? 'active' : ''}`}
              onClick={() => {
                setSelectedIdx(idx);
                setPlaying(false);
              }}
            >
              {highlightKindBadge(v, lang)} {videos.length > 1 ? `#${idx + 1}` : ''}
            </button>
          ))}
        </div>
      )}

      <div className="yt-player-frame">
        {playing ? (
          <iframe
            key={active.videoId}
            src={buildEmbedUrl(active.videoId)}
            title={active.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            className="yt-iframe"
          />
        ) : (
          <button
            type="button"
            className="yt-thumb-trigger"
            onClick={() => setPlaying(true)}
            aria-label={`Play ${active.title}`}
          >
            <img
              src={active.thumbnailUrl}
              alt={active.title}
              className="yt-thumb-img"
              loading="lazy"
            />
            <span className="yt-thumb-scrim" aria-hidden="true" />
            <span className="yt-play-circle" aria-hidden="true">
              <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />
            </span>
            <span className="yt-thumb-pill">
              {badge}
              {dateLabel ? ` · ${dateLabel}` : ''}
            </span>
          </button>
        )}
      </div>

      <div className="yt-featured-body">
        <div className="yt-featured-title">{active.title}</div>
        {active.description && (
          <p className="yt-featured-desc">{active.description}</p>
        )}
        <div className="yt-featured-meta">
          <span>Basketball Austria TV</span>
          {active.views != null && active.views > 0 && (
            <span>
              · {active.views.toLocaleString(dateLocale)}{' '}
              {msg('views', 'Aufrufe')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

interface HighlightsShelfProps {
  title: string;
  subtitle?: string;
  videos: YouTubeHighlightVideo[];
  channelUrl?: string;
}

/**
 * Compact horizontal video shelf for GamesBrowserView (league hub) and TeamDetailView.
 * Tapping any clip expands an inline click-to-play YouTube stage right above the shelf.
 */
export function HighlightsShelf({
  title,
  subtitle,
  videos,
  channelUrl = BASKETBALL_AUSTRIA_YT_URL,
}: HighlightsShelfProps) {
  const [activeVideo, setActiveVideo] = useState<YouTubeHighlightVideo | null>(
    null
  );
  const { lang, dateLocale, msg } = useI18n();

  if (!videos.length) return null;

  return (
    <div className="card yt-shelf-card">
      <div className="yt-card-header" style={{ padding: '0 14px', marginBottom: 10 }}>
        <div style={{ minWidth: 0 }}>
          <div className="yt-header-left">
            <span className="yt-badge-icon" aria-hidden="true">
              <Play size={10} fill="currentColor" />
            </span>
            <h3 className="card-title" style={{ margin: 0 }}>
              {title}
            </h3>
          </div>
          {subtitle && <div className="yt-shelf-sub">{subtitle}</div>}
        </div>
        <a
          href={channelUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="yt-ext-link"
        >
          @BasketballAustriaTV <ExternalLink size={11} />
        </a>
      </div>

      {/* Inline Active Video Stage */}
      {activeVideo && (
        <div className="yt-stage-wrap">
          <div className="yt-player-frame">
            <iframe
              key={activeVideo.videoId}
              src={buildEmbedUrl(activeVideo.videoId)}
              title={activeVideo.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              className="yt-iframe"
            />
          </div>
          <div className="yt-stage-meta">
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="yt-featured-title">{activeVideo.title}</div>
              {activeVideo.description && (
                <p className="yt-featured-desc" style={{ marginTop: 4 }}>
                  {activeVideo.description}
                </p>
              )}
              <div className="yt-stage-actions">
                <a
                  href={activeVideo.watchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="yt-ext-link"
                >
                  {msg('Open on YouTube', 'Auf YouTube öffnen')}{' '}
                  <ExternalLink size={11} />
                </a>
                {formatHighlightDate(activeVideo.publishedAt, lang) && (
                  <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                    · {formatHighlightDate(activeVideo.publishedAt, lang)}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              className="yt-stage-close"
              onClick={() => setActiveVideo(null)}
              aria-label={msg('Close video player', 'Videoplayer schließen')}
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* Horizontal Video Cards */}
      <div className="yt-shelf-scroll">
        {videos.map((video) => {
          const isPlaying = activeVideo?.videoId === video.videoId;
          const badge = highlightKindBadge(video, lang);
          const dateLabel = formatHighlightDate(video.publishedAt, lang);

          return (
            <button
              key={video.videoId}
              type="button"
              className={`yt-mini-card ${isPlaying ? 'active' : ''}`}
              onClick={() =>
                setActiveVideo((cur) =>
                  cur?.videoId === video.videoId ? null : video
                )
              }
            >
              <div className="yt-mini-thumb">
                <img
                  src={video.thumbnailUrl}
                  alt={video.title}
                  loading="lazy"
                />
                <span className="yt-thumb-scrim" aria-hidden="true" />
                <span className="yt-mini-play" aria-hidden="true">
                  <Play size={14} fill="currentColor" style={{ marginLeft: 1 }} />
                </span>
                <span className="yt-mini-badge">{badge}</span>
              </div>
              <div className="yt-mini-body">
                <div className="yt-mini-title">{video.title}</div>
                <div className="yt-mini-meta">
                  <span>{dateLabel || msg('Recent', 'Aktuell')}</span>
                  {video.views != null && video.views > 0 && (
                    <span>
                      · {video.views.toLocaleString(dateLocale)}{' '}
                      {msg('views', 'Aufrufe')}
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
