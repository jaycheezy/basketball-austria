import { useMemo, useState } from 'react';
import { formatDateTimeBadge, isGameFinished, isGameLive } from '../api';
import type { LeagueConfig } from '../leagues';
import type { FixtureSummary, StandingRow } from '../types';

interface GamesBrowserViewProps {
  league: LeagueConfig;
  games: FixtureSummary[];
  loading: boolean;
  activeFixtureId: string | null;
  standingsByEntity: Record<string, StandingRow>;
  onSelectGame: (fixtureId: string) => void;
}

type FilterMode = 'recent' | 'upcoming' | 'all';

export function GamesBrowserView({
  league,
  games,
  loading,
  activeFixtureId,
  standingsByEntity,
  onSelectGame,
}: GamesBrowserViewProps) {
  const [filter, setFilter] = useState<FilterMode>('recent');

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

  if (loading && !games.length) {
    return (
      <div className="section-stack">
        <div className="skeleton" style={{ height: 92 }} />
        <div className="skeleton" style={{ height: 92 }} />
        <div className="skeleton" style={{ height: 92 }} />
      </div>
    );
  }

  return (
    <div>
      <div className="filter-pills">
        <button
          type="button"
          className={`pill-btn ${filter === 'recent' ? 'active' : ''}`}
          onClick={() => setFilter('recent')}
        >
          Results & Live
        </button>
        <button
          type="button"
          className={`pill-btn ${filter === 'upcoming' ? 'active' : ''}`}
          onClick={() => setFilter('upcoming')}
        >
          Upcoming
        </button>
        <button
          type="button"
          className={`pill-btn ${filter === 'all' ? 'active' : ''}`}
          onClick={() => setFilter('all')}
        >
          All ({games.length})
        </button>
      </div>

      <div className="section-stack">
        {filtered.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
            No games found in {league.name} for this filter.
          </div>
        ) : (
          filtered.map((g) => {
            const home = g.competitors.find((c) => c.isHome) || g.competitors[0];
            const away = g.competitors.find((c) => !c.isHome) || g.competitors[1];
            const finished = isGameFinished(g.status?.value);
            const live = isGameLive(g.status?.value);
            const { date, time } = formatDateTimeBadge(g.startTimeLocal || g.startTimeUTC);

            const hs = home?.score != null ? Number(home.score) : null;
            const as = away?.score != null ? Number(away.score) : null;
            const hasScores = hs !== null && as !== null;
            const homeWin = hasScores && hs > as;
            const awayWin = hasScores && as > hs;

            const homeRec = home ? standingsByEntity[home.entityId] : undefined;
            const awayRec = away ? standingsByEntity[away.entityId] : undefined;

            return (
              <button
                key={g.fixtureId}
                type="button"
                className={`game-card ${g.fixtureId === activeFixtureId ? 'active-game' : ''}`}
                onClick={() => onSelectGame(g.fixtureId)}
              >
                <div className="game-card-top">
                  <span style={live ? { color: '#ff4d42', fontWeight: 700 } : undefined}>
                    {live
                      ? '● LIVE'
                      : finished
                      ? `Final · ${date}`
                      : `${date} · ${time}`}
                  </span>
                  <span>
                    {g.round ? `Rd ${g.round}` : ''}
                    {g.venue ? ` · ${g.venue}` : ''}
                  </span>
                </div>

                {[
                  { team: home, score: hs, losing: finished && awayWin, rec: homeRec },
                  { team: away, score: as, losing: finished && homeWin, rec: awayRec },
                ].map(({ team, score, losing, rec }) => {
                  if (!team) return null;
                  return (
                    <div key={team.entityId} className="game-card-team">
                      <div className="game-card-team-left">
                        {team.logo && <img src={team.logo} alt="" />}
                        <span
                          className="game-card-team-name"
                          style={losing ? { color: 'var(--text-secondary)' } : undefined}
                        >
                          {team.name}
                        </span>
                        {rec && (
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {rec.results.wins}-{rec.results.losses}
                          </span>
                        )}
                      </div>
                      {score !== null && (
                        <span className={`game-card-score ${losing ? 'dimmed' : ''}`}>
                          {score}
                        </span>
                      )}
                    </div>
                  );
                })}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
