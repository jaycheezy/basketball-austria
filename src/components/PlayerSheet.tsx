import { useEffect, useMemo } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { formatMinutesExact, normalizeTeamGlowColor } from '../api';
import type { Competitor, FixtureDetailData, PlayerBoxRow } from '../types';
import { CourtShotPlot } from './CourtShotPlot';
import { extractNormalizedShots } from '../seasonShots';

interface PlayerSheetProps {
  player: PlayerBoxRow | null;
  team: Competitor | null;
  pbpDetail: FixtureDetailData | null;
  pbpLoading: boolean;
  onEnsurePbp: () => void;
  onOpenPersonProfile: (personId: string) => void;
  onClose: () => void;
}

export function PlayerSheet({
  player,
  team,
  pbpDetail,
  pbpLoading,
  onEnsurePbp,
  onOpenPersonProfile,
  onClose,
}: PlayerSheetProps) {
  useEffect(() => {
    if (!player) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [player, onClose]);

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
                  ? 'Starter'
                  : 'Bench'}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="circle-btn"
            onClick={onClose}
            aria-label="Close player sheet"
          >
            <X size={18} />
          </button>
        </div>

        <div className="player-sheet-body">
          {/* Season Profile & Game Log CTA */}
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
            marginBottom: 14,
            padding: '10px 12px',
          }}
        >
          <span>Season Averages & Game Log</span>
          <ArrowRight size={15} color="#60a5fa" />
        </button>

        {player.participated === false ? (
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
            Did Not Play {player.didNotPlayReason ? `— ${player.didNotPlayReason}` : ''}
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

            {/* Player Shot Chart */}
            <div className="card" style={{ marginBottom: 12 }}>
              <h3 className="card-title">Shot Chart</h3>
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
                  No field-goal shot coordinates recorded for {player.personName}.
                </div>
              )}
            </div>

            {/* Shooting Splits */}
            <div className="card" style={{ marginBottom: 12 }}>
              <h3 className="card-title">Shooting</h3>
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

            {/* Full Line Grid */}
            <div className="card">
              <h3 className="card-title">Full Game Line</h3>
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
                  ['Minutes', formatMinutesExact(s.minutes)],
                  ['+/-', s.plusMinus != null ? (s.plusMinus > 0 ? `+${s.plusMinus}` : String(s.plusMinus)) : '—'],
                  ['Paint PTS', String(s.pointsInThePaint ?? 0)],
                  ['Off REB', String(s.reboundsOffensive ?? 0)],
                  ['Def REB', String(s.reboundsDefensive ?? 0)],
                  ['Steals', String(s.steals ?? 0)],
                  ['Blocks', String(s.blocks ?? 0)],
                  ['Turnovers', String(s.turnovers ?? 0)],
                  ['Fouls / Drawn', `${s.foulsTotal ?? 0} / ${s.foulsDrawn ?? 0}`],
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
        </div>
      </div>
    </div>
  );
}
