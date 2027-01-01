import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, ChevronDown } from 'lucide-react';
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

interface TeamNameDropdownProps extends TeamSwitcherProps {
  teamName: string;
}

/** Interactive team heading that opens a styled league team dropdown menu. */
export function TeamNameDropdown({
  teamName,
  teams,
  activeEntityId,
  onSelectTeam,
}: TeamNameDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const activeOptionRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setOpen(false);
  }, [activeEntityId]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open && activeOptionRef.current) {
      activeOptionRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [open]);

  if (teams.length <= 1) {
    return (
      <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.2 }}>
        {teamName}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="team-name-dropdown">
      <button
        type="button"
        className={`team-name-trigger ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Switch team (${teamName})`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="team-name-trigger-text">{teamName}</span>
        <ChevronDown
          size={18}
          className={`team-name-chevron ${open ? 'open' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          className="team-dropdown-menu"
          role="listbox"
          aria-label="Select a team"
        >
          {teams.map((t) => {
            const isActive = t.entityId === activeEntityId;
            return (
              <button
                key={t.entityId}
                ref={isActive ? activeOptionRef : null}
                type="button"
                role="option"
                aria-selected={isActive}
                className={`team-dropdown-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  setOpen(false);
                  if (!isActive) onSelectTeam(t.entityId);
                }}
              >
                <span className="team-dropdown-rank">
                  {t.position != null ? `#${t.position}` : ''}
                </span>
                {t.logoURL ? (
                  <img src={t.logoURL} alt="" className="team-dropdown-logo" />
                ) : (
                  <span className="team-dropdown-logo-fallback">
                    {t.code.slice(0, 2)}
                  </span>
                )}
                <span className="team-dropdown-name">{t.name}</span>
                {t.wins != null && t.losses != null && (
                  <span className="team-dropdown-record">
                    {t.wins}-{t.losses}
                  </span>
                )}
                <span className="team-dropdown-check" aria-hidden="true">
                  {isActive && <Check size={14} />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
