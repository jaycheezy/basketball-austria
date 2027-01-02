import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronRight,
  Clock,
  Globe,
  Loader2,
  Search,
  Shield,
  User,
  X,
} from 'lucide-react';
import { formatDateTimeBadge, isGameFinished, isGameLive } from '../api';
import { useI18n } from '../i18n';
import {
  clearRecentSearches,
  executeGlobalSearch,
  findHighlightSegments,
  readRecentSearches,
  removeRecentSearch,
  saveRecentSearch,
  type IndexedGame,
  type IndexedPlayer,
  type IndexedTeam,
  type RecentSearchEntry,
  type SearchDirectorySnapshot,
  type SearchFilterKind,
  type SearchResultItem,
  type SearchScope,
} from '../globalSearch';
import type { LeagueConfig } from '../leagues';

export interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  activeLeague: LeagueConfig;
  directory: SearchDirectorySnapshot;
  directoryLoading: boolean;
  onSelectTeam: (team: IndexedTeam) => void;
  onSelectPlayer: (player: IndexedPlayer) => void;
  onSelectGame: (game: IndexedGame) => void;
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const segments = useMemo(() => findHighlightSegments(text, query), [text, query]);
  return (
    <>
      {segments.map((seg, i) =>
        seg.match ? (
          <mark key={i} className="gsearch-mark">
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
    </>
  );
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function formatGameMeta(
  game: IndexedGame,
  finalLabel: string
): {
  statusLabel: string;
  isLive: boolean;
  hasScores: boolean;
  homeWin: boolean;
  awayWin: boolean;
  dateLabel: string;
} {
  const live = isGameLive(game.status);
  const finished = isGameFinished(game.status);
  const { date, time } = formatDateTimeBadge(game.startTime);
  const hasScores =
    (live || finished) && game.homeScore != null && game.awayScore != null;
  const homeWin = hasScores && (game.homeScore ?? 0) > (game.awayScore ?? 0);
  const awayWin = hasScores && (game.awayScore ?? 0) > (game.homeScore ?? 0);
  const statusLabel = live
    ? 'LIVE'
    : finished
    ? `${finalLabel} · ${date}`
    : [date, time].filter(Boolean).join(' · ');

  return {
    statusLabel,
    isLive: live,
    hasScores,
    homeWin,
    awayWin,
    dateLabel: date,
  };
}

export function GlobalSearchModal({
  open,
  onClose,
  activeLeague,
  directory,
  directoryLoading,
  onSelectTeam,
  onSelectPlayer,
  onSelectGame,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilterKind>('all');
  const [scope, setScope] = useState<SearchScope>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recents, setRecents] = useState<RecentSearchEntry[]>([]);
  const { isDe, dateLocale, msg } = useI18n();
  const finalLabel = msg('Final', 'Ende');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setRecents(readRecentSearches());
    setActiveIndex(0);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus input on next frame so mobile/desktop keyboards open smoothly
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });

    return () => {
      window.cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const trimmedQuery = query.trim();

  const results = useMemo(
    () =>
      executeGlobalSearch({
        directory,
        query: trimmedQuery,
        activeLeagueKey: activeLeague.key,
        filter,
        scope,
      }),
    [directory, trimmedQuery, activeLeague.key, filter, scope]
  );

  // Order sections by highest top score so exact player queries lead with Players,
  // matchup queries ("Swans Flyers") lead with Games, and team queries lead with Teams.
  const orderedSections = useMemo(() => {
    const sections: Array<{
      id: 'teams' | 'players' | 'games';
      title: string;
      total: number;
      topScore: number;
      items: SearchResultItem[];
    }> = [];

    if (results.teams.length > 0) {
      sections.push({
        id: 'teams',
        title: 'Teams',
        total: results.totalTeams,
        topScore: results.teams[0].score,
        items: results.teams,
      });
    }
    if (results.players.length > 0) {
      sections.push({
        id: 'players',
        title: msg('Players', 'Spieler'),
        total: results.totalPlayers,
        topScore: results.players[0].score,
        items: results.players,
      });
    }
    if (results.games.length > 0) {
      sections.push({
        id: 'games',
        title: msg('Games', 'Spiele'),
        total: results.totalGames,
        topScore: results.games[0].score,
        items: results.games,
      });
    }

    sections.sort((a, b) => b.topScore - a.topScore);
    return sections;
  }, [results, isDe]);

  const flatActions = useMemo<SearchResultItem[]>(() => {
    const list: SearchResultItem[] = [];
    for (const sec of orderedSections) {
      list.push(...sec.items);
    }
    return list;
  }, [orderedSections]);

  // Keep activeIndex in bounds whenever query/filter changes
  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedQuery, filter, scope]);

  // Quick-browse teams for current league when search input is empty
  const quickTeams = useMemo(() => {
    return directory.teams
      .filter((t) => t.leagueKey === activeLeague.key)
      .sort(
        (a, b) =>
          (a.pos ?? 99) - (b.pos ?? 99) || a.name.localeCompare(b.name)
      )
      .slice(0, 8);
  }, [directory.teams, activeLeague.key]);

  const handlePickTeam = (team: IndexedTeam) => {
    setRecents(saveRecentSearch({ kind: 'team', team }));
    setQuery('');
    setFilter('all');
    onClose();
    onSelectTeam(team);
  };

  const handlePickPlayer = (player: IndexedPlayer) => {
    setRecents(saveRecentSearch({ kind: 'player', player }));
    setQuery('');
    setFilter('all');
    onClose();
    onSelectPlayer(player);
  };

  const handlePickGame = (game: IndexedGame) => {
    setRecents(saveRecentSearch({ kind: 'game', game }));
    setQuery('');
    setFilter('all');
    onClose();
    onSelectGame(game);
  };

  const triggerAction = (action: SearchResultItem) => {
    if (action.kind === 'team') handlePickTeam(action.team);
    else if (action.kind === 'player') handlePickPlayer(action.player);
    else handlePickGame(action.game);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (!trimmedQuery || flatActions.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % flatActions.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex(
          (prev) => (prev - 1 + flatActions.length) % flatActions.length
        );
      } else if (e.key === 'Enter') {
        const picked = flatActions[activeIndex] || flatActions[0];
        if (picked) {
          e.preventDefault();
          triggerAction(picked);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trimmedQuery, flatActions, activeIndex, onClose]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      '[data-search-active="true"]'
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  if (!open) return null;

  const totalMatches =
    results.totalTeams + results.totalPlayers + results.totalGames;
  const leaguesLoadedCount = directory.leaguesLoaded.length;
  const leaguesTotalCount = directory.leaguesTotal;

  let flatCursor = 0;

  return (
    <div
      className="sheet-backdrop gsearch-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={msg('Global search', 'Globale Suche')}
      onClick={onClose}
    >
      <div
        className="sheet-panel gsearch-panel"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Search Input Row */}
        <div className="gsearch-header">
          <div className="gsearch-input-wrap">
            {directoryLoading ? (
              <Loader2
                size={17}
                className="gsearch-input-icon spin"
                aria-hidden="true"
              />
            ) : (
              <Search
                size={17}
                className="gsearch-input-icon"
                aria-hidden="true"
              />
            )}
            <input
              ref={inputRef}
              type="search"
              className="gsearch-input"
              placeholder={msg(
                'Search players, teams, games…',
                'Spieler, Teams, Spiele suchen…'
              )}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-label={msg(
                'Search players, teams, and games',
                'Spieler, Teams und Spiele suchen'
              )}
            />
            {query && (
              <button
                type="button"
                className="gsearch-clear-btn"
                aria-label={msg('Clear search', 'Suche leeren')}
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <button
            type="button"
            className="gsearch-close-btn"
            onClick={onClose}
            aria-label={msg('Close search', 'Suche schließen')}
          >
            {msg('Cancel', 'Abbrechen')}
          </button>
        </div>

        {/* Scope & Category Filter Bar */}
        {trimmedQuery.length > 0 && (
          <div className="gsearch-filters">
            <div
              className="gsearch-filter-pills"
              role="tablist"
              aria-label={msg('Filter results', 'Ergebnisse filtern')}
            >
              {(
                [
                  ['all', msg('All', 'Alle'), totalMatches],
                  ['players', msg('Players', 'Spieler'), results.totalPlayers],
                  ['teams', 'Teams', results.totalTeams],
                  ['games', msg('Games', 'Spiele'), results.totalGames],
                ] as Array<[SearchFilterKind, string, number]>
              ).map(([id, label, count]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={filter === id}
                  className={`gsearch-pill ${filter === id ? 'active' : ''}`}
                  onClick={() => setFilter(id)}
                >
                  <span>{label}</span>
                  {count > 0 && <span className="gsearch-pill-count">{count}</span>}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`gsearch-scope-btn ${scope === 'league' ? 'active' : ''}`}
              aria-pressed={scope === 'league'}
              onClick={() =>
                setScope((prev) => (prev === 'all' ? 'league' : 'all'))
              }
              title={
                scope === 'all'
                  ? msg(
                      `Limit results to ${activeLeague.shortName}`,
                      `Nur in ${activeLeague.shortName} suchen`
                    )
                  : msg(
                      'Search across all Austrian leagues',
                      'In allen österreichischen Ligen suchen'
                    )
              }
            >
              <Globe size={12} aria-hidden="true" />
              <span>
                {scope === 'league' ? activeLeague.shortName : msg('All', 'Alle')}
              </span>
            </button>
          </div>
        )}

        {/* Scrollable Body */}
        <div className="gsearch-body" ref={listRef}>
          {/* Empty Query View: Recents + Current League Quick Teams */}
          {!trimmedQuery && (
            <>
              {recents.length > 0 && (
                <div className="gsearch-section">
                  <div className="gsearch-section-head">
                    <span className="gsearch-head-label">
                      <Clock size={12} aria-hidden="true" />{' '}
                      {msg('Recent', 'Zuletzt')}
                    </span>
                    <button
                      type="button"
                      className="gsearch-head-action"
                      onClick={() => setRecents(clearRecentSearches())}
                    >
                      {msg('Clear', 'Leeren')}
                    </button>
                  </div>

                  <div className="gsearch-list">
                    {recents.map((item) => {
                      if (item.kind === 'team') {
                        const t = item.team;
                        return (
                          <div key={item.key} className="gsearch-recent-wrap">
                            <button
                              type="button"
                              className="gsearch-row"
                              onClick={() => handlePickTeam(t)}
                            >
                              {t.logo ? (
                                <img src={t.logo} alt="" className="gsearch-logo" />
                              ) : (
                                <span className="gsearch-avatar-fallback">
                                  {t.code?.slice(0, 3) || initialsOf(t.name)}
                                </span>
                              )}
                              <span className="gsearch-row-text">
                                <span className="gsearch-row-title">{t.name}</span>
                                <span className="gsearch-row-sub">
                                  Team
                                  {t.pos != null && t.wins != null && t.losses != null
                                    ? ` · #${t.pos} (${t.wins}-${t.losses})`
                                    : ''}
                                </span>
                              </span>
                              <span className="gsearch-league-badge">
                                {t.leagueShort}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="gsearch-recent-remove"
                              aria-label={`Remove ${t.name} from recent`}
                              onClick={() =>
                                setRecents(removeRecentSearch(item.key))
                              }
                            >
                              <X size={13} />
                            </button>
                          </div>
                        );
                      }

                      if (item.kind === 'player') {
                        const p = item.player;
                        return (
                          <div key={item.key} className="gsearch-recent-wrap">
                            <button
                              type="button"
                              className="gsearch-row"
                              onClick={() => handlePickPlayer(p)}
                            >
                              {p.image ? (
                                <img src={p.image} alt="" className="gsearch-avatar" />
                              ) : (
                                <span className="gsearch-avatar-fallback round">
                                  {initialsOf(p.name)}
                                </span>
                              )}
                              <span className="gsearch-row-text">
                                <span className="gsearch-row-title">{p.name}</span>
                                <span className="gsearch-row-sub">
                                  {p.teamName || 'Player'}
                                  {p.ppg != null ? ` · ${p.ppg.toFixed(1)} PPG` : ''}
                                </span>
                              </span>
                              <span className="gsearch-league-badge">
                                {p.leagueShort}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="gsearch-recent-remove"
                              aria-label={`Remove ${p.name} from recent`}
                              onClick={() =>
                                setRecents(removeRecentSearch(item.key))
                              }
                            >
                              <X size={13} />
                            </button>
                          </div>
                        );
                      }

                      const g = item.game;
                      const meta = formatGameMeta(g, finalLabel);
                      return (
                        <div key={item.key} className="gsearch-recent-wrap">
                          <button
                            type="button"
                            className="gsearch-row"
                            onClick={() => handlePickGame(g)}
                          >
                            <span className="gsearch-game-icon" aria-hidden="true">
                              <Calendar size={15} />
                            </span>
                            <span className="gsearch-row-text">
                              <span className="gsearch-row-title">
                                {g.homeName} vs {g.awayName}
                              </span>
                              <span className="gsearch-row-sub">
                                {meta.hasScores
                                  ? `${g.homeScore}–${g.awayScore} · ${meta.statusLabel}`
                                  : meta.statusLabel}
                              </span>
                            </span>
                            <span className="gsearch-league-badge">
                              {g.leagueShort}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="gsearch-recent-remove"
                            aria-label="Remove game from recent"
                            onClick={() =>
                              setRecents(removeRecentSearch(item.key))
                            }
                          >
                            <X size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {quickTeams.length > 0 && (
                <div className="gsearch-section">
                  <div className="gsearch-section-head">
                    <span>{activeLeague.shortName} Teams</span>
                  </div>
                  <div className="gsearch-quick-grid">
                    {quickTeams.map((t) => (
                      <button
                        key={`${t.leagueKey}:${t.id}`}
                        type="button"
                        className="gsearch-quick-chip"
                        onClick={() => handlePickTeam(t)}
                      >
                        {t.logo ? (
                          <img src={t.logo} alt="" className="gsearch-chip-logo" />
                        ) : (
                          <span className="gsearch-chip-fallback">
                            {t.code?.slice(0, 3) || initialsOf(t.name)}
                          </span>
                        )}
                        <span className="gsearch-chip-name">{t.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="gsearch-tips">
                <div className="gsearch-tip-row">
                  <Search size={13} aria-hidden="true" />
                  <span>
                    {isDe ? (
                      <>
                        Suche nach Spieler, Verein, Duell (<code>Swans Flyers</code>) oder Liga (<code>SL19</code>, <code>B2L</code>)
                      </>
                    ) : (
                      <>
                        Try a player name, club, matchup (<code>Swans Flyers</code>), or league (<code>SL19</code>, <code>B2L</code>)
                      </>
                    )}
                  </span>
                </div>
              </div>
            </>
          )}

          {/* Active Query Sections */}
          {trimmedQuery.length > 0 && orderedSections.length > 0 && (
            <>
              {orderedSections.map((sec) => {
                const startOffset = flatCursor;
                flatCursor += sec.items.length;

                return (
                  <div key={sec.id} className="gsearch-section">
                    <div className="gsearch-section-head">
                      <span className="gsearch-head-label">
                        {sec.id === 'teams' ? (
                          <Shield size={12} aria-hidden="true" />
                        ) : sec.id === 'players' ? (
                          <User size={12} aria-hidden="true" />
                        ) : (
                          <Calendar size={12} aria-hidden="true" />
                        )}
                        {sec.title}
                      </span>
                      {filter === 'all' && sec.total > sec.items.length && (
                        <button
                          type="button"
                          className="gsearch-head-action"
                          onClick={() => setFilter(sec.id)}
                        >
                          {msg(`See all ${sec.total} →`, `Alle ${sec.total} anzeigen →`)}
                        </button>
                      )}
                    </div>

                    <div className="gsearch-list">
                      {sec.items.map((item, idx) => {
                        const globalIdx = startOffset + idx;
                        const isActive = globalIdx === activeIndex;

                        if (item.kind === 'team') {
                          const t = item.team;
                          return (
                            <button
                              key={`t:${t.leagueKey}:${t.id}`}
                              type="button"
                              data-search-active={isActive}
                              className={`gsearch-row ${isActive ? 'active' : ''}`}
                              onMouseEnter={() => setActiveIndex(globalIdx)}
                              onClick={() => handlePickTeam(t)}
                            >
                              {t.logo ? (
                                <img src={t.logo} alt="" className="gsearch-logo" />
                              ) : (
                                <span className="gsearch-avatar-fallback">
                                  {t.code?.slice(0, 3) || initialsOf(t.name)}
                                </span>
                              )}
                              <span className="gsearch-row-text">
                                <span className="gsearch-row-title">
                                  <HighlightText text={t.name} query={trimmedQuery} />
                                </span>
                                <span className="gsearch-row-sub">
                                  {[
                                    t.code || null,
                                    t.pos != null ? `#${t.pos}` : null,
                                    t.wins != null && t.losses != null
                                      ? `${t.wins}-${t.losses}`
                                      : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ') || 'Team Hub'}
                                </span>
                              </span>
                              <span className="gsearch-row-right">
                                <span className="gsearch-league-badge">
                                  {t.leagueShort}
                                </span>
                                <ChevronRight
                                  size={14}
                                  color="var(--text-muted)"
                                  aria-hidden="true"
                                />
                              </span>
                            </button>
                          );
                        }

                        if (item.kind === 'player') {
                          const p = item.player;
                          return (
                            <button
                              key={`p:${p.leagueKey}:${p.id}`}
                              type="button"
                              data-search-active={isActive}
                              className={`gsearch-row ${isActive ? 'active' : ''}`}
                              onMouseEnter={() => setActiveIndex(globalIdx)}
                              onClick={() => handlePickPlayer(p)}
                            >
                              {p.image ? (
                                <img
                                  src={p.image}
                                  alt=""
                                  className="gsearch-avatar"
                                  loading="lazy"
                                />
                              ) : (
                                <span className="gsearch-avatar-fallback round">
                                  {initialsOf(p.name)}
                                </span>
                              )}
                              <span className="gsearch-row-text">
                                <span className="gsearch-row-title">
                                  <HighlightText text={p.name} query={trimmedQuery} />
                                </span>
                                <span className="gsearch-row-sub">
                                  <HighlightText
                                    text={p.teamName || 'Player'}
                                    query={trimmedQuery}
                                  />
                                </span>
                              </span>
                              <span className="gsearch-row-right">
                                {p.ppg != null && (
                                  <span className="gsearch-stat-pill">
                                    <strong>{p.ppg.toFixed(1)}</strong> PPG
                                  </span>
                                )}
                                <span className="gsearch-league-badge">
                                  {p.leagueShort}
                                </span>
                              </span>
                            </button>
                          );
                        }

                        const g = item.game;
                        const meta = formatGameMeta(g, finalLabel);
                        return (
                          <button
                            key={`g:${g.leagueKey}:${g.id}`}
                            type="button"
                            data-search-active={isActive}
                            className={`gsearch-row gsearch-game-row ${isActive ? 'active' : ''}`}
                            onMouseEnter={() => setActiveIndex(globalIdx)}
                            onClick={() => handlePickGame(g)}
                          >
                            <span className="gsearch-game-teams">
                              <span className="gsearch-game-team-line">
                                {g.homeLogo && (
                                  <img
                                    src={g.homeLogo}
                                    alt=""
                                    className="gsearch-mini-logo"
                                  />
                                )}
                                <span
                                  className={`gsearch-game-team-name ${meta.awayWin ? 'dim' : ''}`}
                                >
                                  <HighlightText
                                    text={g.homeName}
                                    query={trimmedQuery}
                                  />
                                </span>
                                {meta.hasScores && (
                                  <span
                                    className={`gsearch-game-score ${meta.awayWin ? 'dim' : ''}`}
                                  >
                                    {g.homeScore}
                                  </span>
                                )}
                              </span>
                              <span className="gsearch-game-team-line">
                                {g.awayLogo && (
                                  <img
                                    src={g.awayLogo}
                                    alt=""
                                    className="gsearch-mini-logo"
                                  />
                                )}
                                <span
                                  className={`gsearch-game-team-name ${meta.homeWin ? 'dim' : ''}`}
                                >
                                  <HighlightText
                                    text={g.awayName}
                                    query={trimmedQuery}
                                  />
                                </span>
                                {meta.hasScores && (
                                  <span
                                    className={`gsearch-game-score ${meta.homeWin ? 'dim' : ''}`}
                                  >
                                    {g.awayScore}
                                  </span>
                                )}
                              </span>
                            </span>

                            <span className="gsearch-game-meta">
                              <span
                                className={`gsearch-game-status ${meta.isLive ? 'live' : ''}`}
                              >
                                {meta.isLive ? '● LIVE' : meta.statusLabel}
                              </span>
                              <span className="gsearch-league-badge">
                                {g.leagueShort}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {/* No Results State */}
          {trimmedQuery.length > 0 && orderedSections.length === 0 && (
            <div className="gsearch-empty">
              <div className="gsearch-empty-title">
                {msg(
                  `No matches for “${trimmedQuery}”`,
                  `Keine Treffer für „${trimmedQuery}“`
                )}
              </div>
              <div className="gsearch-empty-sub">
                {directoryLoading
                  ? msg(
                      'Still syncing all Austrian leagues — results will appear automatically.',
                      'Österreichische Ligen werden noch geladen — Ergebnisse erscheinen automatisch.'
                    )
                  : scope === 'league'
                  ? msg(
                      `No results in ${activeLeague.name}. Try searching across all 13 leagues.`,
                      `Keine Treffer in ${activeLeague.name}. Suche in allen 13 Ligen.`
                    )
                  : msg(
                      'Check spelling or try searching by club or last name.',
                      'Schreibweise prüfen oder nach Verein bzw. Nachnamen suchen.'
                    )}
              </div>
              {scope === 'league' && (
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ marginTop: 12 }}
                  onClick={() => setScope('all')}
                >
                  {msg('Search All 13 Leagues', 'In allen 13 Ligen suchen')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer Status Strip */}
        <div className="gsearch-footer">
          <span className="gsearch-footer-status">
            {directoryLoading
              ? msg(
                  `Syncing leagues… (${leaguesLoadedCount}/${leaguesTotalCount})`,
                  `Ligen werden geladen… (${leaguesLoadedCount}/${leaguesTotalCount})`
                )
              : msg(
                  `${leaguesLoadedCount}/${leaguesTotalCount} Austrian leagues indexed · ${directory.players.length.toLocaleString(dateLocale)} players`,
                  `${leaguesLoadedCount}/${leaguesTotalCount} Ligen indexiert · ${directory.players.length.toLocaleString(dateLocale)} Spieler`
                )}
          </span>
          <span className="gsearch-footer-kbd" aria-hidden="true">
            <kbd>↑</kbd>
            <kbd>↓</kbd>
            <kbd>↵</kbd>
          </span>
        </div>
      </div>
    </div>
  );
}
