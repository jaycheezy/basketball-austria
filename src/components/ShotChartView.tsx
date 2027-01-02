import { useMemo, useState } from 'react';
import { formatPeriodShort, normalizeTeamGlowColor } from '../api';
import { localizeShotTypeLabel, useI18n } from '../i18n';
import {
  computeAssistCreation,
  computeShotTypeBreakdown,
} from '../pbpAnalytics';
import type { FixtureDetailData, FixtureSummary } from '../types';
import { CourtShotPlot, type ShotPlotMode } from './CourtShotPlot';
import { extractNormalizedShots, getCachedLeagueBaseline } from '../seasonShots';
import type { LeagueBaselineSnapshot } from '../shotZones';

interface ShotChartViewProps {
  pbpDetail: FixtureDetailData | null;
  loading: boolean;
  websiteId?: string;
  seasonId?: string;
  leagueGames?: FixtureSummary[];
  leagueShortName?: string;
  serverBaselineSnapshot?: LeagueBaselineSnapshot | null;
}

export function ShotChartView({
  pbpDetail,
  loading,
  websiteId,
  seasonId,
  leagueGames = [],
  leagueShortName,
  serverBaselineSnapshot,
}: ShotChartViewProps) {
  const [teamFilter, setTeamFilter] = useState<'all' | 'home' | 'away'>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'made'>('all');
  const [periodFilter, setPeriodFilter] = useState<number | 'all'>('all');
  const [playerFilter, setPlayerFilter] = useState<string>('all');
  const [plotMode, setPlotMode] = useState<ShotPlotMode>('dots');
  const { lang, msg } = useI18n();

  const home =
    pbpDetail?.fixture.competitors.find((c) => c.isHome) ||
    pbpDetail?.fixture.competitors[0];
  const away =
    pbpDetail?.fixture.competitors.find((c) => !c.isHome) ||
    pbpDetail?.fixture.competitors[1];

  const homeColor = normalizeTeamGlowColor(home?.colors?.primary, '#f97316');
  const awayColor = normalizeTeamGlowColor(away?.colors?.primary, '#38bdf8');

  const allShots = useMemo(() => extractNormalizedShots(pbpDetail), [pbpDetail]);
  const leagueBaseline = useMemo(
    () =>
      getCachedLeagueBaseline(leagueGames, {
        websiteId,
        seasonId,
        serverSnapshot: serverBaselineSnapshot,
      }),
    [leagueGames, websiteId, seasonId, serverBaselineSnapshot]
  );

  const periods = useMemo(() => {
    const ids = Array.from(new Set(allShots.map((s) => s.periodId))).sort((a, b) => a - b);
    return ids;
  }, [allShots]);

  const playersInShots = useMemo(() => {
    const map = new Map<string, { id: string; name: string; entityId: string }>();
    for (const s of allShots) {
      if (!s.personId) continue;
      if (teamFilter === 'home' && home && s.entityId !== home.entityId) continue;
      if (teamFilter === 'away' && away && s.entityId !== away.entityId) continue;
      if (!map.has(s.personId)) {
        map.set(s.personId, { id: s.personId, name: s.name, entityId: s.entityId });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [allShots, teamFilter, home, away]);

  const teamAndPeriodShots = useMemo(() => {
    return allShots.filter((s) => {
      if (teamFilter === 'home' && home && s.entityId !== home.entityId) return false;
      if (teamFilter === 'away' && away && s.entityId !== away.entityId) return false;
      if (periodFilter !== 'all' && s.periodId !== periodFilter) return false;
      return true;
    });
  }, [allShots, teamFilter, periodFilter, home, away]);

  // Keep all attempts (including misses) so FG%, PPS, heatmaps, and scouting insights always use the true denominator.
  // `outcomeFilter === 'made'` only hides missed markers visually in Dots mode.
  const attemptShots = useMemo(() => {
    if (playerFilter === 'all') return teamAndPeriodShots;
    return teamAndPeriodShots.filter((s) => s.personId === playerFilter);
  }, [teamAndPeriodShots, playerFilter]);

  const activeSubjectName = useMemo(() => {
    if (playerFilter !== 'all') {
      return playersInShots.find((p) => p.id === playerFilter)?.name;
    }
    if (teamFilter === 'home') return home?.name;
    if (teamFilter === 'away') return away?.name;
    return undefined;
  }, [playerFilter, playersInShots, teamFilter, home, away]);

  const shotTypes = useMemo(
    () => computeShotTypeBreakdown(attemptShots),
    [attemptShots]
  );

  const assistCreation = useMemo(
    () =>
      computeAssistCreation(pbpDetail, {
        entityId:
          teamFilter === 'home'
            ? home?.entityId
            : teamFilter === 'away'
            ? away?.entityId
            : undefined,
        personId: playerFilter !== 'all' ? playerFilter : undefined,
        periodId: periodFilter !== 'all' ? periodFilter : undefined,
      }),
    [pbpDetail, teamFilter, playerFilter, periodFilter, home, away]
  );

  if (loading && !pbpDetail) {
    return (
      <div className="section-stack">
        <div className="skeleton" style={{ height: 320 }} />
      </div>
    );
  }

  if (!allShots.length) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          {msg(
            'Shot coordinates are not available for this game yet.',
            'Für dieses Spiel sind noch keine Wurfkoordinaten verfügbar.'
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="section-stack">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button
          type="button"
          className={`pill-btn ${teamFilter === 'all' ? 'active' : ''}`}
          onClick={() => {
            setTeamFilter('all');
            setPlayerFilter('all');
          }}
        >
          {msg('Both Teams', 'Beide Teams')}
        </button>
        {home && (
          <button
            type="button"
            className={`pill-btn ${teamFilter === 'home' ? 'active' : ''}`}
            onClick={() => {
              setTeamFilter('home');
              setPlayerFilter('all');
            }}
          >
            {home.code || home.name}
          </button>
        )}
        {away && (
          <button
            type="button"
            className={`pill-btn ${teamFilter === 'away' ? 'active' : ''}`}
            onClick={() => {
              setTeamFilter('away');
              setPlayerFilter('all');
            }}
          >
            {away.code || away.name}
          </button>
        )}
        <button
          type="button"
          className={`pill-btn ${outcomeFilter === 'made' && plotMode === 'dots' ? 'active' : ''}`}
          disabled={plotMode !== 'dots'}
          style={plotMode !== 'dots' ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
          title={
            plotMode === 'dots'
              ? 'Hide missed dot markers (rates still use all attempts)'
              : 'Made Only applies to Dots view (efficiency views always use all attempts)'
          }
          onClick={() =>
            setOutcomeFilter((prev) => (prev === 'made' ? 'all' : 'made'))
          }
        >
          {msg('Made Only', 'Nur Treffer')}
        </button>
      </div>

      {/* Quarter Filter */}
      {periods.length > 1 && (
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none' }}>
          <button
            type="button"
            className={`pill-btn ${periodFilter === 'all' ? 'active' : ''}`}
            onClick={() => setPeriodFilter('all')}
          >
            {msg('All Quarters', 'Alle Viertel')}
          </button>
          {periods.map((pid) => (
            <button
              key={pid}
              type="button"
              className={`pill-btn ${periodFilter === pid ? 'active' : ''}`}
              onClick={() => setPeriodFilter(pid)}
            >
              {formatPeriodShort(pid)}
            </button>
          ))}
        </div>
      )}

      <select
        className="url-input"
        value={playerFilter}
        onChange={(e) => setPlayerFilter(e.target.value)}
        aria-label={msg('Filter by player', 'Nach Spieler filtern')}
      >
        <option value="all">
          {msg(
            `All Players (${teamAndPeriodShots.length} shots)`,
            `Alle Spieler (${teamAndPeriodShots.length} Würfe)`
          )}
        </option>
        {playersInShots.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>

      <div className="card" style={{ padding: 10 }}>
        <CourtShotPlot
          shots={attemptShots}
          homeEntityId={home?.entityId}
          awayEntityId={away?.entityId}
          homeColor={homeColor}
          awayColor={awayColor}
          homeCode={home?.code || home?.name || 'HOME'}
          awayCode={away?.code || away?.name || 'AWAY'}
          showTeamLegend={true}
          onModeChange={setPlotMode}
          leagueBaseline={leagueBaseline}
          leagueLabel={leagueShortName}
          subjectName={activeSubjectName}
          subjectKind={playerFilter !== 'all' ? 'player' : 'team'}
          showInsights={teamFilter !== 'all' || playerFilter !== 'all'}
          madeOnlyMarkers={outcomeFilter === 'made'}
        />
      </div>

      {/* Shot Types & Assisted Creation Breakdown (synchronized with active filters) */}
      {(shotTypes.rows.length > 0 || assistCreation.totalMadeFg > 0) && (
        <div className="card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <h3 className="card-title" style={{ margin: 0 }}>
              {msg('Shot Types & Creation', 'Wurfarten & Kreation')}
            </h3>
            {activeSubjectName && (
              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                {activeSubjectName}
              </span>
            )}
          </div>

          {assistCreation.totalMadeFg > 0 && assistCreation.assistedPct != null && (
            <div className="creation-split-box">
              <div className="creation-split-head">
                <span>
                  {msg('Assisted', 'Assistiert')}{' '}
                  <strong>{assistCreation.assistedPct.toFixed(0)}%</strong> (
                  {assistCreation.assistedFg}/{assistCreation.totalMadeFg} FGM)
                </span>
                <span>
                  {msg('Unassisted', 'Selbst kreiert')}{' '}
                  <strong>{(100 - assistCreation.assistedPct).toFixed(0)}%</strong> (
                  {assistCreation.unassistedFg})
                </span>
              </div>
              <div className="creation-split-bar" aria-hidden="true">
                <div
                  className="creation-split-fill"
                  style={{ width: `${assistCreation.assistedPct}%` }}
                />
              </div>
              {(assistCreation.twoAssistedPct != null ||
                assistCreation.threeAssistedPct != null) && (
                <div className="creation-split-sub">
                  {assistCreation.twoAssistedPct != null && (
                    <span>
                      {msg('2PT Assisted', '2P Assistiert')}:{' '}
                      {assistCreation.twoAssistedPct.toFixed(0)}% (
                      {assistCreation.twoAssisted}/{assistCreation.twoMade})
                    </span>
                  )}
                  {assistCreation.threeAssistedPct != null && (
                    <span>
                      {msg('3PT Assisted', '3P Assistiert')}:{' '}
                      {assistCreation.threeAssistedPct.toFixed(0)}% (
                      {assistCreation.threeAssisted}/{assistCreation.threeMade})
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {shotTypes.rows.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table className="linescore-table shot-type-table">
                <thead>
                  <tr>
                    <th>{msg('Shot Type', 'Wurfart')}</th>
                    <th>FGM-A</th>
                    <th>FG%</th>
                    <th>PPS</th>
                    <th>{msg('Share', 'Anteil')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shotTypes.rows.map((r) => (
                    <tr key={r.key}>
                      <td style={{ fontWeight: 600 }}>
                        {localizeShotTypeLabel(r.key, r.label, lang)}
                      </td>
                      <td>
                        {r.made}-{r.attempts}
                      </td>
                      <td>{r.fgPct.toFixed(1)}%</td>
                      <td>{r.pps.toFixed(2)}</td>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {r.sharePct.toFixed(0)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shotTypes.classifiedAttempts < shotTypes.totalAttempts && (
                <div
                  style={{
                    marginTop: 8,
                    fontSize: 11,
                    color: 'var(--text-muted)',
                  }}
                >
                  {msg(
                    `${shotTypes.classifiedAttempts}/${shotTypes.totalAttempts} attempts carried a specific shot-type tag in play-by-play.`,
                    `${shotTypes.classifiedAttempts}/${shotTypes.totalAttempts} Würfe mit Wurfart im Play-by-Play.`
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
