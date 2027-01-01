import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
} from 'lucide-react';
import {
  formatDateTimeBadge,
  isGameFinished,
  isGameLive,
} from '../api';
import { LEAGUES, type LeagueConfig } from '../leagues';
import type { FixtureSummary } from '../types';

interface TopHeaderProps {
  league: LeagueConfig;
  onLeagueChange: (key: string) => void;
  games: FixtureSummary[];
  activeFixtureId: string | null;
  onSelectGame: (fixtureId: string) => void;
  onBackToGames: () => void;
  showStrip: boolean;
}

export function TopHeader({
  league,
  onLeagueChange,
  games,
  activeFixtureId,
  onSelectGame,
  onBackToGames,
  showStrip,
}: TopHeaderProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pivotRef = useRef<HTMLButtonElement | null>(null);
  const leagueMenuRef = useRef<HTMLDivElement | null>(null);
  const [leagueOpen, setLeagueOpen] = useState(false);

  const leagueGroups = useMemo(() => {
    const pro = LEAGUES.filter((l) => l.group === 'Pro & Cup');
    const youth = LEAGUES.filter((l) => l.group === 'Youth (Nachwuchs)');
    return [
      { label: 'Pro & Cup', items: pro },
      { label: 'Youth (Nachwuchs)', items: youth },
    ].filter((g) => g.items.length > 0);
  }, []);

  useEffect(() => {
    if (!leagueOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (leagueMenuRef.current && !leagueMenuRef.current.contains(e.target as Node)) {
        setLeagueOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLeagueOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [leagueOpen]);

  const visibleGames = useMemo(() => {
    const idx = games.findIndex((g) => g.fixtureId === activeFixtureId);
    const pivot =
      idx >= 0
        ? idx
        : Math.max(
            0,
            games.findIndex((g) => !isGameFinished(g.status?.value))
          );
    const start = games.length <= 20 ? 0 : Math.max(0, pivot - 8);
    return games.length <= 20 ? games : games.slice(start, start + 20);
  }, [games, activeFixtureId]);

  const scrollTargetId = useMemo(() => {
    if (visibleGames.some((g) => g.fixtureId === activeFixtureId)) {
      return activeFixtureId;
    }
    return (
      visibleGames.find((g) => !isGameFinished(g.status?.value))?.fixtureId ||
      visibleGames[0]?.fixtureId ||
      null
    );
  }, [visibleGames, activeFixtureId]);

  useEffect(() => {
    const container = scrollRef.current;
    const target = pivotRef.current;
    if (!container || !target) return;
    const targetLeft =
      target.offsetLeft - container.clientWidth / 2 + target.clientWidth / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'auto' });
  }, [scrollTargetId, visibleGames.length]);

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

        <div ref={leagueMenuRef} className="league-pill-wrap">
          <button
            type="button"
            className={`league-trigger ${leagueOpen ? 'open' : ''}`}
            aria-haspopup="listbox"
            aria-expanded={leagueOpen}
            aria-label={`Select league (${league.name})`}
            onClick={() => setLeagueOpen((prev) => !prev)}
          >
            <span className="league-trigger-label">{league.name}</span>
            <ChevronDown
              size={14}
              className={`league-chevron ${leagueOpen ? 'open' : ''}`}
              aria-hidden="true"
            />
          </button>

          {leagueOpen && (
            <div
              className="league-dropdown-menu"
              role="listbox"
              aria-label="Select league"
            >
              {leagueGroups.map((group) => (
                <div key={group.label} className="league-dropdown-group">
                  <div className="league-dropdown-heading">{group.label}</div>
                  {group.items.map((l) => {
                    const isActive = l.key === league.key;
                    return (
                      <button
                        key={l.key}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        className={`league-dropdown-item ${isActive ? 'active' : ''}`}
                        onClick={() => {
                          setLeagueOpen(false);
                          if (!isActive) onLeagueChange(l.key);
                        }}
                      >
                        <span className="league-dropdown-badge">{l.shortName}</span>
                        <span className="league-dropdown-name">{l.name}</span>
                        <span className="team-dropdown-check" aria-hidden="true">
                          {isActive && <Check size={14} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="top-bar-spacer" aria-hidden="true" />
      </div>

      {showStrip && visibleGames.length > 0 && (
        <div className="game-strip-bar">
          <div className="game-strip-scroll" ref={scrollRef}>
            {visibleGames.map((g) => {
              const home = g.competitors.find((c) => c.isHome) || g.competitors[0];
              const away = g.competitors.find((c) => !c.isHome) || g.competitors[1];
              const finished = isGameFinished(g.status?.value);
              const live = isGameLive(g.status?.value);
              const isActive = g.fixtureId === activeFixtureId;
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
                    <span className="strip-date-tag">{date}</span>
                  )}
                  <button
                    ref={g.fixtureId === scrollTargetId ? pivotRef : null}
                    type="button"
                    className={`game-chip-card ${isActive ? 'active' : ''}`}
                    aria-current={isActive ? 'true' : undefined}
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
                      className={`chip-status-col ${live ? 'live' : ''}`}
                    >
                      {live ? 'LIVE' : finished ? 'Final' : time || date}
                    </div>
                  </button>
                </Fragment>
              );
            })}
          </div>
        </div>
      )}
    </header>
  );
}
