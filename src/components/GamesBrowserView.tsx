import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Tv } from 'lucide-react';
import {
  formatDateTimeBadge,
  formatMinutesCompact,
  formatShortPlayerName,
  isGameFinished,
  isGameLive,
  parseMinutesToSeconds,
} from '../api';
import type { LeagueConfig } from '../leagues';
import type {
  FixtureBroadcast,
  FixtureDetailData,
  FixtureSummary,
  PlayerBoxRow,
  StandingRow,
} from '../types';

interface GamesBrowserViewProps {
  league: LeagueConfig;
  games: FixtureSummary[];
  loading: boolean;
  activeFixtureId: string | null;
  standingsByEntity: Record<string, StandingRow>;
  getCachedDetail?: (fixtureId: string) => FixtureDetailData | null;
  onLoadFixturePreview?: (fixtureId: string) => Promise<FixtureDetailData>;
  onSelectGame: (fixtureId: string) => void;
  onOpenPerson?: (personId: string) => void;
}

type FilterMode = 'recent' | 'upcoming' | 'all';

interface LeaderEntry {
  personId: string;
  name: string;
  imageURL?: string | null;
  bib?: string | null;
  value: number;
  subline: string;
}

interface LeaderCategory {
  key: 'pts' | 'reb' | 'ast';
  label: string;
  home: LeaderEntry | null;
  away: LeaderEntry | null;
}

function pickLeaderByStat(
  rows: PlayerBoxRow[],
  primary: (s: PlayerBoxRow['statistics']) => number,
  secondary: (s: PlayerBoxRow['statistics']) => number
): PlayerBoxRow | null {
  const active = rows.filter((r) => r.participated !== false);
  if (active.length === 0) return null;
  const sorted = [...active].sort((a, b) => {
    const pDiff = primary(b.statistics || {}) - primary(a.statistics || {});
    if (pDiff !== 0) return pDiff;
    const sDiff = secondary(b.statistics || {}) - secondary(a.statistics || {});
    if (sDiff !== 0) return sDiff;
    return (
      parseMinutesToSeconds(b.statistics?.minutes) -
      parseMinutesToSeconds(a.statistics?.minutes)
    );
  });
  return sorted[0];
}

function toLeaderEntry(
  row: PlayerBoxRow | null,
  key: 'pts' | 'reb' | 'ast'
): LeaderEntry | null {
  if (!row) return null;
  const s = row.statistics || {};
  if (key === 'pts') {
    const fgM = (s.pointsTwoMade ?? 0) + (s.pointsThreeMade ?? 0);
    const fgA = (s.pointsTwoAttempted ?? 0) + (s.pointsThreeAttempted ?? 0);
    const ftM = s.freeThrowsMade ?? 0;
    const ftA = s.freeThrowsAttempted ?? 0;
    return {
      personId: row.personId,
      name: row.personName,
      imageURL: row.personImage,
      bib: row.bib,
      value: Number(s.points ?? 0),
      subline: `${fgM}/${fgA} FG, ${ftM}/${ftA} FT`,
    };
  }
  if (key === 'reb') {
    return {
      personId: row.personId,
      name: row.personName,
      imageURL: row.personImage,
      bib: row.bib,
      value: Number(s.rebounds ?? 0),
      subline: `${s.reboundsDefensive ?? 0} DREB, ${s.reboundsOffensive ?? 0} OREB`,
    };
  }
  return {
    personId: row.personId,
    name: row.personName,
    imageURL: row.personImage,
    bib: row.bib,
    value: Number(s.assists ?? 0),
    subline: `${s.turnovers ?? 0} TO, ${formatMinutesCompact(s.minutes)} MIN`,
  };
}

function extractGameLeaderCategories(detail: FixtureDetailData): LeaderCategory[] {
  const statsRoot = detail.statistics?.data?.advanced || detail.statistics?.data?.base;
  const homeRows = statsRoot?.home?.persons?.[0]?.rows || [];
  const awayRows = statsRoot?.away?.persons?.[0]?.rows || [];

  const categories: LeaderCategory[] = [
    {
      key: 'pts',
      label: 'Points',
      home: toLeaderEntry(
        pickLeaderByStat(
          homeRows,
          (s) => s.points ?? 0,
          (s) => s.efficiency ?? -999
        ),
        'pts'
      ),
      away: toLeaderEntry(
        pickLeaderByStat(
          awayRows,
          (s) => s.points ?? 0,
          (s) => s.efficiency ?? -999
        ),
        'pts'
      ),
    },
    {
      key: 'reb',
      label: 'Rebounds',
      home: toLeaderEntry(
        pickLeaderByStat(
          homeRows,
          (s) => s.rebounds ?? 0,
          (s) => s.points ?? 0
        ),
        'reb'
      ),
      away: toLeaderEntry(
        pickLeaderByStat(
          awayRows,
          (s) => s.rebounds ?? 0,
          (s) => s.points ?? 0
        ),
        'reb'
      ),
    },
    {
      key: 'ast',
      label: 'Assists',
      home: toLeaderEntry(
        pickLeaderByStat(
          homeRows,
          (s) => s.assists ?? 0,
          (s) => s.points ?? 0
        ),
        'ast'
      ),
      away: toLeaderEntry(
        pickLeaderByStat(
          awayRows,
          (s) => s.assists ?? 0,
          (s) => s.points ?? 0
        ),
        'ast'
      ),
    },
  ];

  return categories.filter((c) => c.home || c.away);
}

function getPrimaryBroadcast(g: FixtureSummary): FixtureBroadcast | null {
  const list = g.broadcasts || [];
  return list.find((b) => b?.broadcaster && b.broadcaster.trim()) || null;
}

function formatRoundLabel(round: string | number | null | undefined): string {
  if (round == null || round === '') return '';
  const str = String(round).trim();
  const numMatch = str.match(/\d+/);
  if (numMatch && /^(spieltag|round|rd|runde)\b/i.test(str)) {
    return `Round ${numMatch[0]}`;
  }
  if (/^\d+$/.test(str)) {
    return `Round ${str}`;
  }
  return str.replace(/^Rd\s+/i, '');
}

export function GamesBrowserView({
  league,
  games,
  loading,
  activeFixtureId,
  standingsByEntity,
  getCachedDetail,
  onLoadFixturePreview,
  onSelectGame,
  onOpenPerson,
}: GamesBrowserViewProps) {
  const [filter, setFilter] = useState<FilterMode>('recent');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [previews, setPreviews] = useState<Record<string, FixtureDetailData>>({});
  const [previewLoading, setPreviewLoading] = useState<Record<string, boolean>>({});
  const [previewErrors, setPreviewErrors] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setExpandedIds({});
    setPreviews({});
    setPreviewLoading({});
    setPreviewErrors({});
  }, [league.key]);

  const toggleExpand = (fixtureId: string) => {
    const nextOpen = !expandedIds[fixtureId];
    setExpandedIds((prev) => ({ ...prev, [fixtureId]: nextOpen }));
    if (!nextOpen || !onLoadFixturePreview) return;

    const cached = previews[fixtureId] || getCachedDetail?.(fixtureId);
    if (cached) {
      setPreviews((prev) => (prev[fixtureId] ? prev : { ...prev, [fixtureId]: cached }));
      if (isGameFinished(cached.fixture.status)) {
        return;
      }
    }

    setPreviewLoading((prev) => ({ ...prev, [fixtureId]: !cached }));
    setPreviewErrors((prev) => ({ ...prev, [fixtureId]: false }));
    onLoadFixturePreview(fixtureId)
      .then((data) => {
        setPreviews((prev) => ({ ...prev, [fixtureId]: data }));
      })
      .catch(() => {
        if (!cached) {
          setPreviewErrors((prev) => ({ ...prev, [fixtureId]: true }));
        }
      })
      .finally(() => {
        setPreviewLoading((prev) => ({ ...prev, [fixtureId]: false }));
      });
  };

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

  const groupedByDate = useMemo(() => {
    const groups: Array<{
      date: string;
      roundLabel: string;
      games: FixtureSummary[];
    }> = [];
    const byDate = new Map<string, (typeof groups)[number]>();

    for (const g of filtered) {
      const { date } = formatDateTimeBadge(g.startTimeLocal || g.startTimeUTC);
      const key = date || 'TBD';
      let grp = byDate.get(key);
      if (!grp) {
        grp = {
          date: key,
          roundLabel: formatRoundLabel(g.round),
          games: [],
        };
        byDate.set(key, grp);
        groups.push(grp);
      } else if (grp.roundLabel && formatRoundLabel(g.round) !== grp.roundLabel) {
        // Mixed rounds on same date — hide group-level round label to avoid mislabeling
        grp.roundLabel = '';
      }
      grp.games.push(g);
    }
    return groups;
  }, [filtered]);

  if (loading && !games.length) {
    return (
      <div className="section-stack">
        <div className="skeleton" style={{ height: 14, width: 120 }} />
        <div className="skeleton" style={{ height: 220, borderRadius: 14 }} />
        <div className="skeleton" style={{ height: 14, width: 100 }} />
        <div className="skeleton" style={{ height: 150, borderRadius: 14 }} />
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

      <div className="section-stack games-grouped-stack">
        {groupedByDate.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
            No games found in {league.name} for this filter.
          </div>
        ) : (
          groupedByDate.map((group) => (
            <section key={group.date} className="games-date-group">
              <div className="games-date-header">
                <span>{group.date}</span>
                {group.roundLabel && <span>{group.roundLabel}</span>}
              </div>

              <div className="games-group-card">
                {group.games.map((g) => {
                  const home = g.competitors.find((c) => c.isHome) || g.competitors[0];
                  const away = g.competitors.find((c) => !c.isHome) || g.competitors[1];
                  const finished = isGameFinished(g.status?.value);
                  const live = isGameLive(g.status?.value);
                  const { time } = formatDateTimeBadge(g.startTimeLocal || g.startTimeUTC);

                  const hs = home?.score != null ? Number(home.score) : null;
                  const as = away?.score != null ? Number(away.score) : null;
                  const hasScores = (finished || live) && hs !== null && as !== null;
                  const homeWin = hasScores && hs > as;
                  const awayWin = hasScores && as > hs;

                  const homeRec = home ? standingsByEntity[home.entityId] : undefined;
                  const awayRec = away ? standingsByEntity[away.entityId] : undefined;
                  const isActive = g.fixtureId === activeFixtureId;
                  const broadcast = !finished ? getPrimaryBroadcast(g) : null;
                  const broadcasterName = broadcast?.broadcaster?.trim() || '';
                  const isOrf = /^orf\b/i.test(broadcasterName);
                  const canExpand = Boolean(onLoadFixturePreview) && (finished || live);
                  const isExpanded = canExpand && Boolean(expandedIds[g.fixtureId]);
                  const previewDetail =
                    previews[g.fixtureId] || getCachedDetail?.(g.fixtureId) || null;
                  const isLoadingPreview = Boolean(previewLoading[g.fixtureId]);
                  const hasPreviewError = Boolean(previewErrors[g.fixtureId]);
                  const leaderCategories =
                    isExpanded && previewDetail
                      ? extractGameLeaderCategories(previewDetail)
                      : [];

                  return (
                    <div
                      key={g.fixtureId}
                      className={`games-row-item ${isActive ? 'active' : ''}`}
                    >
                      <div className="games-row">
                        <button
                          type="button"
                          className={`games-row-main ${hasScores ? 'has-scores' : ''}`}
                          onClick={() => onSelectGame(g.fixtureId)}
                        >
                          <div className="games-row-teams">
                            {[
                              {
                                team: home,
                                score: hs,
                                winning: finished && homeWin,
                                losing: finished && awayWin,
                                rec: homeRec,
                              },
                              {
                                team: away,
                                score: as,
                                winning: finished && awayWin,
                                losing: finished && homeWin,
                                rec: awayRec,
                              },
                            ].map(({ team, score, winning, losing, rec }) => {
                              if (!team) return null;
                              return (
                                <div key={team.entityId} className="games-row-team">
                                  <div className="games-row-team-left">
                                    {team.logo && (
                                      <img
                                        src={team.logo}
                                        alt=""
                                        className="games-row-logo"
                                      />
                                    )}
                                    <span className="games-row-identity">
                                      <span
                                        className={`games-row-name ${losing ? 'dim' : ''}`}
                                      >
                                        {team.name}
                                      </span>
                                      {rec && (
                                        <span className="games-row-record">
                                          {rec.results.wins}-{rec.results.losses}
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                  {hasScores && (
                                    <span
                                      className={`games-row-score ${losing ? 'dim' : ''}`}
                                    >
                                      <span>{score}</span>
                                      <span className="games-row-win-slot" aria-hidden="true">
                                        {winning && <span className="games-row-win-tri" />}
                                      </span>
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </button>

                        {canExpand ? (
                          <button
                            type="button"
                            className="games-row-status games-row-expand-btn"
                            aria-expanded={isExpanded}
                            aria-label={
                              isExpanded
                                ? 'Hide top performers'
                                : 'Show top performers'
                            }
                            onClick={() => toggleExpand(g.fixtureId)}
                          >
                            {live ? (
                              <span className="games-status-live">● LIVE</span>
                            ) : (
                              <span className="games-status-final">Final</span>
                            )}
                            {live && broadcast && (
                              <span
                                className={`broadcast-badge ${isOrf ? 'orf' : ''}`}
                                title={`Live on ${broadcasterName}`}
                              >
                                <Tv size={9} aria-hidden="true" />
                                {broadcasterName}
                              </span>
                            )}
                            <ChevronDown
                              size={14}
                              className={`games-expand-chevron ${isExpanded ? 'open' : ''}`}
                              aria-hidden="true"
                            />
                          </button>
                        ) : (
                          <div className="games-row-status">
                            {live ? (
                              <span className="games-status-live">● LIVE</span>
                            ) : finished ? (
                              <span className="games-status-final">Final</span>
                            ) : (
                              <span className="games-status-time">{time || 'TBD'}</span>
                            )}
                            {broadcast &&
                              (broadcast.broadcastURL ? (
                                <a
                                  href={broadcast.broadcastURL}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`broadcast-badge link ${isOrf ? 'orf' : ''}`}
                                  title={`Watch on ${broadcasterName}`}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Tv size={9} aria-hidden="true" />
                                  {broadcasterName}
                                </a>
                              ) : (
                                <span
                                  className={`broadcast-badge ${isOrf ? 'orf' : ''}`}
                                  title={`TV: ${broadcasterName}`}
                                >
                                  <Tv size={9} aria-hidden="true" />
                                  {broadcasterName}
                                </span>
                              ))}
                          </div>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="games-leaders-drawer">
                          {isLoadingPreview && !previewDetail ? (
                            <div className="games-leaders-skeleton" aria-busy="true">
                              {['Points', 'Rebounds', 'Assists'].map((label) => (
                                <div key={label} className="games-leader-block">
                                  <div className="games-leader-top-row">
                                    <div className="games-leader-player-head left">
                                      <span className="skeleton" style={{ width: 40, height: 40, borderRadius: 999 }} />
                                      <span className="skeleton" style={{ width: 28, height: 22, borderRadius: 4 }} />
                                    </div>
                                    <span className="games-leader-label">{label}</span>
                                    <div className="games-leader-player-head right">
                                      <span className="skeleton" style={{ width: 28, height: 22, borderRadius: 4 }} />
                                      <span className="skeleton" style={{ width: 40, height: 40, borderRadius: 999 }} />
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : hasPreviewError || leaderCategories.length === 0 ? (
                            <div className="games-performers-empty">
                              {hasPreviewError
                                ? 'Could not load game leaders.'
                                : 'Game leader stats not available yet.'}
                            </div>
                          ) : (
                            leaderCategories.map((cat) => {
                              const renderSide = (
                                entry: LeaderEntry | null,
                                side: 'left' | 'right'
                              ) => {
                                if (!entry) {
                                  return <div className={`games-leader-side ${side}`} />;
                                }
                                const Tag = onOpenPerson ? 'button' : 'div';
                                return (
                                  <Tag
                                    type={onOpenPerson ? 'button' : undefined}
                                    className={`games-leader-side ${side} ${onOpenPerson ? 'interactive' : ''}`}
                                    onClick={
                                      onOpenPerson
                                        ? () => onOpenPerson(entry.personId)
                                        : undefined
                                    }
                                  >
                                    <div className={`games-leader-player-head ${side}`}>
                                      {side === 'right' && (
                                        <span className="games-leader-value">{entry.value}</span>
                                      )}
                                      {entry.imageURL ? (
                                        <img
                                          src={entry.imageURL}
                                          alt=""
                                          className="games-leader-avatar"
                                        />
                                      ) : (
                                        <span className="games-leader-avatar-fallback">
                                          #{entry.bib || '?'}
                                        </span>
                                      )}
                                      {side === 'left' && (
                                        <span className="games-leader-value">{entry.value}</span>
                                      )}
                                    </div>
                                    <div className="games-leader-name-line">
                                      <span className="games-leader-name">
                                        {formatShortPlayerName(entry.name)}
                                      </span>
                                      {entry.bib != null && entry.bib !== '' && (
                                        <span className="games-leader-bib">#{entry.bib}</span>
                                      )}
                                    </div>
                                    <div className="games-leader-subline">{entry.subline}</div>
                                  </Tag>
                                );
                              };

                              return (
                                <div key={cat.key} className="games-leader-block">
                                  <span className="games-leader-label-abs" aria-hidden="true">
                                    {cat.label}
                                  </span>
                                  <div className="games-leader-grid">
                                    {renderSide(cat.home, 'left')}
                                    {renderSide(cat.away, 'right')}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
