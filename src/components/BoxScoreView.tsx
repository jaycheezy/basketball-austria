import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  formatMinutesCompact,
  formatMinutesExact,
  formatShortPlayerName,
  isGameLive,
  parseMinutesToSeconds,
} from '../api';
import { useI18n } from '../i18n';
import {
  selectBoxScoreCardRecommendations,
  type GameCardRecommendation,
} from '../gameCardMetrics';
import {
  FloorGeneralGlyph,
  PaintGlassGlyph,
  ShotCastGlyph,
  TakeoverGlyph,
} from './GameCardGlyphs';
import { computePlayerGameAdvanced } from '../pbpAnalytics';
import type {
  Competitor,
  FixtureDetailData,
  PlayerBoxRow,
  PlayerStatsValues,
  TeamStatisticsBlock,
} from '../types';

interface BoxScoreViewProps {
  detail: FixtureDetailData;
  pbpDetail?: FixtureDetailData | null;
  onSelectPlayer: (player: PlayerBoxRow, team: Competitor) => void;
  onQuickShareCard?: (
    player: PlayerBoxRow,
    team: Competitor,
    recommendation: GameCardRecommendation
  ) => void;
  onOpenTeam: (entityId: string) => void;
}

type SortDirection = 'desc' | 'asc';

interface ColumnTeamContext {
  teamEntity: PlayerStatsValues;
  gameMinutes: number;
  isTeamRow?: boolean;
}

interface ColumnDef {
  key: string;
  label: string;
  compact: boolean;
  sortValue: (s: PlayerStatsValues, ctx: ColumnTeamContext) => number;
  renderCell: (s: PlayerStatsValues, isAllStats: boolean, ctx: ColumnTeamContext) => string;
  colorClass?: (s: PlayerStatsValues) => string;
}

const COLUMNS: ColumnDef[] = [
  {
    key: 'min',
    label: 'MIN',
    compact: true,
    sortValue: (s) => parseMinutesToSeconds(s.minutes),
    renderCell: (s, all) => (all ? formatMinutesExact(s.minutes) : formatMinutesCompact(s.minutes)),
    colorClass: () => 'muted',
  },
  {
    key: 'pts',
    label: 'PTS',
    compact: true,
    sortValue: (s) => s.points ?? 0,
    renderCell: (s) => String(s.points ?? 0),
  },
  {
    key: 'fg',
    label: 'FG',
    compact: true,
    sortValue: (s) => (s.pointsTwoMade ?? 0) + (s.pointsThreeMade ?? 0),
    renderCell: (s) => {
      const m = (s.pointsTwoMade ?? 0) + (s.pointsThreeMade ?? 0);
      const a = (s.pointsTwoAttempted ?? 0) + (s.pointsThreeAttempted ?? 0);
      return `${m}-${a}`;
    },
  },
  {
    key: '2pt',
    label: '2PT',
    compact: false,
    sortValue: (s) => s.pointsTwoMade ?? 0,
    renderCell: (s) => `${s.pointsTwoMade ?? 0}-${s.pointsTwoAttempted ?? 0}`,
  },
  {
    key: '3pt',
    label: '3PT',
    compact: true,
    sortValue: (s) => s.pointsThreeMade ?? 0,
    renderCell: (s) => `${s.pointsThreeMade ?? 0}-${s.pointsThreeAttempted ?? 0}`,
  },
  {
    key: 'ft',
    label: 'FT',
    compact: false,
    sortValue: (s) => s.freeThrowsMade ?? 0,
    renderCell: (s) => `${s.freeThrowsMade ?? 0}-${s.freeThrowsAttempted ?? 0}`,
  },
  {
    key: 'oreb',
    label: 'OR',
    compact: false,
    sortValue: (s) => s.reboundsOffensive ?? 0,
    renderCell: (s) => String(s.reboundsOffensive ?? 0),
  },
  {
    key: 'dreb',
    label: 'DR',
    compact: false,
    sortValue: (s) => s.reboundsDefensive ?? 0,
    renderCell: (s) => String(s.reboundsDefensive ?? 0),
  },
  {
    key: 'reb',
    label: 'REB',
    compact: true,
    sortValue: (s) => s.rebounds ?? 0,
    renderCell: (s) => String(s.rebounds ?? 0),
  },
  {
    key: 'ast',
    label: 'AST',
    compact: true,
    sortValue: (s) => s.assists ?? 0,
    renderCell: (s) => String(s.assists ?? 0),
  },
  {
    key: 'stl',
    label: 'STL',
    compact: false,
    sortValue: (s) => s.steals ?? 0,
    renderCell: (s) => String(s.steals ?? 0),
  },
  {
    key: 'blk',
    label: 'BLK',
    compact: false,
    sortValue: (s) => s.blocks ?? 0,
    renderCell: (s) => String(s.blocks ?? 0),
  },
  {
    key: 'to',
    label: 'TO',
    compact: true,
    sortValue: (s) => s.turnovers ?? 0,
    renderCell: (s) => String(s.turnovers ?? 0),
  },
  {
    key: 'pf',
    label: 'PF',
    compact: true,
    sortValue: (s) => s.foulsTotal ?? 0,
    renderCell: (s) => String(s.foulsTotal ?? 0),
  },
  {
    key: 'fd',
    label: 'FD',
    compact: false,
    sortValue: (s) => s.foulsDrawn ?? 0,
    renderCell: (s) => String(s.foulsDrawn ?? 0),
  },
  {
    key: 'pip',
    label: 'PIP',
    compact: false,
    sortValue: (s) => s.pointsInThePaint ?? 0,
    renderCell: (s) => String(s.pointsInThePaint ?? 0),
  },
  {
    key: 'pm',
    label: '+/-',
    compact: false,
    sortValue: (s) => s.plusMinus ?? -999,
    renderCell: (s) => {
      if (s.plusMinus == null) return '-';
      return s.plusMinus > 0 ? `+${s.plusMinus}` : String(s.plusMinus);
    },
    colorClass: (s) => {
      if (s.plusMinus == null || s.plusMinus === 0) return 'muted';
      return s.plusMinus > 0 ? 'pos' : 'neg';
    },
  },
  {
    key: 'eff',
    label: 'EFF',
    compact: false,
    sortValue: (s) => s.efficiency ?? -999,
    renderCell: (s) => String(s.efficiency ?? '-'),
  },
  {
    key: 'ts',
    label: 'TS%',
    compact: false,
    sortValue: (s, ctx) => computePlayerGameAdvanced(s, ctx).tsPct ?? -999,
    renderCell: (s, _all, ctx) => {
      const ts = computePlayerGameAdvanced(s, ctx).tsPct;
      return ts != null ? `${ts.toFixed(0)}%` : '—';
    },
  },
  {
    key: 'usg',
    label: 'USG%',
    compact: false,
    sortValue: (s, ctx) => computePlayerGameAdvanced(s, ctx).usgPct ?? -999,
    renderCell: (s, _all, ctx) => {
      if (ctx.isTeamRow) return '—';
      const usg = computePlayerGameAdvanced(s, ctx).usgPct;
      return usg != null ? `${usg.toFixed(0)}%` : '—';
    },
  },
];

function formatPct(made: number, att: number): string {
  if (!att) return '0%';
  return `${Math.round((made / att) * 100)}%`;
}

export function BoxScoreView({
  detail,
  pbpDetail = null,
  onSelectPlayer,
  onQuickShareCard,
  onOpenTeam,
}: BoxScoreViewProps) {
  const [allStats, setAllStats] = useState(false);
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const { msg } = useI18n();

  const live = isGameLive(detail.fixture.status);

  const home = detail.fixture.competitors.find((c) => c.isHome) || detail.fixture.competitors[0];
  const away = detail.fixture.competitors.find((c) => !c.isHome) || detail.fixture.competitors[1];

  const statsRoot =
    detail.statistics?.data?.advanced || detail.statistics?.data?.base;

  const visibleCols = useMemo(
    () => (allStats ? COLUMNS : COLUMNS.filter((c) => c.compact)),
    [allStats]
  );

  const homeRecs = useMemo(() => {
    if (!onQuickShareCard || !statsRoot || !home || !away) {
      return new Map<string, GameCardRecommendation>();
    }
    return selectBoxScoreCardRecommendations({
      rows: statsRoot.home?.persons?.[0]?.rows || [],
      team: home,
      opp: away,
      pbpDetail,
      maxPerTeam: 3,
    });
  }, [onQuickShareCard, statsRoot, home, away, pbpDetail]);

  const awayRecs = useMemo(() => {
    if (!onQuickShareCard || !statsRoot || !home || !away) {
      return new Map<string, GameCardRecommendation>();
    }
    return selectBoxScoreCardRecommendations({
      rows: statsRoot.away?.persons?.[0]?.rows || [],
      team: away,
      opp: home,
      pbpDetail,
      maxPerTeam: 3,
    });
  }, [onQuickShareCard, statsRoot, home, away, pbpDetail]);

  const presentVariants = useMemo(() => {
    const set = new Set<GameCardRecommendation['variant']>();
    for (const r of homeRecs.values()) set.add(r.variant);
    for (const r of awayRecs.values()) set.add(r.variant);
    return set;
  }, [homeRecs, awayRecs]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      if (sortDir === 'desc') {
        setSortDir('asc');
      } else {
        setSortKey(null);
      }
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  if (!statsRoot || !home || !away) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          {msg(
            'Box score data is not available for this game yet.',
            'Für dieses Spiel sind noch keine Boxscore-Daten verfügbar.'
          )}
        </div>
      </div>
    );
  }

  const homeRows = statsRoot.home?.persons?.[0]?.rows || [];
  const awayRows = statsRoot.away?.persons?.[0]?.rows || [];
  const hasAnyStats = homeRows.length > 0 || awayRows.length > 0;

  if (!hasAnyStats) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', padding: '28px 16px' }}>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
            {msg('Box Score Not Yet Available', 'Boxscore noch nicht verfügbar')}
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {msg(
              'Player statistics will populate automatically once this game tips off. Use the top game strip or the Games tab to inspect completed box scores.',
              'Spielerstatistiken erscheinen automatisch nach Spielbeginn. Über die obere Spielleiste oder den Tab „Spiele“ kannst du abgeschlossene Boxscores ansehen.'
            )}
          </div>
        </div>
      </div>
    );
  }

  const teamsToRender: Array<{
    team: Competitor;
    block: TeamStatisticsBlock;
    recommendationsByPerson: Map<string, GameCardRecommendation>;
  }> = [
    { team: home, block: statsRoot.home, recommendationsByPerson: homeRecs },
    { team: away, block: statsRoot.away, recommendationsByPerson: awayRecs },
  ];

  const gameMinutes = useMemo(() => {
    const regPeriods = detail.fixture.profile?.numberOfPeriods || 4;
    const regLen = detail.fixture.profile?.periodLength || 10;
    const otLen = detail.fixture.profile?.overtimeLength || 5;
    const periods = (detail.periodData || []).filter(
      (p) => p.started !== false || p.ended || p.teamScore != null
    );
    if (periods.length > 0) {
      const sum = periods.reduce((acc, p) => {
        const isOt = Boolean(p.isOvertime || p.periodId > regPeriods);
        return acc + (p.durationMinutes || (isOt ? otLen : regLen));
      }, 0);
      if (sum > 0) return sum;
    }
    return regPeriods * regLen;
  }, [detail]);

  return (
    <div>
      {teamsToRender.map(({ team, block, recommendationsByPerson }, idx) => (
        <TeamBoxTable
          key={team.entityId}
          team={team}
          block={block}
          recommendationsByPerson={recommendationsByPerson}
          gameMinutes={gameMinutes}
          staff={detail.teamStaff?.[team.entityId] || []}
          columns={visibleCols}
          allStats={allStats}
          isLive={live}
          onToggleAllStats={() => setAllStats((prev) => !prev)}
          showToggle={idx === 0}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={handleSort}
          onSelectPlayer={(p) => onSelectPlayer(p, team)}
          onQuickShareCard={
            onQuickShareCard
              ? (p, rec) => onQuickShareCard(p, team, rec)
              : undefined
          }
          onOpenTeam={() => onOpenTeam(team.entityId)}
        />
      ))}

      <div className="box-shared-legend">
        {presentVariants.size > 0 && (
          <div className="box-shared-legend-row">
            <span className="box-footnote-legend">
              {presentVariants.has('takeover') && (
                <span className="box-legend-item takeover">
                  <TakeoverGlyph size={11} /> Takeover
                </span>
              )}
              {presentVariants.has('arcs') && (
                <span className="box-legend-item arcs">
                  <ShotCastGlyph size={11} /> Shot Cast
                </span>
              )}
              {presentVariants.has('floorGeneral') && (
                <span className="box-legend-item floorGeneral">
                  <FloorGeneralGlyph size={11} /> Floor Gen
                </span>
              )}
              {presentVariants.has('paintGlass') && (
                <span className="box-legend-item paintGlass">
                  <PaintGlassGlyph size={11} /> Paint &amp; Glass
                </span>
              )}
            </span>
            <span>{msg('— tap to share', '— tippen zum Teilen')}</span>
          </div>
        )}

        <div className="box-shared-legend-row">
          <span className="box-legend-item">
            <span className="dd-badge" aria-hidden="true">DD</span>
            <span>Double-Double</span>
          </span>
          <span className="box-legend-item">
            <span className="dd-badge td" aria-hidden="true">TD</span>
            <span>Triple-Double</span>
          </span>
        </div>
      </div>
    </div>
  );
}

interface TeamBoxTableProps {
  team: Competitor;
  block: TeamStatisticsBlock;
  recommendationsByPerson: Map<string, GameCardRecommendation>;
  gameMinutes: number;
  staff: Array<{ name: string; roleLabel?: string | null; role: string }>;
  columns: ColumnDef[];
  allStats: boolean;
  isLive: boolean;
  onToggleAllStats: () => void;
  showToggle: boolean;
  sortKey: string | null;
  sortDir: SortDirection;
  onSort: (key: string) => void;
  onSelectPlayer: (player: PlayerBoxRow) => void;
  onQuickShareCard?: (player: PlayerBoxRow, rec: GameCardRecommendation) => void;
  onOpenTeam: () => void;
}

function TeamBoxTable({
  team,
  block,
  recommendationsByPerson,
  gameMinutes,
  staff,
  columns,
  allStats,
  isLive,
  onToggleAllStats,
  showToggle,
  sortKey,
  sortDir,
  onSort,
  onSelectPlayer,
  onQuickShareCard,
  onOpenTeam,
}: TeamBoxTableProps) {
  const { msg } = useI18n();
  const rows = block.persons?.[0]?.rows || [];
  const activeSortCol = columns.find((c) => c.key === sortKey);
  const entity = block.entity || {};
  const colCtx: ColumnTeamContext = { teamEntity: entity, gameMinutes };
  const teamRowCtx: ColumnTeamContext = { teamEntity: entity, gameMinutes, isTeamRow: true };

  const sortList = (list: PlayerBoxRow[]) => {
    const copy = [...list];
    if (activeSortCol) {
      copy.sort((a, b) => {
        const va = activeSortCol.sortValue(a.statistics || {}, colCtx);
        const vb = activeSortCol.sortValue(b.statistics || {}, colCtx);
        return sortDir === 'desc' ? vb - va : va - vb;
      });
    } else {
      copy.sort(
        (a, b) =>
          parseMinutesToSeconds(b.statistics?.minutes) -
          parseMinutesToSeconds(a.statistics?.minutes)
      );
    }
    return copy;
  };

  const starters = sortList(rows.filter((r) => r.starter && r.participated !== false));
  const benchPlayed = sortList(rows.filter((r) => !r.starter && r.participated !== false));
  const dnpPlayers = rows.filter((r) => r.participated === false);
  const bench = [...benchPlayed, ...dnpPlayers];

  const extra = block.extra;
  const fgM = (entity.pointsTwoMade ?? 0) + (entity.pointsThreeMade ?? 0);
  const fgA = (entity.pointsTwoAttempted ?? 0) + (entity.pointsThreeAttempted ?? 0);
  const coach = staff.find((s) => s.role === 'COACH') || staff[0];

  const renderHeaderCells = (label: string) => (
    <tr className="section-head">
      <th className="sticky-col">{label}</th>
      {columns.map((col) => {
        const isSorted = sortKey === col.key;
        return (
          <th
            key={col.key}
            className={`sortable ${isSorted ? 'sorted' : ''}`}
            onClick={() => onSort(col.key)}
          >
            {col.label}
            {isSorted ? (sortDir === 'desc' ? '↓' : '↑') : ''}
          </th>
        );
      })}
    </tr>
  );

  const renderPlayerRow = (row: PlayerBoxRow) => {
    const isDnp = row.participated === false;
    const stats = row.statistics || {};
    const adv = !isDnp ? computePlayerGameAdvanced(stats, colCtx) : null;
    const quickRec = !isDnp ? recommendationsByPerson.get(row.personId) : undefined;

    return (
      <tr
        key={row.personId}
        className="player-row"
        onClick={() => onSelectPlayer(row)}
      >
        <td className="sticky-col">
          <div className="player-cell">
            <div className="player-cell-main">
              {isLive && row.active && (
                <span
                  title={msg('On court', 'Am Feld')}
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 99,
                    background: '#22c55e',
                    flexShrink: 0,
                    boxShadow: '0 0 6px rgba(34, 197, 94, 0.8)',
                  }}
                />
              )}
              <span className="player-name">{formatShortPlayerName(row.personName)}</span>
              {row.bib != null && row.bib !== '' && (
                <span className="player-bib">#{row.bib}</span>
              )}
              {adv?.tripleDouble ? (
                <span className="dd-badge td" title="Triple-Double">
                  TD
                </span>
              ) : adv?.doubleDouble ? (
                <span className="dd-badge" title="Double-Double">
                  DD
                </span>
              ) : null}
            </div>

            {quickRec && onQuickShareCard && (
              <button
                type="button"
                className={`box-share-pill ${quickRec.variant}`}
                title={`1-tap Share: ${
                  quickRec.variant === 'takeover'
                    ? 'Game Takeover'
                    : quickRec.variant === 'floorGeneral'
                    ? 'Floor General'
                    : quickRec.variant === 'paintGlass'
                    ? 'Paint & Glass'
                    : 'Shot Cast'
                } (${quickRec.reason})`}
                aria-label={`Share ${
                  quickRec.variant === 'takeover'
                    ? 'Game Takeover'
                    : quickRec.variant === 'floorGeneral'
                    ? 'Floor General'
                    : quickRec.variant === 'paintGlass'
                    ? 'Paint & Glass'
                    : 'Shot Cast'
                } card for ${row.personName} (${quickRec.reason})`}
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickShareCard(row, quickRec);
                }}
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
          </div>
        </td>

        {isDnp ? (
          <td colSpan={columns.length} className="dnp-cell">
            {row.didNotPlayReason ? `DNP - ${row.didNotPlayReason.toUpperCase()}` : 'DNP'}
          </td>
        ) : (
          columns.map((col) => {
            const extraCls = col.colorClass ? col.colorClass(stats) : '';
            return (
              <td key={col.key} className={`stat-val ${extraCls}`}>
                {col.renderCell(stats, allStats, colCtx)}
              </td>
            );
          })
        )}
      </tr>
    );
  };

  return (
    <div>
      <div className="box-team-header">
        <button
          type="button"
          className="box-team-title"
          onClick={onOpenTeam}
          style={{ textAlign: 'left' }}
        >
          {team.logo && <img src={team.logo} alt={team.name} />}
          <span className="box-team-name">{team.name}</span>
          <ChevronRight size={15} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
        </button>

        {showToggle && (
          <button
            type="button"
            className="all-stats-toggle"
            onClick={onToggleAllStats}
            aria-pressed={allStats}
          >
            <span>{msg('All Stats', 'Alle Stats')}</span>
            <span className={`switch-track ${allStats ? 'on' : ''}`}>
              <span className="switch-thumb" />
            </span>
          </button>
        )}
      </div>

      <div className="box-table-scroller">
        <table className="box-table">
          <thead>{renderHeaderCells(msg('STARTERS', 'STARTER'))}</thead>
          <tbody>
            {starters.map(renderPlayerRow)}

            {bench.length > 0 && renderHeaderCells(msg('BENCH', 'BANK'))}
            {bench.map(renderPlayerRow)}

            {/* TEAM Totals Row */}
            <tr className="team-total-row">
              <td className="sticky-col">TEAM</td>
              {columns.map((col) => (
                <td key={col.key}>{col.renderCell(entity, allStats, teamRowCtx)}</td>
              ))}
            </tr>

            {/* TEAM Percentages Sub-Row (matching ESPN screenshot) */}
            <tr className="team-pct-row">
              <td className="sticky-col"></td>
              {columns.map((col) => {
                if (col.key === 'fg') {
                  return <td key={col.key}>{formatPct(fgM, fgA)}</td>;
                }
                if (col.key === '2pt') {
                  return (
                    <td key={col.key}>
                      {formatPct(entity.pointsTwoMade ?? 0, entity.pointsTwoAttempted ?? 0)}
                    </td>
                  );
                }
                if (col.key === '3pt') {
                  return (
                    <td key={col.key}>
                      {formatPct(entity.pointsThreeMade ?? 0, entity.pointsThreeAttempted ?? 0)}
                    </td>
                  );
                }
                if (col.key === 'ft') {
                  return (
                    <td key={col.key}>
                      {formatPct(entity.freeThrowsMade ?? 0, entity.freeThrowsAttempted ?? 0)}
                    </td>
                  );
                }
                return <td key={col.key}></td>;
              })}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="box-footnote">
        <span className="box-footnote-main">
          {isLive
            ? msg(
                '● Green dot = currently on court · ',
                '● Grüner Punkt = aktuell am Feld · '
              )
            : ''}
          {extra && (extra.rebounds ?? 0) > 0
            ? msg(
                `Team Rebounds: ${extra.rebounds} (${extra.reboundsOffensive ?? 0} Off / ${extra.reboundsDefensive ?? 0} Def)`,
                `Team-Rebounds: ${extra.rebounds} (${extra.reboundsOffensive ?? 0} Off / ${extra.reboundsDefensive ?? 0} Def)`
              )
            : msg(
                'Tap any player for shot chart & full splits',
                'Spieler antippen für Wurfkarte & Details'
              )}
        </span>
        {coach && (
          <span>
            {msg('Coach', 'Trainer')}: {coach.name}
          </span>
        )}
      </div>
    </div>
  );
}
