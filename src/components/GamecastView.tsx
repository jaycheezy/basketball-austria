import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Calendar, ChevronDown, MapPin, Share2, Ticket, Users } from 'lucide-react';
import {
  formatDateTimeBadge,
  formatPeriodShort,
  isGameFinished,
  isGameLive,
  normalizeTeamGlowColor,
} from '../api';
import { useI18n } from '../i18n';
import type {
  Competitor,
  FixtureDetailData,
  PlayerBoxRow,
  StandingRow,
} from '../types';
import { CourtShotPlot } from './CourtShotPlot';
import {
  FloorGeneralGlyph,
  PaintGlassGlyph,
  ShotCastGlyph,
  TakeoverGlyph,
} from './GameCardGlyphs';
import {
  selectBoxScoreCardRecommendations,
  type GameCardRecommendation,
} from '../gameCardMetrics';
import { extractNormalizedShots } from '../seasonShots';
import { GameFlowChart } from './GameFlowChart';
import { GameHighlightCard } from './HighlightsSection';
import { ScoutMatchupPill } from './MatchupScoutingView';
import {
  matchVideosForFixture,
  type YouTubeHighlightVideo,
} from '../youtubeHighlights';

interface GamecastViewProps {
  detail: FixtureDetailData;
  pbpDetail: FixtureDetailData | null;
  pbpLoading: boolean;
  highlightVideos?: YouTubeHighlightVideo[];
  onEnsurePbp: () => void;
  standingsByEntity: Record<string, StandingRow>;
  latestFinishedGameId?: string;
  onJumpToGame: (fixtureId: string) => void;
  onOpenMatchup?: () => void;
  onSwitchTab: (tab: 'boxscore' | 'pbp' | 'teamstats' | 'shotchart') => void;
  onSelectPlayer: (player: PlayerBoxRow, team: Competitor) => void;
  onShareGameCard?: (
    player: PlayerBoxRow,
    team: Competitor,
    explicitRec?: GameCardRecommendation
  ) => void;
  onOpenTeam: (entityId: string) => void;
}

export function GamecastView({
  detail,
  pbpDetail,
  pbpLoading,
  highlightVideos = [],
  onEnsurePbp,
  standingsByEntity,
  latestFinishedGameId,
  onJumpToGame,
  onOpenMatchup,
  onSwitchTab,
  onSelectPlayer,
  onShareGameCard,
  onOpenTeam,
}: GamecastViewProps) {
  const [expandedPlayers, setExpandedPlayers] = useState<Record<string, boolean>>({});
  const allShots = useMemo(() => extractNormalizedShots(pbpDetail), [pbpDetail]);
  const { lang, msg } = useI18n();

  const togglePlayerExpand = (personId: string) => {
    const nextOpen = !expandedPlayers[personId];
    setExpandedPlayers((prev) => ({ ...prev, [personId]: nextOpen }));
    if (nextOpen && !pbpDetail) {
      onEnsurePbp();
    }
  };
  const { fixture, periodData = [], statistics, teamStaff } = detail;
  const home = fixture.competitors.find((c) => c.isHome) || fixture.competitors[0];
  const away = fixture.competitors.find((c) => !c.isHome) || fixture.competitors[1];
  if (!home || !away) return null;

  const statsRoot = statistics?.data?.advanced || statistics?.data?.base;
  const homeRows = statsRoot?.home?.persons?.[0]?.rows || [];
  const awayRows = statsRoot?.away?.persons?.[0]?.rows || [];
  const hasStats = homeRows.length > 0 || awayRows.length > 0;

  useEffect(() => {
    if ((hasStats || periodData.length > 0) && !pbpDetail) {
      onEnsurePbp();
    }
  }, [hasStats, periodData.length, pbpDetail, onEnsurePbp]);

  const homeColor = normalizeTeamGlowColor(home.colors?.primary, '#ef4444');
  const awayColor = normalizeTeamGlowColor(away.colors?.primary, '#3b82f6');

  const topHome = [...homeRows].sort(
    (a, b) => (b.statistics?.points ?? 0) - (a.statistics?.points ?? 0)
  )[0];
  const topAway = [...awayRows].sort(
    (a, b) => (b.statistics?.points ?? 0) - (a.statistics?.points ?? 0)
  )[0];

  const homeStanding = standingsByEntity[home.entityId];
  const awayStanding = standingsByEntity[away.entityId];
  const { date, time } = formatDateTimeBadge(fixture.startTimeLocal || fixture.startTimeUTC);

  const officials = teamStaff?.matchOfficials || [];
  const homeCoach = (teamStaff?.[home.entityId] || []).find((s) => s.role === 'COACH');
  const awayCoach = (teamStaff?.[away.entityId] || []).find((s) => s.role === 'COACH');
  const rawAttendance =
    fixture.attendance ??
    detail.banner?.fixture?.attendance ??
    pbpDetail?.fixture?.attendance ??
    pbpDetail?.banner?.fixture?.attendance;
  const attendance =
    typeof rawAttendance === 'number' && Number.isFinite(rawAttendance) && rawAttendance > 0
      ? rawAttendance
      : null;

  const homeEntity = statsRoot?.home?.entity;
  const awayEntity = statsRoot?.away?.entity;

  const homeRecs = useMemo(() => {
    if (!onShareGameCard) return new Map<string, GameCardRecommendation>();
    return selectBoxScoreCardRecommendations({
      rows: homeRows,
      team: home,
      opp: away,
      pbpDetail,
      maxPerTeam: 3,
    });
  }, [onShareGameCard, homeRows, home, away, pbpDetail]);

  const awayRecs = useMemo(() => {
    if (!onShareGameCard) return new Map<string, GameCardRecommendation>();
    return selectBoxScoreCardRecommendations({
      rows: awayRows,
      team: away,
      opp: home,
      pbpDetail,
      maxPerTeam: 3,
    });
  }, [onShareGameCard, awayRows, away, home, pbpDetail]);

  const matchedHighlights = useMemo(
    () =>
      isGameFinished(fixture.status)
        ? matchVideosForFixture(highlightVideos, fixture)
        : [],
    [highlightVideos, fixture]
  );

  return (
    <div className="section-stack">
      {/* Scheduled game callout */}
      {!hasStats && !isGameFinished(fixture.status) && (
        <div className="card" style={{ borderColor: 'rgba(59, 130, 246, 0.35)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <div style={{ fontSize: 15, fontWeight: 700 }}>
              {msg(`Matchup Preview · ${date} at ${time}`, `Vorschau · ${date}, ${time} Uhr`)}
            </div>
            {onOpenMatchup && !isGameLive(fixture.status) && <ScoutMatchupPill onClick={onOpenMatchup} />}
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
            {msg(
              'This fixture has not tipped off yet, so live box score and play-by-play stats are not populated.',
              'Dieses Spiel hat noch nicht begonnen — Boxscore und Play-by-Play werden nach Spielbeginn geladen.'
            )}
          </div>
          {latestFinishedGameId && latestFinishedGameId !== fixture.fixtureId && (
            <button
              type="button"
              className="primary-btn"
              onClick={() => onJumpToGame(latestFinishedGameId)}
            >
              {msg('View Latest Completed Box Score', 'Letzten abgeschlossenen Boxscore ansehen')}
            </button>
          )}
        </div>
      )}

      {/* Quarter Linescore */}
      {periodData.length > 0 && (
        <div className="card">
          <h3 className="card-title">{msg('Linescore', 'Viertelstände')}</h3>
          <table className="linescore-table">
            <thead>
              <tr>
                <th>Team</th>
                {periodData.map((p) => (
                  <th key={p.periodId}>{formatPeriodShort(p.periodId)}</th>
                ))}
                <th>{msg('T', 'Ges')}</th>
              </tr>
            </thead>
            <tbody>
              {[home, away].map((team) => (
                <tr key={team.entityId}>
                  <td>
                    <div className="linescore-team">
                      {team.logo && <img src={team.logo} alt="" />}
                      <span>{team.code || team.name}</span>
                    </div>
                  </td>
                  {periodData.map((p) => (
                    <td key={p.periodId}>{p.teamScore?.[team.entityId] ?? 0}</td>
                  ))}
                  <td style={{ fontWeight: 800 }}>{team.score ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Game Flow Lead-Tracker Chart */}
      {(hasStats || periodData.length > 0) && (
        <GameFlowChart
          pbpDetail={pbpDetail}
          loading={pbpLoading}
          home={home}
          away={away}
        />
      )}

      {/* Matched YouTube Highlights & Official Recap */}
      {matchedHighlights.length > 0 && (
        <GameHighlightCard
          key={fixture.fixtureId}
          videos={matchedHighlights}
        />
      )}

      {/* Top Performers */}
      {(topHome || topAway) && (
        <div className="card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
            }}
          >
            <h3 className="card-title" style={{ margin: 0 }}>
              {msg('Top Performers', 'Top-Spieler')}
            </h3>
            <button
              type="button"
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: '#60a5fa',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              onClick={() => onSwitchTab('boxscore')}
            >
              {msg('Full Box Score', 'Kompletter Boxscore')} <ArrowRight size={13} />
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[
              { player: topHome, team: home, color: homeColor, recs: homeRecs },
              { player: topAway, team: away, color: awayColor, recs: awayRecs },
            ]
              .filter((x) => x.player)
              .map(({ player, team, color, recs }) => {
                if (!player) return null;
                const s = player.statistics || {};
                const isExpanded = !!expandedPlayers[player.personId];
                const playerShots = allShots.filter((sh) => sh.personId === player.personId);
                const quickRec = recs.get(player.personId);
                const quickRecLabel = quickRec
                  ? quickRec.variant === 'takeover'
                    ? 'Game Takeover'
                    : quickRec.variant === 'floorGeneral'
                    ? 'Floor General'
                    : quickRec.variant === 'paintGlass'
                    ? 'Paint & Glass'
                    : 'Shot Cast'
                  : '';

                return (
                  <div
                    key={player.personId}
                    style={{
                      borderRadius: 12,
                      background: 'var(--surface-elevated)',
                      border: '1px solid var(--border)',
                      borderLeft: `3px solid ${color}`,
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: 10,
                        width: '100%',
                      }}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => togglePlayerExpand(player.personId)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          minWidth: 0,
                          flex: 1,
                          textAlign: 'left',
                        }}
                      >
                        {player.personImage ? (
                          <img
                            src={player.personImage}
                            alt={player.personName}
                            style={{
                              width: 40,
                              height: 40,
                              borderRadius: 999,
                              objectFit: 'cover',
                              background: '#0a0a0d',
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 40,
                              height: 40,
                              borderRadius: 999,
                              background: '#252730',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 700,
                              flexShrink: 0,
                            }}
                          >
                            #{player.bib || '?'}
                          </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 14,
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {player.personName}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                            {team.code || team.name} · #{player.bib || '-'} {player.position || ''}
                          </div>
                        </div>
                      </button>

                      {quickRec && onShareGameCard && (
                        <button
                          type="button"
                          className={`box-share-pill ${quickRec.variant}`}
                          title={`1-tap Share: ${quickRecLabel} (${quickRec.reason})`}
                          aria-label={`Share ${quickRecLabel} card for ${player.personName} (${quickRec.reason})`}
                          onClick={() => onShareGameCard(player, team, quickRec)}
                        >
                          {quickRec.variant === 'takeover' ? (
                            <TakeoverGlyph size={13} />
                          ) : quickRec.variant === 'floorGeneral' ? (
                            <FloorGeneralGlyph size={13} />
                          ) : quickRec.variant === 'paintGlass' ? (
                            <PaintGlassGlyph size={13} />
                          ) : (
                            <ShotCastGlyph size={13} />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => togglePlayerExpand(player.personId)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 11,
                          fontVariantNumeric: 'tabular-nums',
                          flexShrink: 0,
                        }}
                      >
                        <div style={{ textAlign: 'center' }}>
                          <div style={{ fontWeight: 800, fontSize: 16 }}>{s.points ?? 0}</div>
                          <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>PTS</div>
                        </div>
                        <div style={{ textAlign: 'center' }}>
                          <div style={{ fontWeight: 700, fontSize: 15 }}>{s.rebounds ?? 0}</div>
                          <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>REB</div>
                        </div>
                        <div style={{ textAlign: 'center' }}>
                          <div style={{ fontWeight: 700, fontSize: 15 }}>{s.assists ?? 0}</div>
                          <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>AST</div>
                        </div>
                        <ChevronDown
                          size={16}
                          style={{
                            color: 'var(--text-secondary)',
                            transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                            transition: 'transform 0.18s ease',
                            marginLeft: 2,
                          }}
                        />
                      </button>
                    </div>

                    {isExpanded && (
                      <div
                        style={{
                          borderTop: '1px solid var(--border)',
                          padding: '10px 12px 12px',
                          background: 'rgba(0, 0, 0, 0.22)',
                        }}
                      >
                        {pbpLoading && !pbpDetail ? (
                          <div className="skeleton" style={{ height: 190 }} />
                        ) : playerShots.length > 0 ? (
                          <CourtShotPlot
                            shots={playerShots}
                            homeColor={color}
                            awayColor={color}
                            showTeamLegend={false}
                            compact={true}
                            defaultMode="dots"
                            hideControls={true}
                          />
                        ) : (
                          <div
                            style={{
                              textAlign: 'center',
                              padding: '14px 8px',
                              fontSize: 12.5,
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {msg(
                              `No field-goal shot coordinates recorded for ${player.personName}.`,
                              `Keine Wurfkoordinaten für ${player.personName} erfasst.`
                            )}
                          </div>
                        )}

                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: onShareGameCard ? 'space-between' : 'flex-end',
                            gap: 10,
                            marginTop: 10,
                          }}
                        >
                          {onShareGameCard && (
                            <button
                              type="button"
                              className="share-card-trigger-btn"
                              onClick={() => onShareGameCard(player, team, quickRec)}
                              style={{ padding: '6px 10px', fontSize: 12 }}
                            >
                              <Share2 size={13} />
                              <span>{msg('Share Game Card', 'Spielkarte teilen')}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectPlayer(player, team)}
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              color: '#60a5fa',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            {msg('Full Player Stats', 'Alle Spieler-Stats')} <ArrowRight size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Quick Team Comparison */}
      {hasStats && homeEntity && awayEntity && (
        <div className="card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
            }}
          >
            <h3 className="card-title" style={{ margin: 0 }}>
              {msg('Team Comparison', 'Teamvergleich')}
            </h3>
            <button
              type="button"
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: '#60a5fa',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
              onClick={() => onSwitchTab('teamstats')}
            >
              {msg('All Team Stats', 'Alle Team-Stats')} <ArrowRight size={13} />
            </button>
          </div>

          {[
            {
              label: 'FG%',
              lv:
                ((homeEntity.pointsTwoMade ?? 0) + (homeEntity.pointsThreeMade ?? 0)) /
                Math.max(1, (homeEntity.pointsTwoAttempted ?? 0) + (homeEntity.pointsThreeAttempted ?? 0)) *
                100,
              rv:
                ((awayEntity.pointsTwoMade ?? 0) + (awayEntity.pointsThreeMade ?? 0)) /
                Math.max(1, (awayEntity.pointsTwoAttempted ?? 0) + (awayEntity.pointsThreeAttempted ?? 0)) *
                100,
              pct: true,
            },
            {
              label: '3P%',
              lv: homeEntity.pointsThreePercentage ?? 0,
              rv: awayEntity.pointsThreePercentage ?? 0,
              pct: true,
            },
            {
              label: 'Rebounds',
              lv: homeEntity.rebounds ?? 0,
              rv: awayEntity.rebounds ?? 0,
              pct: false,
            },
            {
              label: 'Assists',
              lv: homeEntity.assists ?? 0,
              rv: awayEntity.assists ?? 0,
              pct: false,
            },
            {
              label: msg('Turnovers', 'Ballverluste'),
              lv: homeEntity.turnovers ?? 0,
              rv: awayEntity.turnovers ?? 0,
              pct: false,
            },
          ].map((row) => {
            const total = Math.max(1, row.lv + row.rv);
            return (
              <div key={row.label} className="comp-row">
                <div className="comp-labels">
                  <span className="comp-val-left">
                    {row.pct ? `${row.lv.toFixed(1)}%` : row.lv}
                  </span>
                  <span className="comp-name">{row.label}</span>
                  <span className="comp-val-right">
                    {row.pct ? `${row.rv.toFixed(1)}%` : row.rv}
                  </span>
                </div>
                <div className="comp-bars">
                  <div className="comp-bar-track left">
                    <div
                      className="comp-bar-fill"
                      style={{
                        width: `${(row.lv / total) * 100}%`,
                        background: homeColor,
                      }}
                    />
                  </div>
                  <div className="comp-bar-track right">
                    <div
                      className="comp-bar-fill"
                      style={{
                        width: `${(row.rv / total) * 100}%`,
                        background: awayColor,
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Season Form Comparison (useful for both Scheduled & Final!) */}
      {(homeStanding || awayStanding) && (
        <div className="card">
          <h3 className="card-title">{msg('Season Context', 'Saisonform')}</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[
              { team: home, st: homeStanding },
              { team: away, st: awayStanding },
            ].map(({ team, st }) => (
              <button
                key={team.entityId}
                type="button"
                onClick={() => onOpenTeam(team.entityId)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  width: '100%',
                  textAlign: 'left',
                  padding: '4px 0',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  {team.logo && (
                    <img
                      src={team.logo}
                      alt=""
                      style={{ width: 22, height: 22, objectFit: 'contain' }}
                    />
                  )}
                  <span
                    style={{
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {team.name}
                  </span>
                </div>
                {st ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                    <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      #{st.position} ({st.results.wins}-{st.results.losses})
                    </span>
                    <div className="form-dots">
                      {(st.results.resultString || '')
                        .slice(-5)
                        .split('')
                        .map((ch, idx) => (
                          <span
                            key={idx}
                            className={`form-dot ${ch === 'W' ? 'w' : 'l'}`}
                            title={ch}
                          />
                        ))}
                    </div>
                  </div>
                ) : (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>—</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Game Info */}
      <div className="card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            marginBottom: 10,
          }}
        >
          <h3 className="card-title" style={{ margin: 0 }}>
            {msg('Game Details', 'Spieldetails')}
          </h3>
          {onOpenMatchup && isGameFinished(fixture.status) && (
            <ScoutMatchupPill
              onClick={onOpenMatchup}
              label={msg('Pre-game scout', 'Matchup-Scouting')}
              subtle
            />
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9, fontSize: 13 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)' }}>
            <Calendar size={15} />
            <span>
              {date} · {time}
            </span>
          </div>
          {fixture.venue && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)' }}>
              <MapPin size={15} />
              <span>{fixture.venue}</span>
            </div>
          )}
          {attendance != null && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)' }}>
              <Ticket size={15} />
              <span>
                {msg('Attendance', 'Zuschauer')}: {attendance.toLocaleString(lang === 'de' ? 'de-AT' : 'en-US')}
              </span>
            </div>
          )}
          {(homeCoach || awayCoach) && (
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, color: 'var(--text-secondary)' }}>
              <Users size={15} style={{ marginTop: 2, flexShrink: 0 }} />
              <span>
                {msg('Coaches', 'Trainer')}: {[homeCoach?.name, awayCoach?.name].filter(Boolean).join(' · ')}
              </span>
            </div>
          )}
          {officials.length > 0 && (
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', paddingTop: 2 }}>
              {msg('Officials', 'Schiedsrichter')}: {officials.map((o) => o.name).join(', ')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
