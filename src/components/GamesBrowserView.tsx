import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Flame,
  Radio,
  RefreshCw,
  Tv,
} from 'lucide-react';
import {
  formatDateTimeBadge,
  formatMinutesCompact,
  formatShortPlayerName,
  isGameFinished,
  isGameLive,
  parseMinutesToSeconds,
} from '../api';
import { useI18n, type AppLanguage } from '../i18n';
import {
  buildLocalGameDayFallback,
  buildMatchdayOptions,
  filterGameDayByGroup,
  formatLiveClockBadge,
  groupGameDayFixturesByLeague,
  sortLiveFixtures,
  type GameDayFixture,
  type GameDayGroupFilter,
  type GameDayLiveClock,
  type GameDaySnapshot,
  type ScoreChangeFlags,
} from '../gameDay';
import type { LeagueConfig } from '../leagues';
import type {
  FixtureBroadcast,
  FixtureDetailData,
  FixtureSummary,
  PlayerBoxRow,
  StandingRow,
} from '../types';
import {
  filterVideosForLeague,
  type YouTubeHighlightVideo,
} from '../youtubeHighlights';
import { HighlightsShelf } from './HighlightsSection';

interface GamesBrowserViewProps {
  league: LeagueConfig;
  games: FixtureSummary[];
  loading: boolean;
  activeFixtureId: string | null;
  standingsByEntity: Record<string, StandingRow>;
  highlightVideos?: YouTubeHighlightVideo[];
  gameDaySnapshot?: GameDaySnapshot | null;
  gameDayLoading?: boolean;
  scoreFlashes?: Record<string, ScoreChangeFlags>;
  onRefreshGameDay?: () => void;
  getCachedDetail?: (
    fixtureId: string,
    websiteId?: string
  ) => FixtureDetailData | null;
  onLoadFixturePreview?: (
    fixtureId: string,
    websiteId?: string
  ) => Promise<FixtureDetailData>;
  onSelectGame: (fixtureId: string, leagueKey?: string) => void;
  onOpenPerson?: (personId: string, leagueKey?: string) => void;
  onSwitchLeague?: (leagueKey: string) => void;
}

type FilterMode = 'gameday' | 'recent' | 'upcoming' | 'all';

interface LeaderEntry {
  personId: string;
  name: string;
  imageURL?: string | null;
  bib?: string | null;
  value: number;
  subline: string;
}

interface LeaderCategory {
  key: 'pts' | 'reb' | 'ast';
  label: string;
  home: LeaderEntry | null;
  away: LeaderEntry | null;
}

function pickLeaderByStat(
  rows: PlayerBoxRow[],
  primary: (s: PlayerBoxRow['statistics']) => number,
  secondary: (s: PlayerBoxRow['statistics']) => number
): PlayerBoxRow | null {
  const active = rows.filter((r) => r.participated !== false);
  if (active.length === 0) return null;
  const sorted = [...active].sort((a, b) => {
    const pDiff = primary(b.statistics || {}) - primary(a.statistics || {});
    if (pDiff !== 0) return pDiff;
    const sDiff = secondary(b.statistics || {}) - secondary(a.statistics || {});
    if (sDiff !== 0) return sDiff;
    return (
      parseMinutesToSeconds(b.statistics?.minutes) -
      parseMinutesToSeconds(a.statistics?.minutes)
    );
  });
  return sorted[0];
}

function toLeaderEntry(
  row: PlayerBoxRow | null,
  key: 'pts' | 'reb' | 'ast'
): LeaderEntry | null {
  if (!row) return null;
  const s = row.statistics || {};
  if (key === 'pts') {
    const fgM = (s.pointsTwoMade ?? 0) + (s.pointsThreeMade ?? 0);
    const fgA = (s.pointsTwoAttempted ?? 0) + (s.pointsThreeAttempted ?? 0);
    const ftM = s.freeThrowsMade ?? 0;
    const ftA = s.freeThrowsAttempted ?? 0;
    return {
      personId: row.personId,
      name: row.personName,
      imageURL: row.personImage,
      bib: row.bib,
      value: Number(s.points ?? 0),
      subline: `${fgM}/${fgA} FG, ${ftM}/${ftA} FT`,
    };
  }
  if (key === 'reb') {
    return {
      personId: row.personId,
      name: row.personName,
      imageURL: row.personImage,
      bib: row.bib,
      value: Number(s.rebounds ?? 0),
      subline: `${s.reboundsDefensive ?? 0} DREB, ${s.reboundsOffensive ?? 0} OREB`,
    };
  }
  return {
    personId: row.personId,
    name: row.personName,
    imageURL: row.personImage,
    bib: row.bib,
    value: Number(s.assists ?? 0),
    subline: `${s.turnovers ?? 0} TO, ${formatMinutesCompact(s.minutes)} MIN`,
  };
}

function extractGameLeaderCategories(
  detail: FixtureDetailData,
  lang: AppLanguage
): LeaderCategory[] {
  const statsRoot = detail.statistics?.data?.advanced || detail.statistics?.data?.base;
  const homeRows = statsRoot?.home?.persons?.[0]?.rows || [];
  const awayRows = statsRoot?.away?.persons?.[0]?.rows || [];

  const categories: LeaderCategory[] = [
    {
      key: 'pts',
      label: lang === 'de' ? 'Punkte' : 'Points',
      home: toLeaderEntry(
        pickLeaderByStat(
          homeRows,
          (s) => s.points ?? 0,
          (s) => s.efficiency ?? -999
        ),
        'pts'
      ),
      away: toLeaderEntry(
        pickLeaderByStat(
          awayRows,
          (s) => s.points ?? 0,
          (s) => s.efficiency ?? -999
        ),
        'pts'
      ),
    },
    {
      key: 'reb',
      label: 'Rebounds',
      home: toLeaderEntry(
        pickLeaderByStat(
          homeRows,
          (s) => s.rebounds ?? 0,
          (s) => s.points ?? 0
        ),
        'reb'
      ),
      away: toLeaderEntry(
        pickLeaderByStat(
          awayRows,
          (s) => s.rebounds ?? 0,
          (s) => s.points ?? 0
        ),
        'reb'
      ),
    },
    {
      key: 'ast',
      label: 'Assists',
      home: toLeaderEntry(
        pickLeaderByStat(
          homeRows,
          (s) => s.assists ?? 0,
          (s) => s.points ?? 0
        ),
        'ast'
      ),
      away: toLeaderEntry(
        pickLeaderByStat(
          awayRows,
          (s) => s.assists ?? 0,
          (s) => s.points ?? 0
        ),
        'ast'
      ),
    },
  ];

  return categories.filter((c) => c.home || c.away);
}

function getPrimaryBroadcast(g: FixtureSummary): FixtureBroadcast | null {
  const list = g.broadcasts || [];
  return list.find((b) => b?.broadcaster && b.broadcaster.trim()) || null;
}

function formatRoundLabel(
  round: string | number | null | undefined,
  lang: AppLanguage
): string {
  if (round == null || round === '') return '';
  const str = String(round).trim();
  const word = lang === 'de' ? 'Runde' : 'Round';
  const numMatch = str.match(/\d+/);
  if (numMatch && /^(spieltag|round|rd|runde)\b/i.test(str)) {
    return `${word} ${numMatch[0]}`;
  }
  if (/^\d+$/.test(str)) {
    return `${word} ${str}`;
  }
  return str.replace(/^Rd\s+/i, '');
}

function formatUpdatedClock(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function GamesBrowserView({
  league,
  games,
  loading,
  activeFixtureId,
  standingsByEntity,
  highlightVideos = [],
  gameDaySnapshot = null,
  gameDayLoading = false,
  scoreFlashes = {},
  onRefreshGameDay,
  getCachedDetail,
  onLoadFixturePreview,
  onSelectGame,
  onOpenPerson,
  onSwitchLeague,
}: GamesBrowserViewProps) {
  const [filter, setFilter] = useState<FilterMode>('recent');
  const [groupFilter, setGroupFilter] = useState<GameDayGroupFilter>('all');
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [previews, setPreviews] = useState<Record<string, FixtureDetailData>>({});
  const [previewLoading, setPreviewLoading] = useState<Record<string, boolean>>({});
  const [previewErrors, setPreviewErrors] = useState<Record<string, boolean>>({});
  const prevLeagueKeyRef = useRef<string>(league.key);
  const activeDateChipRef = useRef<HTMLButtonElement | null>(null);
  const { lang, msg } = useI18n();

  useEffect(() => {
    setExpandedIds({});
    setPreviews({});
    setPreviewLoading({});
    setPreviewErrors({});
    if (prevLeagueKeyRef.current !== league.key) {
      prevLeagueKeyRef.current = league.key;
      // Switching league in TopHeader moves back into that league's games list
      setFilter((cur) => (cur === 'gameday' ? 'recent' : cur));
    }
  }, [league.key]);

  const toggleExpand = (fixtureId: string, websiteId?: string) => {
    const expandKey = websiteId ? `${websiteId}:${fixtureId}` : fixtureId;
    const nextOpen = !expandedIds[expandKey];
    setExpandedIds((prev) => ({ ...prev, [expandKey]: nextOpen }));
    if (!nextOpen || !onLoadFixturePreview) return;

    const cached =
      previews[expandKey] || getCachedDetail?.(fixtureId, websiteId) || null;
    if (cached) {
      setPreviews((prev) =>
        prev[expandKey] ? prev : { ...prev, [expandKey]: cached }
      );
      if (isGameFinished(cached.fixture.status)) {
        return;
      }
    }

    setPreviewLoading((prev) => ({ ...prev, [expandKey]: !cached }));
    setPreviewErrors((prev) => ({ ...prev, [expandKey]: false }));
    onLoadFixturePreview(fixtureId, websiteId)
      .then((data) => {
        setPreviews((prev) => ({ ...prev, [expandKey]: data }));
      })
      .catch(() => {
        if (!cached) {
          setPreviewErrors((prev) => ({ ...prev, [expandKey]: true }));
        }
      })
      .finally(() => {
        setPreviewLoading((prev) => ({ ...prev, [expandKey]: false }));
      });
  };

  // Effective Game Day snapshot: server multi-league snapshot when ready, else immediate active-league fallback
  const effectiveGameDay = useMemo<GameDaySnapshot>(() => {
    if (gameDaySnapshot && gameDaySnapshot.fixtures.length > 0) {
      return gameDaySnapshot;
    }
    return buildLocalGameDayFallback({ league, games });
  }, [gameDaySnapshot, league, games]);

  const liveClockByFixtureId = useMemo(() => {
    const map: Record<string, GameDayLiveClock> = {};
    for (const fx of effectiveGameDay.fixtures) {
      if (fx.state === 'live' && fx.liveClock) {
        map[fx.fixtureId] = fx.liveClock;
      }
    }
    return map;
  }, [effectiveGameDay.fixtures]);

  const allLiveCount = effectiveGameDay.liveCount;
  const allCloseCount = useMemo(
    () =>
      effectiveGameDay.fixtures.filter(
        (f) => f.state === 'live' && f.liveClock?.isCloseGame
      ).length,
    [effectiveGameDay.fixtures]
  );

  // Game Day scoped fixtures (All / Pro & Cup / Youth)
  const groupScopedGameDayFixtures = useMemo(
    () => filterGameDayByGroup(effectiveGameDay.fixtures, groupFilter),
    [effectiveGameDay.fixtures, groupFilter]
  );

  const matchdayInfo = useMemo(
    () =>
      buildMatchdayOptions(
        groupScopedGameDayFixtures,
        effectiveGameDay.todayKey,
        lang
      ),
    [groupScopedGameDayFixtures, effectiveGameDay.todayKey, lang]
  );

  const activeDateKey = useMemo(() => {
    if (
      selectedDateKey &&
      matchdayInfo.options.some((o) => o.dateKey === selectedDateKey)
    ) {
      return selectedDateKey;
    }
    return matchdayInfo.defaultDateKey;
  }, [selectedDateKey, matchdayInfo]);

  useEffect(() => {
    if (filter === 'gameday' && activeDateChipRef.current) {
      activeDateChipRef.current.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [filter, activeDateKey]);

  const liveGameDayFixtures = useMemo(
    () =>
      sortLiveFixtures(
        groupScopedGameDayFixtures.filter((f) => f.state === 'live')
      ),
    [groupScopedGameDayFixtures]
  );

  const liveIdSet = useMemo(
    () => new Set(liveGameDayFixtures.map((f) => `${f.leagueKey}:${f.fixtureId}`)),
    [liveGameDayFixtures]
  );

  const selectedDayLeagueSections = useMemo(() => {
    const dayNonLive = groupScopedGameDayFixtures.filter(
      (f) =>
        f.dateKey === activeDateKey &&
        !liveIdSet.has(`${f.leagueKey}:${f.fixtureId}`)
    );
    return groupGameDayFixturesByLeague(dayNonLive);
  }, [groupScopedGameDayFixtures, activeDateKey, liveIdSet]);

  const selectedDayOption = useMemo(
    () => matchdayInfo.options.find((o) => o.dateKey === activeDateKey) || null,
    [matchdayInfo.options, activeDateKey]
  );

  // Single-league filtering (existing behavior)
  const filtered = useMemo(() => {
    if (filter === 'recent') {
      const doneAndLive = games.filter(
        (g) => isGameFinished(g.status?.value) || isGameLive(g.status?.value)
      );
      return [...doneAndLive].reverse();
    }
    if (filter === 'upcoming') {
      return games.filter(
        (g) => !isGameFinished(g.status?.value) && !isGameLive(g.status?.value)
      );
    }
    return [...games].reverse();
  }, [games, filter]);

  const leagueTeamNames = useMemo(() => {
    const names = new Set<string>();
    for (const g of games) {
      for (const c of g.competitors || []) {
        if (c?.name) names.add(c.name);
      }
    }
    return Array.from(names);
  }, [games]);

  const leagueHighlights = useMemo(
    () =>
      filterVideosForLeague(highlightVideos, league.slug, leagueTeamNames, 12),
    [highlightVideos, league.slug, leagueTeamNames]
  );

  const groupedByDate = useMemo(() => {
    const groups: Array<{
      date: string;
      roundLabel: string;
      games: FixtureSummary[];
    }> = [];
    const byDate = new Map<string, (typeof groups)[number]>();

    for (const g of filtered) {
      const { date } = formatDateTimeBadge(g.startTimeLocal || g.startTimeUTC);
      const key = date || 'TBD';
      let grp = byDate.get(key);
      if (!grp) {
        grp = {
          date: key,
          roundLabel: formatRoundLabel(g.round, lang),
          games: [],
        };
        byDate.set(key, grp);
        groups.push(grp);
      } else if (grp.roundLabel && formatRoundLabel(g.round, lang) !== grp.roundLabel) {
        grp.roundLabel = '';
      }
      grp.games.push(g);
    }
    return groups;
  }, [filtered, lang]);

  const renderLeadersDrawer = (
    expandKey: string,
    fixtureId: string,
    websiteId?: string,
    targetLeagueKey?: string
  ) => {
    const previewDetail =
      previews[expandKey] || getCachedDetail?.(fixtureId, websiteId) || null;
    const isLoadingPreview = Boolean(previewLoading[expandKey]);
    const hasPreviewError = Boolean(previewErrors[expandKey]);
    const leaderCategories = previewDetail
      ? extractGameLeaderCategories(previewDetail, lang)
      : [];

    return (
      <div className="games-leaders-drawer">
        {isLoadingPreview && !previewDetail ? (
          <div className="games-leaders-skeleton" aria-busy="true">
            {[msg('Points', 'Punkte'), 'Rebounds', 'Assists'].map((label) => (
              <div key={label} className="games-leader-block">
                <div className="games-leader-top-row">
                  <div className="games-leader-player-head left">
                    <span
                      className="skeleton"
                      style={{ width: 40, height: 40, borderRadius: 999 }}
                    />
                    <span
                      className="skeleton"
                      style={{ width: 28, height: 22, borderRadius: 4 }}
                    />
                  </div>
                  <span className="games-leader-label">{label}</span>
                  <div className="games-leader-player-head right">
                    <span
                      className="skeleton"
                      style={{ width: 28, height: 22, borderRadius: 4 }}
                    />
                    <span
                      className="skeleton"
                      style={{ width: 40, height: 40, borderRadius: 999 }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : hasPreviewError || leaderCategories.length === 0 ? (
          <div className="games-performers-empty">
            {hasPreviewError
              ? msg('Could not load game leaders.', 'Top-Spieler konnten nicht geladen werden.')
              : msg('Game leader stats not available yet.', 'Spieler-Statistiken noch nicht verfügbar.')}
          </div>
        ) : (
          leaderCategories.map((cat) => {
            const renderSide = (
              entry: LeaderEntry | null,
              side: 'left' | 'right'
            ) => {
              if (!entry) {
                return <div className={`games-leader-side ${side}`} />;
              }
              const Tag = onOpenPerson ? 'button' : 'div';
              return (
                <Tag
                  type={onOpenPerson ? 'button' : undefined}
                  className={`games-leader-side ${side} ${onOpenPerson ? 'interactive' : ''}`}
                  onClick={
                    onOpenPerson
                      ? () => onOpenPerson(entry.personId, targetLeagueKey)
                      : undefined
                  }
                >
                  <div className={`games-leader-player-head ${side}`}>
                    {side === 'right' && (
                      <span className="games-leader-value">{entry.value}</span>
                    )}
                    {entry.imageURL ? (
                      <img
                        src={entry.imageURL}
                        alt=""
                        className="games-leader-avatar"
                      />
                    ) : (
                      <span className="games-leader-avatar-fallback">
                        #{entry.bib || '?'}
                      </span>
                    )}
                    {side === 'left' && (
                      <span className="games-leader-value">{entry.value}</span>
                    )}
                  </div>
                  <div className="games-leader-name-line">
                    <span className="games-leader-name">
                      {formatShortPlayerName(entry.name)}
                    </span>
                    {entry.bib != null && entry.bib !== '' && (
                      <span className="games-leader-bib">#{entry.bib}</span>
                    )}
                  </div>
                  <div className="games-leader-subline">{entry.subline}</div>
                </Tag>
              );
            };

            return (
              <div key={cat.key} className="games-leader-block">
                <span className="games-leader-label-abs" aria-hidden="true">
                  {cat.label}
                </span>
                <div className="games-leader-grid">
                  {renderSide(cat.home, 'left')}
                  {renderSide(cat.away, 'right')}
                </div>
              </div>
            );
          })
        )}
      </div>
    );
  };

  const renderGameDayRow = (fx: GameDayFixture, showLeagueBadge: boolean) => {
    const finished = fx.state === 'finished';
    const live = fx.state === 'live';
    const { time } = formatDateTimeBadge(fx.startTimeLocal || fx.startTimeUTC);
    const hs = fx.home.score;
    const as = fx.away.score;
    const hasScores = (finished || live) && hs !== null && as !== null;
    const homeWin = hasScores && hs > as;
    const awayWin = hasScores && as > hs;
    const isActive = fx.fixtureId === activeFixtureId;
    const broadcast = !finished ? fx.broadcast : null;
    const broadcasterName = broadcast?.broadcaster?.trim() || '';
    const isOrf = /^orf\b/i.test(broadcasterName);
    const expandKey = `${fx.websiteId}:${fx.fixtureId}`;
    const canExpand = Boolean(onLoadFixturePreview) && (finished || live);
    const isExpanded = canExpand && Boolean(expandedIds[expandKey]);
    const flash = scoreFlashes[fx.fixtureId];
    const isClose = live && Boolean(fx.liveClock?.isCloseGame);
    const liveLabel = formatLiveClockBadge(fx.liveClock, lang);

    return (
      <div
        key={`${fx.leagueKey}:${fx.fixtureId}`}
        className={`games-row-item ${isActive ? 'active' : ''} ${isClose ? 'gameday-close-row' : ''}`}
      >
        <div className="games-row">
          <button
            type="button"
            className={`games-row-main ${hasScores ? 'has-scores' : ''}`}
            onClick={() => onSelectGame(fx.fixtureId, fx.leagueKey)}
          >
            {showLeagueBadge && (
              <div className="gameday-row-kicker">
                <span className="gameday-league-chip">{fx.leagueShort}</span>
                {isClose && (
                  <span className="gameday-close-badge">
                    <Flame size={10} aria-hidden="true" />
                    {msg('Close Game', 'Knappes Spiel')}
                  </span>
                )}
              </div>
            )}
            <div className="games-row-teams">
              {[
                {
                  team: fx.home,
                  score: hs,
                  winning: finished && homeWin,
                  losing: finished && awayWin,
                  flashed: Boolean(flash?.home),
                },
                {
                  team: fx.away,
                  score: as,
                  winning: finished && awayWin,
                  losing: finished && homeWin,
                  flashed: Boolean(flash?.away),
                },
              ].map(({ team, score, winning, losing, flashed }) => (
                <div key={team.entityId} className="games-row-team">
                  <div className="games-row-team-left">
                    {team.logo && (
                      <img src={team.logo} alt="" className="games-row-logo" />
                    )}
                    <span className="games-row-identity">
                      <span className={`games-row-name ${losing ? 'dim' : ''}`}>
                        {team.name}
                      </span>
                    </span>
                  </div>
                  {hasScores && (
                    <span
                      className={`games-row-score ${losing ? 'dim' : ''} ${flashed ? 'gameday-score-flash' : ''}`}
                    >
                      <span>{score}</span>
                      <span className="games-row-win-slot" aria-hidden="true">
                        {winning && <span className="games-row-win-tri" />}
                      </span>
                    </span>
                  )}
                </div>
              ))}
            </div>
          </button>

          {canExpand ? (
            <button
              type="button"
              className="games-row-status games-row-expand-btn"
              aria-expanded={isExpanded}
              aria-label={
                isExpanded
                  ? msg('Hide top performers', 'Top-Spieler ausblenden')
                  : msg('Show top performers', 'Top-Spieler anzeigen')
              }
              onClick={() => toggleExpand(fx.fixtureId, fx.websiteId)}
            >
              {live ? (
                <span className="games-status-live gameday-live-clock">
                  <span className="gameday-live-dot" aria-hidden="true" />
                  {liveLabel}
                </span>
              ) : (
                <span className="games-status-final">{msg('Final', 'Ende')}</span>
              )}
              {!showLeagueBadge && isClose && (
                <span className="gameday-close-badge">
                  <Flame size={10} aria-hidden="true" />
                  {msg('Close', 'Knapp')}
                </span>
              )}
              {live && broadcast && (
                <span
                  className={`broadcast-badge ${isOrf ? 'orf' : ''}`}
                  title={`Live on ${broadcasterName}`}
                >
                  <Tv size={9} aria-hidden="true" />
                  {broadcasterName}
                </span>
              )}
              <ChevronDown
                size={14}
                className={`games-expand-chevron ${isExpanded ? 'open' : ''}`}
                aria-hidden="true"
              />
            </button>
          ) : (
            <div className="games-row-status">
              <span className="games-status-time">{time || 'TBD'}</span>
              {broadcast &&
                (broadcast.broadcastURL ? (
                  <a
                    href={broadcast.broadcastURL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`broadcast-badge link ${isOrf ? 'orf' : ''}`}
                    title={`Watch on ${broadcasterName}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Tv size={9} aria-hidden="true" />
                    {broadcasterName}
                  </a>
                ) : (
                  <span
                    className={`broadcast-badge ${isOrf ? 'orf' : ''}`}
                    title={`TV: ${broadcasterName}`}
                  >
                    <Tv size={9} aria-hidden="true" />
                    {broadcasterName}
                  </span>
                ))}
            </div>
          )}
        </div>

        {isExpanded &&
          renderLeadersDrawer(expandKey, fx.fixtureId, fx.websiteId, fx.leagueKey)}
      </div>
    );
  };

  if (loading && !games.length && filter !== 'gameday') {
    return (
      <div className="section-stack">
        <div className="skeleton" style={{ height: 14, width: 120 }} />
        <div className="skeleton" style={{ height: 220, borderRadius: 14 }} />
        <div className="skeleton" style={{ height: 14, width: 100 }} />
        <div className="skeleton" style={{ height: 150, borderRadius: 14 }} />
      </div>
    );
  }

  return (
    <div>
      <div className="filter-pills">
        <button
          type="button"
          className={`pill-btn gameday-tab-pill ${filter === 'gameday' ? 'active' : ''} ${allLiveCount > 0 ? 'has-live' : ''}`}
          onClick={() => setFilter('gameday')}
        >
          {allLiveCount > 0 ? (
            <span className="gameday-live-dot" aria-hidden="true" />
          ) : (
            <Radio size={12} aria-hidden="true" />
          )}
          <span>{msg('Game Day', 'Spieltag')}</span>
          {allLiveCount > 0 && (
            <span className="gameday-tab-count">{allLiveCount}</span>
          )}
        </button>

        <button
          type="button"
          className={`pill-btn ${filter === 'recent' ? 'active' : ''}`}
          onClick={() => setFilter('recent')}
        >
          {msg('Results & Live', 'Ergebnisse & Live')}
        </button>
        <button
          type="button"
          className={`pill-btn ${filter === 'upcoming' ? 'active' : ''}`}
          onClick={() => setFilter('upcoming')}
        >
          {msg('Upcoming', 'Kommende')}
        </button>
        <button
          type="button"
          className={`pill-btn ${filter === 'all' ? 'active' : ''}`}
          onClick={() => setFilter('all')}
        >
          {msg('All', 'Alle')} ({games.length})
        </button>
      </div>

      {/* Live Across Austria Banner when browsing a single league */}
      {filter !== 'gameday' && allLiveCount > 0 && (
        <div className="gameday-live-banner-wrap">
          <button
            type="button"
            className="gameday-live-banner"
            onClick={() => setFilter('gameday')}
          >
            <span className="gameday-live-banner-left">
              <span className="gameday-live-dot" aria-hidden="true" />
              <strong>
                {msg(
                  `${allLiveCount} ${allLiveCount === 1 ? 'game' : 'games'} live across Austria`,
                  `${allLiveCount} ${allLiveCount === 1 ? 'Spiel' : 'Spiele'} in Österreich live`
                )}
              </strong>
              {allCloseCount > 0 && (
                <span className="gameday-close-badge">
                  <Flame size={10} aria-hidden="true" />
                  {allCloseCount} {msg('Close', 'Knapp')}
                </span>
              )}
            </span>
            <span className="gameday-live-banner-cta">
              {msg('Game Day', 'Spieltag')} <ArrowRight size={13} />
            </span>
          </button>
        </div>
      )}

      {/* GAME DAY VIEW (Cross-League Live & Matchday Scoreboard) */}
      {filter === 'gameday' && (
        <div className="section-stack games-grouped-stack">
          {/* Header: Scope & Live Status */}
          <div className="gameday-toolbar">
            <div className="gameday-toolbar-meta">
              <div className="gameday-toolbar-title">
                {msg('All Austrian Leagues', 'Alle Ligen in Österreich')}
              </div>
              <div className="gameday-toolbar-sub">
                {allLiveCount > 0 ? (
                  <span className="gameday-toolbar-live">
                    <span className="gameday-live-dot" aria-hidden="true" />
                    {msg('Auto-updating every 20s', 'Aktualisiert alle 20 Sek.')}
                  </span>
                ) : gameDayLoading ? (
                  <span>{msg('Updating scores…', 'Ergebnisse werden aktualisiert…')}</span>
                ) : (
                  <span>
                    {effectiveGameDay.leaguesLoaded}/{effectiveGameDay.leaguesTotal}{' '}
                    {msg('leagues', 'Ligen')}
                    {effectiveGameDay.generatedAt
                      ? ` · ${formatUpdatedClock(effectiveGameDay.generatedAt)}`
                      : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="gameday-toolbar-controls">
              <div
                className="gameday-group-seg"
                role="group"
                aria-label={msg('Filter league tier', 'Ligen-Gruppe filtern')}
              >
                {(
                  [
                    ['all', msg('All', 'Alle')],
                    ['pro', msg('Pro', 'Profi')],
                    ['youth', msg('Youth', 'Nachwuchs')],
                  ] as Array<[GameDayGroupFilter, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={groupFilter === id}
                    className={`gameday-seg-btn ${groupFilter === id ? 'active' : ''}`}
                    onClick={() => setGroupFilter(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {onRefreshGameDay && (
                <button
                  type="button"
                  className="gameday-refresh-btn"
                  aria-label={msg('Refresh Game Day scores', 'Spieltag aktualisieren')}
                  title={msg('Refresh scores', 'Aktualisieren')}
                  disabled={gameDayLoading}
                  onClick={onRefreshGameDay}
                >
                  <RefreshCw
                    size={13}
                    className={gameDayLoading ? 'gsearch-input-icon spin' : ''}
                  />
                </button>
              )}
            </div>
          </div>

          {/* Loading Skeleton */}
          {gameDayLoading && effectiveGameDay.fixtures.length === 0 ? (
            <>
              <div className="skeleton" style={{ height: 36, borderRadius: 10 }} />
              <div className="skeleton" style={{ height: 190, borderRadius: 14 }} />
              <div className="skeleton" style={{ height: 150, borderRadius: 14 }} />
            </>
          ) : (
            <>
              {/* Pinned Live Now Section */}
              {liveGameDayFixtures.length > 0 && (
                <section className="games-date-group gameday-live-section">
                  <div className="games-date-header gameday-live-header">
                    <span className="gameday-live-title">
                      <span className="gameday-live-dot" aria-hidden="true" />
                      {msg('Live Now', 'Jetzt live')} ({liveGameDayFixtures.length})
                    </span>
                    {liveGameDayFixtures.some((f) => f.liveClock?.isCloseGame) && (
                      <span className="gameday-close-badge">
                        <Flame size={10} aria-hidden="true" />
                        {msg('Crunch Time', 'Crunchtime')}
                      </span>
                    )}
                  </div>
                  <div className="games-group-card gameday-live-card">
                    {liveGameDayFixtures.map((fx) => renderGameDayRow(fx, true))}
                  </div>
                </section>
              )}

              {/* Matchday Date Strip */}
              {matchdayInfo.options.length > 0 && (
                <div className="gameday-date-strip-wrap">
                  <div
                    className="gameday-date-strip"
                    role="tablist"
                    aria-label="Matchdays"
                  >
                    {matchdayInfo.options.map((opt) => {
                      const isSelected = opt.dateKey === activeDateKey;
                      return (
                        <button
                          key={opt.dateKey}
                          ref={isSelected ? activeDateChipRef : null}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          className={`gameday-date-chip ${isSelected ? 'active' : ''} ${opt.isToday ? 'today' : ''}`}
                          onClick={() => setSelectedDateKey(opt.dateKey)}
                        >
                          <span className="gameday-date-chip-top">
                            {opt.liveCount > 0 && (
                              <span className="gameday-live-dot" aria-hidden="true" />
                            )}
                            <span>{opt.shortLabel}</span>
                          </span>
                          <span className="gameday-date-chip-count">
                            {opt.count}{' '}
                            {opt.count === 1
                              ? msg('game', 'Spiel')
                              : msg('games', 'Spiele')}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {!matchdayInfo.todayHasGames && selectedDayOption && (
                    <div className="gameday-quiet-bar">
                      <span>
                        {msg('No games today · Showing', 'Heute keine Spiele · Zeige')}{' '}
                        <strong>{selectedDayOption.label}</strong>
                      </span>
                      <div className="gameday-quiet-actions">
                        {matchdayInfo.latestFinishedDateKey &&
                          matchdayInfo.latestFinishedDateKey !== activeDateKey && (
                            <button
                              type="button"
                              className="gameday-quiet-link"
                              onClick={() =>
                                setSelectedDateKey(matchdayInfo.latestFinishedDateKey)
                              }
                            >
                              {msg('Last Results', 'Letzte Ergebnisse')}
                            </button>
                          )}
                        {matchdayInfo.nextUpcomingDateKey &&
                          matchdayInfo.nextUpcomingDateKey !== activeDateKey && (
                            <button
                              type="button"
                              className="gameday-quiet-link"
                              onClick={() =>
                                setSelectedDateKey(matchdayInfo.nextUpcomingDateKey)
                              }
                            >
                              {msg('Next Slate', 'Nächster Spieltag')}
                            </button>
                          )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Selected Day Games Grouped by League */}
              {selectedDayLeagueSections.length > 0 ? (
                selectedDayLeagueSections.map((sec) => (
                  <section key={sec.leagueKey} className="games-date-group">
                    <div className="games-date-header gameday-league-header">
                      <span className="gameday-league-title">
                        <span className="gameday-league-chip">
                          {sec.leagueShort}
                        </span>
                        <span className="gameday-league-name">
                          {sec.leagueName}
                        </span>
                      </span>
                      {onSwitchLeague && (
                        <button
                          type="button"
                          className="gameday-league-jump"
                          onClick={() => onSwitchLeague(sec.leagueKey)}
                        >
                          {msg('League', 'Liga')} <ArrowRight size={11} />
                        </button>
                      )}
                    </div>
                    <div className="games-group-card">
                      {sec.fixtures.map((fx) => renderGameDayRow(fx, false))}
                    </div>
                  </section>
                ))
              ) : liveGameDayFixtures.length === 0 ? (
                <div
                  className="card"
                  style={{
                    textAlign: 'center',
                    color: 'var(--text-secondary)',
                    padding: '24px 16px',
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>
                    {msg(
                      `No ${groupFilter === 'pro' ? 'Pro & Cup ' : groupFilter === 'youth' ? 'Youth ' : ''}games in this window`,
                      `Keine ${groupFilter === 'pro' ? 'Profi- & Cup-' : groupFilter === 'youth' ? 'Nachwuchs-' : ''}Spiele in diesem Zeitraum`
                    )}
                  </div>
                  <div style={{ fontSize: 12.5 }}>
                    {groupFilter !== 'all'
                      ? msg(
                          'Switch back to All leagues to see scheduled Austrian fixtures.',
                          'Wechsle zu „Alle“, um alle angesetzten Spiele zu sehen.'
                        )
                      : msg(
                          'Check back closer to the next Austrian matchday.',
                          'Schau rund um den nächsten Spieltag wieder vorbei.'
                        )}
                  </div>
                  {groupFilter !== 'all' && (
                    <button
                      type="button"
                      className="secondary-btn"
                      style={{ marginTop: 12 }}
                      onClick={() => setGroupFilter('all')}
                    >
                      {msg('Show All Leagues', 'Alle Ligen anzeigen')}
                    </button>
                  )}
                </div>
              ) : null}
            </>
          )}
        </div>
      )}

      {/* SINGLE-LEAGUE VIEW (Existing Results & Live / Upcoming / All) */}
      {filter !== 'gameday' && (
        <div className="section-stack games-grouped-stack">
          {filter !== 'upcoming' && leagueHighlights.videos.length > 0 && (
            <HighlightsShelf
              key={league.key}
              title={
                leagueHighlights.isLeagueSpecific
                  ? msg(
                      `${league.shortName} Highlights & Clips`,
                      `${league.shortName} Highlights & Videos`
                    )
                  : msg(
                      'Latest Basketball Austria TV',
                      'Aktuelles von Basketball Austria TV'
                    )
              }
              subtitle={
                leagueHighlights.isLeagueSpecific
                  ? msg(
                      'Game recaps, extended cuts & top plays',
                      'Spielberichte, Langfassungen & Top-Spielzüge'
                    )
                  : msg(
                      'Official highlights & clips from YouTube',
                      'Offizielle Highlights & Clips auf YouTube'
                    )
              }
              videos={leagueHighlights.videos}
            />
          )}

          {groupedByDate.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
              {msg(
                `No games found in ${league.name} for this filter.`,
                `Keine Spiele in ${league.name} für diesen Filter gefunden.`
              )}
            </div>
          ) : (
            groupedByDate.map((group) => (
              <section key={group.date} className="games-date-group">
                <div className="games-date-header">
                  <span>{group.date}</span>
                  {group.roundLabel && <span>{group.roundLabel}</span>}
                </div>

                <div className="games-group-card">
                  {group.games.map((g) => {
                    const home = g.competitors.find((c) => c.isHome) || g.competitors[0];
                    const away = g.competitors.find((c) => !c.isHome) || g.competitors[1];
                    const finished = isGameFinished(g.status?.value);
                    const live = isGameLive(g.status?.value);
                    const { time } = formatDateTimeBadge(g.startTimeLocal || g.startTimeUTC);

                    const hs = home?.score != null ? Number(home.score) : null;
                    const as = away?.score != null ? Number(away.score) : null;
                    const hasScores = (finished || live) && hs !== null && as !== null;
                    const homeWin = hasScores && hs > as;
                    const awayWin = hasScores && as > hs;

                    const homeRec = home ? standingsByEntity[home.entityId] : undefined;
                    const awayRec = away ? standingsByEntity[away.entityId] : undefined;
                    const isActive = g.fixtureId === activeFixtureId;
                    const broadcast = !finished ? getPrimaryBroadcast(g) : null;
                    const broadcasterName = broadcast?.broadcaster?.trim() || '';
                    const isOrf = /^orf\b/i.test(broadcasterName);
                    const canExpand = Boolean(onLoadFixturePreview) && (finished || live);
                    const isExpanded = canExpand && Boolean(expandedIds[g.fixtureId]);
                    const liveClock = live ? liveClockByFixtureId[g.fixtureId] : undefined;
                    const liveLabel = live ? formatLiveClockBadge(liveClock, lang) : 'LIVE';
                    const isClose = live && Boolean(liveClock?.isCloseGame);
                    const flash = scoreFlashes[g.fixtureId];

                    return (
                      <div
                        key={g.fixtureId}
                        className={`games-row-item ${isActive ? 'active' : ''} ${isClose ? 'gameday-close-row' : ''}`}
                      >
                        <div className="games-row">
                          <button
                            type="button"
                            className={`games-row-main ${hasScores ? 'has-scores' : ''}`}
                            onClick={() => onSelectGame(g.fixtureId)}
                          >
                            <div className="games-row-teams">
                              {[
                                {
                                  team: home,
                                  score: hs,
                                  winning: finished && homeWin,
                                  losing: finished && awayWin,
                                  rec: homeRec,
                                  flashed: Boolean(flash?.home),
                                },
                                {
                                  team: away,
                                  score: as,
                                  winning: finished && awayWin,
                                  losing: finished && homeWin,
                                  rec: awayRec,
                                  flashed: Boolean(flash?.away),
                                },
                              ].map(({ team, score, winning, losing, rec, flashed }) => {
                                if (!team) return null;
                                return (
                                  <div key={team.entityId} className="games-row-team">
                                    <div className="games-row-team-left">
                                      {team.logo && (
                                        <img
                                          src={team.logo}
                                          alt=""
                                          className="games-row-logo"
                                        />
                                      )}
                                      <span className="games-row-identity">
                                        <span
                                          className={`games-row-name ${losing ? 'dim' : ''}`}
                                        >
                                          {team.name}
                                        </span>
                                        {rec && (
                                          <span className="games-row-record">
                                            {rec.results.wins}-{rec.results.losses}
                                          </span>
                                        )}
                                      </span>
                                    </div>
                                    {hasScores && (
                                      <span
                                        className={`games-row-score ${losing ? 'dim' : ''} ${flashed ? 'gameday-score-flash' : ''}`}
                                      >
                                        <span>{score}</span>
                                        <span className="games-row-win-slot" aria-hidden="true">
                                          {winning && <span className="games-row-win-tri" />}
                                        </span>
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </button>

                          {canExpand ? (
                            <button
                              type="button"
                              className="games-row-status games-row-expand-btn"
                              aria-expanded={isExpanded}
                              aria-label={
                                isExpanded
                                  ? msg('Hide top performers', 'Top-Spieler ausblenden')
                                  : msg('Show top performers', 'Top-Spieler anzeigen')
                              }
                              onClick={() => toggleExpand(g.fixtureId)}
                            >
                              {live ? (
                                <span className="games-status-live gameday-live-clock">
                                  <span className="gameday-live-dot" aria-hidden="true" />
                                  {liveLabel}
                                </span>
                              ) : (
                                <span className="games-status-final">
                                  {msg('Final', 'Ende')}
                                </span>
                              )}
                              {isClose && (
                                <span className="gameday-close-badge">
                                  <Flame size={10} aria-hidden="true" />
                                  {msg('Close', 'Knapp')}
                                </span>
                              )}
                              {live && broadcast && (
                                <span
                                  className={`broadcast-badge ${isOrf ? 'orf' : ''}`}
                                  title={`Live on ${broadcasterName}`}
                                >
                                  <Tv size={9} aria-hidden="true" />
                                  {broadcasterName}
                                </span>
                              )}
                              <ChevronDown
                                size={14}
                                className={`games-expand-chevron ${isExpanded ? 'open' : ''}`}
                                aria-hidden="true"
                              />
                            </button>
                          ) : (
                            <div className="games-row-status">
                              {live ? (
                                <span className="games-status-live gameday-live-clock">
                                  <span className="gameday-live-dot" aria-hidden="true" />
                                  {liveLabel}
                                </span>
                              ) : finished ? (
                                <span className="games-status-final">
                                  {msg('Final', 'Ende')}
                                </span>
                              ) : (
                                <span className="games-status-time">
                                  {time || msg('TBD', 'Offen')}
                                </span>
                              )}
                              {broadcast &&
                                (broadcast.broadcastURL ? (
                                  <a
                                    href={broadcast.broadcastURL}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`broadcast-badge link ${isOrf ? 'orf' : ''}`}
                                    title={`Watch on ${broadcasterName}`}
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <Tv size={9} aria-hidden="true" />
                                    {broadcasterName}
                                  </a>
                                ) : (
                                  <span
                                    className={`broadcast-badge ${isOrf ? 'orf' : ''}`}
                                    title={`TV: ${broadcasterName}`}
                                  >
                                    <Tv size={9} aria-hidden="true" />
                                    {broadcasterName}
                                  </span>
                                ))}
                            </div>
                          )}
                        </div>

                        {isExpanded && renderLeadersDrawer(g.fixtureId, g.fixtureId)}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}
