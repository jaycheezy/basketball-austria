import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import {
  extractIdFromWidgetLink,
  fetchEntityDetail,
  formatDateTimeBadge,
  formatStatCategoryLabel,
  formatTableStatValue,
  isGameFinished,
  isGameLive,
  normalizeTeamGlowColor,
  toSortableStatValue,
} from '../api';
import type { EntityDetailData, StandingRow } from '../types';

interface TeamDetailViewProps {
  websiteId: string;
  entityId: string;
  seasonId?: string;
  standingRow?: StandingRow;
  onSelectGame: (fixtureId: string) => void;
  onOpenPerson: (personId: string) => void;
  onBack: () => void;
}

type TeamTab = 'summary' | 'roster' | 'fixtures' | 'statistics';

export function TeamDetailView({
  websiteId,
  entityId,
  seasonId,
  standingRow,
  onSelectGame,
  onOpenPerson,
  onBack,
}: TeamDetailViewProps) {
  const [tab, setTab] = useState<TeamTab>('summary');
  const [cache, setCache] = useState<Partial<Record<TeamTab, EntityDetailData>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statCatIdx, setStatCatIdx] = useState(0);
  const [sortIdx, setSortIdx] = useState<number>(0);
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  useEffect(() => {
    setCache({});
    setTab('summary');
    setStatCatIdx(0);
  }, [entityId, websiteId, seasonId]);

  useEffect(() => {
    if (cache[tab]) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchEntityDetail(websiteId, entityId, seasonId, tab)
      .then((data) => {
        if (!active) return;
        setCache((prev) => ({ ...prev, [tab]: data }));
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load team data');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [websiteId, entityId, seasonId, tab, cache]);

  const activeData = cache[tab] || cache.summary || Object.values(cache)[0];
  const banner = activeData?.team?.banner;
  const teamColor = normalizeTeamGlowColor(banner?.color, '#dc2626');
  const teamName = banner?.name || standingRow?.team.name || 'Team';
  const teamLogo = banner?.logoURL || standingRow?.team.logoURL;

  const summary = cache.summary?.team?.summary;
  const roster = cache.roster?.team?.roster;
  const fixtures = cache.fixtures?.team?.fixtures || [];
  const statGroups = cache.statistics?.team?.statistics?.personPerformance?.items || [];
  const activeStatGroup = statGroups[statCatIdx] || statGroups[0];

  const sortedStatRows = useMemo(() => {
    if (!activeStatGroup) return [];
    const rows = [...(activeStatGroup.statistics || [])];
    rows.sort((a, b) => {
      const na = toSortableStatValue(a.statistics[sortIdx]);
      const nb = toSortableStatValue(b.statistics[sortIdx]);
      return sortDir === 'desc' ? nb - na : na - nb;
    });
    return rows;
  }, [activeStatGroup, sortIdx, sortDir]);

  return (
    <div>
      {/* Team Hero Header */}
      <section className="hero-wrap">
        <div
          className="hero-glow"
          style={{
            background: `radial-gradient(circle at 50% 15%, ${teamColor}66 0%, transparent 65%)`,
          }}
        />
        <div className="hero-content" style={{ paddingBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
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

          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            {teamLogo && (
              <img
                src={teamLogo}
                alt={teamName}
                style={{ width: 54, height: 54, objectFit: 'contain', flexShrink: 0 }}
              />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.2 }}>
                {teamName}
              </div>
              {standingRow && (
                <div
                  style={{
                    marginTop: 4,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    fontSize: 12.5,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>
                    #{standingRow.position} · {standingRow.results.wins}-
                    {standingRow.results.losses} ({standingRow.results.standingPoints} pts)
                  </span>
                  <div className="form-dots">
                    {(standingRow.results.resultString || '')
                      .slice(-5)
                      .split('')
                      .map((ch, idx) => (
                        <span key={idx} className={`form-dot ${ch === 'W' ? 'w' : 'l'}`} />
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Tabs */}
      <div className="tabs-bar" role="tablist">
        {(
          [
            ['summary', 'Overview'],
            ['roster', 'Roster'],
            ['fixtures', 'Schedule'],
            ['statistics', 'Stats'],
          ] as Array<[TeamTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`tab-btn ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="section-stack">
          <div className="card" style={{ color: '#f87171' }}>
            {error}
          </div>
        </div>
      )}

      {loading && !cache[tab] && (
        <div className="section-stack">
          <div className="skeleton" style={{ height: 120 }} />
          <div className="skeleton" style={{ height: 220 }} />
        </div>
      )}

      {/* Overview Tab */}
      {tab === 'summary' && summary && (
        <div className="section-stack">
          {(summary.featuredFixtures?.last || summary.featuredFixtures?.next) && (
            <div className="card">
              <h3 className="card-title">Recent & Next Game</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[
                  { label: 'Last Result', fx: summary.featuredFixtures?.last },
                  { label: 'Next Up', fx: summary.featuredFixtures?.next },
                ]
                  .filter((x) => x.fx && x.fx.fixtureId)
                  .map(({ label, fx }) => {
                    if (!fx || !fx.fixtureId) return null;
                    const h = fx.competitors?.home;
                    const a = fx.competitors?.away;
                    const { date, time } = formatDateTimeBadge(fx.startDateTime);
                    return (
                      <button
                        key={fx.fixtureId}
                        type="button"
                        className="game-card"
                        style={{ background: 'var(--surface-elevated)' }}
                        onClick={() => onSelectGame(fx.fixtureId!)}
                      >
                        <div className="game-card-top">
                          <span>{label}</span>
                          <span>
                            {date} · {time}
                          </span>
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            fontSize: 13.5,
                            fontWeight: 700,
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            {h?.logo && (
                              <img src={h.logo} alt="" style={{ width: 20, height: 20 }} />
                            )}
                            {h?.code || h?.name} {h?.score != null ? h.score : ''}
                          </span>
                          <span style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
                            vs
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            {a?.score != null ? a.score : ''} {a?.code || a?.name}
                            {a?.logo && (
                              <img src={a.logo} alt="" style={{ width: 20, height: 20 }} />
                            )}
                          </span>
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {summary.featuredStatLeaders?.card?.items?.length ? (
            <div className="card">
              <h3 className="card-title">
                Team Leaders · {summary.featuredStatLeaders.card.header?.code || 'Scoring'}
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {summary.featuredStatLeaders.card.items.map((item) => (
                  <button
                    key={item.person.id}
                    type="button"
                    onClick={() => onOpenPerson(item.person.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: 'var(--surface-elevated)',
                      border: '1px solid var(--border)',
                      width: '100%',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {item.person.imageURL && (
                        <img
                          src={item.person.imageURL}
                          alt=""
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 999,
                            objectFit: 'cover',
                            background: '#0a0a0d',
                          }}
                        />
                      )}
                      <span style={{ fontWeight: 600, fontSize: 13.5 }}>
                        {item.person.name}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 800, fontSize: 15 }}>
                        {formatTableStatValue(item.value)}
                      </span>
                      <ChevronRight size={14} color="var(--text-secondary)" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {summary.teamPerformanceStats?.items?.length ? (
            <div className="card">
              <h3 className="card-title">Season Averages</h3>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, 1fr)',
                  gap: 8,
                }}
              >
                {summary.teamPerformanceStats.items.map((it) => (
                  <div
                    key={it.key}
                    style={{
                      background: 'var(--surface-elevated)',
                      borderRadius: 10,
                      padding: '9px 11px',
                    }}
                  >
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{it.key}</div>
                    <div style={{ fontSize: 16, fontWeight: 800, marginTop: 2 }}>
                      {formatTableStatValue(it.value)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Roster Tab */}
      {tab === 'roster' && roster && (
        <div className="section-stack">
          <div className="card" style={{ padding: '12px 10px' }}>
            <h3 className="card-title" style={{ paddingLeft: 4 }}>
              Players ({roster.players?.rows?.length || 0})
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {(roster.players?.rows || [])
                .slice()
                .sort((a, b) => Number(a.bib || 999) - Number(b.bib || 999))
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onOpenPerson(p.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: 'var(--surface-elevated)',
                      border: '1px solid var(--border)',
                      width: '100%',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      {p.imageURL ? (
                        <img
                          src={p.imageURL}
                          alt={p.name}
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 999,
                            objectFit: 'cover',
                            background: '#0a0a0d',
                            flexShrink: 0,
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 999,
                            background: '#22242c',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 700,
                            fontSize: 12,
                            flexShrink: 0,
                          }}
                        >
                          #{p.bib || '?'}
                        </div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 700,
                            fontSize: 13.5,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {p.name}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          #{p.bib || '-'} · {p.position?.code || p.position?.name || '—'}
                          {p.height ? ` · ${p.height} cm` : ''}
                          {p.age ? ` · ${p.age}y` : ''}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={15} color="var(--text-secondary)" />
                  </button>
                ))}
            </div>
          </div>

          {roster.staff?.items?.length ? (
            <div className="card">
              <h3 className="card-title">Coaching Staff</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {roster.staff.items.map((st) => (
                  <div
                    key={st.personId || st.name}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 13,
                    }}
                  >
                    <span style={{ fontWeight: 600 }}>{st.name}</span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {st.roleLabel || st.role}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Team Schedule Tab */}
      {tab === 'fixtures' && cache.fixtures && (
        <div className="section-stack">
          {fixtures.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
              No games found for this team.
            </div>
          ) : (
            [...fixtures].reverse().map((g) => {
              const home = g.competitors.find((c) => c.isHome) || g.competitors[0];
              const away = g.competitors.find((c) => !c.isHome) || g.competitors[1];
              const finished = isGameFinished(g.status?.value);
              const live = isGameLive(g.status?.value);
              const { date, time } = formatDateTimeBadge(
                g.startTimeLocal || g.startTimeUTC
              );
              const isHomeTeam = home?.entityId === entityId;
              const opp = isHomeTeam ? away : home;
              const myScore = Number((isHomeTeam ? home?.score : away?.score) ?? 0);
              const oppScore = Number((isHomeTeam ? away?.score : home?.score) ?? 0);
              const won = finished && myScore > oppScore;

              return (
                <button
                  key={g.fixtureId}
                  type="button"
                  className="game-card"
                  onClick={() => onSelectGame(g.fixtureId)}
                >
                  <div className="game-card-top">
                    <span style={live ? { color: '#ff4d42' } : undefined}>
                      {live ? '● LIVE' : finished ? `Final · ${date}` : `${date} · ${time}`}
                    </span>
                    <span>{g.venue || ''}</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: 'var(--text-secondary)',
                          width: 20,
                        }}
                      >
                        {isHomeTeam ? 'vs' : '@'}
                      </span>
                      {opp?.logo && (
                        <img
                          src={opp.logo}
                          alt=""
                          style={{ width: 22, height: 22, objectFit: 'contain' }}
                        />
                      )}
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: 13.5,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {opp?.name}
                      </span>
                    </div>

                    {(finished || live) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
                        {finished && (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 800,
                              padding: '2px 6px',
                              borderRadius: 6,
                              background: won
                                ? 'rgba(34, 197, 94, 0.16)'
                                : 'rgba(239, 68, 68, 0.16)',
                              color: won ? '#4ade80' : '#f87171',
                            }}
                          >
                            {won ? 'W' : 'L'}
                          </span>
                        )}
                        <span style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                          {myScore}-{oppScore}
                        </span>
                      </div>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}

      {/* Team Player Stats Tab */}
      {tab === 'statistics' && cache.statistics && (
        <div>
          {statGroups.length > 1 && (
            <div className="filter-pills">
              {statGroups.map((g, i) => (
                <button
                  key={g.label.key}
                  type="button"
                  className={`pill-btn ${statCatIdx === i ? 'active' : ''}`}
                  onClick={() => {
                    setStatCatIdx(i);
                    setSortIdx(0);
                  }}
                >
                  {formatStatCategoryLabel(g.label.key, g.label.text)}
                </button>
              ))}
            </div>
          )}

          {activeStatGroup && (
            <div className="box-table-scroller">
              <table className="box-table">
                <thead>
                  <tr className="section-head">
                    <th className="sticky-col">PLAYER</th>
                    {activeStatGroup.headers.map((h, idx) => (
                      <th
                        key={h.key}
                        className={`sortable ${sortIdx === idx ? 'sorted' : ''}`}
                        onClick={() => {
                          if (sortIdx === idx) {
                            setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
                          } else {
                            setSortIdx(idx);
                            setSortDir('desc');
                          }
                        }}
                      >
                        {h.name}
                        {sortIdx === idx ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sortedStatRows.map((row, rIdx) => {
                    const pid =
                      row.person.id ||
                      extractIdFromWidgetLink(row.person.link, 'person');
                    return (
                      <tr
                        key={pid || `${row.person.name}-${rIdx}`}
                        className="player-row"
                        onClick={() => pid && onOpenPerson(pid)}
                      >
                        <td className="sticky-col">
                          <div className="player-cell">
                            <span className="player-name">{row.person.name}</span>
                          </div>
                        </td>
                        {row.statistics.map((val, cIdx) => (
                          <td key={cIdx} className="stat-val">
                            {formatTableStatValue(val)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
