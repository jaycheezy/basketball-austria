import { useEffect, useMemo, useRef, useState } from 'react';
import { formatClock, formatPeriodShort } from '../api';
import {
  aggregateHexbins,
  aggregateZones,
  getHexFillColor,
  getZoneFillColor,
  hexPolygonPoints,
  type NormalizedShot,
  type ZoneId,
} from '../shotZones';

export type ShotPlotMode = 'dots' | 'zones' | 'hex' | 'heat';
export type ShotMetric = 'volume' | 'efficiency';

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

function interpolateEfficiencyColor(pct: number): [number, number, number] {
  // 0.22 (cold blue) -> 0.45 (amber) -> 0.68 (hot red)
  const norm = Math.max(0, Math.min(1, (pct - 0.22) / 0.46));
  if (norm < 0.5) {
    const k = norm / 0.5;
    return [
      Math.round(37 + k * (234 - 37)),
      Math.round(99 + k * (179 - 99)),
      Math.round(235 + k * (8 - 235)),
    ];
  }
  const k = (norm - 0.5) / 0.5;
  return [
    Math.round(234 + k * (239 - 234)),
    Math.round(179 + k * (68 - 179)),
    Math.round(8 + k * (68 - 8)),
  ];
}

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
}: CourtShotPlotProps) {
  const [mode, setMode] = useState<ShotPlotMode>(defaultMode);
  const [metric, setMetric] = useState<ShotMetric>('volume');
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState<ZoneId | null>(null);
  const [selectedHexId, setSelectedHexId] = useState<string | null>(null);
  const heatCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const selectedShot = shots.find((s) => s.eventId === selectedShotId) || null;
  const zoneStats = useMemo(() => aggregateZones(shots), [shots]);
  const selectedZone =
    zoneStats.find((z) => z.zone.id === selectedZoneId) || null;

  const hexbins = useMemo(() => aggregateHexbins(shots, 5.4), [shots]);
  const selectedHex = hexbins.find((h) => h.id === selectedHexId) || null;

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
      const madeGrid = new Float32Array(W * H);

      for (const s of shots) {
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
            if (s.made) madeGrid[idx] += k;
          }
        }
      }

      for (let i = 0; i < W * H; i++) {
        const aw = attGrid[i];
        if (aw < 0.25) continue;
        const pct = madeGrid[i] / aw;
        const [r, g, b] = interpolateEfficiencyColor(pct);
        const alpha = Math.min(210, Math.round(Math.min(1, aw / 1.1) * 205));
        const p = i * 4;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = alpha;
      }
    }

    ctx.putImageData(img, 0, 0);
  }, [mode, metric, shots]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 8 : 10 }}>
      {/* View Mode & Metric Toggles */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            background: 'rgba(255,255,255,0.06)',
            borderRadius: 999,
            padding: 3,
            border: '1px solid var(--border)',
          }}
        >
          {(
            [
              ['dots', 'Dots'],
              ['zones', 'Zones'],
              ['hex', 'Hex'],
              ['heat', 'Heat'],
            ] as Array<[ShotPlotMode, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMode(id);
                setSelectedShotId(null);
                setSelectedZoneId(null);
                setSelectedHexId(null);
              }}
              style={{
                padding: compact ? '4px 8px' : '5px 10px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 700,
                background: mode === id ? '#ffffff' : 'transparent',
                color: mode === id ? '#000000' : 'var(--text-secondary)',
                boxShadow: mode === id ? '0 1px 4px rgba(0,0,0,0.4)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {mode !== 'dots' && (
          <div
            style={{
              display: 'inline-flex',
              background: 'rgba(255,255,255,0.06)',
              borderRadius: 999,
              padding: 3,
              border: '1px solid var(--border)',
            }}
          >
            {(
              [
                ['volume', 'Scoring'],
                ['efficiency', 'FG%'],
              ] as Array<[ShotMetric, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMetric(id)}
                style={{
                  padding: compact ? '4px 9px' : '5px 10px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 700,
                  background: metric === id ? 'rgba(255,255,255,0.2)' : 'transparent',
                  color: metric === id ? '#ffffff' : 'var(--text-secondary)',
                  transition: 'all 0.15s ease',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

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
            background: '#141720',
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
            {/* Zone Fill Layer */}
            {mode === 'zones' &&
              zoneStats.map((st) => {
                const isSel = selectedZoneId === st.zone.id;
                const fill = getZoneFillColor(
                  st,
                  metric,
                  maxZonePoints,
                  maxZoneAttempts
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

            {/* Hexbin Layer (size = relative volume, color = FG% or PTS) */}
            {mode === 'hex' &&
              hexbins.map((bin) => {
                const isSel = selectedHexId === bin.id;
                const volNorm = Math.pow(bin.attempts / maxHexAttempts, 0.55);
                const r = 5.1 * (0.36 + 0.64 * volNorm);
                const fill = getHexFillColor(bin, metric, maxHexPoints);
                return (
                  <polygon
                    key={bin.id}
                    points={hexPolygonPoints(bin.cx, bin.cy, r)}
                    fill={fill}
                    stroke={isSel ? '#ffffff' : '#0f1219'}
                    strokeWidth={isSel ? '1.0' : '0.45'}
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedHexId((prev) =>
                        prev === bin.id ? null : bin.id
                      );
                    }}
                  />
                );
              })}

            {/* Court Perimeter & Markings */}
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
              height="58"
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
              d="M 57 59 A 18 18 0 0 0 93 59"
              fill="none"
              stroke="rgba(255,255,255,0.4)"
              strokeWidth="0.8"
              pointerEvents="none"
            />
            <path
              d="M 57 59 A 18 18 0 0 1 93 59"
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
              stroke="rgba(255,255,255,0.3)"
              strokeWidth="0.7"
              pointerEvents="none"
            />
            <line
              x1="66"
              y1="11.5"
              x2="84"
              y2="11.5"
              stroke="rgba(255,255,255,0.75)"
              strokeWidth="1.25"
              pointerEvents="none"
            />
            <circle
              cx="75"
              cy="15.2"
              r="2.4"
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
                    : `${Math.round(st.pct)}%`;
                const sub = `${st.made}-${st.attempts}`;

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
                      fontSize={isCorner ? '4.5' : isRim ? '5.6' : '6.2'}
                      fontWeight="800"
                      stroke="rgba(10,12,16,0.75)"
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
                          : st.zone.labelY + (isRim ? 4.8 : 5.6)
                      }
                      fill="rgba(255,255,255,0.9)"
                      fontSize={isCorner ? '3.3' : isRim ? '3.7' : '4.0'}
                      fontWeight="600"
                      stroke="rgba(10,12,16,0.75)"
                      strokeWidth="1.2"
                      paintOrder="stroke"
                    >
                      {sub}
                    </text>
                  </g>
                );
              })}

            {/* Individual Shot Markers */}
            {mode === 'dots' &&
              shots.map((s) => {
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
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
            <span style={{ fontWeight: 700 }}>{selectedZone.zone.label}</span>
            <span>
              {selectedZone.points} PTS · {selectedZone.made}-{selectedZone.attempts} (
              {selectedZone.attempts ? selectedZone.pct.toFixed(1) : '0.0'}%) ·{' '}
              {attCount
                ? `${((selectedZone.attempts / attCount) * 100).toFixed(0)}% vol`
                : ''}
            </span>
          </div>
        ) : mode === 'hex' && selectedHex ? (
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
            <span style={{ fontWeight: 700 }}>
              {selectedHex.made}-{selectedHex.attempts} FG (
              {selectedHex.pct.toFixed(1)}%)
            </span>
            <span>
              {selectedHex.points} PTS ·{' '}
              {attCount
                ? `${((selectedHex.attempts / attCount) * 100).toFixed(1)}% of shots`
                : ''}
            </span>
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: 7,
              fontSize: 11.5,
              color: 'var(--text-secondary)',
              padding: '0 2px',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            {mode === 'dots' ? (
              <>
                {showTeamLegend ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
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
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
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
                <span>● Made · × Missed</span>
              </>
            ) : (
              <>
                <span>
                  {mode === 'hex'
                    ? 'Hex size = volume · Tap hex'
                    : mode === 'zones'
                    ? metric === 'efficiency'
                      ? 'Opacity = volume · Color = FG%'
                      : 'Tap any zone for details'
                    : metric === 'volume'
                    ? madeCount > 0
                      ? `Scoring density (${totalPoints} PTS)`
                      : 'Attempt density'
                    : 'Local FG% heat'}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span>{metric === 'volume' ? 'Low' : 'Cold'}</span>
                  <span
                    style={{
                      width: 48,
                      height: 6,
                      borderRadius: 99,
                      background:
                        metric === 'volume'
                          ? 'linear-gradient(90deg, #1e1b4b, #ea580c, #f59e0b, #fef08a)'
                          : 'linear-gradient(90deg, #3b82f6, #38bdf8, #f59e0b, #ef4444)',
                    }}
                  />
                  <span>{metric === 'volume' ? 'High' : 'Hot'}</span>
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Shooting Summary Tiles */}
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
              padding: compact ? '7px 6px' : '10px',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
              {item.label}
            </div>
            <div style={{ fontSize: compact ? 14 : 16, fontWeight: 800 }}>
              {item.made}-{item.att}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
              {item.att ? ((item.made / item.att) * 100).toFixed(1) : '0.0'}%
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
