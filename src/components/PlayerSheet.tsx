import { useEffect, useMemo } from 'react';
import { ArrowRight, Share2, X } from 'lucide-react';
import { formatMinutesExact, normalizeTeamGlowColor } from '../api';
import { useI18n } from '../i18n';
import {
  resolvePlayerGameCard,
  type GameCardRecommendation,
} from '../gameCardMetrics';
import {
  computePlayerGameAdvanced,
  computePlayerPbpContext,
} from '../pbpAnalytics';
import type { Competitor, FixtureDetailData, PlayerBoxRow } from '../types';
import { CourtShotPlot } from './CourtShotPlot';
import {
  FloorGeneralGlyph,
  PaintGlassGlyph,
  ShotCastGlyph,
  TakeoverGlyph,
} from './GameCardGlyphs';
import { extractNormalizedShots } from '../seasonShots';

interface PlayerSheetProps {
  player: PlayerBoxRow | null;
  team: Competitor | null;
  fixtureDetail?: FixtureDetailData | null;
  pbpDetail: FixtureDetailData | null;
  pbpLoading: boolean;
  suppressEscape?: boolean;
  onEnsurePbp: () => void;
  onShareGameCard?: (
    player: PlayerBoxRow,
    team: Competitor,
    recommendation?: GameCardRecommendation
  ) => void;
  onOpenPersonProfile: (personId: string) => void;
  onClose: () => void;
}

export function PlayerSheet({
  player,
  team,
  fixtureDetail = null,
  pbpDetail,
  pbpLoading,
  suppressEscape = false,
  onEnsurePbp,
  onShareGameCard,
  onOpenPersonProfile,
  onClose,
}: PlayerSheetProps) {
  const { msg } = useI18n();
  useEffect(() => {
    if (!player) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !suppressEscape) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [player, suppressEscape, onClose]);

  useEffect(() => {
    if (player && player.participated !== false && !pbpDetail) {
      onEnsurePbp();
    }
  }, [player, pbpDetail, onEnsurePbp]);

  const playerShots = useMemo(() => {
    if (!player || !pbpDetail) return [];
    return extractNormalizedShots(pbpDetail).filter(
      (s) => s.personId === player.personId
    );
  }, [player, pbpDetail]);

  const playerAdvanced = useMemo(() => {
    if (!player || player.participated === false) return null;
    const statsRoot =
      fixtureDetail?.statistics?.data?.advanced ||
      fixtureDetail?.statistics?.data?.base;
    const teamEntity =
      team?.isHome === true
        ? statsRoot?.home?.entity
        : team?.isHome === false
        ? statsRoot?.away?.entity
        : undefined;
    const regPeriods = fixtureDetail?.fixture.profile?.numberOfPeriods || 4;
    const regLen = fixtureDetail?.fixture.profile?.periodLength || 10;
    const otLen = fixtureDetail?.fixture.profile?.overtimeLength || 5;
    const periods = (fixtureDetail?.periodData || []).filter(
      (p) => p.started !== false || p.ended || p.teamScore != null
    );
    const gameMinutes =
      periods.length > 0
        ? periods.reduce((acc, p) => {
            const isOt = Boolean(p.isOvertime || p.periodId > regPeriods);
            return acc + (p.durationMinutes || (isOt ? otLen : regLen));
          }, 0)
        : regPeriods * regLen;

    return computePlayerGameAdvanced(player.statistics || {}, {
      teamEntity,
      gameMinutes,
    });
  }, [player, team, fixtureDetail]);

  const pbpContext = useMemo(() => {
    if (!player || !pbpDetail) return null;
    return computePlayerPbpContext(pbpDetail, player.personId, team?.entityId);
  }, [player, pbpDetail, team?.entityId]);

  const cardRecommendation = useMemo(() => {
    if (!player || !team || player.participated === false) return null;
    const competitors = fixtureDetail?.fixture?.competitors || [];
    const opp = competitors.find((c) => c.entityId !== team.entityId) || null;
    const statsRoot =
      fixtureDetail?.statistics?.data?.advanced ||
      fixtureDetail?.statistics?.data?.base;
    const rows = team.isHome
      ? statsRoot?.home?.persons?.[0]?.rows || []
      : statsRoot?.away?.persons?.[0]?.rows || [];
    return resolvePlayerGameCard({
      player,
      team,
      opp,
      teamRows: rows,
      pbpDetail,
    });
  }, [player, team, fixtureDetail, pbpDetail]);

  if (!player) return null;

  const s = player.statistics || {};
  const fgM = (s.pointsTwoMade ?? 0) + (s.pointsThreeMade ?? 0);
  const fgA = (s.pointsTwoAttempted ?? 0) + (s.pointsThreeAttempted ?? 0);
  const fgPct = fgA ? `${((fgM / fgA) * 100).toFixed(1)}%` : '—';
  const teamColor = normalizeTeamGlowColor(team?.colors?.primary, '#ef4444');

  return (
    <div className="sheet-backdrop player-sheet-backdrop" onClick={onClose}>
      <div
        className="sheet-panel player-sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label={`${player.personName} game stats`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="player-sheet-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            {player.personImage ? (
              <img
                src={player.personImage}
                alt={player.personName}
                style={{
                  width: 52,
                  height: 52,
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
                  width: 52,
                  height: 52,
                  borderRadius: 999,
                  background: '#22242c',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 17,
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
                  fontSize: 18,
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {player.personName}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {team?.name} · #{player.bib || '-'} {player.position || ''} ·{' '}
                {player.participated === false
                  ? 'DNP'
                  : player.starter
                  ? msg('Starter', 'Starter')
                  : msg('Bench', 'Bank')}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="circle-btn"
            onClick={onClose}
            aria-label={msg('Close player sheet', 'Spieleransicht schließen')}
          >
            <X size={18} />
          </button>
        </div>

        <div className="player-sheet-body">
        {player.participated === false ? (
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
            {msg('Did Not Play', 'Nicht eingesetzt')}{' '}
            {player.didNotPlayReason ? `— ${player.didNotPlayReason}` : ''}
          </div>
        ) : (
          <>
            {/* Headline 4-Stat Strip */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: 8,
                marginBottom: 14,
              }}
            >
              {[
                { label: 'PTS', val: s.points ?? 0 },
                { label: 'REB', val: s.rebounds ?? 0 },
                { label: 'AST', val: s.assists ?? 0 },
                { label: 'EFF', val: s.efficiency ?? '-' },
              ].map((item) => (
                <div
                  key={item.label}
                  className="card"
                  style={{ padding: '10px 6px', textAlign: 'center' }}
                >
                  <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'var(--font-display)' }}>
                    {item.val}
                  </div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                    {item.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Player Shot Chart + Share Card Options */}
            <div className="card" style={{ marginBottom: 12 }}>
              <h3 className="card-title">{msg('Shot Chart', 'Wurfkarte')}</h3>
              {pbpLoading && !pbpDetail ? (
                <div className="skeleton" style={{ height: 190 }} />
              ) : playerShots.length > 0 ? (
                <CourtShotPlot
                  shots={playerShots}
                  homeColor={teamColor}
                  awayColor={teamColor}
                  showTeamLegend={false}
                  compact={true}
                  defaultMode="dots"
                  hideControls={true}
                />
              ) : (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '12px 6px',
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

              {team && onShareGameCard && cardRecommendation && (
                <div className="player-sheet-share-section">
                  <div className="player-sheet-share-heading">
                    <Share2 size={11} />
                    <span>{msg('Share Game Card', 'Spielkarte teilen')}</span>
                  </div>
                  {(() => {
                    const variant = cardRecommendation.variant;
                    const title =
                      variant === 'takeover'
                        ? 'Game Takeover'
                        : variant === 'floorGeneral'
                        ? 'Floor General'
                        : variant === 'paintGlass'
                        ? 'Paint & Glass'
                        : 'Shot Cast';
                    const formatNote =
                      variant === 'takeover'
                        ? 'Shot Map · Game Flow'
                        : variant === 'floorGeneral'
                        ? 'Dime Map · Connections'
                        : variant === 'paintGlass'
                        ? '2.5D Rim Pulse'
                        : '2.5D Arcs · Team Share';
                    const subtitle = cardRecommendation.reason
                      ? `${cardRecommendation.reason} · ${formatNote}`
                      : formatNote;
                    return (
                      <button
                        type="button"
                        className={`player-sheet-share-btn player-sheet-share-featured ${variant} ${
                          cardRecommendation.earned ? 'recommended' : ''
                        }`}
                        onClick={() =>
                          onShareGameCard(player, team, cardRecommendation)
                        }
                      >
                        <span className={`player-sheet-share-icon ${variant}`}>
                          {variant === 'takeover' ? (
                            <TakeoverGlyph size={17} />
                          ) : variant === 'floorGeneral' ? (
                            <FloorGeneralGlyph size={17} />
                          ) : variant === 'paintGlass' ? (
                            <PaintGlassGlyph size={17} />
                          ) : (
                            <ShotCastGlyph size={17} />
                          )}
                        </span>
                        <span className="player-sheet-share-copy">
                          <span className="player-sheet-share-title">
                            {title}
                            {cardRecommendation.earned && (
                              <span className={`player-sheet-share-tag ${variant}`}>
                                Badge
                              </span>
                            )}
                          </span>
                          <span className="player-sheet-share-sub">{subtitle}</span>
                        </span>
                        <span className="player-sheet-share-cta" aria-hidden="true">
                          <ArrowRight size={15} />
                        </span>
                      </button>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Shooting Splits */}
            <div className="card" style={{ marginBottom: 12 }}>
              <h3 className="card-title">{msg('Shooting', 'Wurfquoten')}</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, textAlign: 'center' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>{fgM}-{fgA}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>FG ({fgPct})</div>
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>
                    {s.pointsTwoMade ?? 0}-{s.pointsTwoAttempted ?? 0}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    2P ({s.pointsTwoPercentage != null ? `${Math.round(s.pointsTwoPercentage)}%` : '—'})
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>
                    {s.pointsThreeMade ?? 0}-{s.pointsThreeAttempted ?? 0}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    3P ({s.pointsThreePercentage != null ? `${Math.round(s.pointsThreePercentage)}%` : '—'})
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>
                    {s.freeThrowsMade ?? 0}-{s.freeThrowsAttempted ?? 0}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    FT ({s.freeThrowsPercentage != null ? `${Math.round(s.freeThrowsPercentage)}%` : '—'})
                  </div>
                </div>
              </div>
            </div>

            {/* Advanced Efficiency, Creation & Per-40 Pace */}
            {playerAdvanced && (
              <div className="card" style={{ marginBottom: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 10,
                  }}
                >
                  <h3 className="card-title" style={{ margin: 0 }}>
                    {msg('Efficiency & Usage', 'Effizienz & Usage')}
                  </h3>
                  {playerAdvanced.tripleDouble ? (
                    <span className="dd-badge td">Triple-Double</span>
                  ) : playerAdvanced.doubleDouble ? (
                    <span className="dd-badge">Double-Double</span>
                  ) : null}
                </div>

                <div className="adv-mini-grid">
                  {[
                    {
                      label: 'TS%',
                      val:
                        playerAdvanced.tsPct != null
                          ? `${playerAdvanced.tsPct.toFixed(1)}%`
                          : '—',
                    },
                    {
                      label: 'eFG%',
                      val:
                        playerAdvanced.efgPct != null
                          ? `${playerAdvanced.efgPct.toFixed(1)}%`
                          : '—',
                    },
                    {
                      label: 'USG%',
                      val:
                        playerAdvanced.usgPct != null
                          ? `${playerAdvanced.usgPct.toFixed(1)}%`
                          : '—',
                    },
                    {
                      label: 'AST/TO',
                      val:
                        playerAdvanced.astToRatio != null
                          ? playerAdvanced.astToRatio.toFixed(2)
                          : '—',
                    },
                  ].map((item) => (
                    <div key={item.label} className="adv-mini-tile">
                      <div className="adv-mini-val">{item.val}</div>
                      <div className="adv-mini-label">{item.label}</div>
                    </div>
                  ))}
                </div>

                {pbpContext &&
                  (pbpContext.madeFg > 0 || pbpContext.pairedAssists > 0) && (
                    <div className="adv-pbp-meta">
                      {pbpContext.madeFg > 0 && pbpContext.assistedPct != null && (
                        <span>
                          FGM Creation:{' '}
                          <strong>{pbpContext.assistedPct.toFixed(0)}% ast</strong> (
                          {pbpContext.assistedFg} ast / {pbpContext.unassistedFg} unast)
                        </span>
                      )}
                      {pbpContext.pairedAssists > 0 && (
                        <span>
                          Pts Created:{' '}
                          <strong>
                            {(s.points ?? 0) + pbpContext.assistedPoints}
                          </strong>{' '}
                          ({pbpContext.assistedPoints} off {pbpContext.pairedAssists} ast)
                        </span>
                      )}
                    </div>
                  )}

                {playerAdvanced.per40 && (
                  <div className="adv-per40-strip">
                    <span className="adv-per40-label">{msg('Per 40m', 'Pro 40m')}</span>
                    <span>
                      <strong>{playerAdvanced.per40.pts.toFixed(1)}</strong> PTS
                    </span>
                    <span>
                      <strong>{playerAdvanced.per40.reb.toFixed(1)}</strong> REB
                    </span>
                    <span>
                      <strong>{playerAdvanced.per40.ast.toFixed(1)}</strong> AST
                    </span>
                    {playerAdvanced.per40.eff != null && (
                      <span>
                        <strong>{playerAdvanced.per40.eff.toFixed(1)}</strong> EFF
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Full Line Grid */}
            <div className="card">
              <h3 className="card-title">{msg('Full Game Line', 'Komplette Spielwerte')}</h3>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: 10,
                  fontSize: 13,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {[
                  [msg('Minutes', 'Minuten'), formatMinutesExact(s.minutes)],
                  ['+/-', s.plusMinus != null ? (s.plusMinus > 0 ? `+${s.plusMinus}` : String(s.plusMinus)) : '—'],
                  [msg('Paint PTS', 'Zone-Pkt.'), String(s.pointsInThePaint ?? 0)],
                  ['Off REB', String(s.reboundsOffensive ?? 0)],
                  ['Def REB', String(s.reboundsDefensive ?? 0)],
                  ['Steals', String(s.steals ?? 0)],
                  ['Blocks', String(s.blocks ?? 0)],
                  [msg('Turnovers', 'Ballverluste'), String(s.turnovers ?? 0)],
                  [msg('Fouls / Drawn', 'Fouls / Gefoult'), `${s.foulsTotal ?? 0} / ${s.foulsDrawn ?? 0}`],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    style={{
                      background: 'var(--surface-elevated)',
                      borderRadius: 8,
                      padding: '8px 10px',
                    }}
                  >
                    <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>{k}</div>
                    <div style={{ fontWeight: 700, marginTop: 2 }}>{v}</div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

          {/* Season Profile & Game Log CTA at bottom */}
          <button
            type="button"
            className="secondary-btn"
            onClick={() => {
              const pid = player.personId;
              onClose();
              onOpenPersonProfile(pid);
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: 14,
              padding: '11px 14px',
            }}
          >
            <span>
              {msg('Season Averages & Game Log', 'Saisonwerte & Spielprotokoll')}
            </span>
            <ArrowRight size={15} color="#60a5fa" />
          </button>
        </div>
      </div>
    </div>
  );
}
