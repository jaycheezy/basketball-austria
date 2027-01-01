import type { LeagueConfig } from '../leagues';
import type { StandingRow } from '../types';

interface StandingsViewProps {
  league: LeagueConfig;
  rows: StandingRow[];
  loading: boolean;
  onOpenTeam: (entityId: string) => void;
}

export function StandingsView({
  league,
  rows,
  loading,
  onOpenTeam,
}: StandingsViewProps) {
  if (!league.hasStandings) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          {league.name} is a knockout competition and has no league standings table.
        </div>
      </div>
    );
  }

  if (loading && !rows.length) {
    return (
      <div className="section-stack">
        <div className="skeleton" style={{ height: 320 }} />
      </div>
    );
  }

  if (!rows.length) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          No standings data returned for {league.name}.
        </div>
      </div>
    );
  }

  return (
    <div className="section-stack">
      <div className="card" style={{ padding: '12px 10px' }}>
        <h3 className="card-title" style={{ paddingLeft: 4 }}>
          {league.name} Standings
        </h3>

        <div style={{ overflowX: 'auto' }}>
          <table className="standings-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Team</th>
                <th>GP</th>
                <th>W-L</th>
                <th>PTS</th>
                <th>DIFF</th>
                <th>L5</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const diff = r.results.scoredFor - r.results.scoredAgainst;
                const last5 = (r.results.resultString || '').slice(-5).split('');
                return (
                  <tr
                    key={r.team.entityId}
                    onClick={() => onOpenTeam(r.team.entityId)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td style={{ color: 'var(--text-secondary)', fontWeight: 700 }}>
                      {r.position}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {r.team.logoURL && (
                          <img
                            src={r.team.logoURL}
                            alt=""
                            style={{ width: 20, height: 20, objectFit: 'contain', flexShrink: 0 }}
                          />
                        )}
                        <span style={{ fontWeight: 600, fontSize: 13 }}>
                          {r.team.name}
                        </span>
                      </div>
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>{r.results.played}</td>
                    <td style={{ fontWeight: 700 }}>
                      {r.results.wins}-{r.results.losses}
                    </td>
                    <td style={{ fontWeight: 700 }}>{r.results.standingPoints}</td>
                    <td
                      style={{
                        color: diff > 0 ? '#4ade80' : diff < 0 ? '#f87171' : 'var(--text-secondary)',
                      }}
                    >
                      {diff > 0 ? `+${diff}` : diff}
                    </td>
                    <td>
                      <div className="form-dots">
                        {last5.map((ch, idx) => (
                          <span
                            key={idx}
                            className={`form-dot ${ch === 'W' ? 'w' : 'l'}`}
                          />
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
