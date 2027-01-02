import { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  extractIdFromWidgetLink,
  fetchStatisticsLeaders,
  fetchStatisticsPersons,
  formatStatCategoryLabel,
  formatStatHeaderCode,
  formatStatHeaderName,
  formatTableStatValue,
  toSortableStatValue,
} from '../api';
import { useI18n } from '../i18n';
import type { LeagueConfig } from '../leagues';
import type { StatLeaderCategory, StatPersonsCategory } from '../types';

interface LeadersViewProps {
  league: LeagueConfig;
  seasonId?: string;
  onOpenPerson: (personId: string) => void;
  onOpenTeam: (entityId: string) => void;
}

const PREFERRED_LEADER_KEYS = [
  'pointsPerGame',
  'reboundsPerGame',
  'assistsPerGame',
  'efficiency',
  'stealsPerGame',
  'blocksPerGame',
  'pointsThreeMade',
  'minutesPerGame',
];

export function LeadersView({
  league,
  seasonId,
  onOpenPerson,
  onOpenTeam,
}: LeadersViewProps) {
  const [mode, setMode] = useState<'leaders' | 'all'>('leaders');
  const [leaders, setLeaders] = useState<StatLeaderCategory[]>([]);
  const [personsCats, setPersonsCats] = useState<StatPersonsCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [catIdx, setCatIdx] = useState(0);
  const [sortIdx, setSortIdx] = useState(0);
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [query, setQuery] = useState('');
  const { lang, msg } = useI18n();

  useEffect(() => {
    setLeaders([]);
    setPersonsCats([]);
    setCatIdx(0);
    setSortIdx(0);
    setQuery('');
  }, [league.key, seasonId, lang]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    if (mode === 'leaders' && !leaders.length) {
      fetchStatisticsLeaders(league.websiteId, seasonId || league.seasonId)
        .then((data) => {
          if (active) setLeaders(data);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoading(false);
        });
    } else if (mode === 'all' && !personsCats.length) {
      fetchStatisticsPersons(league.websiteId, seasonId || league.seasonId)
        .then((data) => {
          if (active) setPersonsCats(data);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      setLoading(false);
    }
    return () => {
      active = false;
    };
  }, [mode, league, seasonId, leaders.length, personsCats.length]);

  const orderedLeaders = useMemo(() => {
    const rank = (k: string) => {
      const idx = PREFERRED_LEADER_KEYS.indexOf(k);
      return idx === -1 ? 99 : idx;
    };
    return [...leaders].sort(
      (a, b) => rank(a.header.key) - rank(b.header.key)
    );
  }, [leaders]);

  const activeCat = personsCats[catIdx] || personsCats[0];

  const filteredLeaderboard = useMemo(() => {
    if (!activeCat) return [];
    const q = query.trim().toLowerCase();
    const list = (activeCat.statistics || []).filter((r) => {
      if (!q) return true;
      return (
        r.person.name.toLowerCase().includes(q) ||
        r.entity.name.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      const na = toSortableStatValue(a.statistics[sortIdx]);
      const nb = toSortableStatValue(b.statistics[sortIdx]);
      return sortDir === 'desc' ? nb - na : na - nb;
    });
  }, [activeCat, query, sortIdx, sortDir]);

  return (
    <div>
      <div className="filter-pills">
        <button
          type="button"
          className={`pill-btn ${mode === 'leaders' ? 'active' : ''}`}
          onClick={() => setMode('leaders')}
        >
          {msg('League Leaders', 'Liga-Leader')}
        </button>
        <button
          type="button"
          className={`pill-btn ${mode === 'all' ? 'active' : ''}`}
          onClick={() => setMode('all')}
        >
          {msg('Full Leaderboard', 'Alle Spieler')}
        </button>
      </div>

      {loading && (
        <div className="section-stack">
          <div className="skeleton" style={{ height: 150 }} />
          <div className="skeleton" style={{ height: 150 }} />
          <div className="skeleton" style={{ height: 150 }} />
        </div>
      )}

      {/* Top Leaders Cards */}
      {!loading && mode === 'leaders' && (
        <div className="section-stack">
          {orderedLeaders.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
              {msg(
                `No league leader stats available for ${league.name}.`,
                `Keine Bestenlisten-Daten für ${league.name} verfügbar.`
              )}
            </div>
          ) : (
            orderedLeaders.map((cat) => {
              const code = formatStatHeaderCode(
                cat.header.key,
                cat.header.code,
                cat.header.name
              );
              const name = formatStatHeaderName(
                cat.header.key,
                cat.header.name,
                cat.header.code
              );
              const heading =
                name && code && name.toLowerCase() !== code.toLowerCase()
                  ? `${code} (${name})`
                  : name || code;
              return (
              <div key={cat.header.key} className="card">
                <h3 className="card-title">{heading}</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {cat.data.map((entry, idx) => {
                    const pid =
                      entry.person.id ||
                      extractIdFromWidgetLink(entry.person.link, 'person');
                    const eid = entry.entity.entityId;
                    return (
                      <div
                        key={`${cat.header.key}-${entry.person.name}-${idx}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '8px 10px',
                          borderRadius: 10,
                          background: 'var(--surface-elevated)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => pid && onOpenPerson(pid)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            minWidth: 0,
                            flex: 1,
                            textAlign: 'left',
                          }}
                        >
                          <span
                            style={{
                              width: 18,
                              fontSize: 12,
                              fontWeight: 800,
                              color: idx === 0 ? '#facc15' : 'var(--text-secondary)',
                              flexShrink: 0,
                            }}
                          >
                            {idx + 1}
                          </span>
                          {entry.person.imageURL && (
                            <img
                              src={entry.person.imageURL}
                              alt=""
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 999,
                                objectFit: 'cover',
                                background: '#0a0a0d',
                                flexShrink: 0,
                              }}
                            />
                          )}
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: 13.5,
                                fontWeight: 700,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {entry.person.name}
                            </div>
                            <div
                              onClick={(e) => {
                                if (eid) {
                                  e.stopPropagation();
                                  onOpenTeam(eid);
                                }
                              }}
                              style={{
                                fontSize: 11.5,
                                color: 'var(--text-secondary)',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {entry.entity.name}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => pid && onOpenPerson(pid)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            flexShrink: 0,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          <span style={{ fontSize: 16, fontWeight: 800 }}>
                            {formatTableStatValue(entry.value)}
                          </span>
                          <ChevronRight size={14} color="var(--text-secondary)" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })
          )}
        </div>
      )}

      {/* Full Leaderboard Table */}
      {!loading && mode === 'all' && activeCat && (
        <div>
          <div className="section-stack" style={{ paddingBottom: 8 }}>
            <input
              type="text"
              className="url-input"
              placeholder={msg(
                'Search player or team...',
                'Spieler oder Team suchen…'
              )}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none' }}>
              {personsCats.map((c, i) => (
                <button
                  key={c.label.key}
                  type="button"
                  className={`pill-btn ${catIdx === i ? 'active' : ''}`}
                  onClick={() => {
                    setCatIdx(i);
                    setSortIdx(0);
                  }}
                >
                  {formatStatCategoryLabel(c.label.key, c.label.text)}
                </button>
              ))}
            </div>
          </div>

          <div className="box-table-scroller">
            <table className="box-table">
              <thead>
                <tr className="section-head">
                  <th className="sticky-col">{msg('PLAYER', 'SPIELER')}</th>
                  {activeCat.headers.map((h, idx) => (
                    <th
                      key={h.key}
                      title={formatStatHeaderName(h.key, h.name, h.code)}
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
                      {formatStatHeaderCode(h.key, h.code, h.name)}
                      {sortIdx === idx ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredLeaderboard.slice(0, 60).map((row, idx) => {
                  const pid =
                    row.person.id ||
                    extractIdFromWidgetLink(row.person.link, 'person');
                  return (
                    <tr
                      key={pid || `${row.person.name}-${idx}`}
                      className="player-row"
                      onClick={() => pid && onOpenPerson(pid)}
                    >
                      <td className="sticky-col">
                        <div>
                          <div className="player-name" style={{ fontSize: 12.5 }}>
                            {row.person.name}
                          </div>
                          <div
                            style={{
                              fontSize: 10,
                              color: 'var(--text-secondary)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {row.entity.name}
                          </div>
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
        </div>
      )}
    </div>
  );
}
