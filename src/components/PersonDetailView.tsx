import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import {
  fetchPersonDetail,
  formatDateTimeBadge,
  formatMinutesCompact,
  formatMinutesExact,
  normalizeTeamGlowColor,
} from '../api';
import { loadPlayerSeasonShots, type SeasonShotsResult } from '../seasonShots';
import { aggregateZones } from '../shotZones';
import type { FixtureSummary, PersonDetailData, StatHeader } from '../types';
import { CourtShotPlot } from './CourtShotPlot';

interface PersonDetailViewProps {
  websiteId: string;
  personId: string;
  seasonId?: string;
  games: FixtureSummary[];
  onOpenTeam: (entityId: string) => void;
  onSelectGame: (fixtureId: string) => void;
  onBack: () => void;
}

type PersonTab = 'log' | 'statistics' | 'shotchart';

function buildStatMap(
  headers: StatHeader[],
  values: Array<number | string | null>
): Record<string, number | string | null> {
  const map: Record<string, number | string | null> = {};
  headers.forEach((h, idx) => {
    map[h.key] = values[idx] ?? null;
  });
  return map;
}

export function PersonDetailView({
  websiteId,
  personId,
  seasonId,
  games,
  onOpenTeam,
  onSelectGame,
  onBack,
}: PersonDetailViewProps) {
  const [tab, setTab] = useState<PersonTab>('log');
  const [cache, setCache] = useState<Partial<Record<'log' | 'statistics', PersonDetailData>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [seasonShots, setSeasonShots] = useState<SeasonShotsResult | null>(null);
  const [shotsLoading, setShotsLoading] = useState(false);
  const [shotsProgress, setShotsProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });

  useEffect(() => {
    setCache({});
    setTab('log');
    setSeasonShots(null);
  }, [personId, websiteId, seasonId]);

  useEffect(() => {
    if (tab !== 'log' && tab !== 'statistics') return;
    if (cache[tab]) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchPersonDetail(websiteId, personId, seasonId, tab)
      .then((data) => {
        if (!active) return;
        setCache((prev) => ({ ...prev, [tab]: data }));
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load player profile');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [websiteId, personId, seasonId, tab, cache]);

  const activeData =
    (tab === 'log' || tab === 'statistics' ? cache[tab] : undefined) ||
    cache.log ||
    cache.statistics;
  const person = activeData?.person;
  const teamColor = normalizeTeamGlowColor(person?.colors?.primary, '#ef4444');

  useEffect(() => {
    if (tab !== 'shotchart' || seasonShots || !person) return;
    const signal = { cancelled: false };
    setShotsLoading(true);
    loadPlayerSeasonShots({
      websiteId,
      personId,
      teamId: person.teamId,
      seasonId,
      leagueGames: games,
      onProgress: (done, total) => {
        if (!signal.cancelled) setShotsProgress({ done, total });
      },
      signal,
    })
      .then((res) => {
        if (!signal.cancelled) setSeasonShots(res);
      })
      .finally(() => {
        if (!signal.cancelled) setShotsLoading(false);
      });
    return () => {
      signal.cancelled = true;
    };
  }, [tab, seasonShots, person, websiteId, personId, seasonId, games]);

  const topZones = useMemo(() => {
    if (!seasonShots?.shots.length) return [];
    const zs = aggregateZones(seasonShots.shots).filter((z) => z.attempts > 0);
    const totalPts = Math.max(1, zs.reduce((acc, z) => acc + z.points, 0));
    return zs
      .sort((a, b) => b.points - a.points || b.attempts - a.attempts)
      .map((z) => ({ ...z, share: (z.points / totalPts) * 100 }));
  }, [seasonShots]);

  const log = cache.log?.log;
  const stats = cache.statistics?.statistics;

  const findMatchingFixture = (dateIso: string, oppEntityId: string) => {
    const day = dateIso.slice(0, 10);
    return games.find(
      (g) =>
        (g.startTimeLocal || g.startTimeUTC || '').slice(0, 10) === day &&
        g.competitors.some((c) => c.entityId === oppEntityId)
    );
  };

  return (
    <div>
      {/* Player Hero */}
      <section className="hero-wrap">
        <div
          className="hero-glow"
          style={{
            background: `radial-gradient(circle at 30% 25%, ${teamColor}66 0%, transparent 65%)`,
          }}
        />
        <div className="hero-content" style={{ paddingBottom: 14 }}>
          <div style={{ marginBottom: 10 }}>
            <button
              type="button"
              onClick={onBack}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--text-secondary)',
              }}
            >
              <ArrowLeft size={15} /> Back
            </button>
          </div>

          {person && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                {person.imageURL ? (
                  <img
                    src={person.imageURL}
                    alt={person.name}
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 999,
                      objectFit: 'cover',
                      background: '#0a0a0d',
                      border: '1px solid var(--border-strong)',
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 999,
                      background: '#22242c',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 20,
                      fontWeight: 800,
                      flexShrink: 0,
                    }}
                  >
                    #{person.bib || '?'}
                  </div>
                )}

                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.2 }}>
                    {person.name}
                  </div>
                  {person.teamName && person.teamId && (
                    <button
                      type="button"
                      onClick={() => onOpenTeam(person.teamId!)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        marginTop: 5,
                        padding: '3px 9px',
                        borderRadius: 999,
                        background: 'rgba(255,255,255,0.09)',
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      {person.teamImage && (
                        <img
                          src={person.teamImage}
                          alt=""
                          style={{ width: 15, height: 15, objectFit: 'contain' }}
                        />
                      )}
                      <span>
                        {person.teamName} {person.bib ? `· #${person.bib}` : ''}
                      </span>
                      <ChevronRight size={13} color="var(--text-secondary)" />
                    </button>
                  )}
                </div>
              </div>

              {/* Bio tags */}
              {person.info?.length ? (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 6,
                    marginTop: 12,
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {person.info
                    .filter((i) => i.key !== 'team' && i.key !== 'Date of birth' && i.value != null)
                    .map((i) => (
                      <span
                        key={i.key}
                        style={{
                          padding: '3px 8px',
                          borderRadius: 999,
                          background: 'rgba(255,255,255,0.06)',
                        }}
                      >
                        {i.key === 'height'
                          ? `${i.value} cm`
                          : i.key === 'age'
                          ? `Age ${i.value}`
                          : String(i.value)}
                      </span>
                    ))}
                </div>
              ) : null}

              {/* Season Headline Averages */}
              {person.averages?.length ? (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${person.averages.length}, 1fr)`,
                    gap: 8,
                    marginTop: 12,
                  }}
                >
                  {[...person.averages]
                    .sort((a, b) => {
                      const order = ['pointsPerGame', 'reboundsPerGame', 'assistsPerGame'];
                      const ia = order.indexOf(a.key);
                      const ib = order.indexOf(b.key);
                      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
                    })
                    .map((av) => (
                    <div
                      key={av.key}
                      style={{
                        background: 'rgba(255,255,255,0.06)',
                        borderRadius: 10,
                        padding: '8px 6px',
                        textAlign: 'center',
                      }}
                    >
                      <div
                        style={{
                          fontFamily: 'var(--font-display)',
                          fontSize: 21,
                          fontWeight: 800,
                        }}
                      >
                        {typeof av.value === 'number' ? av.value.toFixed(1) : av.value}
                      </div>
                      <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                        {av.name}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>

      {/* Tabs */}
      <div className="tabs-bar" role="tablist">
        <button
          type="button"
          className={`tab-btn ${tab === 'log' ? 'active' : ''}`}
          onClick={() => setTab('log')}
        >
          Game Log
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'statistics' ? 'active' : ''}`}
          onClick={() => setTab('statistics')}
        >
          Season Splits
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'shotchart' ? 'active' : ''}`}
          onClick={() => setTab('shotchart')}
        >
          Shot Heatzone
        </button>
      </div>

      {error && (
        <div className="section-stack">
          <div className="card" style={{ color: '#f87171' }}>
            {error}
          </div>
        </div>
      )}

      {loading && (tab === 'log' || tab === 'statistics') && !cache[tab] && (
        <div className="section-stack">
          <div className="skeleton" style={{ height: 240 }} />
        </div>
      )}

      {/* Season Shot Heatzone Tab */}
      {tab === 'shotchart' && (
        <div className="section-stack">
          {shotsLoading && !seasonShots ? (
            <div className="card">
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                Aggregating season shots…{' '}
                {shotsProgress.total > 0
                  ? `(${shotsProgress.done}/${shotsProgress.total} games)`
                  : ''}
              </div>
              <div
                style={{
                  height: 6,
                  borderRadius: 99,
                  background: 'rgba(255,255,255,0.08)',
                  overflow: 'hidden',
                  marginBottom: 12,
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${
                      shotsProgress.total > 0
                        ? Math.round((shotsProgress.done / shotsProgress.total) * 100)
                        : 15
                    }%`,
                    background: teamColor,
                    transition: 'width 0.2s ease',
                  }}
                />
              </div>
              <div className="skeleton" style={{ height: 280 }} />
            </div>
          ) : seasonShots && seasonShots.shots.length > 0 ? (
            <>
              <div className="card" style={{ padding: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 10,
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <strong style={{ color: 'var(--text)', fontSize: 13 }}>
                    Season Shot Map
                  </strong>
                  <span>
                    {seasonShots.shots.length} shots · {seasonShots.trackedGames} games
                  </span>
                </div>

                <CourtShotPlot
                  shots={seasonShots.shots}
                  homeColor={teamColor}
                  awayColor={teamColor}
                  showTeamLegend={false}
                  defaultMode="zones"
                />
              </div>

              {topZones.length > 0 && (
                <div className="card">
                  <h3 className="card-title">Scoring Breakdown by Court Zone</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                    {topZones.map((z) => (
                      <div key={z.zone.id}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: 12.5,
                            marginBottom: 4,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>{z.zone.label}</span>
                          <span>
                            <strong>{z.points} PTS</strong>{' '}
                            <span style={{ color: 'var(--text-secondary)' }}>
                              ({z.made}-{z.attempts} · {z.pct.toFixed(1)}%)
                            </span>
                          </span>
                        </div>
                        <div
                          style={{
                            height: 5,
                            borderRadius: 99,
                            background: 'rgba(255,255,255,0.07)',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              height: '100%',
                              width: `${Math.max(3, z.share)}%`,
                              background: teamColor,
                              borderRadius: 99,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
              No tracked shot coordinates found for {person?.name || 'this player'} this
              season.
            </div>
          )}
        </div>
      )}

      {/* Game Log Tab */}
      {tab === 'log' && log && (
        <div className="box-table-scroller" style={{ borderTop: 'none' }}>
          <table className="box-table">
            <thead>
              <tr className="section-head">
                <th className="sticky-col">GAME</th>
                <th>RES</th>
                <th>MIN</th>
                <th>PTS</th>
                <th>FG</th>
                <th>3PT</th>
                <th>REB</th>
                <th>AST</th>
                <th>STL</th>
                <th>BLK</th>
                <th>TO</th>
                <th>EFF</th>
                <th>+/-</th>
              </tr>
            </thead>
            <tbody>
              {(log.rows || []).map((row, idx) => {
                const m = buildStatMap(log.headers, row.statistics);
                const { date } = formatDateTimeBadge(row.date);
                const won = row.result?.value === 'W';
                const matchedFx = findMatchingFixture(row.date, row.entityId);

                return (
                  <tr
                    key={`${row.date}-${row.entityId}-${idx}`}
                    className="player-row"
                    onClick={() => {
                      if (matchedFx) onSelectGame(matchedFx.fixtureId);
                      else onOpenTeam(row.entityId);
                    }}
                  >
                    <td className="sticky-col">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {row.imageURL && (
                          <img
                            src={row.imageURL}
                            alt=""
                            style={{ width: 16, height: 16, objectFit: 'contain', flexShrink: 0 }}
                          />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div className="player-name" style={{ fontSize: 12.5 }}>
                            {row.name}
                          </div>
                          <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                            {date}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <span
                        style={{
                          fontWeight: 700,
                          color: won ? '#4ade80' : '#f87171',
                          marginRight: 4,
                        }}
                      >
                        {row.result?.value || ''}
                      </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{row.score}</span>
                    </td>
                    <td className="stat-val muted">
                      {formatMinutesCompact(String(m.minutes || ''))}
                    </td>
                    <td className="stat-val" style={{ fontWeight: 700 }}>
                      {m.points ?? 0}
                    </td>
                    <td className="stat-val">
                      {m.fieldGoalsMade ?? 0}-{m.fieldGoalsAttempted ?? 0}
                    </td>
                    <td className="stat-val">
                      {m.pointsThreeMade ?? 0}-{m.pointsThreeAttempted ?? 0}
                    </td>
                    <td className="stat-val">{m.rebounds ?? 0}</td>
                    <td className="stat-val">{m.assists ?? 0}</td>
                    <td className="stat-val">{m.steals ?? 0}</td>
                    <td className="stat-val">{m.blocks ?? 0}</td>
                    <td className="stat-val">{m.turnovers ?? 0}</td>
                    <td className="stat-val">{m.efficiency ?? 0}</td>
                    <td
                      className={`stat-val ${
                        Number(m.plusMinus ?? 0) > 0
                          ? 'pos'
                          : Number(m.plusMinus ?? 0) < 0
                          ? 'neg'
                          : 'muted'
                      }`}
                    >
                      {m.plusMinus != null
                        ? Number(m.plusMinus) > 0
                          ? `+${m.plusMinus}`
                          : String(m.plusMinus)
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Season Splits Tab */}
      {tab === 'statistics' && stats && (
        <div className="section-stack">
          {(stats.rows || []).map((row, idx) => {
            const m = buildStatMap(stats.headers, row.statistics);

            // Determine games played: exact from active Game Log if same season, otherwise derived from totalPts / PPG
            let activeLogSeasonName: string | undefined;
            if (log?.activeSeason && log.competitions) {
              for (const comp of Object.values(log.competitions)) {
                const match = comp.seasons?.find((s) => s.seasonId === log.activeSeason);
                if (match?.nameLocal) {
                  activeLogSeasonName = match.nameLocal;
                  break;
                }
              }
            }

            const totalPoints =
              Number(m.pointsTwoMade ?? 0) * 2 +
              Number(m.pointsThreeMade ?? 0) * 3 +
              Number(m.freeThrowsMade ?? 0);
            const ppg = Number(m.pointsPerGame ?? 0);
            const gp =
              activeLogSeasonName && activeLogSeasonName === row.seasonName && log?.rows?.length
                ? log.rows.length
                : ppg > 0
                ? Math.max(1, Math.round(totalPoints / ppg))
                : null;

            const fmtNum = (k: string, dec = 1) => {
              const v = m[k];
              if (v == null || v === '') return '—';
              const n = Number(v);
              return Number.isNaN(n) ? String(v) : n.toFixed(dec);
            };
            const fmtPerGame = (k: string) => {
              const v = m[k];
              if (v == null || v === '' || !gp) return '—';
              const n = Number(v);
              return Number.isNaN(n) ? '—' : (n / gp).toFixed(1);
            };
            const fmtPct = (k: string) => {
              const v = m[k];
              if (v == null || v === '') return '—';
              const n = Number(v);
              return Number.isNaN(n) ? '—' : `${n.toFixed(1)}%`;
            };

            return (
              <div key={`${row.seasonName}-${idx}`} className="card">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 12,
                    gap: 8,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {row.seasonName}
                    {gp != null && (
                      <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)', marginLeft: 6 }}>
                        · {gp} GP
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {row.team.name}
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: 8,
                    marginBottom: 10,
                    textAlign: 'center',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {[
                    ['MPG', formatMinutesExact(String(m.minutesPerGame || ''))],
                    ['PPG', fmtNum('pointsPerGame')],
                    ['RPG', fmtPerGame('rebounds')],
                    ['APG', fmtPerGame('assists')],
                    ['FG%', fmtPct('fieldGoalsPercentage')],
                    ['2P%', fmtPct('pointsTwoPercentage')],
                    ['3P%', fmtPct('pointsThreePercentage')],
                    ['FT%', fmtPct('freeThrowsPercentage')],
                    ['SPG', fmtPerGame('steals')],
                    ['BPG', fmtPerGame('blocks')],
                    ['TO/G', fmtPerGame('turnovers')],
                    ['EFF/G', fmtPerGame('efficiency')],
                  ].map(([label, val]) => (
                    <div
                      key={label}
                      style={{
                        background: 'var(--surface-elevated)',
                        borderRadius: 8,
                        padding: '8px 4px',
                      }}
                    >
                      <div style={{ fontSize: 15, fontWeight: 800 }}>{val}</div>
                      <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                        {label}
                      </div>
                    </div>
                  ))}
                </div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                    paddingTop: 6,
                    borderTop: '1px solid var(--border)',
                  }}
                >
                  <span>Season Highs:</span>
                  <span style={{ color: 'var(--text)', fontWeight: 600 }}>
                    {m.maxPoints ?? 0} PTS · {m.maxRebounds ?? 0} REB · {m.maxAssists ?? 0} AST ·{' '}
                    {m.maxPointsThreeMade ?? 0} 3PM
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
