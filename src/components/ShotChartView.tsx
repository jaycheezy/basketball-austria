import { useMemo, useState } from 'react';
import { formatPeriodShort, normalizeTeamGlowColor } from '../api';
import type { FixtureDetailData, FixtureSummary } from '../types';
import { CourtShotPlot } from './CourtShotPlot';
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
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'made' | 'missed'>('all');
  const [periodFilter, setPeriodFilter] = useState<number | 'all'>('all');
  const [playerFilter, setPlayerFilter] = useState<string>('all');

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

  // Keep all attempts (including misses) so FG%, PPS, heatmaps, and scouting insights always use the true denominator.
  // `outcomeFilter === 'made'` only hides missed markers visually in Dots mode.
  const attemptShots = useMemo(() => {
    return allShots.filter((s) => {
      if (teamFilter === 'home' && home && s.entityId !== home.entityId) return false;
      if (teamFilter === 'away' && away && s.entityId !== away.entityId) return false;
      if (periodFilter !== 'all' && s.periodId !== periodFilter) return false;
      if (playerFilter !== 'all' && s.personId !== playerFilter) return false;
      return true;
    });
  }, [allShots, teamFilter, periodFilter, playerFilter, home, away]);

  const activeSubjectName = useMemo(() => {
    if (playerFilter !== 'all') {
      return playersInShots.find((p) => p.id === playerFilter)?.name;
    }
    if (teamFilter === 'home') return home?.name;
    if (teamFilter === 'away') return away?.name;
    return undefined;
  }, [playerFilter, playersInShots, teamFilter, home, away]);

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
          Shot coordinates are not available for this game yet.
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
          Both Teams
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
          className={`pill-btn ${outcomeFilter === 'made' ? 'active' : ''}`}
          title="Hide missed dot markers (rates still use all attempts)"
          onClick={() =>
            setOutcomeFilter((prev) => (prev === 'made' ? 'all' : 'made'))
          }
        >
          Made Only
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
            All Quarters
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
        aria-label="Filter by player"
      >
        <option value="all">All Players ({allShots.length} shots)</option>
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
          leagueBaseline={leagueBaseline}
          leagueLabel={leagueShortName}
          subjectName={activeSubjectName}
          showInsights={teamFilter !== 'all' || playerFilter !== 'all'}
          madeOnlyMarkers={outcomeFilter === 'made'}
        />
      </div>
    </div>
  );
}
