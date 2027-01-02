import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { formatPeriodShort, formatShortPlayerName } from '../api';
import { useI18n } from '../i18n';
import {
  analyzeGameRotations,
  formatDurationMmSs,
  formatSignedPlusMinus,
  type PlayerRotationRow,
  type StintSegment,
} from '../rotations';
import type {
  Competitor,
  FixtureDetailData,
  PlayerBoxRow,
} from '../types';

interface GameRotationsCardProps {
  detail: FixtureDetailData;
  pbpDetail: FixtureDetailData | null;
  home: Competitor;
  away: Competitor;
  homeColor: string;
  awayColor: string;
  onSelectPlayer?: (player: PlayerBoxRow, team: Competitor) => void;
}

type RotationSubMode = 'timeline' | 'lineups';
type LineupSortMode = 'minutes' | 'plusMinus';

export function GameRotationsCard({
  detail,
  pbpDetail,
  home,
  away,
  homeColor,
  awayColor,
  onSelectPlayer,
}: GameRotationsCardProps) {
  const { msg } = useI18n();
  const [selectedSide, setSelectedSide] = useState<'home' | 'away'>('home');
  const [subMode, setSubMode] = useState<RotationSubMode>('timeline');
  const [lineupSort, setLineupSort] = useState<LineupSortMode>('minutes');
  const [selectedStintKey, setSelectedStintKey] = useState<{
    personId: string;
    stintId: string;
  } | null>(null);

  const fixtureId = detail.fixture.fixtureId;

  useEffect(() => {
    setSelectedStintKey(null);
  }, [fixtureId, selectedSide, subMode]);

  const analysis = useMemo(
    () => analyzeGameRotations(detail, pbpDetail),
    [detail, pbpDetail]
  );

  const boxRowLookup = useMemo(() => {
    const map = new Map<string, { player: PlayerBoxRow; team: Competitor }>();
    const statsRoot =
      detail.statistics?.data?.advanced || detail.statistics?.data?.base;
    for (const row of statsRoot?.home?.persons?.[0]?.rows || []) {
      if (row.personId) map.set(`${home.entityId}:${row.personId}`, { player: row, team: home });
    }
    for (const row of statsRoot?.away?.persons?.[0]?.rows || []) {
      if (row.personId) map.set(`${away.entityId}:${row.personId}`, { player: row, team: away });
    }
    return map;
  }, [detail, home, away]);

  const activeSide: 'home' | 'away' =
    selectedSide === 'home' &&
    analysis.home.players.length === 0 &&
    analysis.away.players.length > 0
      ? 'away'
      : selectedSide;

  const teamData = activeSide === 'home' ? analysis.home : analysis.away;
  const activeTeam = activeSide === 'home' ? home : away;
  const activeColor = activeSide === 'home' ? homeColor : awayColor;

  const sortedLineups = useMemo(() => {
    const list = [...teamData.lineups];
    if (lineupSort === 'plusMinus') {
      list.sort(
        (a, b) =>
          b.plusMinus - a.plusMinus ||
          b.totalSeconds - a.totalSeconds ||
          b.pointsFor - a.pointsFor
      );
    } else {
      list.sort(
        (a, b) =>
          b.totalSeconds - a.totalSeconds ||
          b.plusMinus - a.plusMinus ||
          b.pointsFor - a.pointsFor
      );
    }
    return list;
  }, [teamData.lineups, lineupSort]);

  const inspected = useMemo<{
    player: PlayerRotationRow;
    stint: StintSegment;
  } | null>(() => {
    if (!selectedStintKey) return null;
    const player = teamData.players.find(
      (p) => p.personId === selectedStintKey.personId
    );
    if (!player) return null;
    const stint = player.stints.find((s) => s.id === selectedStintKey.stintId);
    if (!stint) return null;
    return { player, stint };
  }, [selectedStintKey, teamData.players]);

  if (!analysis.hasSubstitutionData || analysis.totalDuration <= 0) {
    return null;
  }

  const handleOpenPlayer = (personId: string, fallbackName: string, fallbackBib?: string | null, fallbackStarter?: boolean, fallbackPts?: number, fallbackPm?: number) => {
    if (!onSelectPlayer) return;
    const found = boxRowLookup.get(`${activeTeam.entityId}:${personId}`);
    if (found) {
      onSelectPlayer(found.player, found.team);
      return;
    }
    onSelectPlayer(
      {
        personId,
        personName: fallbackName,
        bib: fallbackBib ?? null,
        starter: fallbackStarter,
        entityId: activeTeam.entityId,
        statistics: {
          points: fallbackPts ?? 0,
          plusMinus: fallbackPm ?? 0,
        },
      },
      activeTeam
    );
  };

  const totalDuration = analysis.totalDuration;
  const boundaries = analysis.periodBoundaries;

  return (
    <div className="card rot-card">
      {/* Header Row */}
      <div className="rot-header">
        <h3 className="card-title" style={{ margin: 0 }}>
          {msg('Rotation & Lineups', 'Rotation & Lineups')}
        </h3>

        <div className="rot-mode-toggle" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'timeline'}
            className={`rot-mode-btn ${subMode === 'timeline' ? 'active' : ''}`}
            onClick={() => setSubMode('timeline')}
          >
            {msg('Timeline', 'Zeitstrahl')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'lineups'}
            className={`rot-mode-btn ${subMode === 'lineups' ? 'active' : ''}`}
            onClick={() => setSubMode('lineups')}
          >
            {msg('5-Man Lineups', '5er-Lineups')}
          </button>
        </div>
      </div>

      {/* Team Switcher Pills */}
      <div className="rot-team-pills" role="group" aria-label={msg('Select team', 'Team wählen')}>
        {[
          { key: 'home' as const, team: home, color: homeColor },
          { key: 'away' as const, team: away, color: awayColor },
        ].map(({ key, team, color }) => {
          const isActive = activeSide === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isActive}
              className={`rot-team-pill ${isActive ? 'active' : ''}`}
              style={
                isActive
                  ? {
                      borderColor: color,
                      background: `${color}22`,
                      color: 'var(--text)',
                    }
                  : undefined
              }
              onClick={() => setSelectedSide(key)}
            >
              <span className="rot-team-dot" style={{ background: color }} />
              {team.logo && (
                <img src={team.logo} alt="" className="rot-team-logo" />
              )}
              <span className="rot-team-label">{team.code || team.name}</span>
            </button>
          );
        })}
      </div>

      {subMode === 'timeline' ? (
        <div className="rot-timeline">
          {/* Period Axis Header */}
          <div className="rot-axis-row">
            <div className="rot-axis-player">{msg('Player', 'Spieler')}</div>
            <div className="rot-axis-track">
              {boundaries.map((b) => {
                const leftPct = (b.startSec / totalDuration) * 100;
                const widthPct = (b.durationSec / totalDuration) * 100;
                return (
                  <div
                    key={b.periodId}
                    className={`rot-axis-period ${b.startSec > 0 ? 'has-sep' : ''}`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  >
                    {b.label}
                  </div>
                );
              })}
            </div>
            <div className="rot-axis-pm">+/-</div>
          </div>

          {/* Player Stint Rows */}
          <div className="rot-rows">
            {teamData.players.map((p) => {
              const pmTone =
                p.plusMinus > 0 ? 'pos' : p.plusMinus < 0 ? 'neg' : 'even';
              return (
                <div key={p.personId} className="rot-row">
                  <button
                    type="button"
                    className={`rot-player-btn ${onSelectPlayer ? 'clickable' : ''}`}
                    onClick={() =>
                      handleOpenPlayer(
                        p.personId,
                        p.name,
                        p.bib,
                        p.starter,
                        p.points,
                        p.plusMinus
                      )
                    }
                    title={`${p.name} · ${formatDurationMmSs(p.totalSeconds)}`}
                  >
                    {p.starter && (
                      <span
                        className="rot-starter-bar"
                        style={{ background: activeColor }}
                        aria-hidden="true"
                      />
                    )}
                    {p.bib && <span className="rot-player-bib">#{p.bib}</span>}
                    <span className="rot-player-name">
                      {formatShortPlayerName(p.name)}
                    </span>
                  </button>

                  <div className="rot-track">
                    {/* Period gridlines */}
                    {boundaries.map(
                      (b) =>
                        b.startSec > 0 && (
                          <span
                            key={`grid-${b.periodId}`}
                            className="rot-gridline"
                            style={{ left: `${(b.startSec / totalDuration) * 100}%` }}
                            aria-hidden="true"
                          />
                        )
                    )}

                    {/* Stint Bars */}
                    {p.stints.map((stint) => {
                      const leftPct = (stint.startSec / totalDuration) * 100;
                      const rawWidthPct = (stint.durationSec / totalDuration) * 100;
                      const widthPct = Math.max(1.2, rawWidthPct);
                      const tone =
                        stint.plusMinus > 0
                          ? 'pos'
                          : stint.plusMinus < 0
                          ? 'neg'
                          : 'even';
                      const isSel =
                        selectedStintKey?.personId === p.personId &&
                        selectedStintKey?.stintId === stint.id;
                      return (
                        <button
                          key={stint.id}
                          type="button"
                          className={`rot-stint ${tone} ${isSel ? 'selected' : ''}`}
                          style={{
                            left: `${leftPct}%`,
                            width: `${Math.min(100 - leftPct, widthPct)}%`,
                          }}
                          aria-pressed={isSel}
                          aria-label={`${p.name}: ${formatPeriodShort(stint.startPeriodId)} ${stint.startClock} to ${formatPeriodShort(stint.endPeriodId)} ${stint.endClock}, ${formatSignedPlusMinus(stint.plusMinus)}, ${stint.pointsScored} PTS`}
                          onClick={() =>
                            setSelectedStintKey((cur) =>
                              cur?.stintId === stint.id
                                ? null
                                : { personId: p.personId, stintId: stint.id }
                            )
                          }
                        >
                          {rawWidthPct >= 11 && (
                            <span className="rot-stint-label">
                              {formatSignedPlusMinus(stint.plusMinus)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className={`rot-pm-badge ${pmTone}`}>
                    {formatSignedPlusMinus(p.plusMinus)}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Stint Inspection Bar / Color Legend */}
          {inspected ? (
            <div className="rot-inspect-bar">
              <div className="rot-inspect-text">
                <strong>{formatShortPlayerName(inspected.player.name)}</strong>
                <span className="rot-inspect-sep">·</span>
                <span>
                  {formatPeriodShort(inspected.stint.startPeriodId)}{' '}
                  {inspected.stint.startClock} →{' '}
                  {formatPeriodShort(inspected.stint.endPeriodId)}{' '}
                  {inspected.stint.endClock} (
                  {formatDurationMmSs(inspected.stint.durationSec)})
                </span>
                <span className="rot-inspect-sep">·</span>
                <span>
                  {msg('Team', 'Team')}{' '}
                  <strong
                    className={`rot-pm-inline ${
                      inspected.stint.plusMinus > 0
                        ? 'pos'
                        : inspected.stint.plusMinus < 0
                        ? 'neg'
                        : 'even'
                    }`}
                  >
                    {formatSignedPlusMinus(inspected.stint.plusMinus)}
                  </strong>{' '}
                  ({inspected.stint.pointsFor}–{inspected.stint.pointsAgainst})
                </span>
                <span className="rot-inspect-sep">·</span>
                <strong>{inspected.stint.pointsScored} PTS</strong>
              </div>
              <button
                type="button"
                className="rot-inspect-close"
                aria-label={msg('Close stint details', 'Details schließen')}
                onClick={() => setSelectedStintKey(null)}
              >
                <X size={13} />
              </button>
            </div>
          ) : (
            <div className="rot-legend-bar">
              <span className="rot-legend-swatches">
                <span className="rot-legend-item">
                  <span className="rot-swatch pos" />+
                </span>
                <span className="rot-legend-item">
                  <span className="rot-swatch even" />0
                </span>
                <span className="rot-legend-item">
                  <span className="rot-swatch neg" />−
                </span>
              </span>
              <span>
                {msg(
                  'Tap any stint to inspect',
                  'Abschnitt antippen für Details'
                )}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="rot-lineups">
          <div className="rot-lineups-toolbar">
            <span className="rot-lineups-count">
              {msg(
                `${sortedLineups.length} 5-man ${sortedLineups.length === 1 ? 'unit' : 'units'}`,
                `${sortedLineups.length} ${sortedLineups.length === 1 ? '5er-Lineup' : '5er-Lineups'}`
              )}
            </span>
            <div className="rot-sort-pills">
              <button
                type="button"
                className={`rot-sort-btn ${lineupSort === 'minutes' ? 'active' : ''}`}
                onClick={() => setLineupSort('minutes')}
              >
                {msg('Minutes', 'Minuten')}
              </button>
              <button
                type="button"
                className={`rot-sort-btn ${lineupSort === 'plusMinus' ? 'active' : ''}`}
                onClick={() => setLineupSort('plusMinus')}
              >
                +/-
              </button>
            </div>
          </div>

          {sortedLineups.length === 0 ? (
            <div className="rot-empty">
              {msg(
                'No 5-player lineups tracked for this team.',
                'Keine 5er-Lineups für dieses Team erfasst.'
              )}
            </div>
          ) : (
            <div className="rot-lineup-list">
              {sortedLineups.slice(0, 10).map((unit, idx) => {
                const pmTone =
                  unit.plusMinus > 0
                    ? 'pos'
                    : unit.plusMinus < 0
                    ? 'neg'
                    : 'even';
                return (
                  <div key={unit.key} className="rot-lineup-row">
                    <span className="rot-lineup-rank">{idx + 1}</span>
                    <div className="rot-lineup-body">
                      <div className="rot-lineup-players">
                        {unit.playerIds.map((pid, pIdx) => {
                          const fullName = unit.playerNames[pIdx] || 'Player';
                          const short = formatShortPlayerName(fullName);
                          return (
                            <span key={pid} className="rot-lineup-player-item">
                              {pIdx > 0 && (
                                <span className="rot-lineup-sep" aria-hidden="true">
                                  ·
                                </span>
                              )}
                              {onSelectPlayer ? (
                                <button
                                  type="button"
                                  className="rot-lineup-player-link"
                                  onClick={() => handleOpenPlayer(pid, fullName)}
                                >
                                  {short}
                                </button>
                              ) : (
                                <span>{short}</span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                      <div className="rot-lineup-meta">
                        <span>{formatDurationMmSs(unit.totalSeconds)}</span>
                        <span>·</span>
                        <span>
                          {unit.pointsFor}–{unit.pointsAgainst}
                        </span>
                        {unit.stintCount > 1 && (
                          <>
                            <span>·</span>
                            <span>
                              {msg(
                                `${unit.stintCount} stints`,
                                `${unit.stintCount} Einsätze`
                              )}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className={`rot-lineup-pm ${pmTone}`}>
                      {formatSignedPlusMinus(unit.plusMinus)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
