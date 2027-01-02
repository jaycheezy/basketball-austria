import { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import type { LeagueConfig } from '../leagues';
import type { LeagueBaselineSnapshot } from '../shotZones';
import {
  computeLeagueTeamAnalytics,
  formatSignedDecimal,
  formatStreak,
  METRIC_POLARITY,
  percentileTierColor,
  type RankedMetricKey,
} from '../teamAnalytics';
import type { StandingRow } from '../types';

interface StandingsViewProps {
  league: LeagueConfig;
  rows: StandingRow[];
  loading: boolean;
  seasonId?: string;
  serverBaselineSnapshot?: LeagueBaselineSnapshot | null;
  onOpenTeam: (entityId: string) => void;
}

type StandingsTab = 'standings' | 'efficiency';

interface EfficiencyCol {
  key: RankedMetricKey;
  label: string;
  format: (v: number | null) => string;
  defaultDir: 'desc' | 'asc';
  colorByRank?: boolean;
}

const EFFICIENCY_COLS: EfficiencyCol[] = [
  {
    key: 'netRtg',
    label: 'NET',
    format: (v) => formatSignedDecimal(v, 1),
    defaultDir: 'desc',
    colorByRank: true,
  },
  {
    key: 'ortg',
    label: 'ORTG',
    format: (v) => (v != null ? v.toFixed(1) : '—'),
    defaultDir: 'desc',
    colorByRank: true,
  },
  {
    key: 'drtg',
    label: 'DRTG',
    format: (v) => (v != null ? v.toFixed(1) : '—'),
    defaultDir: 'asc',
    colorByRank: true,
  },
  {
    key: 'pace',
    label: 'PACE',
    format: (v) => (v != null ? v.toFixed(1) : '—'),
    defaultDir: 'desc',
  },
  {
    key: 'efgPct',
    label: 'eFG%',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
    defaultDir: 'desc',
  },
  {
    key: 'tovPct',
    label: 'TOV%',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
    defaultDir: 'asc',
  },
  {
    key: 'orbPct',
    label: 'ORB%',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
    defaultDir: 'desc',
  },
  {
    key: 'ftRate',
    label: 'FT/FGA',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
    defaultDir: 'desc',
  },
];

interface GlossaryEntry {
  code: string;
  name: string;
  nameDe: string;
  direction: 'higher' | 'lower' | 'neutral';
  directionLabel: string;
  directionLabelDe: string;
  formula?: string;
  description: string;
  descriptionDe: string;
}

const EFFICIENCY_GLOSSARY: GlossaryEntry[] = [
  {
    code: 'NET',
    name: 'Net Rating',
    nameDe: 'Netto-Rating',
    direction: 'higher',
    directionLabel: 'Higher ↑',
    directionLabelDe: 'Höher ↑',
    formula: 'ORTG − DRTG',
    description:
      'Point differential per 100 possessions. Removes game speed so fast and slow teams can be compared fairly.',
    descriptionDe:
      'Punktedifferenz pro 100 Ballbesitze. Bereinigt das Spieltempo für einen fairen Teamvergleich.',
  },
  {
    code: 'ORTG',
    name: 'Offensive Rating',
    nameDe: 'Offensiv-Rating',
    direction: 'higher',
    directionLabel: 'Higher ↑',
    directionLabelDe: 'Höher ↑',
    formula: '100 × PTS ÷ Poss',
    description:
      'Points scored per 100 possessions. Measures how effectively a team turns each trip into points.',
    descriptionDe:
      'Erzielte Punkte pro 100 Ballbesitze. Misst, wie effizient ein Team seine Angriffe abschließt.',
  },
  {
    code: 'DRTG',
    name: 'Defensive Rating',
    nameDe: 'Defensiv-Rating',
    direction: 'lower',
    directionLabel: 'Lower ↓',
    directionLabelDe: 'Niedriger ↓',
    formula: '100 × Opp PTS ÷ Poss',
    description:
      'Points allowed per 100 possessions. Lower values indicate stronger defensive stops.',
    descriptionDe:
      'Kassierte Punkte pro 100 Ballbesitze. Niedrigere Werte stehen für eine stärkere Verteidigung.',
  },
  {
    code: 'PACE',
    name: 'Tempo',
    nameDe: 'Tempo (Pace)',
    direction: 'neutral',
    directionLabel: 'Style',
    directionLabelDe: 'Stil',
    formula: '40 × Poss ÷ Min',
    description:
      'Estimated possessions per 40 FIBA minutes. High pace reflects transition play; low pace reflects deliberate half-court sets.',
    descriptionDe:
      'Geschätzte Ballbesitze pro 40 FIBA-Minuten. Hohe Pace bedeutet schnelles Umschaltspiel; niedrige Pace steht für kontrolliertes Halbfeldspiel.',
  },
];

const FOUR_FACTORS_GLOSSARY: GlossaryEntry[] = [
  {
    code: 'eFG%',
    name: 'Effective Field Goal %',
    nameDe: 'Effektive Feldwurfquote',
    direction: 'higher',
    directionLabel: 'Higher ↑',
    directionLabelDe: 'Höher ↑',
    formula: '(FGM + 0.5 × 3PM) ÷ FGA',
    description:
      'Shooting accuracy weighted for 3-pointers being worth 50% more than 2-pointers. Typically the biggest driver of winning.',
    descriptionDe:
      'Wurfquote, die Dreier um 50 % stärker gewichtet als Zweier. Meist der wichtigste Faktor für Siege.',
  },
  {
    code: 'TOV%',
    name: 'Turnover Rate',
    nameDe: 'Ballverlustquote',
    direction: 'lower',
    directionLabel: 'Lower ↓',
    directionLabelDe: 'Niedriger ↓',
    formula: 'TOV ÷ (FGA + 0.44 × FTA + TOV)',
    description:
      'Share of offensive plays ending in a turnover instead of a shot or free-throw trip. Lower means cleaner ball security.',
    descriptionDe:
      'Anteil der Angriffe, die mit einem Ballverlust statt mit Wurf oder Freiwürfen enden. Niedriger ist besser.',
  },
  {
    code: 'ORB%',
    name: 'Offensive Rebound %',
    nameDe: 'Offensiv-Rebound-Quote',
    direction: 'higher',
    directionLabel: 'Higher ↑',
    directionLabelDe: 'Höher ↑',
    formula: 'ORB ÷ (ORB + Opp DRB)',
    description:
      'Percentage of available offensive misses recovered for extra second-chance opportunities.',
    descriptionDe:
      'Anteil der eigenen Fehlwürfe, die als Offensiv-Rebound für zweite Wurfchancen gesichert werden.',
  },
  {
    code: 'FT/FGA',
    name: 'Free Throw Rate',
    nameDe: 'Freiwurfrate',
    direction: 'higher',
    directionLabel: 'Higher ↑',
    directionLabelDe: 'Höher ↑',
    formula: 'FTM ÷ FGA',
    description:
      'Free throws made relative to field goal attempts. Rewards teams that pressure the rim, draw fouls, and convert at the stripe.',
    descriptionDe:
      'Verwandelte Freiwürfe im Verhältnis zu Feldwurfversuchen. Belohnt Teams, die Fouls ziehen und sicher treffen.',
  },
];

export function StandingsView({
  league,
  rows,
  loading,
  seasonId,
  serverBaselineSnapshot,
  onOpenTeam,
}: StandingsViewProps) {
  const [tab, setTab] = useState<StandingsTab>('standings');
  const [sortKey, setSortKey] = useState<RankedMetricKey>('netRtg');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const { isDe, msg } = useI18n();

  const analytics = useMemo(
    () =>
      computeLeagueTeamAnalytics(serverBaselineSnapshot, {
        websiteId: league.websiteId,
        seasonId: seasonId || league.seasonId,
      }),
    [serverBaselineSnapshot, league.websiteId, league.seasonId, seasonId]
  );

  const standingsById = useMemo(() => {
    const map: Record<string, StandingRow> = {};
    for (const r of rows) {
      map[r.team.entityId] = r;
    }
    return map;
  }, [rows]);

  const efficiencyRows = useMemo(() => {
    if (!analytics) return [];
    const list = Object.values(analytics.teams);
    list.sort((a, b) => {
      const va = a.metrics[sortKey];
      const vb = b.metrics[sortKey];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return sortDir === 'desc' ? vb - va : va - vb;
    });
    return list;
  }, [analytics, sortKey, sortDir]);

  const handleSort = (col: EfficiencyCol) => {
    if (sortKey === col.key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(col.key);
      setSortDir(col.defaultDir);
    }
  };

  if (!league.hasStandings) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          {msg(
            `${league.name} is a knockout competition and has no league standings table.`,
            `${league.name} ist ein K.-o.-Bewerb ohne Ligatabelle.`
          )}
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
          {msg(
            `No standings data returned for ${league.name}.`,
            `Keine Tabellendaten für ${league.name} verfügbar.`
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="filter-pills">
        <button
          type="button"
          className={`pill-btn ${tab === 'standings' ? 'active' : ''}`}
          onClick={() => setTab('standings')}
        >
          {msg('Standings', 'Tabelle')}
        </button>
        <button
          type="button"
          className={`pill-btn ${tab === 'efficiency' ? 'active' : ''}`}
          onClick={() => setTab('efficiency')}
        >
          {msg('Efficiency & Four Factors', 'Effizienz & Four Factors')}
        </button>
      </div>

      {tab === 'standings' && (
        <div className="section-stack">
          <div className="card" style={{ padding: '12px 0 8px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 14px 10px',
                gap: 8,
              }}
            >
              <h3 className="card-title" style={{ margin: 0 }}>
                {league.name} {msg('Standings', 'Tabelle')}
              </h3>
            </div>

            <div className="standings-scroller">
              <table className="standings-table">
                <thead>
                  <tr>
                    <th className="sticky-col">Team</th>
                    <th>{msg('GP', 'SP')}</th>
                    <th>{msg('W-L', 'S-N')}</th>
                    <th>{msg('PTS', 'PKT')}</th>
                    <th>PPG</th>
                    <th>OPPG</th>
                    <th>DIFF</th>
                    <th>{msg('STRK', 'SERIE')}</th>
                    <th>L5</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const gp = r.results.played;
                    const diff = r.results.scoredFor - r.results.scoredAgainst;
                    const ppg = gp > 0 ? (r.results.scoredFor / gp).toFixed(1) : '—';
                    const oppg = gp > 0 ? (r.results.scoredAgainst / gp).toFixed(1) : '—';
                    const streak = formatStreak(r.results.streak, r.results.resultString);
                    const last5 = (r.results.resultString || '').slice(-5).split('');
                    return (
                      <tr
                        key={r.team.entityId}
                        onClick={() => onOpenTeam(r.team.entityId)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td className="sticky-col">
                          <div className="standings-team-cell">
                            <span className="standings-rank">{r.position}</span>
                            {r.team.logoURL && (
                              <img
                                src={r.team.logoURL}
                                alt=""
                                style={{
                                  width: 19,
                                  height: 19,
                                  objectFit: 'contain',
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <span className="standings-team-name">{r.team.name}</span>
                          </div>
                        </td>
                        <td style={{ color: 'var(--text-secondary)' }}>{gp}</td>
                        <td style={{ fontWeight: 700 }}>
                          {r.results.wins}-{r.results.losses}
                        </td>
                        <td style={{ fontWeight: 700 }}>{r.results.standingPoints}</td>
                        <td style={{ color: 'var(--text-secondary)' }}>{ppg}</td>
                        <td style={{ color: 'var(--text-secondary)' }}>{oppg}</td>
                        <td
                          style={{
                            fontWeight: 600,
                            color:
                              diff > 0
                                ? '#4ade80'
                                : diff < 0
                                ? '#f87171'
                                : 'var(--text-secondary)',
                          }}
                        >
                          {diff > 0 ? `+${diff}` : diff}
                        </td>
                        <td>
                          {streak.type !== 'none' ? (
                            <span className={`streak-badge ${streak.type}`}>
                              {streak.text}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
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
      )}

      {tab === 'efficiency' && (
        <div className="section-stack">
          {!analytics || efficiencyRows.length === 0 ? (
            <div
              className="card"
              style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '24px 16px' }}
            >
              <div style={{ fontWeight: 700, color: 'var(--text)', marginBottom: 6 }}>
                {msg(
                  'League Efficiency Snapshots Building',
                  'Liga-Effizienzdaten werden berechnet'
                )}
              </div>
              <div style={{ fontSize: 12.5, lineHeight: 1.45 }}>
                {msg(
                  `Team Four Factors, Pace, and Offensive/Defensive Ratings are aggregated from completed ${league.shortName} box scores. Check back shortly once the season snapshot refreshes.`,
                  `Four Factors, Tempo sowie Offensiv- und Defensiv-Ratings werden aus abgeschlossenen ${league.shortName}-Boxscores berechnet. Schau gleich nochmal vorbei.`
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="card" style={{ padding: '12px 0 8px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0 14px 10px',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <h3 className="card-title" style={{ margin: 0 }}>
                    {league.shortName} {msg('Team Efficiency', 'Team-Effizienz')}
                  </h3>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {analytics.gamesCount}
                    {analytics.finishedGamesTotal > analytics.gamesCount
                      ? `/${analytics.finishedGamesTotal}`
                      : ''}{' '}
                    {msg('games · Tap header to sort', 'Spiele · Spalte zum Sortieren antippen')}
                  </span>
                </div>

                <div className="standings-scroller">
                  <table className="standings-table">
                    <thead>
                      <tr>
                        <th className="sticky-col">Team</th>
                        <th>GP</th>
                        {EFFICIENCY_COLS.map((col) => {
                          const isSorted = sortKey === col.key;
                          return (
                            <th
                              key={col.key}
                              className={`sortable ${isSorted ? 'sorted' : ''}`}
                              onClick={() => handleSort(col)}
                            >
                              {col.label}
                              {isSorted ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {efficiencyRows.map((entry, idx) => {
                        const st = standingsById[entry.entityId];
                        const teamName = st?.team.name || entry.entityId;
                        return (
                          <tr
                            key={entry.entityId}
                            onClick={() => onOpenTeam(entry.entityId)}
                            style={{ cursor: 'pointer' }}
                          >
                            <td className="sticky-col">
                              <div className="standings-team-cell">
                                <span className="standings-rank">{idx + 1}</span>
                                {st?.team.logoURL && (
                                  <img
                                    src={st.team.logoURL}
                                    alt=""
                                    style={{
                                      width: 19,
                                      height: 19,
                                      objectFit: 'contain',
                                      flexShrink: 0,
                                    }}
                                  />
                                )}
                                <span className="standings-team-name">{teamName}</span>
                              </div>
                            </td>
                            <td style={{ color: 'var(--text-secondary)' }}>
                              {entry.metrics.games}
                            </td>
                            {EFFICIENCY_COLS.map((col) => {
                              const val = entry.metrics[col.key];
                              const rankInfo = entry.ranks[col.key];
                              const color = col.colorByRank
                                ? percentileTierColor(
                                    rankInfo?.percentile,
                                    METRIC_POLARITY[col.key]
                                  )
                                : undefined;
                              return (
                                <td
                                  key={col.key}
                                  style={{
                                    fontWeight:
                                      col.key === 'netRtg' || sortKey === col.key ? 700 : 500,
                                    color,
                                  }}
                                >
                                  {col.format(val)}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}

                      {/* League Average Footer Row */}
                      <tr className="standings-avg-row">
                        <td className="sticky-col">
                          <span style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>
                            {league.shortName} {msg('Avg', 'Ø')}
                          </span>
                        </td>
                        <td style={{ color: 'var(--text-muted)' }}>—</td>
                        {EFFICIENCY_COLS.map((col) => (
                          <td key={col.key} style={{ color: 'var(--text-secondary)' }}>
                            {col.key === 'netRtg'
                              ? '0.0'
                              : col.format(analytics.leagueAvg[col.key])}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div
                  style={{
                    padding: '8px 14px 4px',
                    fontSize: 11,
                    color: 'var(--text-muted)',
                    lineHeight: 1.4,
                  }}
                >
                  {msg(
                    'Green/red shading on NET, ORTG, and DRTG reflects league percentile · Tap any team for full Offense vs. Defense breakdown',
                    'Grün/Rot bei NET, ORTG und DRTG zeigt das Liga-Perzentil · Team antippen für den kompletten Offense-vs.-Defense-Vergleich'
                  )}
                </div>
              </div>

              {/* Metric Definitions & Four Factors Guide */}
              <div className="card eff-glossary-card">
                <h3 className="card-title" style={{ marginBottom: 6 }}>
                  {msg(
                    'Metric Guide · Efficiency & Four Factors',
                    'Erklärung · Effizienz & Four Factors'
                  )}
                </h3>
                <p className="eff-glossary-intro">
                  {msg(
                    'Points per game depends heavily on tempo. Pace-adjusted efficiency measures scoring per 100 possessions, while Dean Oliver’s Four Factors isolate the four areas that drive winning: shooting, ball security, offensive rebounding, and free throws.',
                    'Punkte pro Spiel hängen stark vom Spieltempo ab. Tempobereinigte Effizienz misst Punkte pro 100 Ballbesitze, während Dean Olivers Four Factors die vier wichtigsten Erfolgsfaktoren isolieren: Wurfquote, Ballverluste, Offensiv-Rebounds und Freiwürfe.'
                  )}
                </p>

                <div className="eff-glossary-group-label">
                  {msg('Efficiency & Tempo', 'Effizienz & Tempo')}
                </div>
                <div className="eff-glossary-list">
                  {EFFICIENCY_GLOSSARY.map((item) => (
                    <div key={item.code} className="eff-glossary-item">
                      <div className="eff-glossary-item-head">
                        <div className="eff-glossary-term">
                          <span className="eff-glossary-code">{item.code}</span>
                          <span className="eff-glossary-name">
                            {isDe ? item.nameDe : item.name}
                          </span>
                        </div>
                        <span className={`eff-dir-pill ${item.direction}`}>
                          {isDe ? item.directionLabelDe : item.directionLabel}
                        </span>
                      </div>
                      <p className="eff-glossary-desc">
                        {isDe ? item.descriptionDe : item.description}
                      </p>
                      {item.formula && (
                        <div className="eff-glossary-formula">{item.formula}</div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="eff-glossary-group-label" style={{ marginTop: 14 }}>
                  {msg('Four Factors (Offense)', 'Four Factors (Angriff)')}
                </div>
                <div className="eff-glossary-list">
                  {FOUR_FACTORS_GLOSSARY.map((item) => (
                    <div key={item.code} className="eff-glossary-item">
                      <div className="eff-glossary-item-head">
                        <div className="eff-glossary-term">
                          <span className="eff-glossary-code">{item.code}</span>
                          <span className="eff-glossary-name">
                            {isDe ? item.nameDe : item.name}
                          </span>
                        </div>
                        <span className={`eff-dir-pill ${item.direction}`}>
                          {isDe ? item.directionLabelDe : item.directionLabel}
                        </span>
                      </div>
                      <p className="eff-glossary-desc">
                        {isDe ? item.descriptionDe : item.description}
                      </p>
                      {item.formula && (
                        <div className="eff-glossary-formula">{item.formula}</div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="eff-glossary-foot">
                  {isDe ? (
                    <>
                      Ballbesitze werden pro Spiel als Team-Mittelwert aus{' '}
                      <code>FGA − ORB + TOV + 0.44 × FTA</code> auf Basis der offiziellen
                      Boxscore-Daten geschätzt.
                    </>
                  ) : (
                    <>
                      Possessions are estimated per game as the two-team average of{' '}
                      <code>FGA − ORB + TOV + 0.44 × FTA</code> using official box-score totals.
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
