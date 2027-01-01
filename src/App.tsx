import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchFixtureDetail,
  fetchLeagueFixtures,
  fetchStandings,
  isGameFinished,
  isGameLive,
  type DecodedWidgetState,
} from './api';
import { BottomNav, type MainScreen } from './components/BottomNav';
import { BoxScoreView } from './components/BoxScoreView';
import { type ShotMetric, type ShotPlotMode } from './components/CourtShotPlot';
import { GamecastView } from './components/GamecastView';
import { MatchupScoutingView } from './components/MatchupScoutingView';
import { GamesBrowserView } from './components/GamesBrowserView';
import { LeadersView } from './components/LeadersView';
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
import { UrlModal } from './components/UrlModal';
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
  fetchServerLeagueBaselineSnapshot,
  readCachedBaselineSnapshot,
} from './seasonShots';
import type { LeagueBaselineSnapshot } from './shotZones';
import type {
  Competitor,
  FixtureDetailData,
  FixtureSummary,
  LeagueTeamOption,
  PlayerBoxRow,
  StandingRow,
} from './types';

export function App() {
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
  const [gamesLoading, setGamesLoading] = useState(false);

  const [standings, setStandings] = useState<StandingRow[]>([]);
  const [standingsLoading, setStandingsLoading] = useState(false);
  const [serverBaselineSnapshot, setServerBaselineSnapshot] =
    useState<LeagueBaselineSnapshot | null>(null);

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
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [pbpCache, setPbpCache] = useState<Record<string, FixtureDetailData>>({});
  const [pbpLoading, setPbpLoading] = useState(false);
  const [analysisCache, setAnalysisCache] = useState<Record<string, FixtureDetailData>>({});

  const [selectedPlayer, setSelectedPlayer] = useState<{
    player: PlayerBoxRow;
    team: Competitor;
  } | null>(null);
  const [urlModalOpen, setUrlModalOpen] = useState(false);

  const league = useMemo(
    () => LEAGUES.find((l) => l.key === leagueKey) || DEFAULT_LEAGUE,
    [leagueKey]
  );

  const activeSeasonId =
    activeSeasonOverride || detail?.seasonId || resolvedSeasonId || league.seasonId || undefined;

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
      const cfg = LEAGUES.find((l) => l.key === targetLeagueKey) || DEFAULT_LEAGUE;
      const targetWebsiteId = websiteOverride || cfg.websiteId;
      const targetSeasonId = seasonOverride || cfg.seasonId;
      setGamesLoading(true);
      setStandingsLoading(true);
      setGames([]);
      setGamesContext({ websiteId: '', seasonId: '' });

      try {
        const [fxRes, stRes] = await Promise.all([
          fetchLeagueFixtures(targetWebsiteId, targetSeasonId),
          cfg.hasStandings
            ? fetchStandings(targetWebsiteId, targetSeasonId).catch(() => [])
            : Promise.resolve([]),
        ]);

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
        setGames([]);
        setStandings([]);
      } finally {
        setGamesLoading(false);
        setStandingsLoading(false);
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
    const cached =
      readCachedBaselineSnapshot(effectiveWebsiteIdForBaseline, activeSeasonId) ||
      readCachedBaselineSnapshot(effectiveWebsiteIdForBaseline, undefined);
    setServerBaselineSnapshot(cached);

    fetchServerLeagueBaselineSnapshot({
      leagueKey: league.key,
      websiteId: effectiveWebsiteIdForBaseline,
      seasonId: activeSeasonId,
    }).then((snap) => {
      if (active && snap) {
        setServerBaselineSnapshot(snap);
      }
    });

    return () => {
      active = false;
    };
  }, [league.key, effectiveWebsiteIdForBaseline, activeSeasonId, isMatchupScreen]);

  const loadFixture = useCallback(
    async (fixtureId: string, websiteId: string) => {
      setDetailLoading(true);
      setDetailError(null);
      try {
        const data = await fetchFixtureDetail(websiteId, fixtureId, 'statistics');
        setDetail(data);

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
      } catch (err) {
        setDetailError(err instanceof Error ? err.message : 'Failed to load game data');
      } finally {
        setDetailLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (isMatchupScreen || !activeFixtureId) return;
    const wid = activeWebsiteOverride || league.websiteId;
    loadFixture(activeFixtureId, wid);
  }, [activeFixtureId, activeWebsiteOverride, league.websiteId, loadFixture, isMatchupScreen]);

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
        detail,
        standingRow: activeStandingRow,
        override: metaOverride,
      }),
    [canonicalPath, currentRoute, league, detail, activeStandingRow, metaOverride]
  );

  useEffect(() => {
    applyDocumentMetadata(pageMeta);
  }, [pageMeta]);

  const ensurePbp = useCallback(() => {
    if (!activeFixtureId || pbpCache[activeFixtureId] || pbpLoading) return;
    const wid = activeWebsiteOverride || league.websiteId;
    setPbpLoading(true);
    fetchFixtureDetail(wid, activeFixtureId, 'pbp')
      .then((res) => {
        setPbpCache((prev) => ({ ...prev, [activeFixtureId]: res }));
      })
      .catch(() => {})
      .finally(() => setPbpLoading(false));
  }, [activeFixtureId, pbpCache, pbpLoading, activeWebsiteOverride, league.websiteId]);

  useEffect(() => {
    if (isMatchupScreen || (matchTab !== 'pbp' && matchTab !== 'shotchart')) return;
    ensurePbp();
  }, [matchTab, ensurePbp, isMatchupScreen]);

  useEffect(() => {
    if (isMatchupScreen || !activeFixtureId || matchTab !== 'teamstats') return;
    if (analysisCache[activeFixtureId]) return;

    const wid = activeWebsiteOverride || league.websiteId;
    fetchFixtureDetail(wid, activeFixtureId, 'analysis')
      .then((res) => {
        setAnalysisCache((prev) => ({ ...prev, [activeFixtureId]: res }));
      })
      .catch(() => {});
  }, [activeFixtureId, matchTab, analysisCache, activeWebsiteOverride, league.websiteId, isMatchupScreen]);

  useEffect(() => {
    if (isMatchupScreen || !detail || !activeFixtureId || !isGameLive(detail.fixture.status)) return;
    const wid = activeWebsiteOverride || league.websiteId;
    const timer = window.setInterval(() => {
      fetchFixtureDetail(wid, activeFixtureId, 'statistics')
        .then((d) => setDetail(d))
        .catch(() => {});
      if (matchTab === 'pbp' || matchTab === 'shotchart') {
        fetchFixtureDetail(wid, activeFixtureId, 'pbp')
          .then((res) => setPbpCache((prev) => ({ ...prev, [activeFixtureId]: res })))
          .catch(() => {});
      }
    }, 20000);
    return () => window.clearInterval(timer);
  }, [detail, activeFixtureId, activeWebsiteOverride, league.websiteId, matchTab, isMatchupScreen]);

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
    setDetail(null);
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

  const handleLoadDecodedUrl = (decoded: DecodedWidgetState) => {
    const widOverride = decoded.seasonId ? '236' : activeWebsiteOverride;
    const seasonOvr = decoded.seasonId || null;

    if (decoded.fixtureId) {
      let nextTab: MatchTab = 'boxscore';
      if (decoded.sub === 'pbp') nextTab = 'pbp';
      else if (decoded.sub === 'analysis') nextTab = 'teamstats';
      else if (decoded.sub === 'shot_chart') nextTab = 'shotchart';
      explicitMatchTabRef.current = nextTab !== 'boxscore';
      commitRoute(
        {
          screen: 'match',
          fixtureId: decoded.fixtureId,
          matchTab: nextTab,
          websiteOverride: widOverride,
          seasonOverride: seasonOvr,
        },
        'push'
      );
      return;
    }
    if (decoded.entityId) {
      const nextTeamTab: TeamTab =
        decoded.sub === 'roster' || decoded.sub === 'fixtures' || decoded.sub === 'statistics'
          ? decoded.sub
          : 'summary';
      commitRoute(
        {
          screen: 'team',
          entityId: decoded.entityId,
          teamTab: nextTeamTab,
          websiteOverride: widOverride,
          seasonOverride: seasonOvr,
        },
        'push'
      );
      return;
    }
    if (decoded.personId) {
      const nextPersonTab: PersonTab =
        decoded.sub === 'statistics' ? 'statistics' : 'log';
      commitRoute(
        {
          screen: 'person',
          personId: decoded.personId,
          personTab: nextPersonTab,
          websiteOverride: widOverride,
          seasonOverride: seasonOvr,
        },
        'push'
      );
    }
  };

  const handleRefresh = () => {
    if (screen === 'match' && activeFixtureId) {
      const wid = activeWebsiteOverride || league.websiteId;
      loadFixture(activeFixtureId, wid);
      if (matchTab === 'pbp' || matchTab === 'shotchart' || matchTab === 'gamecast') {
        fetchFixtureDetail(wid, activeFixtureId, 'pbp')
          .then((res) => setPbpCache((prev) => ({ ...prev, [activeFixtureId]: res })))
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

  const effectiveWebsiteId = activeWebsiteOverride || league.websiteId;

  if (isMatchupScreen && activeFixtureId) {
    return (
      <div className="app-shell scouting-shell matchup-shell">
        <MatchupScoutingView
          key={`${effectiveWebsiteId}:${activeSeasonOverride || league.seasonId || ''}:${activeFixtureId}`}
          websiteId={effectiveWebsiteId}
          seasonId={activeSeasonOverride || league.seasonId}
          leagueName={league.name}
          leagueShortName={league.shortName}
          fixtureId={activeFixtureId}
          selectedTeamId={activeEntityId}
          onSelectTeam={(entityId) => commitRoute({ entityId }, 'replace')}
          onBack={handleCloseMatchup}
          onOpenTeamScouting={(entityId, seasonId) => commitRoute({
            screen: 'scouting', entityId, seasonOverride: seasonId, scoutingMode: 'hex', scoutingMetric: 'vsAvg',
          }, 'push')}
          onOpenEvidence={(fixtureId, seasonId) => {
            explicitMatchTabRef.current = true;
            commitRoute({ screen: 'match', fixtureId, seasonOverride: seasonId, matchTab: 'shotchart' }, 'push');
          }}
          onMetaChange={setMetaOverride}
        />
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
        activeDetailFixture={detail?.fixture}
        shareMeta={{
          title: pageMeta.shareTitle,
          text: pageMeta.shareText,
          url: pageMeta.canonicalUrl,
        }}
        onSelectGame={handleSelectGame}
        onBackToGames={() => {
          if (screen === 'team' || screen === 'person' || screen === 'scouting') {
            handlePopBack();
          } else {
            commitRoute({ screen: 'games' }, 'push');
          }
        }}
        onOpenUrlModal={() => setUrlModalOpen(true)}
        onRefresh={handleRefresh}
        isRefreshing={detailLoading || gamesLoading || pbpLoading}
        showStrip={screen === 'match'}
      />

      {screen === 'games' && (
        <GamesBrowserView
          league={league}
          games={games}
          loading={gamesLoading}
          activeFixtureId={activeFixtureId}
          standingsByEntity={standingsByEntity}
          onSelectGame={handleSelectGame}
        />
      )}

      {screen === 'standings' && (
        <StandingsView
          league={league}
          rows={standings}
          loading={standingsLoading}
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
          standingRow={standingsByEntity[activeEntityId]}
          leagueTeams={leagueTeams}
          initialTab={teamTab}
          onTabChange={(nextTab) => commitRoute({ teamTab: nextTab }, 'replace')}
          onMetaChange={setMetaOverride}
          onSelectGame={handleSelectGame}
          onOpenPerson={handleOpenPerson}
          onOpenScouting={() => handleOpenScouting(activeEntityId)}
          onOpenMatchup={(fixtureId) => handleOpenMatchup(fixtureId, activeEntityId)}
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
          onBack={handlePopBack}
        />
      )}

      {screen === 'match' && (
        <>
          {detailError && (
            <div className="section-stack">
              <div className="card" style={{ borderColor: 'rgba(248, 113, 113, 0.4)' }}>
                <div style={{ fontWeight: 700, marginBottom: 4, color: '#f87171' }}>
                  Failed to load game
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 10 }}>
                  {detailError}
                </div>
                <button type="button" className="secondary-btn" onClick={handleRefresh}>
                  Retry
                </button>
              </div>
            </div>
          )}

          {!detail && detailLoading && (
            <div className="section-stack">
              <div className="skeleton" style={{ height: 138 }} />
              <div className="skeleton" style={{ height: 42 }} />
              <div className="skeleton" style={{ height: 340 }} />
            </div>
          )}

          {detail && (
            <>
              <ScoreboardHero
                detail={detail}
                standingsByEntity={standingsByEntity}
                onOpenTeam={handleOpenTeam}
              />

              <div className="tabs-bar" role="tablist">
                {(
                  [
                    ['gamecast', 'Gamecast'],
                    ['boxscore', 'Box Score'],
                    ['pbp', 'Play-by-Play'],
                    ['teamstats', 'Team Stats'],
                    ['shotchart', 'Shot Chart'],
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

              {matchTab === 'gamecast' && (
                <GamecastView
                  key={detail.fixture.fixtureId}
                  detail={detail}
                  pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
                  pbpLoading={pbpLoading}
                  onEnsurePbp={ensurePbp}
                  standingsByEntity={standingsByEntity}
                  latestFinishedGameId={latestFinishedGameId}
                  onJumpToGame={handleSelectGame}
                  onOpenMatchup={detail.fixture.fixtureId === activeFixtureId ? () => handleOpenMatchup(detail.fixture.fixtureId) : undefined}
                  onSwitchTab={(t) => {
                    explicitMatchTabRef.current = true;
                    commitRoute({ matchTab: t }, 'replace');
                  }}
                  onSelectPlayer={(player, team) => setSelectedPlayer({ player, team })}
                  onOpenTeam={handleOpenTeam}
                />
              )}

              {matchTab === 'boxscore' && (
                <BoxScoreView
                  detail={detail}
                  onSelectPlayer={(player, team) => setSelectedPlayer({ player, team })}
                  onOpenTeam={handleOpenTeam}
                />
              )}

              {matchTab === 'pbp' && (
                <PlayByPlayView
                  pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
                  loading={pbpLoading}
                />
              )}

              {matchTab === 'teamstats' && (
                <TeamStatsView
                  detail={detail}
                  analysisDetail={
                    activeFixtureId ? analysisCache[activeFixtureId] || null : null
                  }
                />
              )}

              {matchTab === 'shotchart' && (
                <ShotChartView
                  pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
                  loading={pbpLoading}
                  websiteId={effectiveWebsiteId}
                  seasonId={activeSeasonId}
                  leagueGames={games}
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
          onOpenUrlModal={() => setUrlModalOpen(true)}
        />
      )}

      <PlayerSheet
        player={selectedPlayer?.player || null}
        team={selectedPlayer?.team || null}
        pbpDetail={activeFixtureId ? pbpCache[activeFixtureId] || null : null}
        pbpLoading={pbpLoading}
        onEnsurePbp={ensurePbp}
        onOpenPersonProfile={handleOpenPerson}
        onClose={() => setSelectedPlayer(null)}
      />

      <UrlModal
        open={urlModalOpen}
        onClose={() => setUrlModalOpen(false)}
        onLoadDecoded={handleLoadDecodedUrl}
      />
    </div>
  );
}

export default App;
