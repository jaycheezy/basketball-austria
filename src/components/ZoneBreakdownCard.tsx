import { useMemo } from 'react';
import { localizeZoneLabel, useI18n } from '../i18n';
import {
  aggregateZones,
  formatSignedPct,
  type LeagueBaseline,
  type NormalizedShot,
} from '../shotZones';

interface ZoneBreakdownCardProps {
  shots: NormalizedShot[];
  leagueBaseline: LeagueBaseline;
  accentColor: string;
  compactGrid?: boolean;
}

/** Per-zone shooting efficiency and point share breakdown card. */
export function ZoneBreakdownCard({
  shots,
  leagueBaseline,
  accentColor,
  compactGrid = false,
}: ZoneBreakdownCardProps) {
  const { lang, msg } = useI18n();
  const topZones = useMemo(() => {
    if (!shots.length) return [];
    const zs = aggregateZones(shots, leagueBaseline).filter((z) => z.attempts > 0);
    const totalPts = Math.max(1, zs.reduce((acc, z) => acc + z.points, 0));
    return zs
      .sort((a, b) => b.points - a.points || b.attempts - a.attempts)
      .map((z) => ({ ...z, share: (z.points / totalPts) * 100 }));
  }, [shots, leagueBaseline]);

  if (!topZones.length) return null;

  return (
    <div
      className="card"
      style={compactGrid ? { padding: '10px 12px' } : undefined}
    >
      <h3 className="card-title">
        {msg('Zone Efficiency & Scoring Breakdown', 'Zonen-Effizienz & Punkteverteilung')}
      </h3>
      <div className={compactGrid ? 'zone-breakdown-grid' : 'zone-breakdown-stack'}>
        {topZones.map((z) => {
          const deltaColor =
            z.relPct >= 3
              ? '#4ade80'
              : z.relPct <= -3
              ? '#f87171'
              : 'var(--text-secondary)';
          return (
            <div key={z.zone.id}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  fontSize: 12.5,
                  marginBottom: 4,
                  gap: 8,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                <span style={{ fontWeight: 600 }}>
                  {localizeZoneLabel(z.zone.id, z.zone.label, lang)}
                </span>
                <span style={{ textAlign: 'right' }}>
                  <strong>{z.pps.toFixed(2)} PPS</strong>{' '}
                  <span style={{ color: deltaColor, fontWeight: 700, fontSize: 11.5 }}>
                    {formatSignedPct(z.relPct, 1)}
                  </span>{' '}
                  <span style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
                    · {z.made}-{z.attempts} ({z.points}p)
                  </span>
                </span>
              </div>
              <div
                style={{
                  height: 5,
                  borderRadius: 99,
                  background: 'rgba(255,255,255,0.07)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.max(3, z.share)}%`,
                    background: accentColor,
                    borderRadius: 99,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
