import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { formatClock, formatPeriodShort } from '../api';
import {
  aggregateHexbins, FIBA_ZONES, hexPolygonPoints, type HexBin, type NormalizedShot, type ZoneId,
} from '../shotZones';
import {
  computeWingCornerSplit, MATCHUP_REGIONS, type MatchupTeam, type RegionId, type ShotProfile,
} from '../matchupScouting';
import { fgPct, pct, pps, tag } from '../matchupBriefing';
import {
  binFor, buildCourtComparison, canCompareCellEfficiency, cellAppearance, cellShare,
  MIN_CELL_ATTEMPTS, MIN_PLAYER_CELL_ATTEMPTS, PLAYER_HEX_RADIUS, ppsColor, topOverlapCells,
  type CellSide, type CourtCell, type CourtComparison,
} from '../matchupCourt';

export type CourtMode = 'frequency' | 'efficiency' | 'zones';
export type ZoneResolution = 'regions' | 'fiba';
export type PlayerMapMode = 'frequency' | 'efficiency' | 'dots';

const zoneName: Record<RegionId, string> = { paint: 'Paint', mid: 'Mid-range', three: '3PT' };
const grouped = {
  paint: 'M50.5 1H99.5V58H50.5Z',
  mid: 'M9 1H50.5V58H99.5V1H141V29.9A67.5 67.5 0 0 1 9 29.9Z',
  three: 'M1 1H9V29.9A67.5 67.5 0 0 0 141 29.9V1H149V139H1Z',
};
// Center mid-range label symmetrically between the free-throw line (y=58) and 3PT arc (y=83.25).
const regionCoords: Record<RegionId, [number, number]> = {
  paint: [75, 36],
  mid: [75, 70],
  three: [75, 109],
};
const preciseShare = (share: number | null) => share === null ? '—' :
  share > 0 && share < 0.001 ? '<0.1%' : (share * 100).toFixed(1) + '%';

function CourtMarkings() {
  return <g fill="none" stroke="#fff" strokeOpacity=".46" strokeWidth=".77" strokeLinejoin="round" pointerEvents="none">
    <path d="M1 1H149V139H1ZM50.5 1V58H99.5V1M9 1V29.9A67.5 67.5 0 0 0 141 29.9V1M57 58A18 18 0 0 0 93 58M57 139A18 18 0 0 1 93 139" />
    <path d="M57 58A18 18 0 0 1 93 58" strokeDasharray="2 2" strokeOpacity=".35" />
    <path d="M62.5 15.75A12.5 12.5 0 0 0 87.5 15.75M66 12H84M75 12V13.5" />
    <circle cx="75" cy="15.75" r="2.25" />
  </g>;
}

function PairMap({
  side, comparison, mode, zoneRes, label, profile, active, select,
  region, setRegion, zoneId, setZoneId, overlapIds,
}: {
  side: CellSide;
  comparison: CourtComparison;
  mode: CourtMode;
  zoneRes: ZoneResolution;
  label: string;
  profile: ShotProfile;
  active: string | null;
  select: (id: string | null) => void;
  region: RegionId | null;
  setRegion: (r: RegionId) => void;
  zoneId: ZoneId | null;
  setZoneId: (z: ZoneId) => void;
  overlapIds: Set<string>;
}) {
  const title = useId();
  const clipId = `mb-clip-${title.replace(/:/g, '')}`;
  const refs = useRef(new Map<string, SVGGElement>());
  const sideColor = side === 0 ? '#fb923c' : '#60a5fa';

  function handleCellKey(e: KeyboardEvent<SVGGElement>, cell: CourtCell) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      select(active === cell.id ? null : cell.id);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      select(null);
      return;
    }
    const step = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const cells = comparison.cells;
    const ix = cells.findIndex((c) => c.id === cell.id);
    const next = cells[(ix + step + cells.length) % cells.length];
    if (next) {
      select(next.id);
      refs.current.get(next.id)?.focus();
    }
  }

  function handleMapTap(e: MouseEvent<SVGSVGElement>) {
    if (mode === 'zones' || !comparison.cells.length) return;
    const ctm = e.currentTarget.getScreenCTM();
    if (!ctm) return;
    const point = e.currentTarget.createSVGPoint();
    point.x = e.clientX;
    point.y = e.clientY;
    const local = point.matrixTransform(ctm.inverse());
    // On small touchscreens snap nearby taps to the closest union cell; tapping empty space clears selection.
    let nearest: CourtCell | undefined;
    let distance = 15;
    for (const cell of comparison.cells) {
      const d = Math.hypot(cell.cx - local.x, cell.cy - local.y);
      if (d < distance) {
        nearest = cell;
        distance = d;
      }
    }
    if (nearest) select(active === nearest.id ? null : nearest.id);
    else select(null);
  }

  return <svg className="mb-court mb-pair-map" role="group" aria-labelledby={title} viewBox="0 0 150 140" onClick={handleMapTap}>
    <title id={title}>
      {label} — {mode === 'zones' ? 'shot distribution' : mode === 'frequency' ? 'observed shot share' : 'matched FG points per shot'}. {profile.attempts} mapped shots.
    </title>
    <defs>
      <clipPath id={clipId}>
        <rect x="1" y="1" width="148" height="138" rx="1" />
      </clipPath>
    </defs>
    <rect x="1" y="1" width="148" height="138" rx="1" fill="#141720" />

    {mode === 'zones' && zoneRes === 'regions' && MATCHUP_REGIONS.map((z) => {
      const stats = profile.regions[z.id];
      const isSelected = z.id === region;
      return <g
        key={z.id}
        role="button"
        className="mb-map-target"
        tabIndex={0}
        aria-pressed={isSelected}
        aria-label={`${zoneName[z.id]}, ${profile.attempts ? preciseShare(stats.share) : 'no mapped shots'}`}
        onClick={(e) => { e.stopPropagation(); setRegion(z.id); }}
        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setRegion(z.id); } }}
      >
        <path
          d={grouped[z.id]}
          fill={sideColor}
          fillOpacity={profile.attempts && stats.share ? Math.min(0.82, 0.1 + stats.share * 1.08) : 0}
          stroke={isSelected ? '#fff' : 'transparent'}
          strokeWidth={isSelected ? '1.35' : '0'}
        />
        {profile.attempts > 0 && <g transform={`translate(${regionCoords[z.id].join(' ')})`} pointerEvents="none">
          <text textAnchor="middle" className="mb-svg-pct">{pct(stats.share)}</text>
          <text textAnchor="middle" y="8" className="mb-svg-zone">{zoneName[z.id].toUpperCase()}</text>
        </g>}
      </g>;
    })}

    {mode === 'zones' && zoneRes === 'fiba' && FIBA_ZONES.map((z) => {
      const stats = profile.zones[z.id];
      const isSelected = z.id === zoneId;
      const isLeftCorner = z.id === 'three_corner_l';
      const isRightCorner = z.id === 'three_corner_r';
      const isCorner = isLeftCorner || isRightCorner;
      const rotate = isLeftCorner ? `rotate(-90 ${z.labelX} ${z.labelY})` : isRightCorner ? `rotate(90 ${z.labelX} ${z.labelY})` : undefined;
      return <g
        key={z.id}
        role="button"
        className="mb-map-target"
        tabIndex={0}
        aria-pressed={isSelected}
        aria-label={`${z.label}, ${profile.attempts ? `${preciseShare(stats.share)}, ${stats.made}/${stats.attempts} FG` : 'no mapped shots'}`}
        onClick={(e) => { e.stopPropagation(); setZoneId(z.id); }}
        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setZoneId(z.id); } }}
      >
        {z.id === 'rim' && <path d={z.path} fill="#141720" pointerEvents="none" />}
        <path
          d={z.path}
          fill={sideColor}
          fillOpacity={profile.attempts && stats.share ? Math.min(0.84, 0.1 + stats.share * 1.9) : 0.02}
          stroke={isSelected ? '#fff' : '#141720'}
          strokeWidth={isSelected ? '1.35' : '0.8'}
        />
        {profile.attempts > 0 && stats.attempts > 0 && <g pointerEvents="none" textAnchor="middle" transform={rotate}>
          <text x={z.labelX} y={isCorner ? z.labelY + 1 : z.labelY} className={isCorner ? 'mb-svg-fiba-sm' : 'mb-svg-fiba'}>
            {pct(stats.share)}
          </text>
          {!isCorner && <text x={z.labelX} y={z.labelY + 6.4} className="mb-svg-fiba-sub">
            {pps(stats)}
          </text>}
        </g>}
      </g>;
    })}

    <CourtMarkings />

    {mode !== 'zones' && <g clipPath={`url(#${clipId})`}>{comparison.cells.map((cell, index) => {
      const bin = binFor(cell, side);
      const visual = cellAppearance(cell, side, mode, comparison);
      const isActive = cell.id === active;
      const isOverlap = !active && overlapIds.has(cell.id);
      const share = cellShare(cell, side, comparison);
      const description = share === null
        ? 'no mapped sample'
        : bin
          ? `${bin.made}/${bin.attempts} field goals, ${preciseShare(share)} of attempts`
          : 'zero observed attempts';
      return <g
        key={cell.id}
        ref={(el) => { if (el) refs.current.set(cell.id, el); else refs.current.delete(cell.id); }}
        className="mb-map-target"
        role="button"
        tabIndex={isActive || (!active && index === 0) ? 0 : -1}
        aria-pressed={isActive}
        aria-label={`${cell.zoneLabel}: ${description}`}
        data-cell-id={cell.id}
        data-cell-state={visual.state}
        onClick={(e) => { e.stopPropagation(); select(isActive ? null : cell.id); }}
        onKeyDown={(e) => handleCellKey(e, cell)}
      >
        <circle cx={cell.cx} cy={cell.cy} r={8} fill="transparent" />
        {isOverlap && <circle cx={cell.cx} cy={cell.cy} r={8.6} fill="none" stroke="rgba(255,255,255,.34)" strokeWidth=".75" strokeDasharray="1.8 1.5" />}
        {isActive && <circle cx={cell.cx} cy={cell.cy} r={9} fill="none" stroke="#fff" strokeWidth="1.3" opacity=".94" />}
        <polygon
          points={hexPolygonPoints(cell.cx, cell.cy, visual.radius)}
          fill={visual.fill}
          fillOpacity={visual.opacity}
          stroke={isActive ? '#fff' : visual.state === 'missing' ? '#676d79' : visual.state === 'zero' ? '#9aa0ab' : '#141720'}
          strokeWidth={isActive ? '1.2' : visual.state === 'zero' ? '1' : '.65'}
          strokeDasharray={visual.state === 'missing' ? '1 2' : visual.state === 'zero' ? '1.5 1.5' : undefined}
        />
      </g>;
    })}</g>}

    {comparison.totals[side] === 0 && <g pointerEvents="none">
      <rect x="11" y="62" width="128" height="16" rx="4" fill="#101118" opacity=".9" />
      <text x="75" y="72" textAnchor="middle" fill="#c6cbd3" fontSize="7.5">No mapped attempts</text>
    </g>}
  </svg>;
}

function CellEvidence({ comparison, cell, a, d, onClear }: {
  comparison: CourtComparison;
  cell: CourtCell;
  a: MatchupTeam;
  d: MatchupTeam;
  onClear: () => void;
}) {
  const enough = canCompareCellEfficiency(cell, comparison);
  return <div className="mb-selected-cell" role="status">
    <div className="mb-selected-head">
      <b>{cell.zoneLabel}</b>
      <span className="mb-selected-meta">
        <span>{enough ? 'Observed efficiency' : 'Limited paired sample'}</span>
        <button type="button" className="mb-clear-btn" onClick={onClear} aria-label="Clear selected court location">
          <X size={13} />
        </button>
      </span>
    </div>
    <div className="mb-cell-values">{([0, 1] as const).map((i) => {
      const t = i === 0 ? a : d;
      const bin = binFor(cell, i);
      const total = comparison.totals[i];
      const share = cellShare(cell, i, comparison);
      return <div key={i}>
        <span>{tag(t)} · {i === 0 ? 'shots taken' : 'shots allowed'}</span>
        {total
          ? <>
            <strong>{preciseShare(share)} <small>of attempts</small></strong>
            <p>
              {bin?.attempts || 0}/{total} mapped · {bin
                ? `${bin.made}/${bin.attempts} FG (${Math.round(bin.pct)}%) · ${bin.pps.toFixed(2)} pts/shot`
                : 'No attempts at this spot'}
            </p>
          </>
          : <strong>No mapped sample</strong>}
      </div>;
    })}</div>
    {!enough && <p className="mb-footnote">Both sides need {MIN_CELL_ATTEMPTS}+ attempts here and usable game coverage for colored efficiency cells. Raw results are descriptive.</p>}
  </div>;
}

export function MatchupCourts({
  a, d, area, mode, setMode, focusRegion, focusFibaZone, focusNonce = 0,
}: {
  a: MatchupTeam;
  d: MatchupTeam;
  area: RegionId | null;
  mode: CourtMode;
  setMode: (mode: CourtMode) => void;
  focusRegion?: RegionId | null;
  focusFibaZone?: ZoneId | null;
  focusNonce?: number;
}) {
  const comparison = useMemo(() => buildCourtComparison(a, d), [a, d]);
  const overlaps = useMemo(() => topOverlapCells(comparison, 3), [comparison]);
  const overlapIds = useMemo(() => new Set(overlaps.map((c) => c.id)), [overlaps]);
  const [selected, setSelected] = useState<string | null>(null);
  const [zoneRes, setZoneRes] = useState<ZoneResolution>('regions');
  const [selectedRegion, setSelectedRegion] = useState<RegionId | null>(area);
  const [selectedZone, setSelectedZone] = useState<ZoneId>('rim');

  useEffect(() => {
    if (focusNonce <= 0) return;
    if (focusFibaZone) {
      setSelectedZone(focusFibaZone);
      setZoneRes('fiba');
      setMode('zones');
    } else if (focusRegion) {
      setSelectedRegion(focusRegion);
      setZoneRes('regions');
      setMode('zones');
    }
  }, [focusNonce, focusRegion, focusFibaZone, setMode]);

  const activeCell = comparison.cells.find((c) => c.id === selected) || null;
  const region = selectedRegion && MATCHUP_REGIONS.find((z) => z.id === selectedRegion);
  const fibaZone = FIBA_ZONES.find((z) => z.id === selectedZone) || FIBA_ZONES[0];
  const offBias = useMemo(() => computeWingCornerSplit(a.offenseShots), [a.offenseShots]);
  const allBias = useMemo(() => computeWingCornerSplit(d.allowedShots), [d.allowedShots]);

  const sides = [
    { team: a, profile: a.offense, label: 'Shots taken', side: 0 as const },
    { team: d, profile: d.allowed, label: 'Shots allowed', side: 1 as const },
  ];
  const modeName: Record<CourtMode, string> = { frequency: 'Shot share', efficiency: 'Efficiency', zones: 'Zones' };

  return <>
    <div className="mb-court-tools">
      <div className="mb-court-tool-left">
        <div role="group" className="mb-toggle mb-metric-toggle" aria-label="Shot map metric">
          {(['frequency', 'efficiency', 'zones'] as const).map((m) => (
            <button type="button" key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{modeName[m]}</button>
          ))}
        </div>
        {mode === 'zones' && (
          <div role="group" className="mb-toggle mb-sub-toggle" aria-label="Zone detail level">
            <button type="button" aria-pressed={zoneRes === 'regions'} onClick={() => setZoneRes('regions')}>3 areas</button>
            <button type="button" aria-pressed={zoneRes === 'fiba'} onClick={() => setZoneRes('fiba')}>10 zones</button>
          </div>
        )}
      </div>
      <span className="mb-chart-legend">
        {mode === 'frequency'
          ? <>
            <span className="mb-legend-pair"><i className="mb-legend-share-warm" /><i className="mb-legend-share-cool" /></span>
            <span>0–{preciseShare(comparison.maxShare)} share</span>
          </>
          : mode === 'efficiency'
            ? <><span>≤0.7</span><i className="mb-legend-efficiency" /><span>≥1.4 FG pts/shot</span></>
            : <span>{zoneRes === 'fiba' ? 'Share & PPS by FIBA zone' : 'Share of mapped attempts'}</span>}
      </span>
    </div>

    <p className="mb-map-hint">
      {mode === 'frequency'
        ? 'Hex size and tint = share of each side’s own mapped attempts (orange = taken, blue = allowed). Same scale on both courts.'
        : mode === 'efficiency'
          ? `Matched cells with ${MIN_CELL_ATTEMPTS}+ attempts on both sides; gray = limited sample, hollow = no observed attempts. Same scale on both courts.`
          : zoneRes === 'fiba'
            ? 'All 10 FIBA court zones: top number = share of attempts, bottom = FG points/shot. Tap any zone to compare both sides.'
            : 'Select a region to read both samples. No missing sample is treated as zero.'}
    </p>

    {!comparison.coverage.every(Boolean) && (
      <p className="mb-limited-note">Limited game coverage in this window. Map is descriptive; not a qualified film priority.</p>
    )}

    <div className="mb-court-pair">{sides.map((s) => (
      <figure key={s.label}>
        <figcaption>
          <b className={s.side === 1 ? 'cool' : ''}>{tag(s.team)}</b>
          <span>{s.label}</span>
          <small>{s.profile.attempts} FGA · {s.team.tracked}G{s.profile.efgPct != null ? ` · ${s.profile.efgPct.toFixed(1)}% eFG` : ''}</small>
        </figcaption>
        <PairMap
          side={s.side}
          comparison={comparison}
          mode={mode}
          zoneRes={zoneRes}
          label={`${tag(s.team)} ${s.label}`}
          profile={s.profile}
          active={selected}
          select={setSelected}
          region={selectedRegion}
          setRegion={setSelectedRegion}
          zoneId={selectedZone}
          setZoneId={setSelectedZone}
          overlapIds={overlapIds}
        />
        <div className="mb-zone-strip" aria-label={`${tag(s.team)} zone shares`}>
          {MATCHUP_REGIONS.map((z) => (
            <button
              type="button"
              aria-pressed={mode === 'zones' && zoneRes === 'regions' && selectedRegion === z.id}
              key={z.id}
              onClick={() => { setSelectedRegion(z.id); setZoneRes('regions'); setMode('zones'); }}
            >
              <small>{z.short}</small>
              <b>{s.profile.attempts ? pct(s.profile.regions[z.id].share) : '—'}</b>
            </button>
          ))}
        </div>
      </figure>
    ))}</div>

    {mode !== 'zones' && overlaps.length > 0 && (
      <div className="mb-overlap-bar" aria-label="Top overlap spots">
        <span className="mb-overlap-label">Top overlap spots</span>
        <div className="mb-overlap-chips">
          {overlaps.map((cell) => {
            const s0 = cellShare(cell, 0, comparison);
            const s1 = cellShare(cell, 1, comparison);
            const isActive = selected === cell.id;
            return <button
              key={cell.id}
              type="button"
              className="mb-overlap-chip"
              aria-pressed={isActive}
              onClick={() => setSelected(isActive ? null : cell.id)}
            >
              <strong>{cell.zoneLabel}</strong>
              <small>{pct(s0 || 0)} vs {pct(s1 || 0)}</small>
            </button>;
          })}
        </div>
      </div>
    )}

    {mode !== 'zones'
      ? activeCell
        ? <CellEvidence comparison={comparison} cell={activeCell} a={a} d={d} onClear={() => setSelected(null)} />
        : <p className="mb-map-instruction">Tap any hex or overlap chip for exact figures from both samples. <ChevronRight size={13} /></p>
      : zoneRes === 'regions' && region
        ? <div className="mb-selected-cell" role="status">
          <div className="mb-selected-head">
            <b>{region.label}</b>
            <span>{region.id === area ? 'Review priority' : 'Observed region'}</span>
          </div>
          <div className="mb-cell-values">{sides.map((s) => {
            const r = s.profile.regions[region.id];
            return <div key={s.label}>
              <span>{tag(s.team)} · {s.label}</span>
              <strong>{s.profile.attempts ? pct(r.share) : '—'} <small>of attempts</small></strong>
              <p>{s.profile.attempts
                ? `${r.attempts}/${s.profile.attempts} mapped · ${r.attempts ? `${r.made}/${r.attempts} FG (${fgPct(r)}) · ${pps(r)} pts/shot` : 'No attempts'}`
                : 'No mapped sample'}</p>
            </div>;
          })}</div>
        </div>
        : zoneRes === 'fiba' && fibaZone && (
          <div className="mb-selected-cell" role="status">
            <div className="mb-selected-head">
              <b>{fibaZone.label}</b>
              <span>{fibaZone.isThree ? '3PT FIBA zone' : '2PT FIBA zone'}</span>
            </div>
            <div className="mb-cell-values">{sides.map((s) => {
              const r = s.profile.zones[fibaZone.id];
              return <div key={s.label}>
                <span>{tag(s.team)} · {s.label}</span>
                <strong>{s.profile.attempts ? pct(r.share) : '—'} <small>of attempts</small></strong>
                <p>{s.profile.attempts
                  ? `${r.attempts}/${s.profile.attempts} mapped · ${r.attempts ? `${r.made}/${r.attempts} FG (${fgPct(r)}) · ${pps(r)} pts/shot` : 'No attempts'}`
                  : 'No mapped sample'}</p>
              </div>;
            })}</div>
          </div>
        )}

    {(offBias.lean !== 'balanced' || allBias.lean !== 'balanced') && (
      <p className="mb-directional-note">
        <b>Wing/corner 3PT side:</b>{' '}
        {[
          offBias.lean !== 'balanced' ? `${tag(a)} leans ${offBias.lean} (${offBias.pct}% of ${offBias.sample} wing/corner 3s)` : null,
          allBias.lean !== 'balanced' ? `${tag(d)} allows ${allBias.pct}% on the ${allBias.lean} (${allBias.sample} wing/corner 3s)` : null,
        ].filter(Boolean).join(' · ')}.
      </p>
    )}

    <details className="mb-disclosure mb-splits">
      <summary>Compare zone efficiency <ChevronDown size={15} /></summary>
      <div className="mb-table-controls">
        <span>Made / attempted FG, FG%, share and FG pts/shot</span>
        <div role="group" className="mb-toggle mb-sub-toggle" aria-label="Table breakdown level">
          <button type="button" aria-pressed={zoneRes === 'regions'} onClick={() => setZoneRes('regions')}>3 areas</button>
          <button type="button" aria-pressed={zoneRes === 'fiba'} onClick={() => setZoneRes('fiba')}>10 zones</button>
        </div>
      </div>
      <div className="mb-scrolltable">
        <table>
          <thead>
            <tr>
              <th>{zoneRes === 'fiba' ? 'FIBA Zone' : 'Region'}</th>
              <th>{tag(a)} offense</th>
              <th>{tag(d)} allowed</th>
            </tr>
          </thead>
          <tbody>
            {zoneRes === 'regions'
              ? MATCHUP_REGIONS.map((z) => (
                <tr key={z.id}>
                  <th>{z.label}{z.id === area && <small className="mb-priority-tag">Review priority</small>}</th>
                  {[a.offense.regions[z.id], d.allowed.regions[z.id]].map((v, i) => (
                    <td key={i}>
                      <b>{pps(v)}</b> <span className="mb-td-pct">{v.attempts ? `(${fgPct(v)})` : ''}</span>
                      <small>{v.attempts ? `${v.made}/${v.attempts} FG · ${pct(v.share)} share` : 'No attempts'}</small>
                    </td>
                  ))}
                </tr>
              ))
              : FIBA_ZONES.map((z) => {
                const off = a.offense.zones[z.id];
                const all = d.allowed.zones[z.id];
                if (!off.attempts && !all.attempts) return null;
                return <tr key={z.id}>
                  <th>{z.label}</th>
                  {[off, all].map((v, i) => (
                    <td key={i}>
                      <b>{pps(v)}</b> <span className="mb-td-pct">{v.attempts ? `(${fgPct(v)})` : ''}</span>
                      <small>{v.attempts ? `${v.made}/${v.attempts} FG · ${pct(v.share)} share` : 'No attempts'}</small>
                    </td>
                  ))}
                </tr>;
              })}
          </tbody>
        </table>
      </div>
    </details>
  </>;
}

/** Unified player shot map sharing the same FIBA court geometry and PPS scale as MatchupCourts. */
export function PlayerShotMap({ shots, playerName }: { shots: NormalizedShot[]; playerName: string }) {
  const [mode, setMode] = useState<PlayerMapMode>('frequency');
  const [selectedHexId, setSelectedHexId] = useState<string | null>(null);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const titleId = useId();
  const refs = useRef(new Map<string, SVGGElement>());

  const bins = useMemo(
    () => aggregateHexbins(shots, PLAYER_HEX_RADIUS).sort((a, b) => a.cy - b.cy || a.cx - b.cx || a.id.localeCompare(b.id)),
    [shots]
  );
  const total = shots.length;
  const maxShare = useMemo(
    () => total ? Math.max(0, ...bins.map((b) => b.attempts / total)) : 0,
    [bins, total]
  );
  const selectedBin = bins.find((b) => b.id === selectedHexId) || null;
  const selectedShot = shots.find((s) => s.eventId === selectedShotId) || null;

  function handleMode(next: PlayerMapMode) {
    setMode(next);
    setSelectedHexId(null);
    setSelectedShotId(null);
  }

  function handleHexKey(e: KeyboardEvent<SVGGElement>, bin: HexBin) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedHexId((prev) => prev === bin.id ? null : bin.id);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setSelectedHexId(null);
      return;
    }
    const step = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const ix = bins.findIndex((b) => b.id === bin.id);
    const next = bins[(ix + step + bins.length) % bins.length];
    if (next) {
      setSelectedHexId(next.id);
      refs.current.get(next.id)?.focus();
    }
  }

  function handleSvgClick(e: MouseEvent<SVGSVGElement>) {
    if (mode === 'dots') {
      setSelectedShotId(null);
      return;
    }
    if (!bins.length) return;
    const ctm = e.currentTarget.getScreenCTM();
    if (!ctm) return;
    const pt = e.currentTarget.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const local = pt.matrixTransform(ctm.inverse());
    let nearest: HexBin | undefined;
    let dist = 13;
    for (const bin of bins) {
      const d = Math.hypot(bin.cx - local.x, bin.cy - local.y);
      if (d < dist) { nearest = bin; dist = d; }
    }
    if (nearest) setSelectedHexId((prev) => prev === nearest!.id ? null : nearest!.id);
    else setSelectedHexId(null);
  }

  return <div className="mb-player-map-wrap">
    <div role="group" className="mb-toggle mb-sub-toggle mb-player-mode" aria-label={`${playerName} shot chart view`}>
      <button type="button" aria-pressed={mode === 'frequency'} onClick={() => handleMode('frequency')}>Shot share</button>
      <button type="button" aria-pressed={mode === 'efficiency'} onClick={() => handleMode('efficiency')}>Efficiency</button>
      <button type="button" aria-pressed={mode === 'dots'} onClick={() => handleMode('dots')}>Shots</button>
    </div>

    <svg className="mb-court mb-pair-map" role="group" aria-labelledby={titleId} viewBox="0 0 150 140" onClick={handleSvgClick}>
      <title id={titleId}>{playerName} shot map ({total} mapped attempts)</title>
      <rect x="1" y="1" width="148" height="138" rx="1" fill="#141720" />
      <CourtMarkings />

      {mode !== 'dots' && bins.map((bin, idx) => {
        const share = total ? bin.attempts / total : 0;
        const prop = Math.max(0, Math.min(1, share / Math.max(1e-8, maxShare)));
        const isActive = bin.id === selectedHexId;
        const qualified = bin.attempts >= MIN_PLAYER_CELL_ATTEMPTS;
        const radius = mode === 'frequency' ? 2.4 + 4.4 * Math.sqrt(prop) : 6.1;
        const fill = mode === 'frequency' ? '#fb923c' : qualified ? ppsColor(bin.pps) : '#737b88';
        const opacity = mode === 'frequency' ? 0.28 + 0.72 * prop : qualified ? 0.96 : 0.48;
        return <g
          key={bin.id}
          ref={(el) => { if (el) refs.current.set(bin.id, el); else refs.current.delete(bin.id); }}
          className="mb-map-target"
          role="button"
          tabIndex={isActive || (!selectedHexId && idx === 0) ? 0 : -1}
          aria-pressed={isActive}
          aria-label={`${bin.dominantZoneLabel}: ${bin.made}/${bin.attempts} FG, ${preciseShare(share)} of attempts`}
          onClick={(e) => { e.stopPropagation(); setSelectedHexId(isActive ? null : bin.id); }}
          onKeyDown={(e) => handleHexKey(e, bin)}
        >
          <circle cx={bin.cx} cy={bin.cy} r={7.2} fill="transparent" />
          {isActive && <circle cx={bin.cx} cy={bin.cy} r={7.6} fill="none" stroke="#fff" strokeWidth="1.25" />}
          <polygon
            points={hexPolygonPoints(bin.cx, bin.cy, radius)}
            fill={fill}
            fillOpacity={opacity}
            stroke={isActive ? '#fff' : '#141720'}
            strokeWidth={isActive ? '1.1' : '.6'}
          />
        </g>;
      })}

      {mode === 'dots' && shots.map((s) => {
        const isSel = s.eventId === selectedShotId;
        const onTap = (e: MouseEvent) => {
          e.stopPropagation();
          setSelectedShotId((prev) => prev === s.eventId ? null : s.eventId);
        };
        if (s.made) {
          return <g key={s.eventId} className="mb-map-target" onClick={onTap}>
            <circle cx={s.svgX} cy={s.svgY} r="4.5" fill="transparent" />
            {isSel && <circle cx={s.svgX} cy={s.svgY} r="4.8" fill="none" stroke="#fff" strokeWidth="1" />}
            <circle cx={s.svgX} cy={s.svgY} r="2.4" fill="#fb923c" stroke="#0b0c10" strokeWidth=".6" opacity={selectedShotId && !isSel ? 0.3 : 0.94} />
          </g>;
        }
        const d = 1.9;
        return <g key={s.eventId} className="mb-map-target" onClick={onTap} opacity={selectedShotId && !isSel ? 0.25 : 0.78}>
          <circle cx={s.svgX} cy={s.svgY} r="4.5" fill="transparent" />
          {isSel && <circle cx={s.svgX} cy={s.svgY} r="4.8" fill="none" stroke="#fff" strokeWidth="1" />}
          <line x1={s.svgX - d} y1={s.svgY - d} x2={s.svgX + d} y2={s.svgY + d} stroke="#9aa0ab" strokeWidth="1.05" strokeLinecap="round" />
          <line x1={s.svgX + d} y1={s.svgY - d} x2={s.svgX - d} y2={s.svgY + d} stroke="#9aa0ab" strokeWidth="1.05" strokeLinecap="round" />
        </g>;
      })}
    </svg>

    {mode !== 'dots' && selectedBin ? (
      <div className="mb-player-readout" role="status">
        <div>
          <strong>{selectedBin.dominantZoneLabel}</strong>
          <span>{selectedBin.made}/{selectedBin.attempts} FG ({Math.round(selectedBin.pct)}%) · {selectedBin.pps.toFixed(2)} pts/shot · {preciseShare(total ? selectedBin.attempts / total : 0)} vol</span>
        </div>
        <button type="button" className="mb-clear-btn" onClick={() => setSelectedHexId(null)} aria-label="Clear selected hex">
          <X size={12} />
        </button>
      </div>
    ) : mode === 'dots' && selectedShot ? (
      <div className="mb-player-readout" role="status">
        <div>
          <strong>{formatPeriodShort(selectedShot.periodId)} {formatClock(selectedShot.clock)}</strong>
          <span>{selectedShot.desc || (selectedShot.isThree ? '3PT' : '2PT')} · <b className={selectedShot.made ? 'made' : 'miss'}>{selectedShot.made ? 'Made' : 'Missed'}</b></span>
        </div>
        <button type="button" className="mb-clear-btn" onClick={() => setSelectedShotId(null)} aria-label="Clear selected shot">
          <X size={12} />
        </button>
      </div>
    ) : (
      <div className="mb-player-legend">
        {mode === 'frequency'
          ? <><i className="mb-legend-share-warm" /><span>0–{preciseShare(maxShare)} share · tap a hex</span></>
          : mode === 'efficiency'
            ? <><span>≤0.7</span><i className="mb-legend-efficiency" /><span>≥1.4 PPS · gray &lt;{MIN_PLAYER_CELL_ATTEMPTS} FGA</span></>
            : <span><b className="mb-dot-made">●</b> Made · <b className="mb-dot-miss">×</b> Missed · tap any shot</span>}
      </div>
    )}
  </div>;
}

/** Compact court map used in the 5-across Top Five Shooters gallery (controlled by a shared mode toggle). */
export function CompactPlayerShotChart({
  shots, playerName, mode,
}: {
  shots: NormalizedShot[];
  playerName: string;
  mode: PlayerMapMode;
}) {
  const [selectedHexId, setSelectedHexId] = useState<string | null>(null);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const titleId = useId();

  useEffect(() => {
    setSelectedHexId(null);
    setSelectedShotId(null);
  }, [mode, shots]);

  const bins = useMemo(
    () => aggregateHexbins(shots, PLAYER_HEX_RADIUS).sort((a, b) => a.cy - b.cy || a.cx - b.cx || a.id.localeCompare(b.id)),
    [shots]
  );
  const total = shots.length;
  const maxShare = useMemo(
    () => total ? Math.max(0, ...bins.map((b) => b.attempts / total)) : 0,
    [bins, total]
  );
  const selectedBin = bins.find((b) => b.id === selectedHexId) || null;
  const selectedShot = shots.find((s) => s.eventId === selectedShotId) || null;

  function handleSvgClick(e: MouseEvent<SVGSVGElement>) {
    if (mode === 'dots') {
      setSelectedShotId(null);
      return;
    }
    if (!bins.length) return;
    const ctm = e.currentTarget.getScreenCTM();
    if (!ctm) return;
    const pt = e.currentTarget.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const local = pt.matrixTransform(ctm.inverse());
    let nearest: HexBin | undefined;
    let dist = 13;
    for (const bin of bins) {
      const d = Math.hypot(bin.cx - local.x, bin.cy - local.y);
      if (d < dist) { nearest = bin; dist = d; }
    }
    if (nearest) setSelectedHexId((prev) => prev === nearest!.id ? null : nearest!.id);
    else setSelectedHexId(null);
  }

  return <div className="mb-top5-court-wrap">
    <svg className="mb-court mb-pair-map mb-top5-court" role="group" aria-labelledby={titleId} viewBox="0 0 150 140" onClick={handleSvgClick}>
      <title id={titleId}>{playerName} shot chart ({total} mapped attempts)</title>
      <rect x="1" y="1" width="148" height="138" rx="1" fill="#141720" />
      <CourtMarkings />

      {mode !== 'dots' && bins.map((bin) => {
        const share = total ? bin.attempts / total : 0;
        const prop = Math.max(0, Math.min(1, share / Math.max(1e-8, maxShare)));
        const isActive = bin.id === selectedHexId;
        const qualified = bin.attempts >= MIN_PLAYER_CELL_ATTEMPTS;
        const radius = mode === 'frequency' ? 2.4 + 4.4 * Math.sqrt(prop) : 6.1;
        const fill = mode === 'frequency' ? '#fb923c' : qualified ? ppsColor(bin.pps) : '#737b88';
        const opacity = mode === 'frequency' ? 0.28 + 0.72 * prop : qualified ? 0.96 : 0.48;
        return <g
          key={bin.id}
          className="mb-map-target"
          role="button"
          tabIndex={0}
          aria-pressed={isActive}
          aria-label={`${bin.dominantZoneLabel}: ${bin.made}/${bin.attempts} FG, ${preciseShare(share)} of attempts`}
          onClick={(e) => { e.stopPropagation(); setSelectedHexId(isActive ? null : bin.id); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedHexId(isActive ? null : bin.id); }
            else if (e.key === 'Escape') { e.preventDefault(); setSelectedHexId(null); }
          }}
        >
          <title>{bin.dominantZoneLabel}: {bin.made}/{bin.attempts} FG ({Math.round(bin.pct)}%) · {bin.pps.toFixed(2)} PPS · {preciseShare(share)}</title>
          <circle cx={bin.cx} cy={bin.cy} r={7.2} fill="transparent" />
          {isActive && <circle cx={bin.cx} cy={bin.cy} r={7.6} fill="none" stroke="#fff" strokeWidth="1.25" />}
          <polygon
            points={hexPolygonPoints(bin.cx, bin.cy, radius)}
            fill={fill}
            fillOpacity={opacity}
            stroke={isActive ? '#fff' : '#141720'}
            strokeWidth={isActive ? '1.1' : '.6'}
          />
        </g>;
      })}

      {mode === 'dots' && shots.map((s) => {
        const isSel = s.eventId === selectedShotId;
        const onTap = (e: MouseEvent) => {
          e.stopPropagation();
          setSelectedShotId((prev) => prev === s.eventId ? null : s.eventId);
        };
        if (s.made) {
          return <g key={s.eventId} className="mb-map-target" onClick={onTap}>
            <title>{formatPeriodShort(s.periodId)} {formatClock(s.clock)} · {s.desc || (s.isThree ? '3PT' : '2PT')} (Made)</title>
            <circle cx={s.svgX} cy={s.svgY} r="4.5" fill="transparent" />
            {isSel && <circle cx={s.svgX} cy={s.svgY} r="4.8" fill="none" stroke="#fff" strokeWidth="1" />}
            <circle cx={s.svgX} cy={s.svgY} r="2.4" fill="#fb923c" stroke="#0b0c10" strokeWidth=".6" opacity={selectedShotId && !isSel ? 0.3 : 0.94} />
          </g>;
        }
        const d = 1.9;
        return <g key={s.eventId} className="mb-map-target" onClick={onTap} opacity={selectedShotId && !isSel ? 0.25 : 0.78}>
          <title>{formatPeriodShort(s.periodId)} {formatClock(s.clock)} · {s.desc || (s.isThree ? '3PT' : '2PT')} (Missed)</title>
          <circle cx={s.svgX} cy={s.svgY} r="4.5" fill="transparent" />
          {isSel && <circle cx={s.svgX} cy={s.svgY} r="4.8" fill="none" stroke="#fff" strokeWidth="1" />}
          <line x1={s.svgX - d} y1={s.svgY - d} x2={s.svgX + d} y2={s.svgY + d} stroke="#9aa0ab" strokeWidth="1.05" strokeLinecap="round" />
          <line x1={s.svgX + d} y1={s.svgY - d} x2={s.svgX - d} y2={s.svgY + d} stroke="#9aa0ab" strokeWidth="1.05" strokeLinecap="round" />
        </g>;
      })}
    </svg>

    {mode !== 'dots' && selectedBin && (
      <div className="mb-top5-overlay" role="status">
        <div className="mb-top5-overlay-text">
          <strong>{selectedBin.dominantZoneLabel}</strong>
          <span>{selectedBin.made}/{selectedBin.attempts} ({Math.round(selectedBin.pct)}%) · {selectedBin.pps.toFixed(2)} PPS</span>
        </div>
        <button type="button" className="mb-clear-btn" onClick={() => setSelectedHexId(null)} aria-label="Clear selected location">
          <X size={11} />
        </button>
      </div>
    )}
    {mode === 'dots' && selectedShot && (
      <div className="mb-top5-overlay" role="status">
        <div className="mb-top5-overlay-text">
          <strong>{formatPeriodShort(selectedShot.periodId)} {formatClock(selectedShot.clock)}</strong>
          <span><b className={selectedShot.made ? 'made' : 'miss'}>{selectedShot.made ? 'Made' : 'Miss'}</b> · {selectedShot.isThree ? '3PT' : '2PT'}</span>
        </div>
        <button type="button" className="mb-clear-btn" onClick={() => setSelectedShotId(null)} aria-label="Clear selected shot">
          <X size={11} />
        </button>
      </div>
    )}
  </div>;
}
