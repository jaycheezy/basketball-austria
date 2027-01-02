import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchFixtureDetail,
  fetchLeagueFixtures,
  fetchStandings,
  fetchStatisticsPersons,
  isGameFinished,
  isGameLive,
} from './api';
import { BottomNav, type MainScreen } from './components/BottomNav';
import { BoxScoreView } from './components/BoxScoreView';
import { type ShotMetric, type ShotPlotMode } from './components/CourtShotPlot';
import { FinalScoreShareModal } from './components/FinalScoreShareModal';
import { GamecastView } from './components/GamecastView';
import { GameShareCardModal } from './components/GameShareCardModal';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { MatchupScoutingView } from './components/MatchupScoutingView';
import { GamesBrowserView } from './components/GamesBrowserView';
import { LeadersView } from './components/LeadersView';
import { MatchContentSkeleton } from './components/MatchContentSkeleton';
import { PersonDetailView } from './components/PersonDetailView';
import { PlayByPlayView } from './components/PlayByPlayView';
import { PlayerSheet } from './components/PlayerSheet';
import { ScoreboardHero } from './components/ScoreboardHero';
import { ShotChartView } from './components/ShotChartView';
import { StandingsView } from './components/StandingsView';
import { TeamDetailView } from './components/TeamDetailView';
import { TeamScoutingView } from './components/TeamScoutingView';
import { TeamStatsView } from './components/TeamStatsView';
import { TopHeader } from './components/TopHeader';
import {
  buildLocalLeagueDirectorySlice,
  fetchServerSearchDirectory,
  mergeSearchDirectory,
  readCachedSearchDirectory,
  shouldFetchServerSearchDirectory,
  type IndexedGame,
  type IndexedPlayer,
  type IndexedTeam,
  type SearchDirectorySnapshot,
} from './globalSearch';
import {
  detectScoreChanges,
  fetchGameDaySnapshot,
  type GameDaySnapshot,
  type ScoreChangeFlags,
} from './gameDay';
import { useI18n } from './i18n';
import { DEFAULT_LEAGUE, LEAGUES } from './leagues';
import {
  applyDocumentMetadata,
  buildPageMetadata,
  type ViewMetaOverride,
} from './metadata';
import {
  buildAppPath,
  parseAppRoute,
  type AppRouteState,
  type MatchTab,
  type PersonTab,
  type TeamTab,
} from './routing';
import {
  resolvePlayerGameCard,
  type GameCardRecommendation,
} from './gameCardMetrics';
import type { GameCardVariant } from './gameCardRenderer';
import {
  fetchServerLeagueBaselineSnapshot,
  isSnapshotMatching,
  readCachedBaselineSnapshot,
} from './seasonShots';
import {
  buildLeagueBaselineFromSnapshot,
  DEFAULT_LEAGUE_BASELINE,
  type LeagueBaselineSnapshot,
} from './shotZones';
import {
  fetchYouTubeHighlights,
  readCachedYouTubeHighlights,
  type YouTubeHighlightsSnapshot,
} from './youtubeHighlights';
import type {
  Competitor,
  FixtureDetailData,
  FixtureSummary,
  LeagueTeamOption,
  PlayerBoxRow,
  StandingRow,
  StatPersonsCategory,
} from './types';

export function App() {
  const { lang, msg } = useI18n();
  const prevLangRef = useRef(lang);
  const initial = useMemo(
    () => parseAppRoute(window.location.pathname, window.location.search),
    []
  );

  const [leagueKey, setLeagueKey] = useState<string>(initial.leagueKey);
  const [screen, setScreen] = useState<MainScreen>(initial.screen);
  const isMatchupScreen = screen === 'matchup';
  const [matchTab, setMatchTab] = useState<MatchTab>(initial.matchTab);
  const [teamTab, setTeamTab] = useState<TeamTab>(initial.teamTab);
  const [personTab, setPersonTab] = useState<PersonTab>(initial.personTab);
  const [scoutingMode, setScoutingMode] = useState<ShotPlotMode>(initial.scoutingMode);
  const [scoutingMetric, setScoutingMetric] = useState<ShotMetric>(initial.scoutingMetric);

  const [games, setGames] = useState<FixtureSummary[]>([]);
  const [gamesContext, setGamesContext] = useState<{
    websiteId: string;
    seasonId: string;
  }>({ websiteId: '', seasonId: '' });
  const [resolvedSeasonId, setResolvedSeasonId] = useState<string>(
    initial.seasonOverride || ''
  );
  const leagueLoadReqRef = useRef(0);
  const [gamesLoading, setGamesLoading] = useState(false);

  const [standings, setStandings] = useState<StandingRow[]>([]);
  const [standingsLoading, setStandingsLoading] = useState(false);
  const [serverBaselineSnapshot, setServerBaselineSnapshot] =
    useState<LeagueBaselineSnapshot | null>(null);
  const [youtubeHighlights, setYoutubeHighlights] =
    useState<YouTubeHighlightsSnapshot | null>(() =>
      readCachedYouTubeHighlights()
    );

  const [activeFixtureId, setActiveFixtureId] = useState<string | null>(initial.fixtureId);
  const [activeEntityId, setActiveEntityId] = useState<string | null>(initial.entityId);
  const [activePersonId, setActivePersonId] = useState<string | null>(initial.personId);
  const [activeWebsiteOverride, setActiveWebsiteOverride] = useState<string | null>(
    initial.websiteOverride
  );
  const [activeSeasonOverride, setActiveSeasonOverride] = useState<string | null>(
    initial.seasonOverride
  );
  const [metaOverride, setMetaOverride] = useState<ViewMetaOverride>({});

  const historyDepthRef = useRef(0);
  const explicitMatchTabRef = useRef<boolean>(
    initial.screen === 'match' && initial.matchTab !== 'boxscore'
  );
  const screenRef = useRef<MainScreen>(initial.screen);
  screenRef.current = screen;

  const [detail, setDetail] = useState<FixtureDetailData | null>(null);
  const [detailError, setDetailError] = useState<{
    fixtureId: string;
    message: string;
  } | null>(null);
  const detailCacheRef = useRef<Record<string, FixtureDetailData>>({});
  const detailReqRef = useRef(0);

  const [pbpCache, setPbpCache] = useState<Record<string, FixtureDetailData>>({});
  const [pbpLoadingId, setPbpLoadingId] = useState<string | null>(null);
  const [analysisCache, setAnalysisCache] = useState<Record<string, FixtureDetailData>>({});

  const [selectedPlayer, setSelectedPlayer] = useState<{
    player: PlayerBoxRow;
    team: Competitor;
  } | null>(null);
  const [shareCardTarget, setShareCardTarget] = useState<{
    player: PlayerBoxRow;
    team: Competitor;
    variant: GameCardVariant;
    suggestionReason?: string | null;
  } | null>(null);
  const [finalShareOpen, setFinalShareOpen] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [serverSearchDir, setServerSearchDir] =
    useState<SearchDirectorySnapshot | null>(() => readCachedSearchDirectory());
  const serverSearchDirRef = useRef<SearchDirectorySnapshot | null>(serverSearchDir);
  serverSearchDirRef.current = serverSearchDir;
  const [searchDirLoading, setSearchDirLoading] = useState(false);
  const [localPersonsByLeague, setLocalPersonsByLeague] = useState<
    Record<string, StatPersonsCategory[]>
  >({});
  const localPersonsInflightRef = useRef<Set<string>>(new Set());

  const [gameDaySnapshot, setGameDaySnapshot] = useState<GameDaySnapshot | null>(null);
  const gameDaySnapshotRef = useRef<GameDaySnapshot | null>(null);
  const [gameDayLoading, setGameDayLoading] = useState(false);
  const [scoreFlashes, setScoreFlashes] = useState<Record<string, ScoreChangeFlags>>({});
  const flashTimerRef = useRef<number | null>(null);
  const lastGameDayFetchRef = useRef<number>(0);

  const league = useMemo(
    () => LEAGUES.find((l) => l.key === leagueKey) || DEFAULT_LEAGUE,
    [leagueKey]
  );

  const effectiveWebsiteIdForScope = activeWebsiteOverride || league.websiteId;
  const resolvedSeasonMatchesLeague =
    gamesContext.websiteId === effectiveWebsiteIdForScope && Boolean(resolvedSeasonId);
  const detailMatchesLeague =
    Boolean(detail?.seasonId) &&
    detail?.fixture.fixtureId === activeFixtureId &&
    (!league.seasonId || detail?.seasonId === league.seasonId);
  const activeSeasonId =
    activeSeasonOverride ||
    league.seasonId ||
    (detailMatchesLeague ? detail?.seasonId : undefined) ||
    (resolvedSeasonMatchesLeague ? resolvedSeasonId : undefined) ||
    undefined;

  const currentRoute = useMemo<AppRouteState>(
    () => ({
      leagueKey,
      screen,
      fixtureId: activeFixtureId,
      entityId: activeEntityId,
      personId: activePersonId,
      matchTab,
      teamTab,
      personTab,
      scoutingMode,
      scoutingMetric,
      websiteOverride: activeWebsiteOverride,
      seasonOverride: activeSeasonOverride,
    }),
    [
      leagueKey,
      screen,
      activeFixtureId,
      activeEntityId,
      activePersonId,
      matchTab,
      teamTab,
      personTab,
      scoutingMode,
      scoutingMetric,
      activeWebsiteOverride,
      activeSeasonOverride,
    ]
  );

  const routeRef = useRef<AppRouteState>(currentRoute);
  routeRef.current = currentRoute;

  const commitRoute = useCallback(
    (
      patch: Partial<AppRouteState>,
      historyMode: 'push' | 'replace' | 'pop' = 'push'
    ) => {
      const prev = routeRef.current;
      const next: AppRouteState = { ...prev, ...patch };

      const primaryChanged =
        next.screen !== prev.screen ||
        next.leagueKey !== prev.leagueKey ||
        next.fixtureId !== prev.fixtureId ||
        next.entityId !== prev.entityId ||
        next.personId !== prev.personId;

      if (primaryChanged) {
        setMetaOverride({});
        setSelectedPlayer(null);
        setShareCardTarget(null);
        setFinalShareOpen(false);
      }

      setLeagueKey(next.leagueKey);
      setScreen(next.screen);
      setActiveFixtureId(next.fixtureId);
      setActiveEntityId(next.entityId);
      setActivePersonId(next.personId);
      setMatchTab(next.matchTab);
      setTeamTab(next.teamTab);
      setPersonTab(next.personTab);
      setScoutingMode(next.scoutingMode);
      setScoutingMetric(next.scoutingMetric);
      setActiveWebsiteOverride(next.websiteOverride);
      setActiveSeasonOverride(next.seasonOverride);

      if (historyMode !== 'pop') {
        const nextPath = buildAppPath(next);
        const currentFull = `${window.location.pathname}${window.location.search}`;
        if (nextPath !== currentFull) {
          if (historyMode === 'push') {
            historyDepthRef.current += 1;
            window.history.pushState(next, '', nextPath);
            window.scrollTo({ top: 0, behavior: 'auto' });
          } else {
            window.history.replaceState(next, '', nextPath);
          }
        }
      }
    },
    []
  );

  // Canonicalize initial URL (e.g. legacy /?~w=... or /?league=260&fixtureId=...) & listen to back/forward
  useEffect(() => {
    const initialPath = buildAppPath(initial);
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (initialPath !== currentFull) {
      window.history.replaceState(initial, '', initialPath);
    }

    const onPopState = () => {
      historyDepthRef.current = Math.max(0, historyDepthRef.current - 1);
      const parsed = parseAppRoute(window.location.pathname, window.location.search);
      explicitMatchTabRef.current =
        parsed.screen === 'match' && parsed.matchTab !== 'boxscore';
      commitRoute(parsed, 'pop');
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const standingsByEntity = useMemo(() => {
    const map: Record<string, StandingRow> = {};
    for (const r of standings) {
      map[r.team.entityId] = r;
    }
    return map;
  }, [standings]);

  const leagueTeams = useMemo<LeagueTeamOption[]>(() => {
    const fromGames = new Map<
      string,
      { name: string; code?: string | null; logo?: string | null }
    >();
    for (const g of games) {
      for (const c of g.competitors || []) {
        if (!c?.entityId) continue;
        const prev = fromGames.get(c.entityId);
        fromGames.set(c.entityId, {
          name: prev?.name || c.name,
          code: prev?.code || c.code,
          logo: prev?.logo || c.logo,
        });
      }
    }

    const shortCode = (name: string, rawCode?: string | null): string => {
      if (rawCode && rawCode.trim()) return rawCode.trim().toUpperCase();
      const letters = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      return letters.slice(0, 3) || 'TM';
    };

    const list: LeagueTeamOption[] = [];
    const seen = new Set<string>();

    for (const r of standings) {
      const id = r.team.entityId;
      seen.add(id);
      const gm = fromGames.get(id);
      list.push({
        entityId: id,
        name: r.team.name,
        code: shortCode(r.team.name, gm?.code),
        logoURL: r.team.logoURL || gm?.logo || null,
        position: r.position,
        wins: r.results.wins,
        losses: r.results.losses,
      });
    }

    const extra: LeagueTeamOption[] = [];
    for (const [id, info] of fromGames.entries()) {
      if (seen.has(id)) continue;
      extra.push({
        entityId: id,
        name: info.name,
        code: shortCode(info.name, info.code),
        logoURL: info.logo || null,
      });
    }
    extra.sort((a, b) => a.name.localeCompare(b.name));

    return [...list, ...extra];
  }, [standings, games]);

  const latestFinishedGameId = useMemo(() => {
    const done = games.filter((g) => isGameFinished(g.status?.value));
    return done[done.length - 1]?.fixtureId;
  }, [games]);

  const loadLeagueData = useCallback(
    async (
      targetLeagueKey: string,
      autoPickGame: boolean,
      seasonOverride?: string | null,
      websiteOverride?: string | null
    ) => {
      const reqId = ++leagueLoadReqRef.current;
      const cfg = LEAGUES.find((l) => l.key === targetLeagueKey) || DEFAULT_LEAGUE;
      const targetWebsiteId = websiteOverride || cfg.websiteId;
      const targetSeasonId = seasonOverride || cfg.seasonId;
      setGamesLoading(true);
      setStandingsLoading(true);
      setGames([]);
      setGamesContext({ websiteId: '', seasonId: '' });
      setResolvedSeasonId(targetSeasonId || '');

      try {
        const [fxRes, stRes] = await Promise.all([
          fetchLeagueFixtures(targetWebsiteId, targetSeasonId),
          cfg.hasStandings
            ? fetchStandings(targetWebsiteId, targetSeasonId).catch(() => [])
            : Promise.resolve([]),
        ]);
        if (leagueLoadReqRef.current !== reqId) return;

        setGames(fxRes.allGames);
        setGamesContext({
          websiteId: targetWebsiteId,
          seasonId: fxRes.seasonId || targetSeasonId || '',
        });
        setResolvedSeasonId(fxRes.seasonId);
        setStandings(stRes);

        if (autoPickGame) {
          const liveGame = fxRes.allGames.find((g) => isGameLive(g.status?.value));
          const finishedGames = fxRes.allGames.filter((g) => isGameFinished(g.status?.value));
          const preferred =
            liveGame ||
            finishedGames[finishedGames.length - 1] ||
            fxRes.allGames[0];

          if (preferred) {
            setActiveWebsiteOverride(null);
            setActiveFixtureId(preferred.fixtureId);
            if (screenRef.current === 'match') {
              const nextRoute: AppRouteState = {
                ...routeRef.current,
                leagueKey: cfg.key,
                websiteOverride: null,
                fixtureId: preferred.fixtureId,
              };
              window.history.replaceState(nextRoute, '', buildAppPath(nextRoute));
            }
          }
        }
      } catch {
        if (leagueLoadReqRef.current !== reqId) return;
        setGames([]);
        setStandings([]);
      } finally {
        if (leagueLoadReqRef.current === reqId) {
          setGamesLoading(false);
          setStandingsLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!isMatchupScreen) loadLeagueData(
      leagueKey,
      !activeFixtureId,
      activeSeasonOverride,
      activeWebsiteOverride
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueKey, activeSeasonOverride, activeWebsiteOverride, isMatchupScreen]);

  const effectiveWebsiteIdForBaseline = activeWebsiteOverride || league.websiteId;
  useEffect(() => {
    if (isMatchupScreen) return;
    let active = true;
    const rawCached =
      readCachedBaselineSnapshot(effectiveWebsiteIdForBaseline, activeSeasonId) ||
      readCachedBaselineSnapshot(effectiveWebsiteIdForBaseline, undefined);
    const cached = isSnapshotMatching(
      rawCached,
      effectiveWebsiteIdForBaseline,
      activeSeasonId
    )
      ? rawCached
      : null;
    setServerBaselineSnapshot(cached);

    fetchServerLeagueBaselineSnapshot({
      leagueKey: league.key,
      websiteId: effectiveWebsiteIdForBaseline,
      seasonId: activeSeasonId,
    }).then((snap) => {
      if (active && isSnapshotMatching(snap, effectiveWebsiteIdForBaseline, activeSeasonId)) {
        setServerBaselineSnapshot(snap);
      }
    });

    return () => {
      active = false;
    };
  }, [league.key, effectiveWebsiteIdForBaseline, activeSeasonId, isMatchupScreen]);

  const effectiveWebsiteId = activeWebsiteOverride || league.websiteId;
  const activeCacheKey = activeFixtureId
    ? `${effectiveWebsiteId}:${activeFixtureId}`
    : '';
  const activeDetail =
    detail && detail.fixture.fixtureId === activeFixtureId
      ? detail
      : activeCacheKey
      ? detailCacheRef.current[activeCacheKey] || null
      : null;
  const activeSummary = useMemo(
    () => games.find((g) => g.fixtureId === activeFixtureId) || null,
    [games, activeFixtureId]
  );
  const pbpLoading = Boolean(activeFixtureId && pbpLoadingId === activeFixtureId);

  const loadFixturePreview = useCallback(
    async (fixtureId: string, websiteId: string): Promise<FixtureDetailData> => {
      const cacheKey = `${websiteId}:${fixtureId}`;
      const cached = detailCacheRef.current[cacheKey];
      if (cached && isGameFinished(cached.fixture.status)) {
        return cached;
      }
      const data = await fetchFixtureDetail(websiteId, fixtureId, 'statistics');
      detailCacheRef.current[cacheKey] = data;
      return data;
    },
    []
  );

  const loadFixture = useCallback(
    async (fixtureId: string, websiteId: string, options?: { force?: boolean }) => {
      const reqId = ++detailReqRef.current;
      const cacheKey = `${websiteId}:${fixtureId}`;
      const cached = !options?.force ? detailCacheRef.current[cacheKey] : undefined;

      const maybeAutoSelectGamecast = (data: FixtureDetailData) => {
        const statsRoot = data.statistics?.data?.advanced || data.statistics?.data?.base;
        const hasPlayerStats =
          (statsRoot?.home?.persons?.[0]?.rows?.length || 0) > 0 ||
          (statsRoot?.away?.persons?.[0]?.rows?.length || 0) > 0;
        if (
          !explicitMatchTabRef.current &&
          !hasPlayerStats &&
          !isGameFinished(data.fixture.status) &&
          !isGameLive(data.fixture.status)
        ) {
          setMatchTab('gamecast');
          if (screenRef.current === 'match') {
            const nextRoute: AppRouteState = {
              ...routeRef.current,
              matchTab: 'gamecast',
            };
            window.history.replaceState(nextRoute, '', buildAppPath(nextRoute));
          }
        }
      };

      setDetailError(null);

      if (cached) {
        setDetail(cached);
        maybeAutoSelectGamecast(cached);
        if (isGameFinished(cached.fixture.status)) {
          return;
        }
        try {
          const fresh = await fetchFixtureDetail(websiteId, fixtureId, 'statistics');
          if (detailReqRef.current !== reqId) return;
          detailCacheRef.current[cacheKey] = fresh;
          setDetail(fresh);
          maybeAutoSelectGamecast(fresh);
        } catch {
          // Keep cached view visible on silent background refresh failure
        }
        return;
      }

      setDetail(null);
      try {
        const data = await fetchFixtureDetail(websiteId, fixtureId, 'statistics');
        if (detailReqRef.current !== reqId) return;
        detailCacheRef.current[cacheKey] = data;
        setDetail(data);
        maybeAutoSelectGamecast(data);
      } catch (err) {
        if (detailReqRef.current !== reqId) return;
        setDetailError({
          fixtureId,
          message: err instanceof Error ? err.message : 'Failed to load game data',
        });
      }
    },
    []
  );

  // When user switches DE <-> EN, clear cached Sportradar payloads so PBP & API labels reload in the new locale
  useEffect(() => {
    if (prevLangRef.current === lang) return;
    prevLangRef.current = lang;
    detailCacheRef.current = {};
    setPbpCache({});
    setAnalysisCache({});
    setLocalPersonsByLeague({});
    if (routeRef.current.screen === 'match' && routeRef.current.fixtureId) {
      const fxId = routeRef.current.fixtureId;
      loadFixture(fxId, effectiveWebsiteId, { force: true });
      if (
        routeRef.current.matchTab === 'pbp' ||
        routeRef.current.matchTab === 'shotchart' ||
        routeRef.current.matchTab === 'gamecast'
      ) {
        fetchFixtureDetail(effectiveWebsiteId, fxId, 'pbp')
          .then((res) => setPbpCache((prev) => ({ ...prev, [fxId]: res })))
          .catch(() => {});
      }
      if (routeRef.current.matchTab === 'teamstats') {
        fetchFixtureDetail(effectiveWebsiteId, fxId, 'analysis')
          .then((res) => setAnalysisCache((prev) => ({ ...prev, [fxId]: res })))
          .catch(() => {});
      }
    }
  }, [lang, effectiveWebsiteId, loadFixture]);

  useEffect(() => {
    if (isMatchupScreen || !activeFixtureId) return;
    loadFixture(activeFixtureId, effectiveWebsiteId);
  }, [activeFixtureId, effectiveWebsiteId, loadFixture, isMatchupScreen]);

  const canonicalPath = useMemo(() => buildAppPath(currentRoute), [currentRoute]);

  const activeStandingRow = activeEntityId
    ? standingsByEntity[activeEntityId]
    : undefined;

  const pageMeta = useMemo(
    () =>
      buildPageMetadata({
        origin: window.location.origin,
        canonicalPath,
        route: currentRoute,
        league,
        detail: activeDetail,
        standingRow: activeStandingRow,
        override: metaOverride,
      }),
    [canonicalPath, currentRoute, league, activeDetail, activeStandingRow, metaOverride]
  );

  useEffect(() => {
    applyDocumentMetadata(pageMeta);
  }, [pageMeta]);

  const ensurePbp = useCallback(() => {
    if (!activeFixtureId || pbpCache[activeFixtureId] || pbpLoadingId === activeFixtureId) {
      return;
    }
    const targetId = activeFixtureId;
    setPbpLoadingId(targetId);
    fetchFixtureDetail(effectiveWebsiteId, targetId, 'pbp')
      .then((res) => {
        setPbpCache((prev) => ({ ...prev, [targetId]: res }));
      })
      .catch(() => {})
      .finally(() => {
        setPbpLoadingId((cur) => (cur === targetId ? null : cur));
      });
  }, [activeFixtureId, pbpCache, pbpLoadingId, effectiveWebsiteId]);

  useEffect(() => {
    if (isMatchupScreen || (matchTab !== 'pbp' && matchTab !== 'shotchart')) return;
    ensurePbp();
  }, [matchTab, ensurePbp, isMatchupScreen]);

  useEffect(() => {
    if (isMatchupScreen || !activeFixtureId || matchTab !== 'teamstats') return;
    if (analysisCache[activeFixtureId]) return;

    fetchFixtureDetail(effectiveWebsiteId, activeFixtureId, 'analysis')
      .then((res) => {
        setAnalysisCache((prev) => ({ ...prev, [activeFixtureId]: res }));
      })
      .catch(() => {});
  }, [activeFixtureId, matchTab, analysisCache, effectiveWebsiteId, isMatchupScreen]);

  useEffect(() => {
    if (isMatchupScreen || !activeDetail || !activeFixtureId || !isGameLive(activeDetail.fixture.status)) return;
    const wid = effectiveWebsiteId;
    const targetId = activeFixtureId;
    const cacheKey = `${wid}:${targetId}`;
    const timer = window.setInterval(() => {
      fetchFixtureDetail(wid, targetId, 'statistics')
        .then((d) => {
          detailCacheRef.current[cacheKey] = d;
          if (routeRef.current.fixtureId === targetId) {
            setDetail(d);
          }
        })
        .catch(() => {});
      if (matchTab === 'pbp' || matchTab === 'shotchart') {
        fetchFixtureDetail(wid, targetId, 'pbp')
          .then((res) => setPbpCache((prev) => ({ ...prev, [targetId]: res })))
          .catch(() => {});
      }
    }, 20000);
    return () => window.clearInterval(timer);
  }, [activeDetail, activeFixtureId, effectiveWebsiteId, matchTab, isMatchupScreen]);

  const handlePopBack = () => {
    if (historyDepthRef.current > 0) {
      window.history.back();
      return;
    }
    if (screen === 'scouting' && activeEntityId) {
      commitRoute({ screen: 'team', entityId: activeEntityId, teamTab: 'summary' }, 'push');
      return;
    }
    if ((screen === 'team' || screen === 'person') && activeFixtureId) {
      commitRoute({ screen: 'match' }, 'push');
      return;
    }
    if (screen === 'team') {
      commitRoute({ screen: 'standings' }, 'push');
      return;
    }
    if (screen === 'person') {
      commitRoute({ screen: 'leaders' }, 'push');
      return;
    }
    commitRoute({ screen: 'games' }, 'push');
  };

  const handleSelectGame = (fixtureId: string) => {
    explicitMatchTabRef.current = false;
    setSelectedPlayer(null);
    setShareCardTarget(null);
    commitRoute(
      {
        screen: 'match',
        fixtureId,
        matchTab: 'boxscore',
        websiteOverride: null,
        seasonOverride: null,
      },
      'push'
    );
  };

  const handleOpenMatchup = (fixtureId: string, teamId?: string) => {
    const fixtureSeason = detail?.fixture.fixtureId === fixtureId
      ? detail.seasonId || detail.fixture.seasonId || detail.banner?.season?.id
      : undefined;
    const scopedSeason = activeSeasonOverride || fixtureSeason || league.seasonId ||
      (gamesContext.websiteId === (activeWebsiteOverride || league.websiteId) &&
       games.some((g) => g.fixtureId === fixtureId) ? gamesContext.seasonId : null) || null;
    commitRoute({
      screen: 'matchup', fixtureId, entityId: teamId || null,
      matchTab: 'gamecast', seasonOverride: scopedSeason,
    }, 'push');
  };

  const handleCloseMatchup = () => {
    if (historyDepthRef.current > 0) {
      window.history.back();
      return;
    }
    explicitMatchTabRef.current = true;
    commitRoute({ screen: 'match', matchTab: 'gamecast', entityId: null }, 'replace');
  };

  const handleOpenTeam = (entityId: string) => {
    if (screen === 'team' && activeEntityId === entityId) return;
    commitRoute(
      {
        screen: 'team',
        entityId,
        teamTab: 'summary',
      },
      'push'
    );
  };

  const handleOpenPerson = (personId: string) => {
    if (screen === 'person' && activePersonId === personId) return;
    commitRoute(
      {
        screen: 'person',
        personId,
        personTab: 'log',
      },
      'push'
    );
  };

  const handleOpenScouting = (entityId: string) => {
    if (screen === 'scouting' && activeEntityId === entityId) return;
    commitRoute(
      {
        screen: 'scouting',
        entityId,
        scoutingMode: 'hex',
        scoutingMetric: 'vsAvg',
      },
      'push'
    );
  };

  const handleChangeBottomScreen = (next: MainScreen) => {
    if (screen === next) return;
    commitRoute({ screen: next }, 'push');
  };

  const handleLeagueChange = (newKey: string) => {
    const nextLeague = LEAGUES.find((l) => l.key === newKey) || DEFAULT_LEAGUE;
    setDetail(null);
    setSelectedPlayer(null);
    setShareCardTarget(null);
    setResolvedSeasonId(nextLeague.seasonId || '');
    setGamesContext({ websiteId: '', seasonId: '' });
    setServerBaselineSnapshot(null);
    explicitMatchTabRef.current = false;
    commitRoute(
      {
        leagueKey: newKey,
        screen: 'games',
        fixtureId: null,
        entityId: null,
        personId: null,
        websiteOverride: null,
        seasonOverride: null,
      },
      'push'
    );
  };

  const handleRefresh = () => {
    if (screen === 'match' && activeFixtureId) {
      loadFixture(activeFixtureId, effectiveWebsiteId, { force: true });
      if (matchTab === 'pbp' || matchTab === 'shotchart' || matchTab === 'gamecast') {
        const targetId = activeFixtureId;
        fetchFixtureDetail(effectiveWebsiteId, targetId, 'pbp')
          .then((res) => setPbpCache((prev) => ({ ...prev, [targetId]: res })))
          .catch(() => {});
      }
    } else {
      loadLeagueData(leagueKey, false, activeSeasonOverride, activeWebsiteOverride);
    }
  };

  const scopedLeagueGames = useMemo(() => {
    const targetWid = activeWebsiteOverride || league.websiteId;
    if (gamesContext.websiteId !== targetWid) return [];
    if (activeSeasonId && gamesContext.seasonId && gamesContext.seasonId !== activeSeasonId) {
      return [];
    }
    return games;
  }, [games, gamesContext, activeWebsiteOverride, league.websiteId, activeSeasonId]);

  const matchLeagueBaseline = useMemo(() => {
    if (
      serverBaselineSnapshot &&
      isSnapshotMatching(serverBaselineSnapshot, effectiveWebsiteId, activeSeasonId)
    ) {
      return buildLeagueBaselineFromSnapshot(serverBaselineSnapshot);
    }
    return DEFAULT_LEAGUE_BASELINE;
  }, [serverBaselineSnapshot, effectiveWebsiteId, activeSeasonId]);

  const handleOpenShareCard = useCallback(
    (
      player: PlayerBoxRow,
      team: Competitor,
      explicitRec?: GameCardRecommendation
    ) => {
      ensurePbp();
      let rec = explicitRec || null;
      if (!rec) {
        const competitors = activeDetail?.fixture?.competitors || [];
        const opp = competitors.find((c) => c.entityId !== team.entityId) || null;
        const statsRoot =
          activeDetail?.statistics?.data?.advanced ||
          activeDetail?.statistics?.data?.base;
        const rows = team.isHome
          ? statsRoot?.home?.persons?.[0]?.rows || []
          : statsRoot?.away?.persons?.[0]?.rows || [];
        rec = resolvePlayerGameCard({
          player,
          team,
          opp,
          teamRows: rows,
          pbpDetail: activeFixtureId ? pbpCache[activeFixtureId] || null : null,
        });
      }
      setShareCardTarget({
        player,
        team,
        variant: rec?.variant || 'arcs',
        suggestionReason: rec?.reason || null,
      });
    },
    [ensurePbp, activeDetail, activeFixtureId, pbpCache]
  );

  // Quietly prefetch the cross-league search directory once after mount so opening Search is instant
  useEffect(() => {
    if (!shouldFetchServerSearchDirectory(serverSearchDirRef.current)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (!shouldFetchServerSearchDirectory(serverSearchDirRef.current)) return;
      fetchServerSearchDirectory().then((snap) => {
        if (active && snap && snap !== serverSearchDirRef.current) {
          setServerSearchDir(snap);
        }
      });
    }, 1800);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  // Ensure server search directory + active league fallback players are loaded when search opens
  useEffect(() => {
    if (!searchOpen) {
      setSearchDirLoading(false);
      return;
    }
    let active = true;

    const currentDir = serverSearchDirRef.current;
    if (shouldFetchServerSearchDirectory(currentDir)) {
      setSearchDirLoading(true);
      fetchServerSearchDirectory()
        .then((snap) => {
          if (active && snap && snap !== serverSearchDirRef.current) {
            setServerSearchDir(snap);
          }
        })
        .finally(() => {
          if (active) setSearchDirLoading(false);
        });
    } else {
      setSearchDirLoading(false);
    }

    const hasServerPlayersForLeague = Boolean(
      currentDir?.players.some((p) => p.leagueKey === league.key)
    );
    if (
      !hasServerPlayersForLeague &&
      !localPersonsByLeague[league.key] &&
      !localPersonsInflightRef.current.has(league.key)
    ) {
      const targetKey = league.key;
      localPersonsInflightRef.current.add(targetKey);
      fetchStatisticsPersons(effectiveWebsiteId, activeSeasonId)
        .then((cats) => {
          if (active && cats.length > 0) {
            setLocalPersonsByLeague((prev) => ({ ...prev, [targetKey]: cats }));
          }
        })
        .catch(() => {})
        .finally(() => {
          localPersonsInflightRef.current.delete(targetKey);
        });
    }

    return () => {
      active = false;
    };
  }, [
    searchOpen,
    league.key,
    effectiveWebsiteId,
    activeSeasonId,
    localPersonsByLeague,
  ]);

  // Global keyboard shortcuts: Cmd/Ctrl+K or '/' opens Global Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !searchOpen &&
        !selectedPlayer &&
        !shareCardTarget
      ) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, selectedPlayer, shareCardTarget]);

  useEffect(() => {
    let active = true;
    fetchYouTubeHighlights().then((snap) => {
      if (active && snap) setYoutubeHighlights(snap);
    });
    return () => {
      active = false;
    };
  }, []);

  const triggerScoreFlash = useCallback(
    (changes: Record<string, ScoreChangeFlags>) => {
      if (Object.keys(changes).length === 0) return;
      setScoreFlashes(changes);
      if (flashTimerRef.current != null) {
        window.clearTimeout(flashTimerRef.current);
      }
      flashTimerRef.current = window.setTimeout(() => {
        setScoreFlashes({});
        flashTimerRef.current = null;
      }, 2400);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (flashTimerRef.current != null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const refreshGameDay = useCallback(
    async (options?: { fresh?: boolean; silent?: boolean }) => {
      if (!options?.silent) setGameDayLoading(true);
      lastGameDayFetchRef.current = Date.now();
      try {
        const snap = await fetchGameDaySnapshot({ fresh: options?.fresh });
        if (snap) {
          const prevFixtures = gameDaySnapshotRef.current?.fixtures || [];
          const changes = detectScoreChanges(prevFixtures, snap.fixtures);
          triggerScoreFlash(changes);
          gameDaySnapshotRef.current = snap;
          setGameDaySnapshot(snap);
        }
      } finally {
        if (!options?.silent) setGameDayLoading(false);
      }
    },
    [triggerScoreFlash]
  );

  const hasLiveInCurrentLeague = useMemo(
    () => games.some((g) => isGameLive(g.status?.value)),
    [games]
  );
  const hasLiveInGameDay = (gameDaySnapshot?.liveCount ?? 0) > 0;

  // Load multi-league Game Day snapshot when visiting the Games screen
  useEffect(() => {
    if (screen !== 'games') return;
    const stale = Date.now() - lastGameDayFetchRef.current > 30000;
    if (!gameDaySnapshotRef.current || stale) {
      refreshGameDay({ silent: Boolean(gameDaySnapshotRef.current) });
    }
  }, [screen, refreshGameDay]);

  // Visibility-aware 20s live polling on the Games screen (multi-league Game Day + active league)
  useEffect(() => {
    if (screen !== 'games' || (!hasLiveInGameDay && !hasLiveInCurrentLeague)) {
      return;
    }

    const pollOnce = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      refreshGameDay({ silent: true });

      if (hasLiveInCurrentLeague) {
        const wid = effectiveWebsiteId;
        const sid = activeSeasonOverride || league.seasonId;
        fetchLeagueFixtures(wid, sid)
          .then((fxRes) => {
            if (
              routeRef.current.screen !== 'games' ||
              (routeRef.current.websiteOverride ||
                (LEAGUES.find((l) => l.key === routeRef.current.leagueKey) || DEFAULT_LEAGUE)
                  .websiteId) !== wid
            ) {
              return;
            }
            setGames((prev) => {
              const prevById = new Map(prev.map((g) => [g.fixtureId, g]));
              const leagueChanges: Record<string, ScoreChangeFlags> = {};
              for (const g of fxRes.allGames) {
                const old = prevById.get(g.fixtureId);
                if (!old) continue;
                const oldH = old.competitors.find((c) => c.isHome) || old.competitors[0];
                const oldA = old.competitors.find((c) => !c.isHome) || old.competitors[1];
                const newH = g.competitors.find((c) => c.isHome) || g.competitors[0];
                const newA = g.competitors.find((c) => !c.isHome) || g.competitors[1];
                const hChanged =
                  oldH?.score != null &&
                  newH?.score != null &&
                  Number(oldH.score) !== Number(newH.score);
                const aChanged =
                  oldA?.score != null &&
                  newA?.score != null &&
                  Number(oldA.score) !== Number(newA.score);
                if (hChanged || aChanged) {
                  leagueChanges[g.fixtureId] = {
                    home: hChanged || undefined,
                    away: aChanged || undefined,
                  };
                }
              }
              triggerScoreFlash(leagueChanges);
              return fxRes.allGames;
            });
          })
          .catch(() => {});
      }
    };

    const timer = window.setInterval(pollOnce, 20000);
    const onVisibility = () => {
      if (
        !document.hidden &&
        Date.now() - lastGameDayFetchRef.current > 15000
      ) {
        pollOnce();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    screen,
    hasLiveInGameDay,
    hasLiveInCurrentLeague,
    refreshGameDay,
    effectiveWebsiteId,
    activeSeasonOverride,
    league.seasonId,
    triggerScoreFlash,
  ]);

  const scopedStandings = useMemo(() => {
    const targetWid = activeWebsiteOverride || league.websiteId;
    if (gamesContext.websiteId !== targetWid) return [];
    return standings;
  }, [standings, gamesContext.websiteId, activeWebsiteOverride, league.websiteId]);

  const localSearchSlice = useMemo(
    () =>
      buildLocalLeagueDirectorySlice({
        league,
        games: scopedLeagueGames,
        standings: scopedStandings,
        personsCats: localPersonsByLeague[league.key],
        seasonId: activeSeasonId,
      }),
    [league, scopedLeagueGames, scopedStandings, localPersonsByLeague, activeSeasonId]
  );

  const mergedSearchDirectory = useMemo(
    () => mergeSearchDirectory(serverSearchDir, localSearchSlice),
    [serverSearchDir, localSearchSlice]
  );

  const prepareLeagueSwitch = useCallback(
    (nextLeagueKey: string) => {
      setSelectedPlayer(null);
      setShareCardTarget(null);
      if (nextLeagueKey !== leagueKey) {
        const nextLeague =
          LEAGUES.find((l) => l.key === nextLeagueKey) || DEFAULT_LEAGUE;
        setDetail(null);
        setResolvedSeasonId(nextLeague.seasonId || '');
        setGamesContext({ websiteId: '', seasonId: '' });
        setServerBaselineSnapshot(null);
      }
    },
    [leagueKey]
  );

  const handleSearchSelectTeam = useCallback(
    (team: IndexedTeam) => {
      prepareLeagueSwitch(team.leagueKey);
      commitRoute(
        {
          leagueKey: team.leagueKey,
          screen: 'team',
          entityId: team.id,
          teamTab: 'summary',
          fixtureId: team.leagueKey !== leagueKey ? null : routeRef.current.fixtureId,
          websiteOverride: null,
          seasonOverride: null,
        },
        'push'
      );
    },
    [prepareLeagueSwitch, commitRoute, leagueKey]
  );

  const handleSearchSelectPlayer = useCallback(
    (player: IndexedPlayer) => {
      prepareLeagueSwitch(player.leagueKey);
      commitRoute(
        {
          leagueKey: player.leagueKey,
          screen: 'person',
          personId: player.id,
          personTab: 'log',
          fixtureId: player.leagueKey !== leagueKey ? null : routeRef.current.fixtureId,
          websiteOverride: null,
          seasonOverride: null,
        },
        'push'
      );
    },
    [prepareLeagueSwitch, commitRoute, leagueKey]
  );

  const handleSearchSelectGame = useCallback(
    (game: IndexedGame) => {
      explicitMatchTabRef.current = false;
      prepareLeagueSwitch(game.leagueKey);
      commitRoute(
        {
          leagueKey: game.leagueKey,
          screen: 'match',
          fixtureId: game.id,
          matchTab: 'boxscore',
          websiteOverride: null,
          seasonOverride: null,
        },
        'push'
      );
    },
    [prepareLeagueSwitch, commitRoute]
  );

  const searchModalNode = (
    <GlobalSearchModal
      open={searchOpen}
      onClose={() => setSearchOpen(false)}
      activeLeague={league}
      directory={mergedSearchDirectory}
      directoryLoading={searchDirLoading}
      onSelectTeam={handleSearchSelectTeam}
      onSelectPlayer={handleSearchSelectPlayer}
      onSelectGame={handleSearchSelectGame}
    />
  );

  if (isMatchupScreen && activeFixtureId) {
    return (
      <div className="app-shell scouting-shell matchup-shell">
        <MatchupScoutingView
          key={`${effectiveWebsiteId}:${activeSeasonOverride || league.seasonId || ''}:${activeFixtureId}`}
          leagueKey={league.key}
          websiteId={effectiveWebsiteId}
          seasonId={activeSeasonOverride || league.seasonId}
          leagueName={league.name}
          leagueShortName={league.shortName}
          fixtureId={activeFixtureId}
          selectedTeamId={activeEntityId}
          serverBaselineSnapshot={serverBaselineSnapshot}
          onSelectTeam={(entityId, seasonId) => commitRoute({ entityId, seasonOverride: seasonId }, 'replace')}
          onBack={handleCloseMatchup}
          onOpenTeamScouting={(entityId, seasonId) => commitRoute({
            screen: 'scouting', entityId, seasonOverride: seasonId, scoutingMode: 'hex', scoutingMetric: 'vsAvg',
          }, 'push')}
          onOpenPerson={(personId, seasonId) => commitRoute({
            screen: 'person', personId, seasonOverride: seasonId, personTab: 'log',
          }, 'push')}
          onOpenEvidence={(fixtureId, seasonId) => {
            explicitMatchTabRef.current = true;
            commitRoute({ screen: 'match', fixtureId, seasonOverride: seasonId, matchTab: 'shotchart' }, 'push');
          }}
          onMetaChange={setMetaOverride}
        />
        {searchModalNode}
      </div>
    );
  }

  return (
    <div className={`app-shell ${screen === 'scouting' ? 'scouting-shell' : ''}`}>
      <TopHeader
        league={league}
        onLeagueChange={handleLeagueChange}
        games={games}
        activeFixtureId={activeFixtureId}
        onSelectGame={handleSelectGame}
        onBackToGames={() => {
          if (screen === 'team' || screen === 'person' || screen === 'scouting') {
            handlePopBack();
          } else {
            commitRoute({ screen: 'games' }, 'push');
          }
        }}
        onOpenSearch={() => setSearchOpen(true)}
        showStrip={screen === 'match'}
      />

      {screen === 'games' && (
        <GamesBrowserView
          league={league}
          games={games}
          loading={gamesLoading}
          activeFixtureId={activeFixtureId}
          standingsByEntity={standingsByEntity}
          highlightVideos={youtubeHighlights?.videos}
          gameDaySnapshot={gameDaySnapshot}
          gameDayLoading={gameDayLoading}
          scoreFlashes={scoreFlashes}
          onRefreshGameDay={() => refreshGameDay({ fresh: true })}
          getCachedDetail={(fixtureId, websiteId) =>
            detailCacheRef.current[`${websiteId || effectiveWebsiteId}:${fixtureId}`] ||
            null
          }
          onLoadFixturePreview={(fixtureId, websiteId) =>
            loadFixturePreview(fixtureId, websiteId || effectiveWebsiteId)
          }
          onSelectGame={(fixtureId, targetLeagueKey) => {
            if (targetLeagueKey && targetLeagueKey !== leagueKey) {
              explicitMatchTabRef.current = false;
              prepareLeagueSwitch(targetLeagueKey);
              commitRoute(
                {
                  leagueKey: targetLeagueKey,
                  screen: 'match',
                  fixtureId,
                  matchTab: 'boxscore',
                  websiteOverride: null,
                  seasonOverride: null,
                },
                'push'
              );
            } else {
              handleSelectGame(fixtureId);
            }
          }}
          onOpenPerson={(personId, targetLeagueKey) => {
            if (targetLeagueKey && targetLeagueKey !== leagueKey) {
              prepareLeagueSwitch(targetLeagueKey);
              commitRoute(
                {
                  leagueKey: targetLeagueKey,
                  screen: 'person',
                  personId,
                  personTab: 'log',
                  fixtureId: null,
                  websiteOverride: null,
                  seasonOverride: null,
                },
                'push'
              );
            } else {
              handleOpenPerson(personId);
            }
          }}
          onSwitchLeague={handleLeagueChange}
        />
      )}

      {screen === 'standings' && (
        <StandingsView
          league={league}
          rows={standings}
          loading={standingsLoading}
          seasonId={activeSeasonId}
          serverBaselineSnapshot={serverBaselineSnapshot}
          onOpenTeam={handleOpenTeam}
        />
      )}

      {screen === 'leaders' && (
        <LeadersView
          league={league}
          seasonId={activeSeasonId}
          onOpenPerson={handleOpenPerson}
          onOpenTeam={handleOpenTeam}
        />
      )}

      {screen === 'team' && activeEntityId && (
        <TeamDetailView
          websiteId={effectiveWebsiteId}
          entityId={activeEntityId}
          seasonId={activeSeasonId}
          leagueShortName={league.shortName}
          standingRow={standingsByEntity[activeEntityId]}
          leagueTeams={leagueTeams}
          serverBaselineSnapshot={serverBaselineSnapshot}
          highlightVideos={youtubeHighlights?.videos}
          initialTab={teamTab}
          onTabChange={(nextTab) => commitRoute({ teamTab: nextTab }, 'replace')}
          onMetaChange={setMetaOverride}
          onSelectGame={handleSelectGame}
          onOpenMatchup={handleOpenMatchup}
          onOpenPerson={handleOpenPerson}
          onOpenScouting={() => handleOpenScouting(activeEntityId)}
          onSwitchTeam={(nextId) => commitRoute({ entityId: nextId }, 'push')}
          onBack={handlePopBack}
        />
      )}

      {screen === 'scouting' && activeEntityId && (
        <TeamScoutingView
          leagueKey={league.key}
          websiteId={effectiveWebsiteId}
          entityId={activeEntityId}
          seasonId={activeSeasonId}
          leagueShortName={league.shortName}
          standingRow={standingsByEntity[activeEntityId]}
          leagueGames={scopedLeagueGames}
          leagueGamesSeasonId={gamesContext.seasonId || undefined}
          leagueTeams={leagueTeams}
          serverBaselineSnapshot={serverBaselineSnapshot}
          initialMode={scoutingMode}
          initialMetric={scoutingMetric}
          onViewChange={(mode, metric) =>
            commitRoute({ scoutingMode: mode, scoutingMetric: metric }, 'replace')
          }
          onMetaChange={setMetaOverride}
          onOpenPerson={handleOpenPerson}
          onSwitchTeam={(nextId) => commitRoute({ entityId: nextId }, 'push')}
          onBack={() =>
            commitRoute(
              { screen: 'team', entityId: activeEntityId, teamTab: 'summary' },
              'push'
            )
          }
        />
      )}

      {screen === 'person' && activePersonId && (
        <PersonDetailView
          leagueKey={league.key}
          websiteId={effectiveWebsiteId}
          personId={activePersonId}
          seasonId={activeSeasonId}
          leagueShortName={league.shortName}
          games={scopedLeagueGames}
          leagueGamesSeasonId={gamesContext.seasonId || undefined}
          serverBaselineSnapshot={serverBaselineSnapshot}
          initialTab={personTab}
          onTabChange={(nextTab) => commitRoute({ personTab: nextTab }, 'replace')}
          onMetaChange={setMetaOverride}
          onOpenTeam={handleOpenTeam}
          onSelectGame={handleSelectGame}
          onSwitchPerson={(nextId) => {
            if (nextId === activePersonId) return;
            commitRoute(
              { screen: 'person', personId: nextId, personTab: routeRef.current.personTab },
              'push'
            );
          }}
          onBack={handlePopBack}
        />
      )}

      {screen === 'match' && (
        <>
          <ScoreboardHero
            detail={activeDetail}
            summary={activeSummary}
            leagueName={league.name}
            standingsByEntity={standingsByEntity}
            onOpenTeam={handleOpenTeam}
            onShareFinalCard={() => {
              ensurePbp();
              setFinalShareOpen(true);
            }}
          />

          <div className="tabs-bar" role="tablist">
            {(
              [
                ['gamecast', msg('Gamecast', 'Übersicht')],
                ['boxscore', msg('Box Score', 'Boxscore')],
                ['pbp', 'Play-by-Play'],
                ['teamstats', msg('Team Stats', 'Team-Stats')],
                ['shotchart', msg('Shot Chart', 'Wurfkarte')],
              ] as Array<[MatchTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={matchTab === id}
                className={`tab-btn ${matchTab === id ? 'active' : ''}`}
                onClick={() => {
                  explicitMatchTabRef.current = true;
                  commitRoute({ matchTab: id }, 'replace');
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {detailError && detailError.fixtureId === activeFixtureId && !activeDetail && (
            <div className="section-stack">
              <div className="card" style={{ borderColor: 'rgba(248, 113, 113, 0.4)' }}>
                <div style={{ fontWeight: 700, marginBottom: 4, color: '#f87171' }}>
                  {msg('Failed to load game', 'Spiel konnte nicht geladen werden')}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 10 }}>
                  {detailError.message}
                </div>
                <button type="button" className="secondary-btn" onClick={handleRefresh}>
                  {msg('Retry', 'Erneut versuchen')}
                </button>
              </div>
            </div>
          )}

          {!activeDetail && !(detailError && detailError.fixtureId === activeFixtureId) && (
            <MatchContentSkeleton tab={matchTab} />
          )}

          {activeDetail && (
            <>
              {matchTab === 'gamecast' && (
                <GamecastView
                  key={activeDetail.fixture.fixtureId}
                  detail={activeDetail}
                  pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
                  pbpLoading={pbpLoading}
                  highlightVideos={youtubeHighlights?.videos}
                  onEnsurePbp={ensurePbp}
                  standingsByEntity={standingsByEntity}
                  latestFinishedGameId={latestFinishedGameId}
                  onJumpToGame={handleSelectGame}
                  onOpenMatchup={
                    activeDetail.fixture.fixtureId === activeFixtureId
                      ? () => handleOpenMatchup(activeDetail.fixture.fixtureId)
                      : undefined
                  }
                  onSwitchTab={(t) => {
                    explicitMatchTabRef.current = true;
                    commitRoute({ matchTab: t }, 'replace');
                  }}
                  onSelectPlayer={(player, team) => setSelectedPlayer({ player, team })}
                  onShareGameCard={handleOpenShareCard}
                  onOpenTeam={handleOpenTeam}
                />
              )}

              {matchTab === 'boxscore' && (
                <BoxScoreView
                  detail={activeDetail}
                  pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
                  onSelectPlayer={(player, team) => setSelectedPlayer({ player, team })}
                  onQuickShareCard={handleOpenShareCard}
                  onOpenTeam={handleOpenTeam}
                />
              )}

              {matchTab === 'pbp' && (
                <PlayByPlayView
                  detail={activeDetail}
                  pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
                  loading={pbpLoading}
                  onSelectPlayer={(player, team) => setSelectedPlayer({ player, team })}
                />
              )}

              {matchTab === 'teamstats' && (
                <TeamStatsView
                  detail={activeDetail}
                  analysisDetail={
                    activeFixtureId ? analysisCache[activeFixtureId] || null : null
                  }
                  pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
                  onEnsurePbp={ensurePbp}
                  onSelectPlayer={(player, team) => setSelectedPlayer({ player, team })}
                />
              )}

              {matchTab === 'shotchart' && (
                <ShotChartView
                  key={activeDetail.fixture.fixtureId}
                  pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
                  loading={pbpLoading}
                  websiteId={effectiveWebsiteId}
                  seasonId={activeSeasonId}
                  leagueGames={scopedLeagueGames}
                  leagueShortName={league.shortName}
                  serverBaselineSnapshot={serverBaselineSnapshot}
                />
              )}
            </>
          )}
        </>
      )}

      {screen !== 'scouting' && (
        <BottomNav
          screen={screen}
          onChangeScreen={handleChangeBottomScreen}
        />
      )}

      <PlayerSheet
        player={selectedPlayer?.player || null}
        team={selectedPlayer?.team || null}
        fixtureDetail={activeDetail}
        pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
        pbpLoading={pbpLoading}
        suppressEscape={Boolean(shareCardTarget) || finalShareOpen || searchOpen}
        onEnsurePbp={ensurePbp}
        onShareGameCard={handleOpenShareCard}
        onOpenPersonProfile={handleOpenPerson}
        onClose={() => setSelectedPlayer(null)}
      />

      <FinalScoreShareModal
        open={finalShareOpen && screen === 'match'}
        detail={activeDetail}
        summary={activeSummary}
        pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
        pbpLoading={pbpLoading}
        onEnsurePbp={ensurePbp}
        standingsByEntity={standingsByEntity}
        leagueName={league.name}
        onClose={() => setFinalShareOpen(false)}
      />

      <GameShareCardModal
        player={shareCardTarget?.player || null}
        team={shareCardTarget?.team || null}
        fixtureDetail={activeDetail}
        pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
        pbpLoading={pbpLoading}
        onEnsurePbp={ensurePbp}
        variant={shareCardTarget?.variant}
        suggestionReason={shareCardTarget?.suggestionReason}
        leagueName={league.name}
        leagueShortName={league.shortName}
        leagueBaseline={matchLeagueBaseline}
        onClose={() => setShareCardTarget(null)}
      />

      {searchModalNode}
    </div>
  );
}

export default App;
