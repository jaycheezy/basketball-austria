import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  Search,
} from 'lucide-react';
import {
  formatDateTimeBadge,
  isGameFinished,
  isGameLive,
} from '../api';
import { formatLeagueGroupLabel, useI18n } from '../i18n';
import { LEAGUES, type LeagueConfig } from '../leagues';
import type { FixtureSummary } from '../types';

interface TopHeaderProps {
  league: LeagueConfig;
  onLeagueChange: (key: string) => void;
  games: FixtureSummary[];
  activeFixtureId: string | null;
  onSelectGame: (fixtureId: string) => void;
  onBackToGames: () => void;
  onOpenSearch: () => void;
  showStrip: boolean;
}

export function TopHeader({
  league,
  onLeagueChange,
  games,
  activeFixtureId,
  onSelectGame,
  onBackToGames,
  onOpenSearch,
  showStrip,
}: TopHeaderProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pivotRef = useRef<HTMLButtonElement | null>(null);
  const leagueMenuRef = useRef<HTMLDivElement | null>(null);
  const [leagueOpen, setLeagueOpen] = useState(false);
  const [stripEdges, setStripEdges] = useState({ left: false, right: false });
  const { lang, setLang, msg } = useI18n();

  const leagueGroups = useMemo(() => {
    const pro = LEAGUES.filter((l) => l.group === 'Pro & Cup');
    const youth = LEAGUES.filter((l) => l.group === 'Youth (Nachwuchs)');
    return [
      { label: formatLeagueGroupLabel('Pro & Cup', lang), items: pro },
      { label: formatLeagueGroupLabel('Youth (Nachwuchs)', lang), items: youth },
    ].filter((g) => g.items.length > 0);
  }, [lang]);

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

  const updateStripEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      setStripEdges((prev) =>
        prev.left || prev.right ? { left: false, right: false } : prev
      );
      return;
    }
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setStripEdges((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    );
  }, []);

  useEffect(() => {
    const container = scrollRef.current;
    const target = pivotRef.current;
    if (!container || !target) return;
    const targetLeft =
      target.offsetLeft - container.clientWidth / 2 + target.clientWidth / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'auto' });
    updateStripEdges();
  }, [scrollTargetId, visibleGames.length, showStrip, updateStripEdges]);

  useEffect(() => {
    if (!showStrip) return;
    const container = scrollRef.current;
    if (!container) return;
    updateStripEdges();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateStripEdges)
        : null;
    ro?.observe(container);
    window.addEventListener('resize', updateStripEdges);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateStripEdges);
    };
  }, [showStrip, visibleGames.length, updateStripEdges]);

  let lastDateTag = '';

  return (
    <header className="top-header">
      <div className="top-bar">
        <button
          type="button"
          className="circle-btn"
          onClick={onBackToGames}
          aria-label={msg('Back to Games', 'Zurück zu den Spielen')}
          title={msg('Games & Schedule', 'Spiele & Spielplan')}
        >
          <ChevronLeft size={20} />
        </button>

        <div ref={leagueMenuRef} className="league-pill-wrap">
          <button
            type="button"
            className={`league-trigger ${leagueOpen ? 'open' : ''}`}
            aria-haspopup="listbox"
            aria-expanded={leagueOpen}
            aria-label={msg(
              `Select league (${league.name})`,
              `Liga wählen (${league.name})`
            )}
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
              aria-label={msg('Select league', 'Liga wählen')}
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

        <div className="top-bar-actions">
          {import.meta.env.DEV && (
            <a
              href="/__dev/viz"
              title="Dev Visualization Gallery"
              aria-label="Open Dev Visualization Gallery"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: 28,
                padding: '0 8px',
                borderRadius: 999,
                fontSize: 10,
                fontWeight: 800,
                letterSpacing: '0.06em',
                color: '#fdba74',
                background: 'rgba(251, 146, 60, 0.14)',
                border: '1px solid rgba(251, 146, 60, 0.42)',
                textDecoration: 'none',
                flexShrink: 0,
              }}
            >
              DEV
            </a>
          )}
          <div
            className="lang-toggle"
            role="group"
            aria-label={msg('Language', 'Sprache')}
          >
            <button
              type="button"
              className={`lang-toggle-btn ${lang === 'de' ? 'active' : ''}`}
              aria-pressed={lang === 'de'}
              onClick={() => setLang('de')}
              title="Deutsch (Österreich)"
            >
              DE
            </button>
            <button
              type="button"
              className={`lang-toggle-btn ${lang === 'en' ? 'active' : ''}`}
              aria-pressed={lang === 'en'}
              onClick={() => setLang('en')}
              title="English"
            >
              EN
            </button>
          </div>

          <button
            type="button"
            className="circle-btn"
            onClick={onOpenSearch}
            aria-label={msg(
              'Search players, teams, and games',
              'Spieler, Teams und Spiele suchen'
            )}
            title={msg('Search (⌘K or /)', 'Suche (⌘K oder /)')}
          >
            <Search size={18} />
          </button>
        </div>
      </div>

      {showStrip && visibleGames.length > 0 && (
        <div
          className={`game-strip-bar ${stripEdges.left ? 'fade-left' : ''} ${
            stripEdges.right ? 'fade-right' : ''
          }`}
        >
          <div
            className="game-strip-scroll"
            ref={scrollRef}
            onScroll={updateStripEdges}
          >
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
                      {live
                        ? 'LIVE'
                        : finished
                        ? msg('Final', 'Ende')
                        : time || date}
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
