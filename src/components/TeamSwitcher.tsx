import { useEffect, useRef } from 'react';
import { ArrowLeftRight, ChevronDown } from 'lucide-react';
import type { LeagueTeamOption } from '../types';

interface TeamSwitcherProps {
  teams: LeagueTeamOption[];
  activeEntityId: string;
  onSelectTeam: (entityId: string) => void;
}

/** Compact frosted dropdown pill styled to match ShareButton in hero toolbars. */
export function TeamSelectPill({
  teams,
  activeEntityId,
  onSelectTeam,
}: TeamSwitcherProps) {
  if (teams.length <= 1) return null;

  const hasCurrent = teams.some((t) => t.entityId === activeEntityId);

  return (
    <div
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '4px 10px',
        borderRadius: 999,
        background: 'rgba(255,255,255,0.08)',
        border: '1px solid var(--border)',
        fontSize: 11.5,
        fontWeight: 600,
        color: 'var(--text-secondary)',
      }}
    >
      <ArrowLeftRight size={11.5} />
      <span>Switch team</span>
      <ChevronDown size={12} />
      <select
        aria-label="Switch to another team"
        value={hasCurrent ? activeEntityId : ''}
        onChange={(e) => {
          if (e.target.value && e.target.value !== activeEntityId) {
            onSelectTeam(e.target.value);
          }
        }}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          opacity: 0,
          cursor: 'pointer',
          appearance: 'none',
        }}
      >
        {!hasCurrent && (
          <option value="" disabled>
            Select a team...
          </option>
        )}
        {teams.map((t) => {
          const rankPrefix = t.position != null ? `#${t.position} ` : '';
          const recSuffix =
            t.wins != null && t.losses != null ? ` (${t.wins}-${t.losses})` : '';
          return (
            <option key={t.entityId} value={t.entityId}>
              {rankPrefix}
              {t.name}
              {recSuffix}
            </option>
          );
        })}
      </select>
    </div>
  );
}

/** One-tap horizontally scrollable league team strip with active team centered. */
export function TeamQuickStrip({
  teams,
  activeEntityId,
  onSelectTeam,
}: TeamSwitcherProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeChipRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const container = scrollRef.current;
    const chip = activeChipRef.current;
    if (!container || !chip) return;
    const targetLeft =
      chip.offsetLeft - container.clientWidth / 2 + chip.clientWidth / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [activeEntityId, teams.length]);

  if (teams.length <= 1) return null;

  return (
    <div
      ref={scrollRef}
      className="team-strip-scroll"
      role="navigation"
      aria-label="Quick team switcher"
    >
      {teams.map((t) => {
        const isActive = t.entityId === activeEntityId;
        return (
          <button
            key={t.entityId}
            ref={isActive ? activeChipRef : null}
            type="button"
            className={`team-switch-chip ${isActive ? 'active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            title={
              t.wins != null && t.losses != null
                ? `${t.name} (${t.wins}-${t.losses})`
                : t.name
            }
            onClick={() => {
              if (!isActive) onSelectTeam(t.entityId);
            }}
          >
            {t.logoURL && (
              <img
                src={t.logoURL}
                alt=""
                style={{
                  width: 15,
                  height: 15,
                  objectFit: 'contain',
                  flexShrink: 0,
                }}
              />
            )}
            <span>{t.code}</span>
          </button>
        );
      })}
    </div>
  );
}
