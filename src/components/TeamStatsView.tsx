import { useEffect, useMemo, useState } from 'react';
import {
  formatMinutesExact,
  formatShortPlayerName,
  normalizeTeamGlowColor,
} from '../api';
import { localizeShotTypeLabel, useI18n } from '../i18n';
import {
  computeClutchStats,
  computeGameAssistSummary,
  computeShotTypeBreakdown,
} from '../pbpAnalytics';
import { extractNormalizedShots } from '../seasonShots';
import {
  computeGameAdvancedStats,
  extractAnalysisPeriods,
} from '../teamAnalytics';
import type { Competitor, FixtureDetailData, PlayerBoxRow } from '../types';
import { GameRotationsCard } from './GameRotationsCard';

interface TeamStatsViewProps {
  detail: FixtureDetailData;
  analysisDetail: FixtureDetailData | null;
  pbpDetail?: FixtureDetailData | null;
  onEnsurePbp?: () => void;
  onSelectPlayer?: (player: PlayerBoxRow, team: Competitor) => void;
}

interface StatRowSpec {
  label: string;
  homeVal: number;
  awayVal: number;
  homeDisplay: string;
  awayDisplay: string;
}

export function TeamStatsView({
  detail,
  analysisDetail,
  pbpDetail = null,
  onEnsurePbp,
  onSelectPlayer,
}: TeamStatsViewProps) {
  const [selectedPeriodMetric, setSelectedPeriodMetric] = useState<string>('points');
  const { lang, msg } = useI18n();

  const home = detail.fixture.competitors.find((c) => c.isHome) || detail.fixture.competitors[0];
  const away = detail.fixture.competitors.find((c) => !c.isHome) || detail.fixture.competitors[1];
  const statsRoot = detail.statistics?.data?.advanced || detail.statistics?.data?.base;

  useEffect(() => {
    if (!pbpDetail && onEnsurePbp) {
      onEnsurePbp();
    }
  }, [pbpDetail, onEnsurePbp]);

  const gameAdvanced = useMemo(() => computeGameAdvancedStats(detail), [detail]);
  const periodsBreakdown = useMemo(
    () => extractAnalysisPeriods(detail, analysisDetail),
    [detail, analysisDetail]
  );
  const clutchStats = useMemo(() => computeClutchStats(pbpDetail), [pbpDetail]);
  const assistSummary = useMemo(
    () => computeGameAssistSummary(pbpDetail),
    [pbpDetail]
  );
  const shotTypesComparison = useMemo(() => {
    if (!pbpDetail || !home || !away) return null;
    const allShots = extractNormalizedShots(pbpDetail);
    const homeBd = computeShotTypeBreakdown(
      allShots.filter((s) => s.entityId === home.entityId)
    );
    const awayBd = computeShotTypeBreakdown(
      allShots.filter((s) => s.entityId === away.entityId)
    );
    if (homeBd.classifiedAttempts + awayBd.classifiedAttempts < 4) return null;
    const keys = new Map<string, string>();
    for (const r of [...homeBd.rows, ...awayBd.rows]) {
      if (!keys.has(r.key)) keys.set(r.key, r.label);
    }
    const homeMap = new Map(homeBd.rows.map((r) => [r.key, r]));
    const awayMap = new Map(awayBd.rows.map((r) => [r.key, r]));
    const rows = Array.from(keys.entries())
      .map(([key, label]) => ({
        key,
        label,
        home: homeMap.get(key) || null,
        away: awayMap.get(key) || null,
        totalAtt: (homeMap.get(key)?.attempts ?? 0) + (awayMap.get(key)?.attempts ?? 0),
      }))
      .sort((a, b) => b.totalAtt - a.totalAtt);
    return {
      rows,
      classified: homeBd.classifiedAttempts + awayBd.classifiedAttempts,
      total: allShots.length,
    };
  }, [pbpDetail, home, away]);

  if (!home || !away || !statsRoot) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          {msg(
            'Team statistics are not available for this game yet.',
            'Für dieses Spiel sind noch keine Team-Statistiken verfügbar.'
          )}
        </div>
      </div>
    );
  }

  const he = statsRoot.home?.entity || {};
  const ae = statsRoot.away?.entity || {};
  const hextra = statsRoot.home?.extra || {};
  const aextra = statsRoot.away?.extra || {};

  if (he.points == null && ae.points == null) {
    return (
      <div className="section-stack">
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          {msg(
            'Team statistics will appear once the game begins.',
            'Team-Statistiken erscheinen sobald das Spiel beginnt.'
          )}
        </div>
      </div>
    );
  }

  const homeColor = normalizeTeamGlowColor(home.colors?.primary, '#ef4444');
  const awayColor = normalizeTeamGlowColor(away.colors?.primary, '#3b82f6');

  const hFgm = (he.pointsTwoMade ?? 0) + (he.pointsThreeMade ?? 0);
  const hFga = (he.pointsTwoAttempted ?? 0) + (he.pointsThreeAttempted ?? 0);
  const aFgm = (ae.pointsTwoMade ?? 0) + (ae.pointsThreeMade ?? 0);
  const aFga = (ae.pointsTwoAttempted ?? 0) + (ae.pointsThreeAttempted ?? 0);

  const hFgPct = hFga ? (hFgm / hFga) * 100 : 0;
  const aFgPct = aFga ? (aFgm / aFga) * 100 : 0;

  const hTotal = analysisDetail?.analysis?.home?.total;
  const aTotal = analysisDetail?.analysis?.away?.total;

  // Efficiency & Four Factors (computed directly from box score)
  const efficiencyRows: StatRowSpec[] = [];
  if (gameAdvanced) {
    const pushRate = (
      label: string,
      hv: number | null,
      av: number | null,
      suffix = '%'
    ) => {
      if (hv == null || av == null) return;
      efficiencyRows.push({
        label,
        homeVal: Math.max(0, hv),
        awayVal: Math.max(0, av),
        homeDisplay: `${hv.toFixed(1)}${suffix}`,
        awayDisplay: `${av.toFixed(1)}${suffix}`,
      });
    };

    pushRate(msg('Offensive Rating', 'Offensiv-Rating'), gameAdvanced.home.ortg, gameAdvanced.away.ortg, '');
    pushRate(msg('Effective FG% (eFG%)', 'Effektive FG% (eFG%)'), gameAdvanced.home.efgPct, gameAdvanced.away.efgPct);
    pushRate('True Shooting (TS%)', gameAdvanced.home.tsPct, gameAdvanced.away.tsPct);
    pushRate(msg('Turnover Rate (TOV%)', 'Ballverlustquote (TOV%)'), gameAdvanced.home.tovPct, gameAdvanced.away.tovPct);
    pushRate(msg('Off. Rebound% (ORB%)', 'Off.-Rebound% (ORB%)'), gameAdvanced.home.orbPct, gameAdvanced.away.orbPct);
    pushRate(msg('Free Throw Rate (FT/FGA)', 'Freiwurfrate (FT/FGA)'), gameAdvanced.home.ftRate, gameAdvanced.away.ftRate);
    pushRate(msg('Assist Rate (AST/FGM)', 'Assist-Quote (AST/FGM)'), gameAdvanced.home.astPct, gameAdvanced.away.astPct);
  }

  const shootingRows: StatRowSpec[] = [
    {
      label: msg('Field Goals', 'Feldwürfe'),
      homeVal: hFgPct,
      awayVal: aFgPct,
      homeDisplay: `${hFgm}-${hFga} (${hFgPct.toFixed(1)}%)`,
      awayDisplay: `${aFgm}-${aFga} (${aFgPct.toFixed(1)}%)`,
    },
    {
      label: msg('2-Pointers', '2-Punkte-Würfe'),
      homeVal: Number(he.pointsTwoPercentage ?? 0),
      awayVal: Number(ae.pointsTwoPercentage ?? 0),
      homeDisplay: `${he.pointsTwoMade ?? 0}-${he.pointsTwoAttempted ?? 0} (${Number(he.pointsTwoPercentage ?? 0).toFixed(1)}%)`,
      awayDisplay: `${ae.pointsTwoMade ?? 0}-${ae.pointsTwoAttempted ?? 0} (${Number(ae.pointsTwoPercentage ?? 0).toFixed(1)}%)`,
    },
    {
      label: msg('3-Pointers', 'Dreier (3P)'),
      homeVal: Number(he.pointsThreePercentage ?? 0),
      awayVal: Number(ae.pointsThreePercentage ?? 0),
      homeDisplay: `${he.pointsThreeMade ?? 0}-${he.pointsThreeAttempted ?? 0} (${Number(he.pointsThreePercentage ?? 0).toFixed(1)}%)`,
      awayDisplay: `${ae.pointsThreeMade ?? 0}-${ae.pointsThreeAttempted ?? 0} (${Number(ae.pointsThreePercentage ?? 0).toFixed(1)}%)`,
    },
    {
      label: msg('Free Throws', 'Freiwürfe'),
      homeVal: Number(he.freeThrowsPercentage ?? 0),
      awayVal: Number(ae.freeThrowsPercentage ?? 0),
      homeDisplay: `${he.freeThrowsMade ?? 0}-${he.freeThrowsAttempted ?? 0} (${Number(he.freeThrowsPercentage ?? 0).toFixed(1)}%)`,
      awayDisplay: `${ae.freeThrowsMade ?? 0}-${ae.freeThrowsAttempted ?? 0} (${Number(ae.freeThrowsPercentage ?? 0).toFixed(1)}%)`,
    },
  ];

  const boxRows: StatRowSpec[] = [
    {
      label: msg('Total Rebounds', 'Rebounds gesamt'),
      homeVal: Number(he.rebounds ?? 0),
      awayVal: Number(ae.rebounds ?? 0),
      homeDisplay: String(he.rebounds ?? 0),
      awayDisplay: String(ae.rebounds ?? 0),
    },
    {
      label: msg('Off / Def Rebounds', 'Off- / Def-Rebounds'),
      homeVal: Number(he.reboundsOffensive ?? 0),
      awayVal: Number(ae.reboundsOffensive ?? 0),
      homeDisplay: `${he.reboundsOffensive ?? 0} / ${he.reboundsDefensive ?? 0}`,
      awayDisplay: `${ae.reboundsOffensive ?? 0} / ${ae.reboundsDefensive ?? 0}`,
    },
    {
      label: msg('Team Rebounds', 'Team-Rebounds'),
      homeVal: Number(hextra.rebounds ?? 0),
      awayVal: Number(aextra.rebounds ?? 0),
      homeDisplay: String(hextra.rebounds ?? 0),
      awayDisplay: String(aextra.rebounds ?? 0),
    },
    {
      label: 'Assists',
      homeVal: Number(he.assists ?? 0),
      awayVal: Number(ae.assists ?? 0),
      homeDisplay: String(he.assists ?? 0),
      awayDisplay: String(ae.assists ?? 0),
    },
    {
      label: 'Steals',
      homeVal: Number(he.steals ?? 0),
      awayVal: Number(ae.steals ?? 0),
      homeDisplay: String(he.steals ?? 0),
      awayDisplay: String(ae.steals ?? 0),
    },
    {
      label: 'Blocks',
      homeVal: Number(he.blocks ?? 0),
      awayVal: Number(ae.blocks ?? 0),
      homeDisplay: String(he.blocks ?? 0),
      awayDisplay: String(ae.blocks ?? 0),
    },
    {
      label: msg('Turnovers', 'Ballverluste'),
      homeVal: Number(he.turnovers ?? 0),
      awayVal: Number(ae.turnovers ?? 0),
      homeDisplay: String(he.turnovers ?? 0),
      awayDisplay: String(ae.turnovers ?? 0),
    },
    {
      label: msg('Personal Fouls', 'Fouls'),
      homeVal: Number(he.foulsTotal ?? 0),
      awayVal: Number(ae.foulsTotal ?? 0),
      homeDisplay: String(he.foulsTotal ?? 0),
      awayDisplay: String(ae.foulsTotal ?? 0),
    },
  ];

  const flowRows: StatRowSpec[] = [];
  const pushFlow = (label: string, hk: string, isTime = false) => {
    const hv = he[hk] ?? hTotal?.[hk];
    const av = ae[hk] ?? aTotal?.[hk];
    if (hv == null && av == null) return;
    if (isTime) {
      flowRows.push({
        label,
        homeVal: 1,
        awayVal: 1,
        homeDisplay: formatMinutesExact(String(hv || '')),
        awayDisplay: formatMinutesExact(String(av || '')),
      });
      return;
    }
    const hn = Number(hv ?? 0);
    const an = Number(av ?? 0);
    flowRows.push({
      label,
      homeVal: hn,
      awayVal: an,
      homeDisplay: String(hn),
      awayDisplay: String(an),
    });
  };

  pushFlow(msg('Points in the Paint', 'Punkte in der Zone'), 'pointsInThePaint');
  pushFlow(msg('Fast Break Points', 'Fastbreak-Punkte'), 'pointsFastBreak');
  pushFlow(msg('Second Chance Points', 'Second-Chance-Punkte'), 'pointsSecondChance');
  pushFlow(msg('Points off Turnovers', 'Punkte nach Ballverlust'), 'pointsFromTurnover');
  pushFlow(msg('Bench Points', 'Bankpunkte'), 'pointsFromBench');
  pushFlow(msg('Biggest Lead', 'Höchste Führung'), 'biggestLead');
  pushFlow(msg('Biggest Scoring Run', 'Größter Lauf'), 'biggestScoringRun');
  pushFlow(msg('Lead Changes', 'Führungswechsel'), 'leadChanges');
  pushFlow(msg('Time in Lead', 'Zeit in Führung'), 'timeInLead', true);

  const activePeriodMetric =
    periodsBreakdown?.metrics.find((m) => m.key === selectedPeriodMetric) ||
    periodsBreakdown?.metrics[0] ||
    null;

  const formatPeriodVal = (v: number | null, isPct: boolean): string => {
    if (v == null) return '—';
    if (isPct) return `${v.toFixed(1)}%`;
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  };

  const renderGroup = (title: string, rows: StatRowSpec[], subtitle?: string) => {
    if (!rows.length) return null;
    return (
      <div className="card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: subtitle ? 6 : 14,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: homeColor }}>
            {home.code || home.name}
          </span>
          <h3 className="card-title" style={{ margin: 0 }}>
            {title}
          </h3>
          <span style={{ fontSize: 12, fontWeight: 700, color: awayColor }}>
            {away.code || away.name}
          </span>
        </div>

        {subtitle && (
          <div
            style={{
              textAlign: 'center',
              fontSize: 11,
              color: 'var(--text-secondary)',
              marginBottom: 14,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {subtitle}
          </div>
        )}

        {rows.map((r) => {
          const sum = Math.max(1, r.homeVal + r.awayVal);
          return (
            <div key={r.label} className="comp-row">
              <div className="comp-labels">
                <span className="comp-val-left">{r.homeDisplay}</span>
                <span className="comp-name">{r.label}</span>
                <span className="comp-val-right">{r.awayDisplay}</span>
              </div>
              <div className="comp-bars">
                <div className="comp-bar-track left">
                  <div
                    className="comp-bar-fill"
                    style={{ width: `${(r.homeVal / sum) * 100}%`, background: homeColor }}
                  />
                </div>
                <div className="comp-bar-track right">
                  <div
                    className="comp-bar-fill"
                    style={{ width: `${(r.awayVal / sum) * 100}%`, background: awayColor }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const tempoSubtitle = gameAdvanced?.possessions != null
    ? `~${gameAdvanced.possessions.toFixed(1)} ${msg('Possessions', 'Ballbesitze')}${
        gameAdvanced.pace != null
          ? ` · Pace ${gameAdvanced.pace.toFixed(1)} / 40m`
          : ''
      }${gameAdvanced.minutes > 40 ? ` · ${gameAdvanced.minutes} min` : ''}`
    : undefined;

  const clutchRows: StatRowSpec[] = [];
  if (clutchStats?.hasClutchTime) {
    const ch = clutchStats.home;
    const ca = clutchStats.away;
    clutchRows.push(
      {
        label: msg('Clutch Points', 'Crunchtime-Punkte'),
        homeVal: ch.pts,
        awayVal: ca.pts,
        homeDisplay: String(ch.pts),
        awayDisplay: String(ca.pts),
      },
      {
        label: msg('Field Goals', 'Feldwürfe'),
        homeVal: ch.fgPct ?? 0,
        awayVal: ca.fgPct ?? 0,
        homeDisplay: `${ch.fgm}-${ch.fga}${ch.fgPct != null ? ` (${ch.fgPct.toFixed(0)}%)` : ''}`,
        awayDisplay: `${ca.fgm}-${ca.fga}${ca.fgPct != null ? ` (${ca.fgPct.toFixed(0)}%)` : ''}`,
      },
      {
        label: msg('3-Pointers', 'Dreier (3P)'),
        homeVal: ch.fg3m,
        awayVal: ca.fg3m,
        homeDisplay: `${ch.fg3m}-${ch.fg3a}`,
        awayDisplay: `${ca.fg3m}-${ca.fg3a}`,
      },
      {
        label: msg('Free Throws', 'Freiwürfe'),
        homeVal: ch.ftm,
        awayVal: ca.ftm,
        homeDisplay: `${ch.ftm}-${ch.fta}`,
        awayDisplay: `${ca.ftm}-${ca.fta}`,
      },
      {
        label: 'Assists',
        homeVal: ch.ast,
        awayVal: ca.ast,
        homeDisplay: String(ch.ast),
        awayDisplay: String(ca.ast),
      },
      {
        label: msg('Turnovers', 'Ballverluste'),
        homeVal: ch.tov,
        awayVal: ca.tov,
        homeDisplay: String(ch.tov),
        awayDisplay: String(ca.tov),
      }
    );
  }

  const creationRows: StatRowSpec[] = [];
  if (assistSummary) {
    const ah = assistSummary.home;
    const aa = assistSummary.away;
    if (ah.assistedPct != null || aa.assistedPct != null) {
      creationRows.push({
        label: msg('Assisted FG%', 'Assistierte FG%'),
        homeVal: ah.assistedPct ?? 0,
        awayVal: aa.assistedPct ?? 0,
        homeDisplay:
          ah.assistedPct != null
            ? `${ah.assistedPct.toFixed(0)}% (${ah.assistedFg}/${ah.totalMadeFg})`
            : '—',
        awayDisplay:
          aa.assistedPct != null
            ? `${aa.assistedPct.toFixed(0)}% (${aa.assistedFg}/${aa.totalMadeFg})`
            : '—',
      });
    }
    if (ah.twoAssistedPct != null || aa.twoAssistedPct != null) {
      creationRows.push({
        label: msg('2PT Assisted %', '2P Assistiert %'),
        homeVal: ah.twoAssistedPct ?? 0,
        awayVal: aa.twoAssistedPct ?? 0,
        homeDisplay:
          ah.twoAssistedPct != null
            ? `${ah.twoAssistedPct.toFixed(0)}% (${ah.twoAssisted}/${ah.twoMade})`
            : '—',
        awayDisplay:
          aa.twoAssistedPct != null
            ? `${aa.twoAssistedPct.toFixed(0)}% (${aa.twoAssisted}/${aa.twoMade})`
            : '—',
      });
    }
    if (ah.threeAssistedPct != null || aa.threeAssistedPct != null) {
      creationRows.push({
        label: msg('3PT Assisted %', '3P Assistiert %'),
        homeVal: ah.threeAssistedPct ?? 0,
        awayVal: aa.threeAssistedPct ?? 0,
        homeDisplay:
          ah.threeAssistedPct != null
            ? `${ah.threeAssistedPct.toFixed(0)}% (${ah.threeAssisted}/${ah.threeMade})`
            : '—',
        awayDisplay:
          aa.threeAssistedPct != null
            ? `${aa.threeAssistedPct.toFixed(0)}% (${aa.threeAssisted}/${aa.threeMade})`
            : '—',
      });
    }
    creationRows.push({
      label: msg('Self-Created FGM', 'Selbst kreierte FGM'),
      homeVal: ah.unassistedFg,
      awayVal: aa.unassistedFg,
      homeDisplay: String(ah.unassistedFg),
      awayDisplay: String(aa.unassistedFg),
    });
  }

  const topAssistPairs = useMemo(() => {
    if (!assistSummary) return [];
    return [...assistSummary.home.topPairs, ...assistSummary.away.topPairs]
      .sort((a, b) => b.count - a.count || b.points - a.points)
      .slice(0, 4);
  }, [assistSummary]);

  const shotTypeRows: StatRowSpec[] = shotTypesComparison
    ? shotTypesComparison.rows.map((r) => ({
        label: localizeShotTypeLabel(r.key, r.label, lang),
        homeVal: r.home?.attempts ?? 0,
        awayVal: r.away?.attempts ?? 0,
        homeDisplay: r.home
          ? `${r.home.made}-${r.home.attempts} (${r.home.fgPct.toFixed(0)}%)`
          : '0-0',
        awayDisplay: r.away
          ? `${r.away.made}-${r.away.attempts} (${r.away.fgPct.toFixed(0)}%)`
          : '0-0',
      }))
    : [];

  return (
    <div className="section-stack">
      {renderGroup(
        msg('Efficiency & Four Factors', 'Effizienz & Four Factors'),
        efficiencyRows,
        tempoSubtitle
      )}

      {/* Quarter-by-Quarter Breakdown (from analysis.periods + periodData) */}
      {periodsBreakdown && periodsBreakdown.periods.length > 0 && activePeriodMetric && (
        <div className="card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
              gap: 8,
            }}
          >
            <h3 className="card-title" style={{ margin: 0 }}>
              {msg('Quarter Breakdown', 'Nach Vierteln')}
            </h3>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {activePeriodMetric.label}
            </span>
          </div>

          {periodsBreakdown.metrics.length > 1 && (
            <div className="quarter-metric-pills">
              {periodsBreakdown.metrics.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className={`quarter-pill ${activePeriodMetric.key === m.key ? 'active' : ''}`}
                  onClick={() => setSelectedPeriodMetric(m.key)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          <div style={{ overflowX: 'auto' }}>
            <table className="linescore-table quarter-split-table">
              <thead>
                <tr>
                  <th>Team</th>
                  {periodsBreakdown.periods.map((p) => (
                    <th key={p.periodId}>{p.label}</th>
                  ))}
                  <th>Tot</th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    team: home,
                    vals: activePeriodMetric.homeValues,
                    oppVals: activePeriodMetric.awayValues,
                    total: activePeriodMetric.homeTotal,
                    color: homeColor,
                  },
                  {
                    team: away,
                    vals: activePeriodMetric.awayValues,
                    oppVals: activePeriodMetric.homeValues,
                    total: activePeriodMetric.awayTotal,
                    color: awayColor,
                  },
                ].map(({ team, vals, oppVals, total, color }) => (
                  <tr key={team.entityId}>
                    <td>
                      <div className="linescore-team">
                        <span
                          style={{
                            width: 3,
                            height: 14,
                            borderRadius: 2,
                            background: color,
                            flexShrink: 0,
                          }}
                        />
                        {team.logo && <img src={team.logo} alt="" />}
                        <span>{team.code || team.name}</span>
                      </div>
                    </td>
                    {vals.map((v, idx) => {
                      const ov = oppVals[idx];
                      const lowerBetter = activePeriodMetric.key === 'turnovers';
                      const wonPeriod =
                        v != null &&
                        ov != null &&
                        (lowerBetter ? v < ov : v > ov);
                      return (
                        <td
                          key={periodsBreakdown.periods[idx].periodId}
                          style={{
                            color: wonPeriod ? 'var(--text)' : 'var(--text-secondary)',
                            fontWeight: wonPeriod ? 800 : 500,
                          }}
                        >
                          {formatPeriodVal(v, activePeriodMetric.isPct)}
                        </td>
                      );
                    })}
                    <td style={{ fontWeight: 800, color: 'var(--text)' }}>
                      {formatPeriodVal(total, activePeriodMetric.isPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Rotation & 5-Man Lineups (shown when PBP tracks substitutions) */}
      <GameRotationsCard
        detail={detail}
        pbpDetail={pbpDetail}
        home={home}
        away={away}
        homeColor={homeColor}
        awayColor={awayColor}
        onSelectPlayer={onSelectPlayer}
      />

      {renderGroup(msg('Shooting Splits', 'Wurfquoten'), shootingRows)}
      {shotTypeRows.length > 0 &&
        renderGroup(
          msg('Shot Types (PBP)', 'Wurfarten (PBP)'),
          shotTypeRows,
          shotTypesComparison && shotTypesComparison.classified < shotTypesComparison.total
            ? msg(
                `${shotTypesComparison.classified}/${shotTypesComparison.total} shots classified`,
                `${shotTypesComparison.classified}/${shotTypesComparison.total} Würfe klassifiziert`
              )
            : undefined
        )}

      {/* Playmaking & Shot Creation (Assisted vs Self-Created from PBP) */}
      {creationRows.length > 0 && (
        <div className="card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 14,
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 700, color: homeColor }}>
              {home.code || home.name}
            </span>
            <h3 className="card-title" style={{ margin: 0 }}>
              {msg('Shot Creation & Assists', 'Wurfkreation & Assists')}
            </h3>
            <span style={{ fontSize: 12, fontWeight: 700, color: awayColor }}>
              {away.code || away.name}
            </span>
          </div>

          {creationRows.map((r) => {
            const sum = Math.max(1, r.homeVal + r.awayVal);
            return (
              <div key={r.label} className="comp-row">
                <div className="comp-labels">
                  <span className="comp-val-left">{r.homeDisplay}</span>
                  <span className="comp-name">{r.label}</span>
                  <span className="comp-val-right">{r.awayDisplay}</span>
                </div>
                <div className="comp-bars">
                  <div className="comp-bar-track left">
                    <div
                      className="comp-bar-fill"
                      style={{ width: `${(r.homeVal / sum) * 100}%`, background: homeColor }}
                    />
                  </div>
                  <div className="comp-bar-track right">
                    <div
                      className="comp-bar-fill"
                      style={{ width: `${(r.awayVal / sum) * 100}%`, background: awayColor }}
                    />
                  </div>
                </div>
              </div>
            );
          })}

          {topAssistPairs.length > 0 && (
            <div className="pbp-sub-block">
              <div className="pbp-sub-title">
                {msg('Top Passer → Shooter Duos', 'Top Passgeber → Werfer Duos')}
              </div>
              <div className="pbp-duo-list">
                {topAssistPairs.map((pair) => {
                  const isHomePair = pair.entityId === home.entityId;
                  const dotColor = isHomePair ? homeColor : awayColor;
                  return (
                    <div
                      key={`${pair.entityId}-${pair.passerId}-${pair.shooterId}`}
                      className="pbp-duo-row"
                    >
                      <span className="pbp-duo-names">
                        <span className="flow-run-dot" style={{ background: dotColor }} />
                        <strong>{formatShortPlayerName(pair.passerName)}</strong>
                        <span style={{ color: 'var(--text-muted)' }}>→</span>
                        <span>{formatShortPlayerName(pair.shooterName)}</span>
                      </span>
                      <span className="pbp-duo-val">
                        {pair.count} AST · {pair.points} PTS
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Clutch Time Breakdown (Last 5:00 Q4 & OT within +/- 5 pts) */}
      {clutchStats?.hasClutchTime && clutchRows.length > 0 && (
        <div className="card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 6,
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 700, color: homeColor }}>
              {home.code || home.name}
            </span>
            <h3 className="card-title" style={{ margin: 0 }}>
              {msg('Clutch Time', 'Crunchtime')}
            </h3>
            <span style={{ fontSize: 12, fontWeight: 700, color: awayColor }}>
              {away.code || away.name}
            </span>
          </div>
          <div
            style={{
              textAlign: 'center',
              fontSize: 11,
              color: 'var(--text-secondary)',
              marginBottom: 14,
            }}
          >
            {msg(
              'Last 5:00 of Q4 & OT · Margin within ±5 pts',
              'Letzte 5:00 in Q4 & OT · Differenz max. ±5 Pkt.'
            )}
          </div>

          {clutchRows.map((r) => {
            const sum = Math.max(1, r.homeVal + r.awayVal);
            return (
              <div key={r.label} className="comp-row">
                <div className="comp-labels">
                  <span className="comp-val-left">{r.homeDisplay}</span>
                  <span className="comp-name">{r.label}</span>
                  <span className="comp-val-right">{r.awayDisplay}</span>
                </div>
                <div className="comp-bars">
                  <div className="comp-bar-track left">
                    <div
                      className="comp-bar-fill"
                      style={{ width: `${(r.homeVal / sum) * 100}%`, background: homeColor }}
                    />
                  </div>
                  <div className="comp-bar-track right">
                    <div
                      className="comp-bar-fill"
                      style={{ width: `${(r.awayVal / sum) * 100}%`, background: awayColor }}
                    />
                  </div>
                </div>
              </div>
            );
          })}

          {clutchStats.topPlayers.length > 0 && (
            <div className="pbp-sub-block">
              <div className="pbp-sub-title">
                {msg('Clutch Performers', 'Crunchtime-Spieler')}
              </div>
              <div className="pbp-duo-list">
                {clutchStats.topPlayers.slice(0, 4).map((pl) => {
                  const isHomePl = pl.entityId === home.entityId;
                  const dotColor = isHomePl ? homeColor : awayColor;
                  return (
                    <div key={`${pl.entityId}-${pl.personId}`} className="pbp-duo-row">
                      <span className="pbp-duo-names">
                        <span className="flow-run-dot" style={{ background: dotColor }} />
                        <strong>{formatShortPlayerName(pl.name)}</strong>
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                          {isHomePl ? home.code : away.code}
                        </span>
                      </span>
                      <span className="pbp-duo-val">
                        {pl.pts} PTS · {pl.fgm}-{pl.fga} FG
                        {pl.fta > 0 ? ` · ${pl.ftm}-${pl.fta} FT` : ''}
                        {pl.ast > 0 ? ` · ${pl.ast} AST` : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {renderGroup(msg('Box Score Totals', 'Team-Statistiken'), boxRows)}
      {renderGroup(msg('Game Flow & Hustle', 'Spielverlauf & Einsatz'), flowRows)}
    </div>
  );
}
