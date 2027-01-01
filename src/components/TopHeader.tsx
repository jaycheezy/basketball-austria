import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  Link2,
  RefreshCw,
  Share2,
} from 'lucide-react';
import {
  formatDateTimeBadge,
  isGameFinished,
  isGameLive,
} from '../api';
import { LEAGUES, type LeagueConfig } from '../leagues';
import type { Competitor, FixtureSummary } from '../types';

interface ActiveFixtureInfo {
  fixtureId: string;
  startTimeLocal?: string | null;
  startTimeUTC?: string | null;
  competitors: Competitor[];
}

interface TopHeaderProps {
  league: LeagueConfig;
  onLeagueChange: (key: string) => void;
  games: FixtureSummary[];
  activeFixtureId: string | null;
  activeDetailFixture?: ActiveFixtureInfo;
  onSelectGame: (fixtureId: string) => void;
  onBackToGames: () => void;
  onOpenUrlModal: () => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  showStrip: boolean;
}

export function TopHeader({
  league,
  onLeagueChange,
  games,
  activeFixtureId,
  activeDetailFixture,
  onSelectGame,
  onBackToGames,
  onOpenUrlModal,
  onRefresh,
  isRefreshing,
  showStrip,
}: TopHeaderProps) {
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pivotRef = useRef<HTMLButtonElement | null>(null);

  const activeGame = useMemo(() => {
    return (
      games.find((g) => g.fixtureId === activeFixtureId) ||
      activeDetailFixture ||
      null
    );
  }, [games, activeFixtureId, activeDetailFixture]);

  const otherGames = useMemo(() => {
    const idx = games.findIndex((g) => g.fixtureId === activeFixtureId);
    const pivot =
      idx >= 0
        ? idx
        : Math.max(
            0,
            games.findIndex((g) => !isGameFinished(g.status?.value))
          );
    const start = games.length <= 20 ? 0 : Math.max(0, pivot - 8);
    const slice = games.length <= 20 ? games : games.slice(start, start + 20);
    return slice.filter((g) => g.fixtureId !== activeFixtureId);
  }, [games, activeFixtureId]);

  const activeDateStr = activeGame
    ? formatDateTimeBadge(activeGame.startTimeLocal || activeGame.startTimeUTC).date
    : '';

  const firstSiblingSameDateId = useMemo(() => {
    if (!activeDateStr) return otherGames[0]?.fixtureId;
    const match = otherGames.find(
      (g) =>
        formatDateTimeBadge(g.startTimeLocal || g.startTimeUTC).date ===
        activeDateStr
    );
    return match?.fixtureId || otherGames[0]?.fixtureId;
  }, [otherGames, activeDateStr]);

  useEffect(() => {
    const container = scrollRef.current;
    const target = pivotRef.current;
    if (!container || !target) return;
    const prev = target.previousElementSibling as HTMLElement | null;
    const anchor = prev?.classList.contains('strip-date-tag') ? prev : target;
    container.scrollTo({ left: Math.max(0, anchor.offsetLeft), behavior: 'auto' });
  }, [activeFixtureId, otherGames.length]);

  const handleShare = async () => {
    const shareUrl = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${league.shortName} Box Score`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // User dismissed share or share unavailable; fallback to clipboard
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const activeHome =
    activeGame?.competitors.find((c) => c.isHome) || activeGame?.competitors[0];
  const activeAway =
    activeGame?.competitors.find((c) => !c.isHome) || activeGame?.competitors[1];

  let lastDateTag = '';

  return (
    <header className="top-header">
      <div className="top-bar">
        <button
          type="button"
          className="circle-btn"
          onClick={onBackToGames}
          aria-label="Back to Games"
          title="Games & Schedule"
        >
          <ChevronLeft size={20} />
        </button>

        <div className="league-pill-wrap">
          <select
            className="league-select"
            value={league.key}
            onChange={(e) => onLeagueChange(e.target.value)}
            aria-label="Select league"
          >
            {LEAGUES.map((l) => (
              <option key={l.key} value={l.key}>
                {l.name}
              </option>
            ))}
          </select>
          <ChevronDown size={14} className="league-chevron" />
        </div>

        <div className="action-group">
          <button
            type="button"
            className="icon-pill-btn"
            onClick={onOpenUrlModal}
            aria-label="Paste Basketball Austria URL"
            title="Load URL"
          >
            <Link2 size={16} />
          </button>
          <button
            type="button"
            className="icon-pill-btn"
            onClick={onRefresh}
            aria-label="Refresh game data"
            title="Refresh"
          >
            <RefreshCw size={15} className={isRefreshing ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="icon-pill-btn"
            onClick={handleShare}
            aria-label="Share link"
            title="Copy link"
          >
            {copied ? <Check size={15} color="#4ade80" /> : <Share2 size={15} />}
          </button>
        </div>
      </div>

      {showStrip && (activeGame || otherGames.length > 0) && (
        <div className="game-strip-bar">
          {activeGame && (
            <div className="game-chip active" aria-current="true">
              {activeHome?.logo && (
                <img
                  src={activeHome.logo}
                  alt={activeHome.code || activeHome.name}
                  className="game-chip-logo"
                />
              )}
              <span className="game-chip-vs">vs</span>
              {activeAway?.logo && (
                <img
                  src={activeAway.logo}
                  alt={activeAway.code || activeAway.name}
                  className="game-chip-logo"
                />
              )}
            </div>
          )}

          {otherGames.length > 0 && (
            <div className="game-strip-scroll" ref={scrollRef}>
              {otherGames.map((g) => {
                const home = g.competitors.find((c) => c.isHome) || g.competitors[0];
                const away = g.competitors.find((c) => !c.isHome) || g.competitors[1];
                const finished = isGameFinished(g.status?.value);
                const live = isGameLive(g.status?.value);
                const { date, time } = formatDateTimeBadge(
                  g.startTimeLocal || g.startTimeUTC
                );
                const showDateTag = date !== lastDateTag;
                lastDateTag = date;

                const hs = home?.score != null ? Number(home.score) : null;
                const as = away?.score != null ? Number(away.score) : null;
                const hasScores = (finished || live) && hs !== null && as !== null;
                const homeWin = hasScores && hs > as;
                const awayWin = hasScores && as > hs;

                return (
                  <Fragment key={g.fixtureId}>
                    {showDateTag && (
                      <span className="strip-date-tag">
                        {league.shortName} {date}:
                      </span>
                    )}
                    <button
                      ref={g.fixtureId === firstSiblingSameDateId ? pivotRef : null}
                      type="button"
                      className="game-chip-card"
                      onClick={() => onSelectGame(g.fixtureId)}
                    >
                      <div className="chip-teams-col">
                        <div className={`chip-team-row ${finished && awayWin ? 'dim' : ''}`}>
                          {home?.logo && (
                            <img src={home.logo} alt="" className="chip-mini-logo" />
                          )}
                          <span className="chip-team-code">{home?.code || 'HOM'}</span>
                          {hasScores && <span className="chip-team-score">{hs}</span>}
                        </div>
                        <div className={`chip-team-row ${finished && homeWin ? 'dim' : ''}`}>
                          {away?.logo && (
                            <img src={away.logo} alt="" className="chip-mini-logo" />
                          )}
                          <span className="chip-team-code">{away?.code || 'AWY'}</span>
                          {hasScores && <span className="chip-team-score">{as}</span>}
                        </div>
                      </div>

                      <div
                        className="chip-status-col"
                        style={live ? { color: '#ff5247' } : undefined}
                      >
                        {live ? 'LIVE' : finished ? 'Final' : time || date}
                      </div>
                    </button>
                  </Fragment>
                );
              })}
            </div>
          )}
        </div>
      )}
    </header>
  );
}
