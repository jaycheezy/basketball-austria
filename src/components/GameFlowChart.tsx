import { useMemo, useState } from 'react';
import {
  formatClock,
  formatPeriodShort,
  normalizeTeamGlowColor,
  parseMinutesToSeconds,
} from '../api';
import type { Competitor, FixtureDetailData } from '../types';

interface GameFlowChartProps {
  pbpDetail: FixtureDetailData | null;
  loading: boolean;
  home: Competitor;
  away: Competitor;
}

interface FlowPoint {
  t: number; // elapsed seconds
  margin: number; // home - away
  homeScore: number;
  awayScore: number;
  periodId: number;
  clock: string;
  desc?: string | null;
}

export function GameFlowChart({
  pbpDetail,
  loading,
  home,
  away,
}: GameFlowChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const homeColor = normalizeTeamGlowColor(home.colors?.primary, '#ef4444');
  const awayColor = normalizeTeamGlowColor(away.colors?.primary, '#3b82f6');

  const { points, totalDuration, periodBoundaries, maxHomeLead, maxAwayLead } =
    useMemo(() => {
      const periods = pbpDetail?.periodData || [];
      if (!periods.length) {
        return {
          points: [] as FlowPoint[],
          totalDuration: 2400,
          periodBoundaries: [] as Array<{ t: number; label: string }>,
          maxHomeLead: 0,
          maxAwayLead: 0,
        };
      }

      const pts: FlowPoint[] = [
        {
          t: 0,
          margin: 0,
          homeScore: 0,
          awayScore: 0,
          periodId: 1,
          clock: '10:00',
        },
      ];

      const boundaries: Array<{ t: number; label: string }> = [];
      let maxT = 0;
      let maxH = 0;
      let maxA = 0;
      let lastMargin = 0;
      let lastH = 0;
      let lastA = 0;

      for (const p of periods) {
        if (!p.started && !(p.events && p.events.length)) continue;
        const durMin = p.durationMinutes || (p.isOvertime ? 5 : 10);
        const durSec = durMin * 60;
        const startSec =
          p.elapsedMinutesBeforePeriod != null
            ? p.elapsedMinutesBeforePeriod * 60
            : maxT;
        const endSec = startSec + durSec;
        boundaries.push({ t: startSec, label: formatPeriodShort(p.periodId) });

        for (const ev of p.events || []) {
          if (!ev.scores) continue;
          const hs = ev.scores[home.entityId];
          const as = ev.scores[away.entityId];
          if (hs == null || as == null) continue;
          const rem = parseMinutesToSeconds(ev.clock);
          const elapsedInP = Math.max(0, Math.min(durSec, durSec - rem));
          const t = startSec + elapsedInP;
          const margin = hs - as;

          if (margin > maxH) maxH = margin;
          if (-margin > maxA) maxA = -margin;

          if (hs !== lastH || as !== lastA) {
            pts.push({
              t,
              margin,
              homeScore: hs,
              awayScore: as,
              periodId: p.periodId,
              clock: formatClock(ev.clock),
              desc: ev.desc || ev.name,
            });
            lastMargin = margin;
            lastH = hs;
            lastA = as;
          }
        }

        if (endSec > maxT) maxT = endSec;
      }

      if (pts.length > 1 && pts[pts.length - 1].t < maxT) {
        pts.push({
          ...pts[pts.length - 1],
          t: maxT,
          margin: lastMargin,
        });
      }

      return {
        points: pts,
        totalDuration: Math.max(2400, maxT),
        periodBoundaries: boundaries,
        maxHomeLead: maxH,
        maxAwayLead: maxA,
      };
    }, [pbpDetail, home.entityId, away.entityId]);

  if (loading && !pbpDetail) {
    return (
      <div className="card">
        <h3 className="card-title">Game Flow</h3>
        <div className="skeleton" style={{ height: 132 }} />
      </div>
    );
  }

  if (points.length < 2) return null;

  const W = 360;
  const H = 132;
  const padX = 8;
  const padY = 12;
  const midY = H / 2;
  const halfH = midY - padY;
  const maxAbs = Math.max(10, maxHomeLead, maxAwayLead);
  const scaleY = (margin: number) => midY - (margin / maxAbs) * halfH;
  const scaleX = (t: number) => padX + (t / totalDuration) * (W - padX * 2);

  // Build step-function SVG path
  let linePath = `M ${scaleX(points[0].t).toFixed(1)} ${scaleY(points[0].margin).toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const prevY = scaleY(points[i - 1].margin).toFixed(1);
    const curX = scaleX(points[i].t).toFixed(1);
    const curY = scaleY(points[i].margin).toFixed(1);
    linePath += ` L ${curX} ${prevY} L ${curX} ${curY}`;
  }
  const areaPath = `${linePath} L ${scaleX(points[points.length - 1].t).toFixed(1)} ${midY} L ${scaleX(points[0].t).toFixed(1)} ${midY} Z`;

  const handlePointer = (clientX: number, rect: DOMRect) => {
    const rel = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const targetT = rel * totalDuration;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = Math.abs(points[i].t - targetT);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    setHoverIdx(best);
  };

  const activePt = hoverIdx != null ? points[hoverIdx] : null;
  const clipTopId = `flow-top-${home.entityId.slice(0, 6)}`;
  const clipBotId = `flow-bot-${away.entityId.slice(0, 6)}`;

  return (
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
          Game Flow
        </h3>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 11,
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span style={{ color: homeColor }}>
            {home.code || 'HOM'} +{maxHomeLead}
          </span>
          <span style={{ color: awayColor }}>
            {away.code || 'AWY'} +{maxAwayLead}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{
          width: '100%',
          height: 'auto',
          display: 'block',
          borderRadius: 10,
          background: '#0b0c10',
          border: '1px solid var(--border)',
          touchAction: 'pan-y',
          cursor: 'crosshair',
        }}
        onMouseMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setHoverIdx(null)}
        onTouchStart={(e) => {
          if (e.touches[0]) {
            handlePointer(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
          }
        }}
        onTouchMove={(e) => {
          if (e.touches[0]) {
            handlePointer(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
          }
        }}
      >
        <defs>
          <clipPath id={clipTopId}>
            <rect x="0" y="0" width={W} height={midY} />
          </clipPath>
          <clipPath id={clipBotId}>
            <rect x="0" y={midY} width={W} height={H - midY} />
          </clipPath>
        </defs>

        {/* Quarter dividers */}
        {periodBoundaries.map((b) => {
          const x = scaleX(b.t);
          return (
            <g key={`${b.label}-${b.t}`}>
              {b.t > 0 && (
                <line
                  x1={x}
                  y1={8}
                  x2={x}
                  y2={H - 16}
                  stroke="rgba(255,255,255,0.09)"
                  strokeDasharray="2 3"
                  strokeWidth="1"
                />
              )}
              <text
                x={x + 4}
                y={H - 4}
                fill="rgba(255,255,255,0.42)"
                fontSize="8.5"
                fontWeight="600"
              >
                {b.label}
              </text>
            </g>
          );
        })}

        {/* Zero tie line */}
        <line
          x1={padX}
          y1={midY}
          x2={W - padX}
          y2={midY}
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1"
        />

        {/* Home & Away clipped step fills + lines */}
        <path
          d={areaPath}
          fill={homeColor}
          fillOpacity="0.32"
          clipPath={`url(#${clipTopId})`}
        />
        <path
          d={areaPath}
          fill={awayColor}
          fillOpacity="0.32"
          clipPath={`url(#${clipBotId})`}
        />
        <path
          d={linePath}
          fill="none"
          stroke={homeColor}
          strokeWidth="1.8"
          clipPath={`url(#${clipTopId})`}
        />
        <path
          d={linePath}
          fill="none"
          stroke={awayColor}
          strokeWidth="1.8"
          clipPath={`url(#${clipBotId})`}
        />

        {/* Active scrubber marker */}
        {activePt && (
          <g>
            <line
              x1={scaleX(activePt.t)}
              y1={8}
              x2={scaleX(activePt.t)}
              y2={H - 16}
              stroke="rgba(255,255,255,0.5)"
              strokeWidth="1"
            />
            <circle
              cx={scaleX(activePt.t)}
              cy={scaleY(activePt.margin)}
              r="3.6"
              fill={activePt.margin >= 0 ? homeColor : awayColor}
              stroke="#ffffff"
              strokeWidth="1.2"
            />
          </g>
        )}
      </svg>

      <div
        style={{
          marginTop: 7,
          minHeight: 18,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 11.5,
          color: 'var(--text-secondary)',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {activePt ? (
          <>
            <span>
              {formatPeriodShort(activePt.periodId)} {activePt.clock}
              {activePt.desc ? ` · ${activePt.desc}` : ''}
            </span>
            <strong style={{ color: 'var(--text)' }}>
              {home.code || 'HOM'} {activePt.homeScore} – {activePt.awayScore}{' '}
              {away.code || 'AWY'}
            </strong>
          </>
        ) : (
          <span>Drag across chart to inspect lead swings</span>
        )}
      </div>
    </div>
  );
}
