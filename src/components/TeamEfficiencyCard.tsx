import { useState } from 'react';
import { useI18n } from '../i18n';
import {
  formatSignedDecimal,
  METRIC_POLARITY,
  percentileTierColor,
  type LeagueTeamAnalyticsSummary,
  type RankedMetricKey,
} from '../teamAnalytics';

interface TeamEfficiencyCardProps {
  analytics: LeagueTeamAnalyticsSummary;
  entityId: string;
  leagueShortName?: string;
  compact?: boolean;
}

interface FactorSpec {
  key: RankedMetricKey;
  label: string;
  sublabel: string;
  format: (v: number | null) => string;
}

const OFFENSE_FACTORS: FactorSpec[] = [
  {
    key: 'efgPct',
    label: 'eFG%',
    sublabel: 'Shooting efficiency',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
  },
  {
    key: 'tovPct',
    label: 'TOV%',
    sublabel: 'Lower is better',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
  },
  {
    key: 'orbPct',
    label: 'ORB%',
    sublabel: 'Off. rebound rate',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
  },
  {
    key: 'ftRate',
    label: 'FT/FGA',
    sublabel: 'FT made per FGA',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
  },
];

const DEFENSE_FACTORS: FactorSpec[] = [
  {
    key: 'oppEfgPct',
    label: 'Opp eFG%',
    sublabel: 'Lower is better',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
  },
  {
    key: 'oppTovPct',
    label: 'Forced TOV%',
    sublabel: 'Higher is better',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
  },
  {
    key: 'drbPct',
    label: 'DRB%',
    sublabel: 'Def. rebound rate',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
  },
  {
    key: 'oppFtRate',
    label: 'Opp FT/FGA',
    sublabel: 'Lower is better',
    format: (v) => (v != null ? `${v.toFixed(1)}%` : '—'),
  },
];

function formatOrdinalPct(p: number | null | undefined): string {
  if (p == null) return '—';
  const mod100 = p % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${p}th`;
  const mod10 = p % 10;
  if (mod10 === 1) return `${p}st`;
  if (mod10 === 2) return `${p}nd`;
  if (mod10 === 3) return `${p}rd`;
  return `${p}th`;
}

export function TeamEfficiencyCard({
  analytics,
  entityId,
  leagueShortName = 'League',
  compact = false,
}: TeamEfficiencyCardProps) {
  const [side, setSide] = useState<'offense' | 'defense'>('offense');
  const { msg } = useI18n();
  const team = analytics.teams[entityId];
  if (!team || team.metrics.games <= 0) return null;

  const { metrics, ranks } = team;
  const leagueAvg = analytics.leagueAvg;
  const showPercentiles = analytics.teamCount >= 3;
  const smallSample = metrics.games < 3;

  const headlineTiles: Array<{
    key: RankedMetricKey;
    label: string;
    value: string;
    sub: string;
  }> = [
    {
      key: 'ortg',
      label: 'ORtg',
      value: metrics.ortg != null ? metrics.ortg.toFixed(1) : '—',
      sub:
        leagueAvg.ortg != null ? `avg ${leagueAvg.ortg.toFixed(1)}` : 'per 100',
    },
    {
      key: 'drtg',
      label: 'DRtg',
      value: metrics.drtg != null ? metrics.drtg.toFixed(1) : '—',
      sub:
        leagueAvg.drtg != null ? `avg ${leagueAvg.drtg.toFixed(1)}` : 'per 100',
    },
    {
      key: 'netRtg',
      label: 'Net Rtg',
      value: formatSignedDecimal(metrics.netRtg, 1),
      sub:
        metrics.ppg != null && metrics.oppg != null
          ? `${metrics.ppg.toFixed(1)}–${metrics.oppg.toFixed(1)}`
          : 'diff',
    },
    {
      key: 'pace',
      label: 'Pace',
      value: metrics.pace != null ? metrics.pace.toFixed(1) : '—',
      sub:
        leagueAvg.pace != null
          ? `avg ${leagueAvg.pace.toFixed(1)}`
          : 'poss / 40m',
    },
  ];

  const factors = side === 'offense' ? OFFENSE_FACTORS : DEFENSE_FACTORS;

  return (
    <div className="card" style={compact ? { padding: 12 } : undefined}>
      <div className="eff-card-header">
        <div>
          <h3 className="card-title" style={{ margin: 0 }}>
            {msg('Efficiency & Four Factors', 'Effizienz & Four Factors')}
          </h3>
          <div className="eff-card-meta">
            {msg(
              `${metrics.games}G tracked · ${analytics.teamCount} ${leagueShortName} teams`,
              `${metrics.games} Spiele · ${analytics.teamCount} ${leagueShortName}-Teams`
            )}
            {smallSample && (
              <span className="eff-sample-badge">
                {msg('Small sample', 'Kleine Stichprobe')}
              </span>
            )}
          </div>
        </div>

        <div className="eff-side-toggle" role="tablist" aria-label={msg('Four Factors side', 'Four Factors Ansicht')}>
          <button
            type="button"
            role="tab"
            aria-selected={side === 'offense'}
            className={side === 'offense' ? 'active' : ''}
            onClick={() => setSide('offense')}
          >
            {msg('Offense', 'Offense')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={side === 'defense'}
            className={side === 'defense' ? 'active' : ''}
            onClick={() => setSide('defense')}
          >
            {msg('Defense', 'Defense')}
          </button>
        </div>
      </div>

      {/* 4-Tile Ratings Strip */}
      <div className="eff-rating-grid">
        {headlineTiles.map((tile) => {
          const rankInfo = ranks[tile.key];
          const polarity = METRIC_POLARITY[tile.key];
          const tierColor = showPercentiles
            ? percentileTierColor(rankInfo?.percentile, polarity)
            : 'var(--text)';
          const fillPct =
            showPercentiles && rankInfo?.percentile != null
              ? Math.max(8, rankInfo.percentile)
              : 0;

          return (
            <div key={tile.key} className="eff-rating-tile">
              <div className="eff-rating-top">
                <span className="eff-rating-label">{tile.label}</span>
                {showPercentiles && rankInfo && (
                  <span
                    className="eff-rank-chip"
                    style={{
                      color: polarity === 'neutral' ? 'var(--text-secondary)' : tierColor,
                    }}
                  >
                    #{rankInfo.rank}
                  </span>
                )}
              </div>
              <div
                className="eff-rating-val"
                style={{
                  color:
                    tile.key === 'netRtg' && metrics.netRtg != null
                      ? metrics.netRtg > 0
                        ? '#4ade80'
                        : metrics.netRtg < 0
                        ? '#f87171'
                        : 'var(--text)'
                      : 'var(--text)',
                }}
              >
                {tile.value}
              </div>
              <div className="eff-rating-sub">{tile.sub}</div>
              {showPercentiles && rankInfo?.percentile != null && (
                <div className="eff-pct-track" aria-hidden="true">
                  <div
                    className="eff-pct-fill"
                    style={{
                      width: `${fillPct}%`,
                      background: tierColor,
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Four Factors Rows with League Percentile Gauges */}
      <div className="eff-factors-list">
        {factors.map((f) => {
          const val = metrics[f.key];
          const avg = leagueAvg[f.key];
          const rankInfo = ranks[f.key];
          const polarity = METRIC_POLARITY[f.key];
          const pct = showPercentiles ? rankInfo?.percentile ?? null : null;
          const color = percentileTierColor(pct, polarity);

          return (
            <div key={f.key} className="eff-factor-row">
              <div className="eff-factor-head">
                <div className="eff-factor-title">
                  <span className="eff-factor-name">{f.label}</span>
                  <span className="eff-factor-avg">
                    {leagueShortName} {f.format(avg)}
                  </span>
                </div>
                <div className="eff-factor-nums">
                  <span className="eff-factor-val">{f.format(val)}</span>
                  {showPercentiles && rankInfo && (
                    <span className="eff-factor-rank" style={{ color }}>
                      #{rankInfo.rank}/{rankInfo.total}
                      {pct != null ? ` · ${formatOrdinalPct(pct)}` : ''}
                    </span>
                  )}
                </div>
              </div>

              {showPercentiles && pct != null && (
                <div
                  className="eff-pct-track lg"
                  title={`${f.label}: ${formatOrdinalPct(pct)} percentile in ${leagueShortName}`}
                >
                  <div className="eff-pct-midline" />
                  <div
                    className="eff-pct-fill"
                    style={{
                      width: `${Math.max(5, pct)}%`,
                      background: color,
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="eff-card-foot">
        <span>
          TS% {metrics.tsPct != null ? `${metrics.tsPct.toFixed(1)}%` : '—'}
          {metrics.astPct != null ? ` · AST/FGM ${metrics.astPct.toFixed(1)}%` : ''}
          {metrics.astToRatio != null
            ? ` · AST/TO ${metrics.astToRatio.toFixed(2)}`
            : ''}
        </span>
        <span>{msg('Per 100 poss · Pace / 40m', 'Pro 100 Ballb. · Pace / 40m')}</span>
      </div>
    </div>
  );
}
