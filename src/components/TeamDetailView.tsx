import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronRight, Flame } from 'lucide-react';
import {
  extractIdFromWidgetLink,
  fetchEntityDetail,
  formatDateTimeBadge,
  formatPlayerMetaParts,
  formatStatCategoryLabel,
  formatStatHeaderCode,
  formatStatHeaderName,
  formatTableStatValue,
  isGameFinished,
  isGameLive,
  normalizeTeamGlowColor,
  toSortableStatValue,
} from '../api';
import { useI18n } from '../i18n';
import type { ViewMetaOverride } from '../metadata';
import type { TeamTab } from '../routing';
import type { LeagueBaselineSnapshot } from '../shotZones';
import { computeLeagueTeamAnalytics, formatStreak } from '../teamAnalytics';
import type {
  EntityDetailData,
  EntityRosterPlayer,
  LeagueTeamOption,
  StandingRow,
} from '../types';
import { ShareButton } from './ShareButton';
import { HighlightsShelf } from './HighlightsSection';
import { TeamEfficiencyCard } from './TeamEfficiencyCard';
import { TeamNameDropdown } from './TeamSwitcher';
import {
  matchVideosForTeam,
  type YouTubeHighlightVideo,
} from '../youtubeHighlights';

interface TeamDetailViewProps {
  websiteId: string;
  entityId: string;
  seasonId?: string;
  leagueShortName?: string;
  standingRow?: StandingRow;
  leagueTeams?: LeagueTeamOption[];
  serverBaselineSnapshot?: LeagueBaselineSnapshot | null;
  highlightVideos?: YouTubeHighlightVideo[];
  initialTab?: TeamTab;
  onTabChange?: (tab: TeamTab) => void;
  onMetaChange?: (meta: ViewMetaOverride) => void;
  onSelectGame: (fixtureId: string) => void;
  onOpenMatchup?: (fixtureId: string, teamId?: string) => void;
  onOpenPerson: (personId: string) => void;
  onOpenScouting: () => void;
  onSwitchTeam?: (entityId: string) => void;
  onBack: () => void;
}

export function TeamDetailView({
  websiteId,
  entityId,
  seasonId,
  leagueShortName,
  standingRow,
  leagueTeams = [],
  serverBaselineSnapshot,
  highlightVideos = [],
  initialTab = 'summary',
  onTabChange,
  onMetaChange,
  onSelectGame,
  onOpenMatchup,
  onOpenPerson,
  onOpenScouting,
  onSwitchTeam,
  onBack,
}: TeamDetailViewProps) {
  const [tab, setTab] = useState<TeamTab>(initialTab);
  const [cache, setCache] = useState<Partial<Record<TeamTab, EntityDetailData>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statCatIdx, setStatCatIdx] = useState(0);
  const [sortIdx, setSortIdx] = useState<number>(0);
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const { lang, msg } = useI18n();

  useEffect(() => {
    setCache({});
    setTab(initialTab);
    setStatCatIdx(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId, websiteId, seasonId, lang]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const handleSelectTab = (next: TeamTab) => {
    setTab(next);
    onTabChange?.(next);
  };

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

  // Prefetch roster on Overview so Team Leaders rows show #bib, position, and height
  useEffect(() => {
    if (tab !== 'summary' || cache.roster) return;
    let active = true;
    fetchEntityDetail(websiteId, entityId, seasonId, 'roster')
      .then((data) => {
        if (!active) return;
        setCache((prev) => (prev.roster ? prev : { ...prev, roster: data }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab, websiteId, entityId, seasonId, cache.roster]);

  const activeData = cache[tab] || cache.summary || Object.values(cache)[0];
  const banner = activeData?.team?.banner;
  const teamColor = normalizeTeamGlowColor(banner?.color, '#dc2626');
  const teamName = banner?.name || standingRow?.team.name || 'Team';
  const teamLogo = banner?.logoURL || standingRow?.team.logoURL;

  useEffect(() => {
    onMetaChange?.({
      entityName: teamName !== 'Team' ? teamName : undefined,
      accentColor: banner?.color ? normalizeTeamGlowColor(banner.color, '#0a0a0c') : undefined,
    });
  }, [onMetaChange, teamName, banner?.color]);

  const summary = cache.summary?.team?.summary;
  const leagueAnalytics = useMemo(
    () =>
      computeLeagueTeamAnalytics(serverBaselineSnapshot, {
        websiteId,
        seasonId,
      }),
    [serverBaselineSnapshot, websiteId, seasonId]
  );
  const heroStreak = standingRow
    ? formatStreak(standingRow.results.streak, standingRow.results.resultString)
    : null;
  const teamVideos = useMemo(
    () =>
      teamName && teamName !== 'Team'
        ? matchVideosForTeam(highlightVideos, teamName, 10)
        : [],
    [highlightVideos, teamName]
  );
  const roster = cache.roster?.team?.roster;
  const rosterById = useMemo(() => {
    const map: Record<string, EntityRosterPlayer> = {};
    for (const p of roster?.players?.rows || []) {
      map[p.id] = p;
    }
    return map;
  }, [roster]);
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
      <section className="hero-wrap team-detail-hero">
        <div
          className="hero-glow"
          style={{
            background: `radial-gradient(circle at 50% 15%, ${teamColor}66 0%, transparent 65%)`,
          }}
        />
        <div className="hero-content" style={{ paddingBottom: 14 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
            }}
          >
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
              <ArrowLeft size={15} /> {msg('Back', 'Zurück')}
            </button>

            <ShareButton />
          </div>

          <div
            className="team-hero-identity"
            style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 14 }}
          >
            {teamLogo && (
              <img
                src={teamLogo}
                alt={teamName}
                style={{ width: 54, height: 54, objectFit: 'contain', flexShrink: 0 }}
              />
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              {onSwitchTeam && leagueTeams.length > 1 ? (
                <TeamNameDropdown
                  teamName={teamName}
                  teams={leagueTeams}
                  activeEntityId={entityId}
                  onSelectTeam={onSwitchTeam}
                />
              ) : (
                <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.2 }}>
                  {teamName}
                </div>
              )}
              {standingRow && (
                <div
                  style={{
                    marginTop: 4,
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    fontSize: 12.5,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>
                    #{standingRow.position} · {standingRow.results.wins}-
                    {standingRow.results.losses} ({standingRow.results.standingPoints} pts)
                  </span>
                  {heroStreak && heroStreak.type !== 'none' && (
                    <span className={`streak-badge ${heroStreak.type}`}>
                      {heroStreak.text}
                    </span>
                  )}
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
            ['summary', msg('Overview', 'Übersicht')],
            ['roster', msg('Roster', 'Kader')],
            ['fixtures', msg('Schedule', 'Spielplan')],
            ['statistics', msg('Stats', 'Statistiken')],
          ] as Array<[TeamTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`tab-btn ${tab === id ? 'active' : ''}`}
            onClick={() => handleSelectTab(id)}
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
          {(summary.featuredFixtures?.previous ||
            summary.featuredFixtures?.last ||
            summary.featuredFixtures?.next) && (
            <div className="card">
              <h3 className="card-title">{msg('Recent & Next Game', 'Letztes & Nächstes Spiel')}</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[
                  {
                    label: msg('Last Result', 'Letztes Spiel'),
                    fx:
                      summary.featuredFixtures?.previous ||
                      summary.featuredFixtures?.last,
                  },
                  { label: msg('Next Up', 'Nächstes Spiel'), fx: summary.featuredFixtures?.next },
                ]
                  .filter((x) => x.fx && x.fx.fixtureId)
                  .map(({ label, fx }) => {
                    if (!fx || !fx.fixtureId) return null;
                    const h = fx.competitors?.home;
                    const a = fx.competitors?.away;
                    const { date, time } = formatDateTimeBadge(
                      fx.startTimeLocal || fx.startTimeUTC || fx.startDateTime
                    );
                    const venueName =
                      typeof fx.venue === 'string'
                        ? fx.venue
                        : fx.venue?.name || '';
                    const isNext = label === 'Next Up';
                    const canScout =
                      Boolean(onOpenMatchup) &&
                      Boolean(fx.fixtureId) &&
                      Boolean(h?.entityId && a?.entityId && h.entityId !== a.entityId) &&
                      Boolean(fx.startTimeLocal || fx.startTimeUTC || fx.startDateTime) &&
                      !isGameLive(fx.status);
                    return (
                      <div key={fx.fixtureId} className="team-fixture-card-wrap">
                        <button
                          type="button"
                          className="game-card"
                          style={{ background: 'var(--surface-elevated)' }}
                          onClick={() => onSelectGame(fx.fixtureId!)}
                        >
                          <div className="game-card-top">
                            <span>
                              {label} · {date}
                              {time ? ` · ${time}` : ''}
                            </span>
                            <span>{venueName}</span>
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
                        {canScout && onOpenMatchup && (
                          <div className="team-fixture-scout-row">
                            <button
                              type="button"
                              className={`team-fixture-scout-btn${isNext ? '' : ' subtle'}`}
                              onClick={() => onOpenMatchup(fx.fixtureId!, entityId)}
                            >
                              <Flame size={11} aria-hidden="true" />
                              {isNext ? 'Scout Matchup' : 'Pre-game scout'}
                              <ArrowUpRight size={11} aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {leagueAnalytics && leagueAnalytics.teams[entityId] && (
            <TeamEfficiencyCard
              analytics={leagueAnalytics}
              entityId={entityId}
              leagueShortName={leagueShortName}
            />
          )}

          {summary.featuredStatLeaders?.card?.items?.length ? (
            <div className="card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 12,
                }}
              >
                <h3 className="card-title" style={{ margin: 0 }}>
                  {msg('Team Leaders', 'Team-Leader')} ·{' '}
                  {(() => {
                    const hdr = summary.featuredStatLeaders.card.header;
                    if (!hdr) return msg('Scoring', 'Punkte');
                    if (hdr.code === 'Punkte pro Spiel') {
                      return msg('Scoring (PPG)', 'Punkte (PPG)');
                    }
                    const name = formatStatHeaderName(undefined, hdr.name, hdr.code);
                    const code = formatStatHeaderCode(undefined, hdr.code, hdr.name);
                    if (name && code && name.toLowerCase() !== code.toLowerCase()) {
                      return `${name} (${code})`;
                    }
                    return name || code || msg('Scoring', 'Punkte');
                  })()}
                </h3>
                <button
                  type="button"
                  onClick={onOpenScouting}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: 'rgba(249, 115, 22, 0.14)',
                    border: '1px solid rgba(249, 115, 22, 0.38)',
                    color: '#fb923c',
                    fontSize: 11.5,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Flame size={12} />
                  <span>{msg('Shot Scouting', 'Wurf-Scouting')}</span>
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {summary.featuredStatLeaders.card.items.map((item) => {
                  const rp = rosterById[item.person.id];
                  const metaLine = formatPlayerMetaParts(rp);

                  return (
                    <button
                      key={item.person.id}
                      type="button"
                      onClick={() => onOpenPerson(item.person.id)}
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
                        {item.person.imageURL ? (
                          <img
                            src={item.person.imageURL}
                            alt=""
                            style={{
                              width: 38,
                              height: 38,
                              borderRadius: 999,
                              objectFit: 'cover',
                              background: '#0a0a0d',
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 38,
                              height: 38,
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
                            {rp?.bib ? `#${rp.bib}` : '?'}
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
                            {item.person.name}
                          </div>
                          {metaLine && (
                            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              {metaLine}
                            </div>
                          )}
                        </div>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          flexShrink: 0,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        <div style={{ textAlign: 'right', lineHeight: 1.15 }}>
                          <div style={{ fontWeight: 800, fontSize: 15 }}>
                            {formatTableStatValue(item.value)}
                          </div>
                          <div style={{ fontSize: 9.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                            PPG
                          </div>
                        </div>
                        <ChevronRight size={14} color="var(--text-secondary)" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {teamVideos.length > 0 && (
            <HighlightsShelf
              key={entityId}
              title="Highlights & Clips"
              videos={teamVideos}
            />
          )}

          {summary.teamPerformanceStats?.items?.length ? (
            <div className="card">
              <h3 className="card-title">{msg('Season Averages', 'Saisonschnitt')}</h3>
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
              {msg('Players', 'Spieler')} ({roster.players?.rows?.length || 0})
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
                          {formatPlayerMetaParts(p) || `#${p.bib || '-'}`}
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
              <h3 className="card-title">{msg('Coaching Staff', 'Trainerteam')}</h3>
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
              {msg('No games found for this team.', 'Keine Spiele für dieses Team gefunden.')}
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

              const canScoutUpcoming =
                Boolean(onOpenMatchup) &&
                !finished &&
                !live &&
                !g.timesUnconfirmed &&
                Boolean(g.startTimeUTC || g.startTimeLocal) &&
                Boolean(home?.entityId && away?.entityId && home.entityId !== away.entityId);

              return (
                <div key={g.fixtureId} className="team-fixture-card-wrap">
                  <button
                    type="button"
                    className="game-card"
                    onClick={() => onSelectGame(g.fixtureId)}
                  >
                    <div className="game-card-top">
                      <span style={live ? { color: '#ff4d42' } : undefined}>
                        {live
                          ? '● LIVE'
                          : finished
                          ? `${msg('Final', 'Ende')} · ${date}`
                          : `${date} · ${time}`}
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
                  {canScoutUpcoming && onOpenMatchup && (
                    <div className="team-fixture-scout-row">
                      <button
                        type="button"
                        className="team-fixture-scout-btn"
                        onClick={() => onOpenMatchup(g.fixtureId, entityId)}
                      >
                        <Flame size={11} aria-hidden="true" />
                        {msg('Scout Matchup', 'Matchup-Scouting')}
                        <ArrowUpRight size={11} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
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
                    <th className="sticky-col">{msg('PLAYER', 'SPIELER')}</th>
                    {activeStatGroup.headers.map((h, idx) => (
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
