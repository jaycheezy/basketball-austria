import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Check, ChevronDown, ChevronRight, Flame } from 'lucide-react';
import {
  fetchEntityDetail,
  fetchPersonDetail,
  formatDateTimeBadge,
  formatMinutesCompact,
  formatMinutesExact,
  getNationalityFlag,
  normalizeTeamGlowColor,
} from '../api';
import { useI18n } from '../i18n';
import type { ViewMetaOverride } from '../metadata';
import { isYouthLeague } from '../leagues';
import { computePlayerSeasonAdvanced } from '../pbpAnalytics';
import type { PersonTab } from '../routing';
import { normalizeInstagram } from '../socialLinks';
import {
  isSnapshotMatching,
  loadPlayerSeasonShots,
  resolveBaselineWithFixtures,
  type SeasonShotsResult,
} from '../seasonShots';
import {
  formatBaselineComparatorLabel,
  type LeagueBaselineSnapshot,
} from '../shotZones';
import type {
  EntityRosterPlayer,
  FixtureSummary,
  PersonDetailData,
  StatHeader,
} from '../types';
import { CourtShotPlot, type ShotMetric } from './CourtShotPlot';
import { SeasonShareCardModal } from './SeasonShareCardModal';
import { ShareButton } from './ShareButton';
import { ZoneBreakdownCard } from './ZoneBreakdownCard';

const AVERAGE_KEY_LABELS: Record<string, string> = {
  pointsPerGame: 'PPG',
  reboundsPerGame: 'RPG',
  assistsPerGame: 'APG',
  stealsPerGame: 'SPG',
  blocksPerGame: 'BPG',
  turnoversPerGame: 'TOPG',
  minutesPerGame: 'MPG',
  efficiencyPerGame: 'EFF',
  foulsPerGame: 'FPG',
  threePointsMadePerGame: '3PM/G',
};

function formatAverageLabel(key: string, rawName?: string | null): string {
  const mapped = AVERAGE_KEY_LABELS[key];
  if (mapped) return mapped;
  const trimmed = (rawName || '').trim();
  if (trimmed && !/^BASKETBALL_.*_CODE$/i.test(trimmed)) return trimmed;
  return key
    .replace(/^BASKETBALL_/i, '')
    .replace(/_CODE$/i, '')
    .replace(/PerGame$/i, '/G')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim()
    .toUpperCase();
}

interface PersonDetailViewProps {
  leagueKey?: string;
  websiteId: string;
  personId: string;
  seasonId?: string;
  leagueShortName?: string;
  games: FixtureSummary[];
  leagueGamesSeasonId?: string;
  serverBaselineSnapshot?: LeagueBaselineSnapshot | null;
  initialTab?: PersonTab;
  onTabChange?: (tab: PersonTab) => void;
  onMetaChange?: (meta: ViewMetaOverride) => void;
  onOpenTeam: (entityId: string) => void;
  onSelectGame: (fixtureId: string) => void;
  onSwitchPerson?: (personId: string) => void;
  onBack: () => void;
}

interface PlayerNameDropdownProps {
  playerName: string;
  players: EntityRosterPlayer[];
  activePersonId: string;
  onSelectPerson: (personId: string) => void;
}

function PlayerNameDropdown({
  playerName,
  players,
  activePersonId,
  onSelectPerson,
}: PlayerNameDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const activeOptionRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setOpen(false);
  }, [activePersonId]);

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

  if (players.length <= 1) {
    return (
      <div style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.2 }}>
        {playerName}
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
        aria-label={`Switch player (${playerName})`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="team-name-trigger-text">{playerName}</span>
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
          aria-label="Select a teammate"
        >
          {players.map((p) => {
            const isActive = p.id === activePersonId;
            return (
              <button
                key={p.id}
                ref={isActive ? activeOptionRef : null}
                type="button"
                role="option"
                aria-selected={isActive}
                className={`team-dropdown-item player-dropdown-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  setOpen(false);
                  if (!isActive) onSelectPerson(p.id);
                }}
              >
                <span className="team-dropdown-rank">
                  {p.bib != null && p.bib !== '' ? `#${p.bib}` : ''}
                </span>
                {p.imageURL ? (
                  <img
                    src={p.imageURL}
                    alt=""
                    className="player-dropdown-avatar"
                  />
                ) : (
                  <span className="team-dropdown-logo-fallback">
                    {p.bib || '?'}
                  </span>
                )}
                <span className="team-dropdown-name">{p.name}</span>
                <span className="team-dropdown-record player-dropdown-meta">
                  {p.nationality && (() => {
                    const flag = getNationalityFlag(p.nationality);
                    return (
                      <span
                        className={flag ? 'player-dropdown-flag' : 'player-dropdown-nat-text'}
                        title={p.nationality}
                        aria-label={p.nationality}
                      >
                        {flag || p.nationality}
                      </span>
                    );
                  })()}
                  <span className="player-dropdown-pos">{p.position?.code || ''}</span>
                </span>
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

function InstagramGlyph({ size = 12 }: { size?: number }) {
  const gradientId = `ig-grad-${useId().replace(/:/g, '')}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={`url(#${gradientId})`}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#feda75" />
          <stop offset="30%" stopColor="#fa7e1e" />
          <stop offset="60%" stopColor="#d62976" />
          <stop offset="100%" stopColor="#962fbf" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="5.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.5" cy="6.5" r="1" fill={`url(#${gradientId})`} stroke="none" />
    </svg>
  );
}

function buildStatMap(
  headers: StatHeader[],
  values: Array<number | string | null>
): Record<string, number | string | null> {
  const map: Record<string, number | string | null> = {};
  headers.forEach((h, idx) => {
    map[h.key] = values[idx] ?? null;
  });
  return map;
}

export function PersonDetailView({
  leagueKey,
  websiteId,
  personId,
  seasonId,
  leagueShortName,
  games,
  leagueGamesSeasonId,
  serverBaselineSnapshot,
  initialTab = 'log',
  onTabChange,
  onMetaChange,
  onOpenTeam,
  onSelectGame,
  onSwitchPerson,
  onBack,
}: PersonDetailViewProps) {
  const [tab, setTab] = useState<PersonTab>(initialTab);
  const [cache, setCache] = useState<Partial<Record<'log' | 'statistics', PersonDetailData>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [seasonShots, setSeasonShots] = useState<SeasonShotsResult | null>(null);
  const [shotMetric, setShotMetric] = useState<ShotMetric>('vsAvg');
  const [splitsPaceMode, setSplitsPaceMode] = useState<'perGame' | 'per40'>('perGame');
  const [rosterCache, setRosterCache] = useState<Record<string, EntityRosterPlayer[]>>({});
  const [shotsLoading, setShotsLoading] = useState(false);
  const [shotsProgress, setShotsProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [seasonShareOpen, setSeasonShareOpen] = useState(false);
  const { lang, msg } = useI18n();

  useEffect(() => {
    setCache({});
    setTab(initialTab);
    setSeasonShots(null);
    setSeasonShareOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personId, websiteId, seasonId, lang]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const handleSelectTab = (next: PersonTab) => {
    setTab(next);
    onTabChange?.(next);
  };

  useEffect(() => {
    // Always load player identity ('log') if landing directly on the shotchart tab
    const targetSub: 'log' | 'statistics' | null =
      tab === 'log' || tab === 'statistics'
        ? tab
        : !cache.log && !cache.statistics
        ? 'log'
        : null;
    if (!targetSub) return;
    if (cache[targetSub]) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchPersonDetail(websiteId, personId, seasonId, targetSub)
      .then((data) => {
        if (!active) return;
        setCache((prev) => ({ ...prev, [targetSub]: data }));
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load player profile');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [websiteId, personId, seasonId, tab, cache]);

  const activeData =
    (tab === 'log' || tab === 'statistics' ? cache[tab] : undefined) ||
    cache.log ||
    cache.statistics;
  const person = activeData?.person;
  const teamColor = normalizeTeamGlowColor(person?.colors?.primary, '#ef4444');
  const rosterKey = person?.teamId ? `${websiteId}:${seasonId || ''}:${person.teamId}` : '';

  useEffect(() => {
    if (!person?.teamId || !rosterKey || rosterCache[rosterKey]) return;
    let active = true;
    fetchEntityDetail(websiteId, person.teamId, seasonId, 'roster')
      .then((data) => {
        if (!active) return;
        const rows = [...(data.team?.roster?.players?.rows || [])];
        rows.sort((a, b) => {
          const na = a.bib != null && a.bib !== '' ? Number(a.bib) : Number.POSITIVE_INFINITY;
          const nb = b.bib != null && b.bib !== '' ? Number(b.bib) : Number.POSITIVE_INFINITY;
          if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
          return a.name.localeCompare(b.name);
        });
        setRosterCache((prev) => ({ ...prev, [rosterKey]: rows }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [person?.teamId, rosterKey, rosterCache, websiteId, seasonId]);

  const teammates = rosterKey ? rosterCache[rosterKey] || [] : [];

  useEffect(() => {
    if (!person) {
      onMetaChange?.({});
      return;
    }
    const avgOrder = ['pointsPerGame', 'reboundsPerGame', 'assistsPerGame'];
    const avgSummary = person.averages?.length
      ? [...person.averages]
          .sort((a, b) => {
            const ia = avgOrder.indexOf(a.key);
            const ib = avgOrder.indexOf(b.key);
            return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
          })
          .slice(0, 3)
          .map(
            (a) =>
              `${typeof a.value === 'number' ? a.value.toFixed(1) : a.value} ${formatAverageLabel(
                a.key,
                a.name
              )}`
          )
          .join(' · ')
      : '';
    const subtitle = [person.bib ? `#${person.bib}` : '', person.teamName || '']
      .filter(Boolean)
      .join(' · ');
    onMetaChange?.({
      personName: person.name,
      subtitle: subtitle || undefined,
      description: avgSummary
        ? `${person.name}${subtitle ? ` (${subtitle})` : ''} — ${avgSummary}. Game log, season splits, and court shot heatzones.`
        : undefined,
      accentColor: person.colors?.primary
        ? normalizeTeamGlowColor(person.colors.primary, '#0a0a0c')
        : undefined,
    });
  }, [person, onMetaChange]);

  useEffect(() => {
    if ((tab !== 'shotchart' && !seasonShareOpen) || seasonShots || !person) return;
    const signal = { cancelled: false };
    setShotsLoading(true);
    loadPlayerSeasonShots({
      leagueKey,
      websiteId,
      personId,
      teamId: person.teamId,
      seasonId,
      leagueGames: games,
      leagueGamesSeasonId,
      serverBaselineSnapshot,
      onProgress: (done, total) => {
        if (!signal.cancelled) setShotsProgress({ done, total });
      },
      signal,
    })
      .then((res) => {
        if (!signal.cancelled) setSeasonShots(res);
      })
      .finally(() => {
        if (!signal.cancelled) setShotsLoading(false);
      });
    return () => {
      signal.cancelled = true;
    };
  }, [tab, seasonShareOpen, seasonShots, person, leagueKey, websiteId, personId, seasonId, games, leagueGamesSeasonId]);

  const handleEnsureSeasonShareData = useCallback(() => {
    if (cache.statistics) return;
    fetchPersonDetail(websiteId, personId, seasonId, 'statistics')
      .then((data) => {
        setCache((prev) => (prev.statistics ? prev : { ...prev, statistics: data }));
      })
      .catch(() => {});
  }, [cache.statistics, websiteId, personId, seasonId]);

  const effectiveBaseline = useMemo(() => {
    if (!seasonShots) return null;
    if (!isSnapshotMatching(serverBaselineSnapshot, websiteId, seasonId)) {
      return seasonShots.leagueBaseline;
    }
    return resolveBaselineWithFixtures({
      websiteId,
      seasonId,
      serverSnapshot: serverBaselineSnapshot,
      shotsByFixture: seasonShots.shotsByFixture,
      excludeEntityId: person?.teamId || undefined,
    });
  }, [seasonShots, serverBaselineSnapshot, websiteId, seasonId, person?.teamId]);

  const log = cache.log?.log;
  const stats = cache.statistics?.statistics;

  const instagramLink = useMemo(() => {
    if (!person || isYouthLeague(leagueKey)) return null;
    return normalizeInstagram(person.social?.instagram);
  }, [person, leagueKey]);

  const bioInfo =
    person?.info?.filter(
      (i) => i.key !== 'team' && i.key !== 'Date of birth' && i.value != null
    ) ?? [];

  const findMatchingFixture = (dateIso: string, oppEntityId: string) => {
    const day = dateIso.slice(0, 10);
    return games.find(
      (g) =>
        (g.startTimeLocal || g.startTimeUTC || '').slice(0, 10) === day &&
        g.competitors.some((c) => c.entityId === oppEntityId)
    );
  };

  return (
    <div>
      {/* Player Hero */}
      <section className="hero-wrap team-detail-hero">
        <div
          className="hero-glow"
          style={{
            background: `radial-gradient(circle at 30% 25%, ${teamColor}66 0%, transparent 65%)`,
          }}
        />
        <div className="hero-content" style={{ paddingBottom: 14 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <button
              type="button"
              onClick={onBack}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--text-secondary)',
              }}
            >
              <ArrowLeft size={15} /> {msg('Back', 'Zurück')}
            </button>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {person && (
                <button
                  type="button"
                  className="person-share-card-btn"
                  onClick={() => setSeasonShareOpen(true)}
                >
                  <Flame size={12} aria-hidden="true" />
                  <span>{msg('Season Card', 'Saisonkarte')}</span>
                </button>
              )}
              <ShareButton />
            </div>
          </div>

          {person && (
            <>
              <div
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                }}
              >
                {person.imageURL ? (
                  <img
                    src={person.imageURL}
                    alt={person.name}
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 999,
                      objectFit: 'cover',
                      background: '#0a0a0d',
                      border: '1px solid var(--border-strong)',
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 999,
                      background: '#22242c',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 20,
                      fontWeight: 800,
                      flexShrink: 0,
                    }}
                  >
                    #{person.bib || '?'}
                  </div>
                )}

                <div style={{ minWidth: 0, flex: 1 }}>
                  {onSwitchPerson && teammates.length > 1 ? (
                    <PlayerNameDropdown
                      playerName={person.name}
                      players={teammates}
                      activePersonId={personId}
                      onSelectPerson={onSwitchPerson}
                    />
                  ) : (
                    <div style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.2 }}>
                      {person.name}
                    </div>
                  )}
                  {(person.bib || (person.teamName && person.teamId)) && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'baseline',
                        gap: 8,
                        marginTop: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      {person.bib && (
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            lineHeight: 1.25,
                            color: 'var(--text-secondary)',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          #{person.bib}
                        </span>
                      )}
                      {person.teamName && person.teamId && (
                        <button
                          type="button"
                          onClick={() => onOpenTeam(person.teamId!)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'baseline',
                            gap: 6,
                            padding: '3px 9px',
                            borderRadius: 999,
                            background: 'rgba(255,255,255,0.09)',
                            fontSize: 12,
                            fontWeight: 600,
                            lineHeight: 1.25,
                          }}
                        >
                          {person.teamImage && (
                            <img
                              src={person.teamImage}
                              alt=""
                              style={{
                                width: 15,
                                height: 15,
                                objectFit: 'contain',
                                alignSelf: 'center',
                              }}
                            />
                          )}
                          <span>{person.teamName}</span>
                          <ChevronRight
                            size={13}
                            color="var(--text-secondary)"
                            style={{ alignSelf: 'center' }}
                          />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Bio tags */}
              {(bioInfo.length > 0 || instagramLink) && (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 6,
                    marginTop: 12,
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {bioInfo.map((i) => (
                    <span
                      key={i.key}
                      style={{
                        padding: '3px 8px',
                        borderRadius: 999,
                        background: 'rgba(255,255,255,0.06)',
                      }}
                    >
                      {i.key === 'height'
                        ? `${i.value} cm`
                        : i.key === 'age'
                        ? `${msg('Age', 'Alter')} ${i.value}`
                        : i.key === 'nationality'
                        ? `${getNationalityFlag(String(i.value))} ${String(i.value)}`.trim()
                        : String(i.value)}
                    </span>
                  ))}
                  {instagramLink && (
                    <a
                      href={instagramLink.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Instagram: ${instagramLink.label}`}
                      title={instagramLink.label}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '3px 8px',
                        borderRadius: 999,
                        background: 'rgba(255,255,255,0.06)',
                        color: 'var(--text)',
                        textDecoration: 'none',
                        fontWeight: 600,
                        lineHeight: 1.35,
                      }}
                    >
                      <InstagramGlyph />
                      <span
                        style={{
                          maxWidth: 132,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {instagramLink.label}
                      </span>
                      <ArrowUpRight
                        size={10}
                        style={{ opacity: 0.55, flexShrink: 0 }}
                        aria-hidden="true"
                      />
                    </a>
                  )}
                </div>
              )}

              {/* Season Headline Averages */}
              {person.averages?.length ? (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${person.averages.length}, minmax(0, 1fr))`,
                    gap: 8,
                    marginTop: 12,
                  }}
                >
                  {[...person.averages]
                    .sort((a, b) => {
                      const order = ['pointsPerGame', 'reboundsPerGame', 'assistsPerGame'];
                      const ia = order.indexOf(a.key);
                      const ib = order.indexOf(b.key);
                      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
                    })
                    .map((av) => (
                    <div
                      key={av.key}
                      style={{
                        minWidth: 0,
                        background: 'rgba(255,255,255,0.06)',
                        borderRadius: 10,
                        padding: '8px 6px',
                        textAlign: 'center',
                      }}
                    >
                      <div
                        style={{
                          fontFamily: 'var(--font-display)',
                          fontSize: 21,
                          fontWeight: 800,
                        }}
                      >
                        {typeof av.value === 'number' ? av.value.toFixed(1) : av.value}
                      </div>
                      <div
                        style={{
                          fontSize: 10.5,
                          color: 'var(--text-secondary)',
                          fontWeight: 600,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatAverageLabel(av.key, av.name)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>

      {/* Tabs */}
      <div className="tabs-bar" role="tablist">
        <button
          type="button"
          className={`tab-btn ${tab === 'log' ? 'active' : ''}`}
          onClick={() => handleSelectTab('log')}
        >
          {msg('Game Log', 'Spielprotokoll')}
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'statistics' ? 'active' : ''}`}
          onClick={() => handleSelectTab('statistics')}
        >
          {msg('Season Splits', 'Saisonwerte')}
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'shotchart' ? 'active' : ''}`}
          onClick={() => handleSelectTab('shotchart')}
        >
          {msg('Shooting Efficiency', 'Wurfeffizienz')}
        </button>
      </div>

      {error && (
        <div className="section-stack">
          <div className="card" style={{ color: '#f87171' }}>
            {error}
          </div>
        </div>
      )}

      {loading && (tab === 'log' || tab === 'statistics') && !cache[tab] && (
        <div className="section-stack">
          <div className="skeleton" style={{ height: 240 }} />
        </div>
      )}

      {/* Season Shooting Efficiency Tab */}
      {tab === 'shotchart' && (
        <div className="section-stack">
          {((!person && !error) || (shotsLoading && !seasonShots)) ? (
            <div className="card">
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                {!person
                  ? msg('Loading player profile…', 'Spielerprofil wird geladen…')
                  : `${msg('Aggregating season shots…', 'Saisonwürfe werden ausgewertet…')} ${
                      shotsProgress.total > 0
                        ? `(${shotsProgress.done}/${shotsProgress.total} ${msg('games', 'Spiele')})`
                        : ''
                    }`}
              </div>
              <div
                style={{
                  height: 6,
                  borderRadius: 99,
                  background: 'rgba(255,255,255,0.08)',
                  overflow: 'hidden',
                  marginBottom: 12,
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${
                      shotsProgress.total > 0
                        ? Math.round((shotsProgress.done / shotsProgress.total) * 100)
                        : 15
                    }%`,
                    background: teamColor,
                    transition: 'width 0.2s ease',
                  }}
                />
              </div>
              <div className="skeleton" style={{ height: 280 }} />
            </div>
          ) : !person && error ? null : seasonShots && seasonShots.shots.length > 0 && effectiveBaseline ? (
            <>
              <div className="card" style={{ padding: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 11,
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div
                      style={{
                        color: 'var(--text)',
                        fontSize: 14,
                        fontWeight: 800,
                        letterSpacing: '0.02em',
                      }}
                    >
                      {msg('SHOT EFFICIENCY MAP', 'WURFEFFIZIENZ-KARTE')}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: 'var(--text-secondary)',
                        fontVariantNumeric: 'tabular-nums',
                        marginTop: 2,
                      }}
                    >
                      {seasonShots.shots.length} FGA ·{' '}
                      {seasonShots.playerTrackedGames > 0
                        ? `${seasonShots.playerTrackedGames}G`
                        : `${seasonShots.trackedGames} team G`}
                      {seasonShots.totalGames > seasonShots.trackedGames
                        ? ` (${seasonShots.trackedGames}/${seasonShots.totalGames} tracked)`
                        : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="person-share-card-btn"
                    onClick={() => setSeasonShareOpen(true)}
                  >
                    <Flame size={12} aria-hidden="true" />
                    <span>{msg('Share Graphic', 'Grafik teilen')}</span>
                  </button>
                </div>

                <CourtShotPlot
                  shots={seasonShots.shots}
                  homeColor={teamColor}
                  awayColor={teamColor}
                  showTeamLegend={false}
                  defaultMode="hex"
                  defaultMetric={shotMetric}
                  onMetricChange={setShotMetric}
                  leagueBaseline={effectiveBaseline}
                  leagueLabel={leagueShortName}
                  subjectName={person?.name}
                  showEfficiencyAnalytics={true}
                  hideModeTabs={true}
                  scorecardAboveControls={true}
                  controlsSubtitle={`Season · ${
                    shotMetric === 'vsAvg'
                      ? formatBaselineComparatorLabel(effectiveBaseline, leagueShortName)
                      : shotMetric === 'pps'
                      ? 'Points per shot (PPS)'
                      : 'Scoring volume'
                  }`}
                />
              </div>

              <ZoneBreakdownCard
                shots={seasonShots.shots}
                leagueBaseline={effectiveBaseline}
                accentColor={teamColor}
              />
            </>
          ) : (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
              {msg(
                `No tracked shot coordinates found for ${person?.name || 'this player'} this season.`,
                `Keine erfassten Wurfkoordinaten für ${person?.name || 'diesen Spieler'} in dieser Saison.`
              )}
            </div>
          )}
        </div>
      )}

      {/* Game Log Tab */}
      {tab === 'log' && log && (
        <div className="box-table-scroller" style={{ borderTop: 'none' }}>
          <table className="box-table">
            <thead>
              <tr className="section-head">
                <th className="sticky-col">{msg('GAME', 'SPIEL')}</th>
                <th>{msg('RES', 'ERG')}</th>
                <th>MIN</th>
                <th>PTS</th>
                <th>FG</th>
                <th>3PT</th>
                <th>REB</th>
                <th>AST</th>
                <th>STL</th>
                <th>BLK</th>
                <th>TO</th>
                <th>EFF</th>
                <th>+/-</th>
              </tr>
            </thead>
            <tbody>
              {(log.rows || []).map((row, idx) => {
                const m = buildStatMap(log.headers, row.statistics);
                const { date } = formatDateTimeBadge(row.date);
                const won = row.result?.value === 'W';
                const matchedFx = findMatchingFixture(row.date, row.entityId);

                return (
                  <tr
                    key={`${row.date}-${row.entityId}-${idx}`}
                    className="player-row"
                    onClick={() => {
                      if (matchedFx) onSelectGame(matchedFx.fixtureId);
                      else onOpenTeam(row.entityId);
                    }}
                  >
                    <td className="sticky-col">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {row.imageURL && (
                          <img
                            src={row.imageURL}
                            alt=""
                            style={{ width: 16, height: 16, objectFit: 'contain', flexShrink: 0 }}
                          />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div className="player-name" style={{ fontSize: 12.5 }}>
                            {row.name}
                          </div>
                          <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                            {date}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <span
                        style={{
                          fontWeight: 700,
                          color: won ? '#4ade80' : '#f87171',
                          marginRight: 4,
                        }}
                      >
                        {row.result?.value || ''}
                      </span>
                      <span style={{ color: 'var(--text-secondary)' }}>{row.score}</span>
                    </td>
                    <td className="stat-val muted">
                      {formatMinutesCompact(String(m.minutes || ''))}
                    </td>
                    <td className="stat-val" style={{ fontWeight: 700 }}>
                      {m.points ?? 0}
                    </td>
                    <td className="stat-val">
                      {m.fieldGoalsMade ?? 0}-{m.fieldGoalsAttempted ?? 0}
                    </td>
                    <td className="stat-val">
                      {m.pointsThreeMade ?? 0}-{m.pointsThreeAttempted ?? 0}
                    </td>
                    <td className="stat-val">{m.rebounds ?? 0}</td>
                    <td className="stat-val">{m.assists ?? 0}</td>
                    <td className="stat-val">{m.steals ?? 0}</td>
                    <td className="stat-val">{m.blocks ?? 0}</td>
                    <td className="stat-val">{m.turnovers ?? 0}</td>
                    <td className="stat-val">{m.efficiency ?? 0}</td>
                    <td
                      className={`stat-val ${
                        Number(m.plusMinus ?? 0) > 0
                          ? 'pos'
                          : Number(m.plusMinus ?? 0) < 0
                          ? 'neg'
                          : 'muted'
                      }`}
                    >
                      {m.plusMinus != null
                        ? Number(m.plusMinus) > 0
                          ? `+${m.plusMinus}`
                          : String(m.plusMinus)
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Season Splits Tab */}
      {tab === 'statistics' && stats && (
        <div className="section-stack">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
              {splitsPaceMode === 'per40'
                ? msg(
                    'FIBA Per-40-Minute Pace (min 5 MPG)',
                    'FIBA Pro-40-Minuten-Werte (mind. 5 MPG)'
                  )
                : msg(
                    'Per-Game & Advanced Efficiency',
                    'Schnitt pro Spiel & Erweiterte Effizienz'
                  )}
            </span>
            <div className="eff-side-toggle" role="tablist" aria-label={msg('Splits pace mode', 'Anzeigemodus')}>
              <button
                type="button"
                role="tab"
                aria-selected={splitsPaceMode === 'perGame'}
                className={splitsPaceMode === 'perGame' ? 'active' : ''}
                onClick={() => setSplitsPaceMode('perGame')}
              >
                {msg('Per Game', 'Pro Spiel')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={splitsPaceMode === 'per40'}
                className={splitsPaceMode === 'per40' ? 'active' : ''}
                onClick={() => setSplitsPaceMode('per40')}
              >
                {msg('Per 40m', 'Pro 40m')}
              </button>
            </div>
          </div>

          {(stats.rows || []).map((row, idx) => {
            const m = buildStatMap(stats.headers, row.statistics);

            // Determine games played: exact from active Game Log if same season, otherwise derived from totalPts / PPG
            let activeLogSeasonName: string | undefined;
            if (log?.activeSeason && log.competitions) {
              for (const comp of Object.values(log.competitions)) {
                const match = comp.seasons?.find((s) => s.seasonId === log.activeSeason);
                if (match?.nameLocal) {
                  activeLogSeasonName = match.nameLocal;
                  break;
                }
              }
            }

            const totalPoints =
              Number(m.pointsTwoMade ?? 0) * 2 +
              Number(m.pointsThreeMade ?? 0) * 3 +
              Number(m.freeThrowsMade ?? 0);
            const ppg = Number(m.pointsPerGame ?? 0);
            const isCurrentActiveSeason =
              Boolean(activeLogSeasonName && activeLogSeasonName === row.seasonName) ||
              (idx === 0 && !activeLogSeasonName);
            const gp =
              activeLogSeasonName && activeLogSeasonName === row.seasonName && log?.rows?.length
                ? log.rows.length
                : ppg > 0
                ? Math.max(1, Math.round(totalPoints / ppg))
                : null;

            const validTeamBox =
              isCurrentActiveSeason &&
              isSnapshotMatching(serverBaselineSnapshot, websiteId, seasonId)
                ? serverBaselineSnapshot.teamBox?.[row.team.id] ?? null
                : null;

            const adv = computePlayerSeasonAdvanced(m, gp, validTeamBox);
            const usePer40 = splitsPaceMode === 'per40' && adv.per40 != null;

            const fmtNum = (k: string, dec = 1) => {
              const v = m[k];
              if (v == null || v === '') return '—';
              const n = Number(v);
              return Number.isNaN(n) ? String(v) : n.toFixed(dec);
            };
            const fmtPerGame = (k: string) => {
              const v = m[k];
              if (v == null || v === '' || !gp) return '—';
              const n = Number(v);
              return Number.isNaN(n) ? '—' : (n / gp).toFixed(1);
            };
            const fmtPct = (k: string) => {
              const v = m[k];
              if (v == null || v === '') return '—';
              const n = Number(v);
              return Number.isNaN(n) ? '—' : `${n.toFixed(1)}%`;
            };

            const mainGrid: Array<[string, string]> = usePer40 && adv.per40
              ? [
                  ['MPG', formatMinutesExact(String(m.minutesPerGame || ''))],
                  ['PTS/40', adv.per40.pts.toFixed(1)],
                  ['REB/40', adv.per40.reb.toFixed(1)],
                  ['AST/40', adv.per40.ast.toFixed(1)],
                  ['FG%', fmtPct('fieldGoalsPercentage')],
                  ['2P%', fmtPct('pointsTwoPercentage')],
                  ['3P%', fmtPct('pointsThreePercentage')],
                  ['FT%', fmtPct('freeThrowsPercentage')],
                  ['STL/40', adv.per40.stl.toFixed(1)],
                  ['BLK/40', adv.per40.blk.toFixed(1)],
                  ['TO/40', adv.per40.tov.toFixed(1)],
                  ['EFF/40', adv.per40.eff != null ? adv.per40.eff.toFixed(1) : '—'],
                ]
              : [
                  ['MPG', formatMinutesExact(String(m.minutesPerGame || ''))],
                  ['PPG', fmtNum('pointsPerGame')],
                  ['RPG', fmtPerGame('rebounds')],
                  ['APG', fmtPerGame('assists')],
                  ['FG%', fmtPct('fieldGoalsPercentage')],
                  ['2P%', fmtPct('pointsTwoPercentage')],
                  ['3P%', fmtPct('pointsThreePercentage')],
                  ['FT%', fmtPct('freeThrowsPercentage')],
                  ['SPG', fmtPerGame('steals')],
                  ['BPG', fmtPerGame('blocks')],
                  ['TO/G', fmtPerGame('turnovers')],
                  ['EFF/G', fmtPerGame('efficiency')],
                ];

            return (
              <div key={`${row.seasonName}-${idx}`} className="card">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 12,
                    gap: 8,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {row.seasonName}
                    {gp != null && (
                      <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)', marginLeft: 6 }}>
                        · {gp} GP
                      </span>
                    )}
                    {splitsPaceMode === 'per40' && !adv.per40 && (
                      <span className="eff-sample-badge" style={{ marginLeft: 6 }}>
                        &lt;5 MPG
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {row.team.name}
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: 8,
                    marginBottom: 10,
                    textAlign: 'center',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {mainGrid.map(([label, val]) => (
                    <div
                      key={label}
                      style={{
                        background: 'var(--surface-elevated)',
                        borderRadius: 8,
                        padding: '8px 4px',
                      }}
                    >
                      <div style={{ fontSize: 15, fontWeight: 800 }}>{val}</div>
                      <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                        {label}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Advanced Efficiency Strip */}
                {(adv.tsPct != null || adv.efgPct != null || adv.usgPct != null) && (
                  <div className="season-adv-strip">
                    <span>
                      TS% <strong>{adv.tsPct != null ? `${adv.tsPct.toFixed(1)}%` : '—'}</strong>
                    </span>
                    <span>
                      eFG% <strong>{adv.efgPct != null ? `${adv.efgPct.toFixed(1)}%` : '—'}</strong>
                    </span>
                    {adv.usgPct != null && (
                      <span>
                        USG% <strong>{adv.usgPct.toFixed(1)}%</strong>
                      </span>
                    )}
                    {adv.astToRatio != null && (
                      <span>
                        AST/TO <strong>{adv.astToRatio.toFixed(2)}</strong>
                      </span>
                    )}
                    {adv.threePtAttemptRate != null && (
                      <span>
                        3PAr <strong>{adv.threePtAttemptRate.toFixed(0)}%</strong>
                      </span>
                    )}
                    {adv.ftAttemptRate != null && (
                      <span>
                        FTr <strong>{adv.ftAttemptRate.toFixed(0)}%</strong>
                      </span>
                    )}
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                    paddingTop: 6,
                    borderTop: '1px solid var(--border)',
                  }}
                >
                  <span>{msg('Season Highs:', 'Saison-Bestwerte:')}</span>
                  <span style={{ color: 'var(--text)', fontWeight: 600 }}>
                    {m.maxPoints ?? 0} PTS · {m.maxRebounds ?? 0} REB · {m.maxAssists ?? 0} AST ·{' '}
                    {m.maxPointsThreeMade ?? 0} 3PM
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SeasonShareCardModal
        open={seasonShareOpen}
        personDetail={cache.log || activeData}
        statisticsDetail={cache.statistics || null}
        shots={seasonShots?.shots || []}
        shotsLoading={shotsLoading}
        shotsProgress={shotsProgress}
        baseline={effectiveBaseline}
        leagueShortName={leagueShortName}
        onEnsureData={handleEnsureSeasonShareData}
        onClose={() => setSeasonShareOpen(false)}
      />
    </div>
  );
}
