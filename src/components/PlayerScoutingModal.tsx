import { useEffect } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { formatPlayerMetaParts } from '../api';
import {
  formatBaselineComparatorLabel,
  type LeagueBaseline,
  type NormalizedShot,
  type ShotMetric,
} from '../shotZones';
import type { EntityRosterPlayer } from '../types';
import { CourtShotPlot, type ShotPlotMode } from './CourtShotPlot';
import { ZoneBreakdownCard } from './ZoneBreakdownCard';

export interface ScoutingModalPlayer {
  id: string;
  name: string;
  imageURL?: string | null;
  statLabel: string;
  statUnit: 'PPG' | 'FG PTS';
  playerTrackedGames?: number;
  rank: number;
  roster?: EntityRosterPlayer;
  shots: NormalizedShot[];
}

interface PlayerScoutingModalProps {
  player: ScoutingModalPlayer | null;
  teamName: string;
  teamColor: string;
  trackedGames: number;
  leagueBaseline: LeagueBaseline;
  leagueShortName?: string;
  initialMode: ShotPlotMode;
  initialMetric: ShotMetric;
  onOpenPerson: (personId: string) => void;
  onClose: () => void;
}

/** Modal presenting a player's full interactive shot efficiency map and scouting report. */
export function PlayerScoutingModal({
  player,
  teamName,
  teamColor,
  trackedGames,
  leagueBaseline,
  leagueShortName,
  initialMode,
  initialMetric,
  onOpenPerson,
  onClose,
}: PlayerScoutingModalProps) {
  useEffect(() => {
    if (!player) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [player, onClose]);

  if (!player) return null;

  const metaLine = formatPlayerMetaParts(player.roster);

  return (
    <div
      className="sheet-backdrop scouting-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${player.name} scouting report`}
      onClick={onClose}
    >
      <div
        className="sheet-panel scouting-modal-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle scouting-modal-handle" />

        {/* Player Modal Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginBottom: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
            {player.imageURL ? (
              <img
                src={player.imageURL}
                alt={player.name}
                style={{
                  width: 48,
                  height: 48,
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
                  width: 48,
                  height: 48,
                  borderRadius: 999,
                  background: '#22242c',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 16,
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                {player.roster?.bib ? `#${player.roster.bib}` : `#${player.rank}`}
              </div>
            )}

            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  flexWrap: 'wrap',
                }}
              >
                <span
                  style={{
                    fontSize: 17,
                    fontWeight: 800,
                    lineHeight: 1.2,
                  }}
                >
                  {player.name}
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '2px 7px',
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.08)',
                    color: 'var(--text)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {player.statLabel} {player.statUnit}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                {teamName}
                {metaLine ? ` · ${metaLine}` : ''} · #{player.rank} Scorer
              </div>
            </div>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                const pid = player.id;
                onClose();
                onOpenPerson(pid);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '6px 10px',
                fontSize: 12,
                color: '#60a5fa',
              }}
            >
              <span>Full Profile</span>
              <ArrowRight size={13} />
            </button>

            <button
              type="button"
              className="circle-btn"
              onClick={onClose}
              aria-label="Close player scouting modal"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {player.shots.length > 0 ? (
          <div className="card" style={{ padding: 12 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10,
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                <span
                  style={{
                    color: 'var(--text)',
                    fontSize: 13.5,
                    fontWeight: 800,
                    letterSpacing: '0.02em',
                  }}
                >
                  SHOT EFFICIENCY MAP
                </span>
                <span
                  style={{
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                  }}
                >
                  Season · {formatBaselineComparatorLabel(leagueBaseline, leagueShortName)}
                </span>
              </div>
              <span
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {player.shots.length} FGA ·{' '}
                {player.playerTrackedGames && player.playerTrackedGames > 0
                  ? `${player.playerTrackedGames}G`
                  : `${trackedGames} team G`}
              </span>
            </div>

            <CourtShotPlot
              key={`modal-${player.id}-${initialMode}-${initialMetric}`}
              shots={player.shots}
              homeColor={teamColor}
              awayColor={teamColor}
              showTeamLegend={false}
              defaultMode={initialMode}
              defaultMetric={initialMetric}
              leagueBaseline={leagueBaseline}
              leagueLabel={leagueShortName}
              subjectName={player.name}
              showEfficiencyAnalytics={true}
              splitDesktop={true}
              rightFooter={
                <ZoneBreakdownCard
                  shots={player.shots}
                  leagueBaseline={leagueBaseline}
                  accentColor={teamColor}
                  compactGrid={true}
                />
              }
            />
          </div>
        ) : (
          <div
            className="card"
            style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '24px 14px' }}
          >
            No tracked shot coordinates recorded for {player.name} across{' '}
            {trackedGames} games.
          </div>
        )}
      </div>
    </div>
  );
}
