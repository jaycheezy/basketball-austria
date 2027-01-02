import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import { formatClock, formatPeriodShort } from '../api';
import {
  generateEfficiencyContours,
  pickSpatialCallouts,
} from '../shotContours';
import { generateShotInsights } from '../shotInsights';
import {
  aggregateHexbins,
  aggregateZones,
  classifyShotZone,
  computeShotEfficiencySummary,
  DEFAULT_LEAGUE_BASELINE,
  divergingThermalRgb,
  formatBaselineShortName,
  formatSignedNumber,
  formatSignedPct,
  getHexFillColor,
  getPpsColorCenter,
  getZoneFillColor,
  hexPolygonPoints,
  PPS_COLOR_HALF_SPAN,
  shotHexId,
  VS_AVG_COLOR_HALF_SPAN,
  type LeagueBaseline,
  type NormalizedShot,
  type ShotMetric,
  type ZoneId,
} from '../shotZones';

export type ShotPlotMode = 'dots' | 'zones' | 'hex' | 'heat';
export type { ShotMetric };

interface CourtShotPlotProps {
  shots: NormalizedShot[];
  homeEntityId?: string;
  awayEntityId?: string;
  homeColor: string;
  awayColor: string;
  homeCode?: string;
  awayCode?: string;
  showTeamLegend?: boolean;
  compact?: boolean;
  defaultMode?: ShotPlotMode;
  defaultMetric?: ShotMetric;
  onModeChange?: (mode: ShotPlotMode) => void;
  onMetricChange?: (metric: ShotMetric) => void;
  leagueBaseline?: LeagueBaseline;
  leagueLabel?: string;
  subjectName?: string;
  subjectKind?: 'player' | 'team';
  showEfficiencyAnalytics?: boolean;
  showInsights?: boolean;
  hideControls?: boolean;
  hideModeTabs?: boolean;
  hideSummaryTiles?: boolean;
  scorecardAboveControls?: boolean;
  controlsSubtitle?: string;
  madeOnlyMarkers?: boolean;
  splitDesktop?: boolean;
  rightFooter?: ReactNode;
  minHexEfficiencyAttempts?: number;
}

function interpolateHeatColor(t: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped < 0.35) {
    const k = clamped / 0.35;
    return [
      Math.round(30 + k * (220 - 30)),
      Math.round(27 + k * (38 - 27)),
      Math.round(75 + k * (38 - 75)),
    ];
  }
  if (clamped < 0.72) {
    const k = (clamped - 0.35) / 0.37;
    return [
      Math.round(220 + k * (249 - 220)),
      Math.round(38 + k * (158 - 38)),
      Math.round(38 + k * (11 - 38)),
    ];
  }
  const k = (clamped - 0.72) / 0.28;
  return [
    Math.round(249 + k * (254 - 249)),
    Math.round(158 + k * (240 - 158)),
    Math.round(11 + k * (138 - 11)),
  ];
}

type MetricExplainKey = 'efg' | 'pps' | 'xpps' | 'vsexp';

export function CourtShotPlot({
  shots,
  homeEntityId,
  awayEntityId,
  homeColor,
  awayColor,
  homeCode = 'HOME',
  awayCode = 'AWAY',
  showTeamLegend = true,
  compact = false,
  defaultMode = 'dots',
  defaultMetric = 'vsAvg',
  onModeChange,
  onMetricChange,
  leagueBaseline = DEFAULT_LEAGUE_BASELINE,
  leagueLabel,
  subjectName,
  subjectKind = 'player',
  showEfficiencyAnalytics = false,
  showInsights = false,
  hideControls = false,
  hideModeTabs = false,
  hideSummaryTiles = false,
  scorecardAboveControls = false,
  controlsSubtitle,
  madeOnlyMarkers = false,
  splitDesktop = false,
  rightFooter,
  minHexEfficiencyAttempts = 0,
}: CourtShotPlotProps) {
  const uid = useId().replace(/:/g, '');
  const [mode, setMode] = useState<ShotPlotMode>(defaultMode);
  const [metric, setMetric] = useState<ShotMetric>(defaultMetric);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState<ZoneId | null>(null);
  const [selectedHexId, setSelectedHexId] = useState<string | null>(null);
  const [activeMetricExplain, setActiveMetricExplain] =
    useState<MetricExplainKey | null>(null);
  const heatCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setSelectedShotId(null);
    setSelectedZoneId(null);
    setSelectedHexId(null);
  }, [shots]);

  const visibleDotShots = useMemo(
    () => (madeOnlyMarkers ? shots.filter((s) => s.made) : shots),
    [madeOnlyMarkers, shots]
  );
  const selectedShot =
    visibleDotShots.find((s) => s.eventId === selectedShotId) || null;
  const zoneStats = useMemo(
    () => aggregateZones(shots, leagueBaseline),
    [shots, leagueBaseline]
  );
  const selectedZone =
    zoneStats.find((z) => z.zone.id === selectedZoneId) || null;

  const hexRadius = compact ? 5.2 : 4.4;
  const hexbins = useMemo(
    () => aggregateHexbins(shots, hexRadius, leagueBaseline),
    [shots, hexRadius, leagueBaseline]
  );
  const selectedHex = hexbins.find((h) => h.id === selectedHexId) || null;

  const contours = useMemo(() => {
    if (mode !== 'hex') return { bands: [], glows: [] };
    if (!minHexEfficiencyAttempts || metric === 'volume') return generateEfficiencyContours(shots, metric, leagueBaseline);
    const eligible = new Set(hexbins.filter(b => b.attempts >= minHexEfficiencyAttempts).map(b => b.id));
    return generateEfficiencyContours(shots.filter(s => eligible.has(shotHexId(s, hexRadius))), metric, leagueBaseline);
  }, [mode, shots, metric, leagueBaseline, minHexEfficiencyAttempts, hexbins, hexRadius]);

  const callouts = useMemo(() => {
    if (mode !== 'hex' || compact) return [];
    return pickSpatialCallouts(
      minHexEfficiencyAttempts ? hexbins.filter(b => b.attempts >= minHexEfficiencyAttempts) : hexbins,
      metric,
      leagueBaseline
    );
  }, [mode, compact, hexbins, metric, minHexEfficiencyAttempts, leagueBaseline]);

  const summary = useMemo(
    () => computeShotEfficiencySummary(shots, leagueBaseline),
    [shots, leagueBaseline]
  );

  const insightsEnabled = !compact && (showEfficiencyAnalytics || showInsights);
  const insights = useMemo(() => {
    if (!insightsEnabled || shots.length === 0) return null;
    return generateShotInsights({
      shots,
      zoneStats,
      summary,
      baseline: leagueBaseline,
      metric,
      mode,
      subjectName,
      subjectKind,
      leagueLabel,
    });
  }, [
    insightsEnabled,
    shots,
    zoneStats,
    summary,
    leagueBaseline,
    metric,
    mode,
    subjectName,
    subjectKind,
    leagueLabel,
  ]);

  const maxZonePoints = useMemo(
    () => Math.max(1, ...zoneStats.map((z) => z.points)),
    [zoneStats]
  );
  const maxZoneAttempts = useMemo(
    () => Math.max(1, ...zoneStats.map((z) => z.attempts)),
    [zoneStats]
  );
  const maxHexAttempts = useMemo(
    () => Math.max(1, ...hexbins.map((h) => h.attempts)),
    [hexbins]
  );
  const maxHexPoints = useMemo(
    () => Math.max(1, ...hexbins.map((h) => h.points)),
    [hexbins]
  );

  const madeCount = shots.filter((s) => s.made).length;
  const attCount = shots.length;
  const twoMade = shots.filter((s) => !s.isThree && s.made).length;
  const twoAtt = shots.filter((s) => !s.isThree).length;
  const threeMade = shots.filter((s) => s.isThree && s.made).length;
  const threeAtt = shots.filter((s) => s.isThree).length;
  const totalPoints = twoMade * 2 + threeMade * 3;

  // Render smooth Gaussian KDE heatmap on canvas when in Heat mode
  useEffect(() => {
    if (mode !== 'heat') return;
    const canvas = heatCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 150;
    const H = 140;
    canvas.width = W;
    canvas.height = H;
    ctx.clearRect(0, 0, W, H);

    if (!shots.length) return;

    const img = ctx.createImageData(W, H);
    const data = img.data;

    if (metric === 'volume') {
      const hasMade = shots.some((s) => s.made);
      const sourceShots = hasMade ? shots.filter((s) => s.made) : shots;
      const sigma = 8.0;
      const twoSigmaSq = 2 * sigma * sigma;

      const grid = new Float32Array(W * H);
      let maxVal = 0;

      for (const s of sourceShots) {
        const w = hasMade ? (s.isThree ? 3 : 2) : 1;
        const minX = Math.max(0, Math.floor(s.svgX - sigma * 2.8));
        const maxX = Math.min(W - 1, Math.ceil(s.svgX + sigma * 2.8));
        const minY = Math.max(0, Math.floor(s.svgY - sigma * 2.8));
        const maxY = Math.min(H - 1, Math.ceil(s.svgY + sigma * 2.8));

        for (let py = minY; py <= maxY; py++) {
          const dy = py - s.svgY;
          for (let px = minX; px <= maxX; px++) {
            const dx = px - s.svgX;
            const val = w * Math.exp(-(dx * dx + dy * dy) / twoSigmaSq);
            const idx = py * W + px;
            grid[idx] += val;
            if (grid[idx] > maxVal) maxVal = grid[idx];
          }
        }
      }

      if (maxVal > 0) {
        for (let i = 0; i < W * H; i++) {
          const norm = Math.pow(grid[i] / maxVal, 0.72);
          if (norm < 0.06) continue;
          const [r, g, b] = interpolateHeatColor(norm);
          const alpha = Math.min(225, Math.round(norm * 235));
          const p = i * 4;
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = alpha;
        }
      }
    } else {
      const sigma = 9.5;
      const twoSigmaSq = 2 * sigma * sigma;
      const attGrid = new Float32Array(W * H);
      const valGrid = new Float32Array(W * H);
      const ppsCenter = getPpsColorCenter(leagueBaseline);

      for (const s of shots) {
        const zid = classifyShotZone(s);
        const zb = leagueBaseline.zones[zid];
        const shotPts = s.made ? (s.isThree ? 3 : 2) : 0;
        const shotPct = s.made ? 100 : 0;
        const sampleNorm =
          metric === 'pps'
            ? (shotPts - ppsCenter) / PPS_COLOR_HALF_SPAN
            : (shotPct - zb.fgPct) / VS_AVG_COLOR_HALF_SPAN;

        const minX = Math.max(0, Math.floor(s.svgX - sigma * 2.6));
        const maxX = Math.min(W - 1, Math.ceil(s.svgX + sigma * 2.6));
        const minY = Math.max(0, Math.floor(s.svgY - sigma * 2.6));
        const maxY = Math.min(H - 1, Math.ceil(s.svgY + sigma * 2.6));

        for (let py = minY; py <= maxY; py++) {
          const dy = py - s.svgY;
          for (let px = minX; px <= maxX; px++) {
            const dx = px - s.svgX;
            const k = Math.exp(-(dx * dx + dy * dy) / twoSigmaSq);
            const idx = py * W + px;
            attGrid[idx] += k;
            valGrid[idx] += sampleNorm * k;
          }
        }
      }

      for (let i = 0; i < W * H; i++) {
        const aw = attGrid[i];
        if (aw < 0.25) continue;
        const shrunkNorm = valGrid[i] / (aw + 2.2);
        const [r, g, b] = divergingThermalRgb(shrunkNorm);
        const alpha = Math.min(210, Math.round(Math.min(1, aw / 1.1) * 205));
        const p = i * 4;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = alpha;
      }
    }

    ctx.putImageData(img, 0, 0);
  }, [mode, metric, shots, leagueBaseline]);

  const modeTabs: Array<[ShotPlotMode, string]> =
    defaultMode === 'hex'
      ? [
          ['hex', compact ? 'Hex' : 'Hex+Contour'],
          ['zones', 'Zones'],
          ['dots', 'Dots'],
          ['heat', 'Heat'],
        ]
      : [
          ['dots', 'Dots'],
          ['zones', 'Zones'],
          ['hex', compact ? 'Hex' : 'Hex+Contour'],
          ['heat', 'Heat'],
        ];

  const metricTabs: Array<[ShotMetric, string]> = [
    ['pps', 'PPS'],
    ['vsAvg', 'vs Avg'],
    ['volume', 'Scoring'],
  ];

  const showCallouts = mode === 'hex' && !compact && !selectedHexId && callouts.length > 0;
  const compShort = formatBaselineShortName(leagueBaseline, leagueLabel);
  const compHeaderTag =
    leagueBaseline.source === 'prior' || !leagueBaseline.isEmpirical
      ? 'FIBA BASELINE'
      : leagueBaseline.source === 'opponents'
      ? 'OPPONENTS'
      : leagueLabel
      ? leagueLabel.toUpperCase()
      : 'LEAGUE';
  const compLegendTag =
    leagueBaseline.source === 'prior' || !leagueBaseline.isEmpirical
      ? 'FIBA Baseline'
      : leagueBaseline.source === 'opponents'
      ? 'Opp Avg'
      : `${leagueLabel || 'League'} Avg`;

  const metricExplainCopy: Record<MetricExplainKey, string> = {
    efg: `Effective FG% weights 3-pointers 1.5× (${compShort}: ${leagueBaseline.overallEfgPct.toFixed(1)}%).`,
    pps: `Points per field-goal attempt across all ${attCount} FGA (${compShort}: ${leagueBaseline.overallPps.toFixed(2)}).`,
    xpps: `Expected points per FGA from these exact court zones using ${compShort} (shot quality).`,
    vsexp: `Total field-goal points added or lost vs. expected from these shot locations (${compShort}).`,
  };

  // Shot diet bar calculations
  const rimW = summary.diet.rimPct;
  const midW = summary.diet.midPct;
  const threeW = summary.diet.threePct;
  const avgTick1 = leagueBaseline.diet.rimPct;
  const avgTick2 = leagueBaseline.diet.rimPct + leagueBaseline.diet.midPct;

  const efgColor =
    summary.efgPct >= leagueBaseline.overallEfgPct + 1.5
      ? '#4ade80'
      : summary.efgPct <= leagueBaseline.overallEfgPct - 1.5
      ? '#f87171'
      : 'var(--text)';
  const vsExpColor =
    summary.pointsOverExpected >= 0.5
      ? '#4ade80'
      : summary.pointsOverExpected <= -0.5
      ? '#f87171'
      : 'var(--text)';

  const insightsCard = insights ? (
    <div
      style={{
        background:
          'linear-gradient(180deg, rgba(255,255,255,0.045) 0%, rgba(255,255,255,0.025) 100%)',
        border: '1px solid var(--border)',
        borderRadius: 12,
        padding: '11px 12px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 4,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 10.5,
            fontWeight: 800,
            letterSpacing: '0.05em',
            color: 'var(--text)',
          }}
        >
          <Sparkles size={12} color="#f59e0b" />
          <span>{insights.viewTitle}</span>
        </div>
        <span
          style={{
            fontSize: 10.5,
            fontWeight: 700,
            padding: '2px 8px',
            borderRadius: 999,
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(255,255,255,0.1)',
            color: 'var(--text)',
            whiteSpace: 'nowrap',
          }}
        >
          {insights.archetype}
        </span>
      </div>

      <p
        style={{
          margin: '0 0 9px',
          fontSize: 12.5,
          lineHeight: 1.45,
          color: 'var(--text)',
          fontWeight: 500,
        }}
      >
        {insights.headline}
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {insights.bullets.map((b, idx) => {
          const dotColor =
            b.kind === 'strength'
              ? '#4ade80'
              : b.kind === 'weakness'
              ? '#38bdf8'
              : b.kind === 'tendency'
              ? '#f59e0b'
              : '#94a3b8';
          return (
            <div
              key={`${b.kind}-${idx}`}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 7,
                fontSize: 12,
                lineHeight: 1.4,
                color: 'var(--text-secondary)',
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 99,
                  background: dotColor,
                  marginTop: 5,
                  flexShrink: 0,
                }}
              />
              <span>
                <strong style={{ color: 'var(--text)', fontWeight: 700 }}>
                  {b.label}:
                </strong>{' '}
                {b.text}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  ) : null;

  const efficiencyScorecard =
    showEfficiencyAnalytics && attCount > 0 ? (
      <div
        style={{
          background: 'rgba(255, 255, 255, 0.03)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: '10px 6px',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            textAlign: 'center',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {(
            [
              {
                key: 'efg' as MetricExplainKey,
                label: 'eFG%',
                value: `${summary.efgPct.toFixed(1)}%`,
                color: efgColor,
              },
              {
                key: 'pps' as MetricExplainKey,
                label: 'PPS',
                value: summary.pps.toFixed(2),
                color: 'var(--text)',
              },
              {
                key: 'xpps' as MetricExplainKey,
                label: 'xPPS',
                value: summary.xPps.toFixed(2),
                color: 'var(--text)',
              },
              {
                key: 'vsexp' as MetricExplainKey,
                label: 'vs Exp',
                value: formatSignedNumber(summary.pointsOverExpected, 1),
                color: vsExpColor,
              },
            ] as const
          ).map((tile, idx) => (
            <button
              key={tile.key}
              type="button"
              onClick={() =>
                setActiveMetricExplain((prev) =>
                  prev === tile.key ? null : tile.key
                )
              }
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 3,
                padding: '2px 4px',
                borderLeft:
                  idx > 0 ? '1px solid rgba(255,255,255,0.07)' : 'none',
              }}
            >
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  color:
                    activeMetricExplain === tile.key
                      ? '#ffffff'
                      : 'var(--text-secondary)',
                }}
              >
                {tile.label}
              </span>
              <span
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 19,
                  fontWeight: 800,
                  letterSpacing: '-0.02em',
                  color: tile.color,
                  lineHeight: 1.1,
                }}
              >
                {tile.value}
              </span>
            </button>
          ))}
        </div>

        {activeMetricExplain && (
          <div
            style={{
              marginTop: 8,
              paddingTop: 7,
              paddingLeft: 8,
              paddingRight: 8,
              borderTop: '1px solid rgba(255,255,255,0.07)',
              fontSize: 11,
              color: 'var(--text-secondary)',
              textAlign: 'center',
            }}
          >
            {metricExplainCopy[activeMetricExplain]}
          </div>
        )}
      </div>
    ) : null;

  const primaryVisual = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 8 : 10 }}>
      {scorecardAboveControls && efficiencyScorecard}

      {/* View Mode & Metric Toggles */}
      {!hideControls && (
        <div
          style={{
            display: 'flex',
            flexDirection: compact ? 'row' : 'column',
            alignItems: compact ? 'center' : 'stretch',
            justifyContent: 'space-between',
            gap: compact ? 6 : 8,
            flexWrap: compact ? 'wrap' : 'nowrap',
          }}
        >
          {!hideModeTabs && (
            <div
              style={{
                display: compact ? 'inline-flex' : 'grid',
                gridTemplateColumns: compact ? undefined : '1.35fr 1fr 1fr 1fr',
                background: 'rgba(255,255,255,0.055)',
                borderRadius: 999,
                padding: 3,
                border: '1px solid var(--border)',
              }}
            >
              {modeTabs.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setMode(id);
                    onModeChange?.(id);
                    setSelectedShotId(null);
                    setSelectedZoneId(null);
                    setSelectedHexId(null);
                  }}
                  style={{
                    padding: compact ? '4px 8px' : '6px 8px',
                    borderRadius: 999,
                    fontSize: compact ? 11.5 : 12,
                    fontWeight: 700,
                    background: mode === id ? '#ffffff' : 'transparent',
                    color: mode === id ? '#000000' : 'var(--text-secondary)',
                    boxShadow: mode === id ? '0 1px 5px rgba(0,0,0,0.45)' : 'none',
                    transition: 'all 0.15s ease',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {mode !== 'dots' && (
            <div
              style={{
                display: 'flex',
                justifyContent: compact ? 'flex-end' : 'center',
              }}
            >
              <div
                style={{
                  display: 'inline-flex',
                  background: 'rgba(255,255,255,0.055)',
                  borderRadius: 999,
                  padding: 3,
                  border: '1px solid var(--border)',
                }}
              >
                {metricTabs.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setMetric(id);
                      onMetricChange?.(id);
                    }}
                    style={{
                      padding: compact ? '4px 8px' : '5px 14px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 700,
                      background:
                        metric === id ? 'rgba(255,255,255,0.18)' : 'transparent',
                      color: metric === id ? '#ffffff' : 'var(--text-secondary)',
                      transition: 'all 0.15s ease',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {controlsSubtitle && (
        <div
          style={{
            fontSize: 11.5,
            color: 'var(--text-secondary)',
            textAlign: 'center',
            marginTop: -2,
          }}
        >
          {controlsSubtitle}
        </div>
      )}

      {insights?.colorKeyHint && (
        <div
          style={{
            fontSize: 10.5,
            color: 'var(--text-muted)',
            textAlign: 'center',
            lineHeight: 1.3,
            marginTop: controlsSubtitle ? -4 : 0,
          }}
        >
          {insights.colorKeyHint}
        </div>
      )}

      {/* Court Graphic */}
      <div
        style={{
          width: '100%',
          maxWidth: compact ? 310 : undefined,
          margin: compact ? '0 auto' : undefined,
        }}
      >
        <div
          style={{
            position: 'relative',
            borderRadius: 12,
            overflow: 'hidden',
            background:
              mode === 'hex'
                ? 'radial-gradient(circle at 50% 24%, #151925 0%, #0d1017 65%, #0a0c12 100%)'
                : '#141720',
            border: '1px solid rgba(255, 255, 255, 0.12)',
          }}
        >
          {mode === 'heat' && (
            <canvas
              ref={heatCanvasRef}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                pointerEvents: 'none',
              }}
            />
          )}

          <svg
            viewBox="0 0 150 140"
            onClick={() => {
              setSelectedShotId(null);
              setSelectedZoneId(null);
              setSelectedHexId(null);
            }}
            style={{
              position: 'relative',
              zIndex: 1,
              width: '100%',
              height: 'auto',
              display: 'block',
            }}
          >
            <defs>
              <filter
                id={`glow-${uid}`}
                x="-35%"
                y="-35%"
                width="170%"
                height="170%"
              >
                <feGaussianBlur stdDeviation="5.5" />
              </filter>
              <filter
                id={`contour-soft-${uid}`}
                x="-15%"
                y="-15%"
                width="130%"
                height="130%"
              >
                <feGaussianBlur stdDeviation="0.65" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <clipPath id={`court-clip-${uid}`}>
                <rect x="1.2" y="1.2" width="147.6" height="137.6" rx="1" />
              </clipPath>
            </defs>

            {/* Zone Fill Layer */}
            {mode === 'zones' &&
              zoneStats.map((st) => {
                const isSel = selectedZoneId === st.zone.id;
                const fill = getZoneFillColor(
                  st,
                  metric,
                  maxZonePoints,
                  maxZoneAttempts,
                  leagueBaseline
                );
                return (
                  <g key={st.zone.id}>
                    {st.zone.id === 'rim' && (
                      <path d={st.zone.path} fill="#141720" pointerEvents="none" />
                    )}
                    <path
                      d={st.zone.path}
                      fill={fill}
                      stroke={isSel ? '#ffffff' : '#141720'}
                      strokeWidth={isSel ? '1.35' : '0.95'}
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedZoneId((prev) =>
                          prev === st.zone.id ? null : st.zone.id
                        );
                      }}
                    />
                  </g>
                );
              })}

            {/* Hex + Topographic Contour Layer */}
            {mode === 'hex' && (
              <g clipPath={`url(#court-clip-${uid})`}>
                {/* Soft ambient cluster glows */}
                {contours.glows.map((g, idx) => (
                  <ellipse
                    key={`glow-${idx}`}
                    cx={g.cx}
                    cy={g.cy}
                    rx={g.rx}
                    ry={g.ry}
                    fill={g.color}
                    fillOpacity={g.opacity}
                    filter={`url(#glow-${uid})`}
                    pointerEvents="none"
                  />
                ))}

                {/* Marching-squares iso-contour rings */}
                <g
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  filter={`url(#contour-soft-${uid})`}
                  pointerEvents="none"
                >
                  {contours.bands.map((b, idx) => (
                    <path
                      key={`band-${b.levelIndex}-${b.tone}-${idx}`}
                      d={b.path}
                      stroke={b.stroke}
                      strokeOpacity={b.opacity}
                      strokeWidth={b.strokeWidth}
                    />
                  ))}
                </g>

                {/* Scaled volume hexagons */}
                {hexbins.map((bin) => {
                  const isSel = selectedHexId === bin.id;
                  const volNorm = Math.pow(bin.attempts / maxHexAttempts, 0.52);
                  const maxR = hexRadius * 0.94;
                  const r = maxR * (0.38 + 0.62 * volNorm);
                  const low = metric !== 'volume' && bin.attempts < minHexEfficiencyAttempts;
                  const fill = low ? '#646c7b' : getHexFillColor(bin, metric, maxHexPoints, leagueBaseline);
                  return (
                    <g
                      key={bin.id}
                      style={{ cursor: 'pointer' }}
                      role={minHexEfficiencyAttempts ? 'button' : undefined}
                      tabIndex={minHexEfficiencyAttempts ? 0 : undefined}
                      aria-label={minHexEfficiencyAttempts ? `${bin.dominantZoneLabel}, ${bin.made}/${bin.attempts} field goals${low ?', limited sample':''}` : undefined}
                      onKeyDown={minHexEfficiencyAttempts ? e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelectedHexId(prev=>prev===bin.id?null:bin.id);}} : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedHexId((prev) =>
                          prev === bin.id ? null : bin.id
                        );
                      }}
                    >
                      {/* Generous invisible hit area for tiny low-volume hexes */}
                      <circle cx={bin.cx} cy={bin.cy} r={hexRadius} fill="transparent" />
                      <polygon
                        points={hexPolygonPoints(bin.cx, bin.cy, r)}
                        fill={fill}
                        stroke={isSel ? '#ffffff' : 'rgba(10, 12, 18, 0.72)'}
                        strokeWidth={isSel ? '1.1' : '0.45'}
                        opacity={selectedHexId && !isSel ? 0.45 : 1}
                      />
                    </g>
                  );
                })}
              </g>
            )}

            {/* Court Perimeter & FIBA Markings */}
            <rect
              x="1"
              y="1"
              width="148"
              height="138"
              fill="none"
              stroke="rgba(255,255,255,0.42)"
              strokeWidth="0.9"
              pointerEvents="none"
            />
            <rect
              x="50.5"
              y="1"
              width="49"
              height="57"
              fill={mode === 'dots' ? 'rgba(255,255,255,0.03)' : 'none'}
              stroke="rgba(255,255,255,0.44)"
              strokeWidth="0.85"
              pointerEvents="none"
            />
            {[17.5, 26, 34.5, 43].map((ty) => (
              <g
                key={ty}
                stroke="rgba(255,255,255,0.35)"
                strokeWidth="0.7"
                pointerEvents="none"
              >
                <line x1="48.8" y1={ty} x2="50.5" y2={ty} />
                <line x1="99.5" y1={ty} x2="101.2" y2={ty} />
              </g>
            ))}
            <path
              d="M 57 58 A 18 18 0 0 0 93 58"
              fill="none"
              stroke="rgba(255,255,255,0.4)"
              strokeWidth="0.8"
              pointerEvents="none"
            />
            <path
              d="M 57 58 A 18 18 0 0 1 93 58"
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray="2.5 2.5"
              strokeWidth="0.75"
              pointerEvents="none"
            />
            <path
              d="M 9 1 L 9 29.9 A 67.5 67.5 0 0 0 141 29.9 L 141 1"
              fill="none"
              stroke="rgba(255,255,255,0.52)"
              strokeWidth="0.95"
              pointerEvents="none"
            />
            <path
              d="M 62.5 15.75 A 12.5 12.5 0 0 0 87.5 15.75"
              fill="none"
              stroke="rgba(255,255,255,0.32)"
              strokeWidth="0.7"
              pointerEvents="none"
            />
            <line
              x1="66"
              y1="12"
              x2="84"
              y2="12"
              stroke="rgba(255,255,255,0.75)"
              strokeWidth="1.25"
              pointerEvents="none"
            />
            <circle
              cx="75"
              cy="15.75"
              r="2.25"
              fill="none"
              stroke="#f59e0b"
              strokeWidth="1.15"
              pointerEvents="none"
            />
            <path
              d="M 57 139 A 18 18 0 0 1 93 139"
              fill="none"
              stroke="rgba(255,255,255,0.35)"
              strokeWidth="0.8"
              pointerEvents="none"
            />

            {/* Callout anchor lines & target dots in Hex+Contour mode */}
            {showCallouts &&
              callouts.map((c) => (
                <g key={c.id} pointerEvents="none">
                  <line
                    x1={c.anchorX}
                    y1={c.anchorY}
                    x2={c.pillX}
                    y2={c.pillY}
                    stroke="rgba(255,255,255,0.42)"
                    strokeWidth="0.65"
                  />
                  <circle
                    cx={c.anchorX}
                    cy={c.anchorY}
                    r="2.1"
                    fill={c.dotColor}
                    stroke="#ffffff"
                    strokeWidth="0.75"
                  />
                </g>
              ))}

            {/* Zone Value Labels */}
            {mode === 'zones' &&
              zoneStats.map((st) => {
                if (st.attempts === 0) return null;
                const isLeftCorner = st.zone.id === 'three_corner_l';
                const isRightCorner = st.zone.id === 'three_corner_r';
                const isCorner = isLeftCorner || isRightCorner;
                const isRim = st.zone.id === 'rim';

                const primary =
                  metric === 'volume'
                    ? isCorner
                      ? `${st.points}p`
                      : `${st.points} PTS`
                    : metric === 'pps'
                    ? st.pps.toFixed(2)
                    : formatSignedPct(st.relPct, 0);
                const sub =
                  metric === 'vsAvg'
                    ? `${Math.round(st.pct)}% (${st.made}-${st.attempts})`
                    : `${st.made}-${st.attempts}`;

                const transform = isLeftCorner
                  ? `rotate(-90 ${st.zone.labelX} ${st.zone.labelY})`
                  : isRightCorner
                  ? `rotate(90 ${st.zone.labelX} ${st.zone.labelY})`
                  : undefined;

                return (
                  <g
                    key={`lbl-${st.zone.id}`}
                    pointerEvents="none"
                    textAnchor="middle"
                    transform={transform}
                  >
                    <text
                      x={st.zone.labelX}
                      y={isCorner ? st.zone.labelY - 0.5 : st.zone.labelY}
                      fill="#ffffff"
                      fontSize={isCorner ? '4.3' : isRim ? '5.4' : '6.0'}
                      fontWeight="800"
                      stroke="rgba(10,12,16,0.8)"
                      strokeWidth="1.5"
                      paintOrder="stroke"
                    >
                      {primary}
                    </text>
                    <text
                      x={st.zone.labelX}
                      y={
                        isCorner
                          ? st.zone.labelY + 3.8
                          : st.zone.labelY + (isRim ? 4.8 : 5.4)
                      }
                      fill="rgba(255,255,255,0.9)"
                      fontSize={isCorner ? '3.1' : isRim ? '3.4' : '3.7'}
                      fontWeight="600"
                      stroke="rgba(10,12,16,0.8)"
                      strokeWidth="1.2"
                      paintOrder="stroke"
                    >
                      {isCorner ? `${st.made}-${st.attempts}` : sub}
                    </text>
                  </g>
                );
              })}

            {/* Individual Shot Markers (madeOnlyMarkers hides miss dots; rates keep full attempts) */}
            {mode === 'dots' &&
              visibleDotShots.map((s) => {
                const color =
                  !homeEntityId || s.entityId === homeEntityId
                    ? homeColor
                    : awayColor;
                const isSelected = s.eventId === selectedShotId;
                const onTap = (e: React.MouseEvent) => {
                  e.stopPropagation();
                  setSelectedShotId((prev) =>
                    prev === s.eventId ? null : s.eventId
                  );
                };

                if (s.made) {
                  return (
                    <g key={s.eventId} onClick={onTap} style={{ cursor: 'pointer' }}>
                      {isSelected && (
                        <circle
                          cx={s.svgX}
                          cy={s.svgY}
                          r={compact ? 5.2 : 4.5}
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth="1"
                        />
                      )}
                      <circle
                        cx={s.svgX}
                        cy={s.svgY}
                        r={compact ? 2.6 : 2.2}
                        fill={color}
                        stroke="#000000"
                        strokeWidth="0.6"
                        opacity={selectedShotId && !isSelected ? 0.35 : 0.94}
                      />
                    </g>
                  );
                }
                const d = compact ? 2.0 : 1.75;
                return (
                  <g
                    key={s.eventId}
                    onClick={onTap}
                    opacity={selectedShotId && !isSelected ? 0.3 : 0.78}
                    style={{ cursor: 'pointer' }}
                  >
                    <circle cx={s.svgX} cy={s.svgY} r="4.5" fill="transparent" />
                    {isSelected && (
                      <circle
                        cx={s.svgX}
                        cy={s.svgY}
                        r={compact ? 5.2 : 4.5}
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="1"
                      />
                    )}
                    <line
                      x1={s.svgX - d}
                      y1={s.svgY - d}
                      x2={s.svgX + d}
                      y2={s.svgY + d}
                      stroke={color}
                      strokeWidth="1.05"
                      strokeLinecap="round"
                    />
                    <line
                      x1={s.svgX + d}
                      y1={s.svgY - d}
                      x2={s.svgX - d}
                      y2={s.svgY + d}
                      stroke={color}
                      strokeWidth="1.05"
                      strokeLinecap="round"
                    />
                  </g>
                );
              })}
          </svg>

          {/* Crisp Frosted-Glass Floating Callout Badges (HTML overlay for razor-sharp typography) */}
          {showCallouts &&
            callouts.map((c) => (
              <div
                key={`pill-${c.id}`}
                style={{
                  position: 'absolute',
                  left: `${(c.pillX / 150) * 100}%`,
                  top: `${(c.pillY / 140) * 100}%`,
                  transform: 'translate(-50%, -50%)',
                  zIndex: 2,
                  pointerEvents: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 8px',
                  borderRadius: 999,
                  background: 'rgba(13, 16, 23, 0.84)',
                  backdropFilter: 'blur(8px)',
                  WebkitBackdropFilter: 'blur(8px)',
                  border: `1px solid ${
                    c.kind === 'hot'
                      ? 'rgba(239, 68, 68, 0.45)'
                      : 'rgba(56, 189, 248, 0.45)'
                  }`,
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.55)',
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: '#f8fafc',
                  whiteSpace: 'nowrap',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 99,
                    background: c.dotColor,
                    boxShadow: `0 0 6px ${c.dotColor}`,
                    flexShrink: 0,
                  }}
                />
                <span>{c.text}</span>
              </div>
            ))}
        </div>

        {/* Context / Legend Bar */}
        {mode === 'dots' && selectedShot ? (
          <div
            style={{
              marginTop: 7,
              padding: '6px 9px',
              borderRadius: 8,
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid var(--border-strong)',
              fontSize: 11.5,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              <strong>{formatPeriodShort(selectedShot.periodId)}</strong>{' '}
              {formatClock(selectedShot.clock)} · {selectedShot.name} ·{' '}
              {selectedShot.desc || (selectedShot.isThree ? '3PT' : '2PT')}{' '}
              <span
                style={{
                  color: selectedShot.made ? '#4ade80' : '#f87171',
                  fontWeight: 700,
                }}
              >
                ({selectedShot.made ? 'Made' : 'Missed'})
              </span>
            </span>
            {homeEntityId && awayEntityId && selectedShot.scores && (
              <span style={{ fontWeight: 700, flexShrink: 0 }}>
                {selectedShot.scores[homeEntityId] ?? 0}-
                {selectedShot.scores[awayEntityId] ?? 0}
              </span>
            )}
          </div>
        ) : mode === 'zones' && selectedZone ? (
          <div
            style={{
              marginTop: 7,
              padding: '7px 10px',
              borderRadius: 9,
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid var(--border-strong)',
              fontSize: 11.5,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span style={{ fontWeight: 700 }}>{selectedZone.zone.label}</span>
            {selectedZone.attempts === 0 ? (
              <span style={{ color: 'var(--text-secondary)' }}>No attempts</span>
            ) : (
              <span>
                {selectedZone.made}-{selectedZone.attempts} (
                {selectedZone.pct.toFixed(1)}%) ·{' '}
                <strong
                  style={{
                    color:
                      selectedZone.relPct >= 2
                        ? '#4ade80'
                        : selectedZone.relPct <= -2
                        ? '#f87171'
                        : 'var(--text)',
                  }}
                >
                  {formatSignedPct(selectedZone.relPct, 1)}
                </strong>{' '}
                · {selectedZone.pps.toFixed(2)} PPS
              </span>
            )}
          </div>
        ) : mode === 'hex' && selectedHex ? (
          <div
            style={{
              marginTop: 7,
              padding: '7px 10px',
              borderRadius: 9,
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid var(--border-strong)',
              fontSize: 11.5,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span style={{ fontWeight: 700 }}>
              {selectedHex.dominantZoneLabel} · {selectedHex.made}-
              {selectedHex.attempts} ({selectedHex.pct.toFixed(1)}%)
            </span>
            {minHexEfficiencyAttempts ? <span>
              {selectedHex.attempts < minHexEfficiencyAttempts && 'Limited sample · '}{selectedHex.pps.toFixed(2)} FG pts/shot · {((selectedHex.attempts / Math.max(1, attCount)) * 100).toFixed(1)}% of attempts
            </span> : <span>
              <strong
                style={{
                  color:
                    selectedHex.relPct >= 2
                      ? '#4ade80'
                      : selectedHex.relPct <= -2
                      ? '#f87171'
                      : 'var(--text)',
                }}
              >
                {formatSignedPct(selectedHex.relPct, 1)}
              </strong>{' '}
              · {selectedHex.pps.toFixed(2)} PPS ·{' '}
              {attCount
                ? `${((selectedHex.attempts / attCount) * 100).toFixed(1)}% vol`
                : ''}
            </span>}
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: compact ? 6 : 8,
              fontSize: compact ? 10 : 11,
              color: 'var(--text-secondary)',
              padding: '0 2px',
              gap: compact ? 4 : 8,
              flexWrap: 'wrap',
            }}
          >
            {mode === 'dots' ? (
              <>
                {showTeamLegend ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 99,
                          background: homeColor,
                          display: 'inline-block',
                        }}
                      />
                      {homeCode}
                    </span>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 99,
                          background: awayColor,
                          display: 'inline-block',
                        }}
                      />
                      {awayCode}
                    </span>
                  </span>
                ) : (
                  <span>Tap a shot for details</span>
                )}
                <span>
                  {madeOnlyMarkers
                    ? `● Made markers only (${madeCount}/${attCount} FG)`
                    : '● Made · × Missed'}
                </span>
              </>
            ) : (
              <>
                <span
                  style={{ display: 'inline-flex', alignItems: 'center', gap: compact ? 4 : 5 }}
                >
                  <span>
                    {metric === 'volume'
                      ? 'Low'
                      : metric === 'pps'
                      ? Math.max(0, getPpsColorCenter(leagueBaseline) - PPS_COLOR_HALF_SPAN).toFixed(2)
                      : compact
                      ? 'Cold'
                      : `Cold (-${VS_AVG_COLOR_HALF_SPAN}%)`}
                  </span>
                  <span
                    style={{
                      width: compact ? 38 : 52,
                      height: 6,
                      borderRadius: 99,
                      background:
                        metric === 'volume'
                          ? 'linear-gradient(90deg, #1e1b4b, #ea580c, #f59e0b, #fef08a)'
                          : 'linear-gradient(90deg, #2563eb, #38bdf8, #eab308, #f97316, #ef4444)',
                    }}
                  />
                  <span>
                    {metric === 'volume'
                      ? 'High'
                      : metric === 'pps'
                      ? `${(getPpsColorCenter(leagueBaseline) + PPS_COLOR_HALF_SPAN).toFixed(2)}+`
                      : compact
                      ? 'Hot'
                      : `Hot (+${VS_AVG_COLOR_HALF_SPAN}%)`}
                  </span>
                </span>

                {mode === 'hex' ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <span>{compact ? 'Hex = Vol' : 'Hex Size = Volume'}</span>
                    <svg
                      width="24"
                      height="10"
                      viewBox="0 0 24 10"
                      aria-hidden="true"
                    >
                      <polygon
                        points={hexPolygonPoints(3, 5, 2.0)}
                        fill="rgba(255,255,255,0.45)"
                      />
                      <polygon
                        points={hexPolygonPoints(10, 5, 3.0)}
                        fill="rgba(255,255,255,0.65)"
                      />
                      <polygon
                        points={hexPolygonPoints(19, 5, 4.2)}
                        fill="rgba(255,255,255,0.88)"
                      />
                    </svg>
                  </span>
                ) : (
                  <span>
                    {mode === 'zones'
                      ? 'Tap zone for breakdown'
                      : metric === 'volume'
                      ? madeCount > 0
                        ? `Scoring density (${totalPoints} PTS)`
                        : 'Attempt density'
                      : metric === 'pps'
                      ? 'Local PPS heat'
                      : 'Efficiency vs avg'}
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const analyticsAndSplits = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 8 : 10 }}>
      {/* Advanced 4-Column Efficiency Scorecard & Shot Diet vs League (Season / Analytics View) */}
      {showEfficiencyAnalytics && attCount > 0 && (
        <>
          {!scorecardAboveControls && efficiencyScorecard}

          {/* Automated View-Aware Scouting Summary */}
          {insightsCard}

          {/* Shot Diet vs League Stacked Bar */}
          <div
            style={{
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: '10px 12px 11px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 9,
                fontSize: 10.5,
                fontWeight: 700,
                letterSpacing: '0.05em',
                color: 'var(--text-secondary)',
              }}
            >
              <span>SHOT DIET vs {compHeaderTag}</span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontWeight: 600,
                  letterSpacing: '0.01em',
                }}
              >
                <span
                  style={{
                    width: 2,
                    height: 10,
                    background: 'rgba(255,255,255,0.78)',
                    borderRadius: 1,
                    display: 'inline-block',
                  }}
                />
                <span>{compLegendTag}</span>
              </span>
            </div>

            {/* Stacked bar with league average tick overlays */}
            <div
              style={{
                position: 'relative',
                height: 10,
                marginBottom: 9,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  width: '100%',
                  height: '100%',
                  borderRadius: 999,
                  overflow: 'hidden',
                  background: 'rgba(255,255,255,0.08)',
                  gap: 2,
                }}
              >
                {rimW > 0 && (
                  <div
                    style={{
                      width: `${rimW}%`,
                      background: 'linear-gradient(90deg, #dc2626, #ef4444)',
                      height: '100%',
                    }}
                  />
                )}
                {midW > 0 && (
                  <div
                    style={{
                      width: `${midW}%`,
                      background: '#38bdf8',
                      height: '100%',
                    }}
                  />
                )}
                {threeW > 0 && (
                  <div
                    style={{
                      width: `${threeW}%`,
                      background: 'linear-gradient(90deg, #f59e0b, #fbbf24)',
                      height: '100%',
                    }}
                  />
                )}
              </div>

              {/* League average boundary ticks */}
              {[avgTick1, avgTick2].map((pos, idx) => (
                <div
                  key={idx}
                  title={`League avg boundary: ${Math.round(pos)}%`}
                  style={{
                    position: 'absolute',
                    left: `${Math.max(2, Math.min(98, pos))}%`,
                    top: -3,
                    bottom: -3,
                    width: 2,
                    transform: 'translateX(-50%)',
                    background: 'rgba(255, 255, 255, 0.9)',
                    borderRadius: 2,
                    boxShadow: '0 0 4px rgba(0,0,0,0.85)',
                    pointerEvents: 'none',
                  }}
                />
              ))}
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 6,
                fontSize: 11.5,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {[
                {
                  label: 'Paint',
                  pct: rimW,
                  delta: rimW - leagueBaseline.diet.rimPct,
                  dot: '#ef4444',
                },
                {
                  label: 'Mid',
                  pct: midW,
                  delta: midW - leagueBaseline.diet.midPct,
                  dot: '#38bdf8',
                },
                {
                  label: '3PT',
                  pct: threeW,
                  delta: threeW - leagueBaseline.diet.threePct,
                  dot: '#f59e0b',
                },
              ].map((seg) => (
                <div
                  key={seg.label}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 99,
                      background: seg.dot,
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {seg.label}
                  </span>
                  <strong style={{ color: 'var(--text)' }}>
                    {Math.round(seg.pct)}%
                  </strong>
                  <span
                    style={{
                      fontSize: 10,
                      color: 'var(--text-muted)',
                    }}
                  >
                    ({formatSignedNumber(seg.delta, 0)})
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Standalone Automated Scouting Summary (when scorecard is off, e.g., Game Shot Chart) */}
      {!showEfficiencyAnalytics && insightsCard}

      {/* Shooting Summary Tiles */}
      {!hideSummaryTiles && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 6,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {[
            { label: 'FG', made: madeCount, att: attCount },
            { label: '2PT', made: twoMade, att: twoAtt },
            { label: '3PT', made: threeMade, att: threeAtt },
          ].map((item) => (
            <div
              key={item.label}
              style={{
                background: compact ? 'rgba(255,255,255,0.04)' : 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: compact ? '7px 6px' : '9px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                {item.label}
              </div>
              <div style={{ fontSize: compact ? 14 : 15.5, fontWeight: 800 }}>
                {item.made}-{item.att}
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                {item.att ? ((item.made / item.att) * 100).toFixed(1) : '0.0'}%
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (splitDesktop) {
    return (
      <div className="court-split-grid">
        <div className="court-split-left">{primaryVisual}</div>
        <div className="court-split-right">
          {analyticsAndSplits}
          {rightFooter}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 8 : 11 }}>
      {primaryVisual}
      {analyticsAndSplits}
      {rightFooter}
    </div>
  );
}
