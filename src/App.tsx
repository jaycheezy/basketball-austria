import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  fetchFixtureDetail,
  fetchLeagueFixtures,
  fetchStandings,
  isGameFinished,
  isGameLive,
  parseBasketballAustriaInput,
  type DecodedWidgetState,
} from './api';
import { BottomNav, type MainScreen } from './components/BottomNav';
import { BoxScoreView } from './components/BoxScoreView';
import { GamecastView } from './components/GamecastView';
import { GamesBrowserView } from './components/GamesBrowserView';
import { LeadersView } from './components/LeadersView';
import { PersonDetailView } from './components/PersonDetailView';
import { PlayByPlayView } from './components/PlayByPlayView';
import { PlayerSheet } from './components/PlayerSheet';
import { ScoreboardHero } from './components/ScoreboardHero';
import { ShotChartView } from './components/ShotChartView';
import { StandingsView } from './components/StandingsView';
import { TeamDetailView } from './components/TeamDetailView';
import { TeamStatsView } from './components/TeamStatsView';
import { TopHeader } from './components/TopHeader';
import { UrlModal } from './components/UrlModal';
import { DEFAULT_LEAGUE, LEAGUES } from './leagues';
import type {
  Competitor,
  FixtureDetailData,
  FixtureSummary,
  PlayerBoxRow,
  StandingRow,
} from './types';

type MatchTab = 'gamecast' | 'boxscore' | 'pbp' | 'teamstats' | 'shotchart';

interface HistoryEntry {
  screen: MainScreen;
  entityId?: string | null;
  personId?: string | null;
}

function readInitialRoute(): {
  leagueKey: string;
  fixtureId: string | null;
  entityId: string | null;
  personId: string | null;
  initialScreen: MainScreen;
  tab: MatchTab | null;
} {
  const qs = new URLSearchParams(window.location.search);
  const leagueParam = qs.get('league');
  const validLeague = LEAGUES.find((l) => l.key === leagueParam)?.key || DEFAULT_LEAGUE.key;

  const decoded = parseBasketballAustriaInput(window.location.search);
  if (decoded?.fixtureId) {
    let tab: MatchTab | null = null;
    if (decoded.sub === 'pbp') tab = 'pbp';
    else if (decoded.sub === 'analysis') tab = 'teamstats';
    else if (decoded.sub === 'shot_chart') tab = 'shotchart';
    else if (decoded.sub === 'statistics') tab = 'boxscore';
    return {
      leagueKey: validLeague,
      fixtureId: decoded.fixtureId,
      entityId: null,
      personId: null,
      initialScreen: 'match',
      tab,
    };
  }
  if (decoded?.entityId) {
    return {
      leagueKey: validLeague,
      fixtureId: null,
      entityId: decoded.entityId,
      personId: null,
      initialScreen: 'team',
      tab: null,
    };
  }
  if (decoded?.personId) {
    return {
      leagueKey: validLeague,
      fixtureId: null,
      entityId: null,
      personId: decoded.personId,
      initialScreen: 'person',
      tab: null,
    };
  }

  return {
    leagueKey: validLeague,
    fixtureId: qs.get('fixtureId'),
    entityId: null,
    personId: null,
    initialScreen: 'match',
    tab: null,
  };
}

export function App() {
  const initial = useMemo(() => readInitialRoute(), []);

  const [leagueKey, setLeagueKey] = useState<string>(initial.leagueKey);
  const [screen, setScreen] = useState<MainScreen>(initial.initialScreen);
  const [, setNavStack] = useState<HistoryEntry[]>([]);
  const [matchTab, setMatchTab] = useState<MatchTab>(initial.tab || 'boxscore');

  const [games, setGames] = useState<FixtureSummary[]>([]);
  const [resolvedSeasonId, setResolvedSeasonId] = useState<string>('');
  const [gamesLoading, setGamesLoading] = useState(false);

  const [standings, setStandings] = useState<StandingRow[]>([]);
  const [standingsLoading, setStandingsLoading] = useState(false);

  const [activeFixtureId, setActiveFixtureId] = useState<string | null>(initial.fixtureId);
  const [activeEntityId, setActiveEntityId] = useState<string | null>(initial.entityId);
  const [activePersonId, setActivePersonId] = useState<string | null>(initial.personId);
  const [activeWebsiteOverride, setActiveWebsiteOverride] = useState<string | null>(null);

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
    detail?.seasonId || resolvedSeasonId || league.seasonId || undefined;

  const standingsByEntity = useMemo(() => {
    const map: Record<string, StandingRow> = {};
    for (const r of standings) {
      map[r.team.entityId] = r;
    }
    return map;
  }, [standings]);

  const latestFinishedGameId = useMemo(() => {
    const done = games.filter((g) => isGameFinished(g.status?.value));
    return done[done.length - 1]?.fixtureId;
  }, [games]);

  const loadLeagueData = useCallback(
    async (targetLeagueKey: string, autoPickGame: boolean) => {
      const cfg = LEAGUES.find((l) => l.key === targetLeagueKey) || DEFAULT_LEAGUE;
      setGamesLoading(true);
      setStandingsLoading(true);

      try {
        const [fxRes, stRes] = await Promise.all([
          fetchLeagueFixtures(cfg.websiteId, cfg.seasonId),
          cfg.hasStandings
            ? fetchStandings(cfg.websiteId, cfg.seasonId).catch(() => [])
            : Promise.resolve([]),
        ]);

        setGames(fxRes.allGames);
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
    loadLeagueData(leagueKey, !activeFixtureId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueKey]);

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
          !hasPlayerStats &&
          !isGameFinished(data.fixture.status) &&
          !isGameLive(data.fixture.status)
        ) {
          setMatchTab('gamecast');
        } else {
          setMatchTab((prev) => (prev === 'gamecast' ? 'boxscore' : prev));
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
    if (!activeFixtureId) return;
    const wid = activeWebsiteOverride || league.websiteId;
    loadFixture(activeFixtureId, wid);

    const url = new URL(window.location.href);
    url.searchParams.delete('~w');
    url.searchParams.set('league', league.key);
    url.searchParams.set('fixtureId', activeFixtureId);
    window.history.replaceState({}, '', url.toString());
  }, [activeFixtureId, activeWebsiteOverride, league.key, league.websiteId, loadFixture]);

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
    if (matchTab !== 'pbp' && matchTab !== 'shotchart') return;
    ensurePbp();
  }, [matchTab, ensurePbp]);

  useEffect(() => {
    if (!activeFixtureId || matchTab !== 'teamstats') return;
    if (analysisCache[activeFixtureId]) return;

    const wid = activeWebsiteOverride || league.websiteId;
    fetchFixtureDetail(wid, activeFixtureId, 'analysis')
      .then((res) => {
        setAnalysisCache((prev) => ({ ...prev, [activeFixtureId]: res }));
      })
      .catch(() => {});
  }, [activeFixtureId, matchTab, analysisCache, activeWebsiteOverride, league.websiteId]);

  useEffect(() => {
    if (!detail || !activeFixtureId || !isGameLive(detail.fixture.status)) return;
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
  }, [detail, activeFixtureId, activeWebsiteOverride, league.websiteId, matchTab]);

  const pushHistory = () => {
    setNavStack((prev) => [
      ...prev.slice(-8),
      { screen, entityId: activeEntityId, personId: activePersonId },
    ]);
  };

  const handlePopBack = () => {
    setNavStack((prev) => {
      if (!prev.length) {
        setScreen('match');
        return [];
      }
      const last = prev[prev.length - 1];
      setActiveEntityId(last.entityId ?? null);
      setActivePersonId(last.personId ?? null);
      setScreen(last.screen);
      return prev.slice(0, -1);
    });
  };

  const handleSelectGame = (fixtureId: string) => {
    setNavStack([]);
    setActiveWebsiteOverride(null);
    setActiveFixtureId(fixtureId);
    setScreen('match');
  };

  const handleOpenTeam = (entityId: string) => {
    if (screen === 'team' && activeEntityId === entityId) return;
    pushHistory();
    setActiveEntityId(entityId);
    setScreen('team');
  };

  const handleOpenPerson = (personId: string) => {
    if (screen === 'person' && activePersonId === personId) return;
    pushHistory();
    setActivePersonId(personId);
    setScreen('person');
  };

  const handleChangeBottomScreen = (next: MainScreen) => {
    setNavStack([]);
    setScreen(next);
  };

  const handleLeagueChange = (newKey: string) => {
    setNavStack([]);
    setLeagueKey(newKey);
    setActiveWebsiteOverride(null);
    setActiveFixtureId(null);
    setActiveEntityId(null);
    setActivePersonId(null);
    setDetail(null);
    setScreen('games');
  };

  const handleLoadDecodedUrl = (decoded: DecodedWidgetState) => {
    setNavStack([]);
    setActiveWebsiteOverride('236');
    if (decoded.fixtureId) {
      setActiveFixtureId(decoded.fixtureId);
      setScreen('match');
      if (decoded.sub === 'pbp') setMatchTab('pbp');
      else if (decoded.sub === 'analysis') setMatchTab('teamstats');
      else if (decoded.sub === 'shot_chart') setMatchTab('shotchart');
      else setMatchTab('boxscore');
      return;
    }
    if (decoded.entityId) {
      setActiveEntityId(decoded.entityId);
      setScreen('team');
      return;
    }
    if (decoded.personId) {
      setActivePersonId(decoded.personId);
      setScreen('person');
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
      loadLeagueData(leagueKey, false);
    }
  };

  const effectiveWebsiteId = activeWebsiteOverride || league.websiteId;

  return (
    <div className="app-shell">
      <TopHeader
        league={league}
        onLeagueChange={handleLeagueChange}
        games={games}
        activeFixtureId={activeFixtureId}
        activeDetailFixture={detail?.fixture}
        onSelectGame={handleSelectGame}
        onBackToGames={() => {
          if (screen === 'team' || screen === 'person') handlePopBack();
          else setScreen('games');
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
          onSelectGame={handleSelectGame}
          onOpenPerson={handleOpenPerson}
          onBack={handlePopBack}
        />
      )}

      {screen === 'person' && activePersonId && (
        <PersonDetailView
          websiteId={effectiveWebsiteId}
          personId={activePersonId}
          seasonId={activeSeasonId}
          games={games}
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
                    onClick={() => setMatchTab(id)}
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
                  onSwitchTab={(t) => setMatchTab(t)}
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
                />
              )}
            </>
          )}
        </>
      )}

      <BottomNav
        screen={screen}
        onChangeScreen={handleChangeBottomScreen}
        onOpenUrlModal={() => setUrlModalOpen(true)}
      />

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
