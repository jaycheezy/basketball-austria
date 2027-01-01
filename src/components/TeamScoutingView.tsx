import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Flame,
  Maximize2,
  Sparkles,
} from 'lucide-react';
import type { ViewMetaOverride } from '../metadata';
import {
  extractIdFromWidgetLink,
  fetchEntityDetail,
  formatPlayerMetaParts,
  formatTableStatValue,
  normalizeTeamGlowColor,
  toSortableStatValue,
} from '../api';
import { loadTeamSeasonShots, type TeamSeasonShotsResult } from '../seasonShots';
import {
  generateCompactPlayerNote,
  generateTeamShotInsights,
  type ShotInsightBullet,
  type TeamPlayerVolumeInfo,
} from '../shotInsights';
import {
  aggregateZones,
  computeShotEfficiencySummary,
  formatSignedNumber,
  type LeagueBaselineSnapshot,
  type NormalizedShot,
} from '../shotZones';
import type {
  EntityDetailData,
  EntityRosterPlayer,
  FixtureSummary,
  LeagueTeamOption,
  StandingRow,
} from '../types';
import { CourtShotPlot, type ShotMetric, type ShotPlotMode } from './CourtShotPlot';
import {
  PlayerScoutingModal,
  type ScoutingModalPlayer,
} from './PlayerScoutingModal';
import { ShareButton } from './ShareButton';
import { TeamQuickStrip, TeamSelectPill } from './TeamSwitcher';

interface TeamScoutingViewProps {
  leagueKey?: string;
  websiteId: string;
  entityId: string;
  seasonId?: string;
  leagueShortName?: string;
  standingRow?: StandingRow;
  leagueGames: FixtureSummary[];
  leagueTeams?: LeagueTeamOption[];
  serverBaselineSnapshot?: LeagueBaselineSnapshot | null;
  initialMode?: ShotPlotMode;
  initialMetric?: ShotMetric;
  onViewChange?: (mode: ShotPlotMode, metric: ShotMetric) => void;
  onMetaChange?: (meta: ViewMetaOverride) => void;
  onOpenPerson: (personId: string) => void;
  onSwitchTeam?: (entityId: string) => void;
  onBack: () => void;
}

interface ScoutingPlayerEntry {
  id: string;
  name: string;
  imageURL?: string | null;
  ppgValue: number | null;
  ppgLabel: string;
  isTop5: boolean;
  roster?: EntityRosterPlayer;
  shots: NormalizedShot[];
}

type VolumeFilterPreset = 'top5' | '10' | '20' | '35' | 'all';

function bulletDotColor(kind: ShotInsightBullet['kind']): string {
  switch (kind) {
    case 'strength':
      return '#4ade80';
    case 'weakness':
      return '#38bdf8';
    case 'tendency':
      return '#f59e0b';
    case 'rotation':
      return '#a78bfa';
    case 'defense':
      return '#2dd4bf';
    default:
      return '#94a3b8';
  }
}

export function TeamScoutingView({
  leagueKey,
  websiteId,
  entityId,
  seasonId,
  leagueShortName,
  standingRow,
  leagueGames,
  leagueTeams = [],
  serverBaselineSnapshot,
  initialMode = 'hex',
  initialMetric = 'vsAvg',
  onViewChange,
  onMetaChange,
  onOpenPerson,
  onSwitchTeam,
  onBack,
}: TeamScoutingViewProps) {
  const [summaryData, setSummaryData] = useState<EntityDetailData | null>(null);
  const [rosterData, setRosterData] = useState<EntityDetailData | null>(null);
  const [statsData, setStatsData] = useState<EntityDetailData | null>(null);
  const [shotsResult, setShotsResult] = useState<TeamSeasonShotsResult | null>(null);

  const [loadingEntity, setLoadingEntity] = useState(false);
  const [loadingShots, setLoadingShots] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });

  const [mode, setMode] = useState<ShotPlotMode>(initialMode);
  const [metric, setMetric] = useState<ShotMetric>(initialMetric);
  const [volumeFilter, setVolumeFilter] = useState<VolumeFilterPreset>('20');
  const [userPickedFilter, setUserPickedFilter] = useState(false);
  const [modalPlayer, setModalPlayer] = useState<ScoutingModalPlayer | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 1040px)').matches
      : false
  );
  const [showTeamCourt, setShowTeamCourt] = useState(false);
  const effectiveShowTeamCourt = isDesktop || showTeamCourt;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1040px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    setMetric(initialMetric);
  }, [initialMetric]);

  const handleModeChange = (nextMode: ShotPlotMode) => {
    setMode(nextMode);
    onViewChange?.(nextMode, metric);
  };

  const handleMetricChange = (nextMetric: ShotMetric) => {
    setMetric(nextMetric);
    onViewChange?.(mode, nextMetric);
  };

  useEffect(() => {
    const signal = { cancelled: false };
    setSummaryData(null);
    setRosterData(null);
    setStatsData(null);
    setShotsResult(null);
    setModalPlayer(null);
    setUserPickedFilter(false);
    setProgress({ done: 0, total: 0 });
    setLoadingEntity(true);
    setLoadingShots(true);

    // Fetch summary, roster, and full player statistics together so rotation players beyond Top 5 have PPG & metadata
    Promise.all([
      fetchEntityDetail(websiteId, entityId, seasonId, 'summary').catch(() => null),
      fetchEntityDetail(websiteId, entityId, seasonId, 'roster').catch(() => null),
      fetchEntityDetail(websiteId, entityId, seasonId, 'statistics').catch(() => null),
    ])
      .then(([sum, ros, st]) => {
        if (signal.cancelled) return;
        setSummaryData(sum);
        setRosterData(ros);
        setStatsData(st);
      })
      .finally(() => {
        if (!signal.cancelled) setLoadingEntity(false);
      });

    loadTeamSeasonShots({
      leagueKey,
      websiteId,
      teamId: entityId,
      seasonId,
      leagueGames,
      serverBaselineSnapshot,
      onProgress: (done, total) => {
        if (!signal.cancelled) setProgress({ done, total });
      },
      signal,
    })
      .then((res) => {
        if (signal.cancelled) return;
        setShotsResult(res);
      })
      .finally(() => {
        if (!signal.cancelled) setLoadingShots(false);
      });

    return () => {
      signal.cancelled = true;
    };
  }, [leagueKey, websiteId, entityId, seasonId, leagueGames]);

  // Auto-calibrate default volume threshold for early-season teams with fewer tracked games
  useEffect(() => {
    if (!shotsResult || userPickedFilter) return;
    if (shotsResult.trackedGames > 0 && shotsResult.trackedGames < 8) {
      setVolumeFilter('10');
    } else {
      setVolumeFilter('20');
    }
  }, [shotsResult, userPickedFilter]);

  const banner =
    summaryData?.team?.banner ||
    rosterData?.team?.banner ||
    statsData?.team?.banner;
  const teamColor = normalizeTeamGlowColor(banner?.color, '#dc2626');
  const teamName = banner?.name || standingRow?.team.name || 'Team';
  const teamLogo = banner?.logoURL || standingRow?.team.logoURL;

  const rosterById = useMemo(() => {
    const map: Record<string, EntityRosterPlayer> = {};
    for (const p of rosterData?.team?.roster?.players?.rows || []) {
      map[p.id] = p;
    }
    return map;
  }, [rosterData]);

  // Merge Top 5 featured leaders, full season statistics rows, and all tracked shot shooters
  const allTeamPlayers = useMemo<ScoutingPlayerEntry[]>(() => {
    const byId = new Map<
      string,
      {
        id: string;
        name: string;
        imageURL?: string | null;
        ppgValue: number | null;
        ppgLabel: string;
        featuredRank: number | null;
      }
    >();

    // 1) Full team statistics (averages) — gives PPG for every player on the roster
    const avgGroup =
      statsData?.team?.statistics?.personPerformance?.items?.find(
        (g) => g.label.key === 'averages'
      ) || statsData?.team?.statistics?.personPerformance?.items?.[0];
    if (avgGroup?.statistics?.length) {
      const ppgIdx = avgGroup.headers.findIndex((h) => h.key === 'pointsPerGame');
      if (ppgIdx >= 0) {
        for (const row of avgGroup.statistics) {
          const pid =
            row.person.id || extractIdFromWidgetLink(row.person.link, 'person');
          if (!pid) continue;
          const rawVal = row.statistics[ppgIdx];
          const numVal = toSortableStatValue(rawVal);
          byId.set(pid, {
            id: pid,
            name: row.person.name,
            imageURL: row.person.imageURL,
            ppgValue: numVal > -99999 ? numVal : null,
            ppgLabel: formatTableStatValue(rawVal),
            featuredRank: null,
          });
        }
      }
    }

    // 2) Featured Top 5 scorers from summary
    const featured =
      summaryData?.team?.summary?.featuredStatLeaders?.card?.items || [];
    featured.forEach((item, idx) => {
      const pid = item.person.id;
      const existing = byId.get(pid);
      const numVal = toSortableStatValue(item.value);
      byId.set(pid, {
        id: pid,
        name: item.person.name || existing?.name || 'Player',
        imageURL: item.person.imageURL || existing?.imageURL,
        ppgValue:
          numVal > -99999 ? numVal : existing?.ppgValue ?? null,
        ppgLabel: formatTableStatValue(item.value),
        featuredRank: idx,
      });
    });

    // 3) Any shooter found in tracked PBP shots who wasn't already listed
    if (shotsResult) {
      for (const [pid, list] of Object.entries(shotsResult.shotsByPlayer)) {
        if (!pid || byId.has(pid)) continue;
        const rp = rosterById[pid];
        const fgPts = list.reduce(
          (sum, s) => sum + (s.made ? (s.isThree ? 3 : 2) : 0),
          0
        );
        const estPpg =
          shotsResult.trackedGames > 0 ? fgPts / shotsResult.trackedGames : null;
        byId.set(pid, {
          id: pid,
          name: rp?.name || list[0]?.name || 'Player',
          imageURL: rp?.imageURL,
          ppgValue: estPpg,
          ppgLabel: estPpg != null ? estPpg.toFixed(1) : `${fgPts}p`,
          featuredRank: null,
        });
      }
    }

    const entries = Array.from(byId.values()).map((item) => {
      const shots = shotsResult?.shotsByPlayer[item.id] || [];
      const rp = rosterById[item.id];
      return {
        id: item.id,
        name: rp?.name || item.name,
        imageURL: item.imageURL || rp?.imageURL,
        ppgValue: item.ppgValue,
        ppgLabel: item.ppgLabel,
        featuredRank: item.featuredRank,
        roster: rp,
        shots,
      };
    });

    // Sort: featured Top 5 first (if present), then by PPG descending, then tracked FGA descending
    entries.sort((a, b) => {
      const aFeat = a.featuredRank != null && a.featuredRank < 5;
      const bFeat = b.featuredRank != null && b.featuredRank < 5;
      if (aFeat && bFeat) return a.featuredRank! - b.featuredRank!;
      if (aFeat !== bFeat) return aFeat ? -1 : 1;

      const pa = a.ppgValue ?? -1;
      const pb = b.ppgValue ?? -1;
      if (pb !== pa) return pb - pa;
      return b.shots.length - a.shots.length;
    });

    return entries.map((e, idx) => ({
      id: e.id,
      name: e.name,
      imageURL: e.imageURL,
      ppgValue: e.ppgValue,
      ppgLabel: e.ppgValue != null ? e.ppgValue.toFixed(1) : e.ppgLabel,
      isTop5: idx < 5,
      roster: e.roster,
      shots: e.shots,
    }));
  }, [summaryData, statsData, shotsResult, rosterById]);

  const minFgaThreshold =
    volumeFilter === 'top5'
      ? Infinity
      : volumeFilter === 'all'
      ? 1
      : Number(volumeFilter);

  const top5Players = useMemo(
    () => allTeamPlayers.slice(0, 5),
    [allTeamPlayers]
  );

  useEffect(() => {
    const names = top5Players
      .slice(0, 5)
      .map((p) => `${p.name.split(' ').slice(-1)[0]} (${p.ppgLabel})`)
      .join(', ');
    onMetaChange?.({
      entityName: teamName !== 'Team' ? teamName : undefined,
      accentColor: banner?.color ? normalizeTeamGlowColor(banner.color, '#0a0a0c') : undefined,
      description: names
        ? `Top 5 shot scouting for ${teamName}: ${names}.${shotsResult ? ` ${shotsResult.trackedGames} games · ${shotsResult.teamShots.length} team FGA.` : ''}`
        : undefined,
    });
  }, [onMetaChange, teamName, banner?.color, top5Players, shotsResult]);

  const extraQualifiedPlayers = useMemo(() => {
    if (volumeFilter === 'top5') return [];
    return allTeamPlayers
      .slice(5)
      .filter((p) => p.shots.length >= minFgaThreshold)
      .sort((a, b) => b.shots.length - a.shots.length || (b.ppgValue ?? 0) - (a.ppgValue ?? 0));
  }, [allTeamPlayers, volumeFilter, minFgaThreshold]);

  const hiddenLowVolumeCount = useMemo(() => {
    if (volumeFilter === 'all') return 0;
    return allTeamPlayers
      .slice(5)
      .filter((p) => p.shots.length > 0 && p.shots.length < minFgaThreshold).length;
  }, [allTeamPlayers, volumeFilter, minFgaThreshold]);

  const teamSummary = useMemo(() => {
    if (!shotsResult?.teamShots.length) return null;
    return computeShotEfficiencySummary(
      shotsResult.teamShots,
      shotsResult.leagueBaseline
    );
  }, [shotsResult]);

  const teamShootingSplits = useMemo(() => {
    const teamShots = shotsResult?.teamShots || [];
    const att = teamShots.length;
    const made = teamShots.filter((s) => s.made).length;
    const twoAtt = teamShots.filter((s) => !s.isThree).length;
    const twoMade = teamShots.filter((s) => !s.isThree && s.made).length;
    const threeAtt = teamShots.filter((s) => s.isThree).length;
    const threeMade = teamShots.filter((s) => s.isThree && s.made).length;
    return [
      { label: 'FG', made, att },
      { label: '2PT', made: twoMade, att: twoAtt },
      { label: '3PT', made: threeMade, att: threeAtt },
    ];
  }, [shotsResult]);

  const teamZoneStats = useMemo(() => {
    if (!shotsResult?.teamShots.length) return [];
    return aggregateZones(shotsResult.teamShots, shotsResult.leagueBaseline);
  }, [shotsResult]);

  const teamInsights = useMemo(() => {
    if (!shotsResult?.teamShots.length || !teamSummary) return null;
    const playerInfos: TeamPlayerVolumeInfo[] = allTeamPlayers
      .filter((p) => p.shots.length > 0)
      .map((p) => {
        const eff = computeShotEfficiencySummary(
          p.shots,
          shotsResult.leagueBaseline
        );
        return {
          id: p.id,
          name: p.name,
          attempts: eff.attempts,
          points: eff.points,
          efgPct: eff.efgPct,
          pps: eff.pps,
          pointsOverExpected: eff.pointsOverExpected,
          ppgLabel: p.ppgLabel,
        };
      });

    const effectiveThreshold =
      volumeFilter === 'top5' || volumeFilter === 'all'
        ? shotsResult.trackedGames < 8
          ? 10
          : 20
        : Number(volumeFilter);
    const qualifiedExtraCount = allTeamPlayers
      .slice(5)
      .filter((p) => p.shots.length >= effectiveThreshold).length;

    return generateTeamShotInsights({
      teamName,
      teamShots: shotsResult.teamShots,
      opponentShots: shotsResult.opponentShots,
      zoneStats: teamZoneStats,
      summary: teamSummary,
      baseline: shotsResult.leagueBaseline,
      metric,
      mode,
      players: playerInfos,
      extraRotationCount: qualifiedExtraCount,
      minFgaThreshold: effectiveThreshold,
      leagueLabel: leagueShortName,
    });
  }, [
    shotsResult,
    teamSummary,
    teamZoneStats,
    allTeamPlayers,
    teamName,
    metric,
    mode,
    volumeFilter,
    leagueShortName,
  ]);

  const modeTabs: Array<[ShotPlotMode, string]> = [
    ['hex', 'Hex+Contour'],
    ['zones', 'Zones'],
    ['heat', 'Heat'],
    ['dots', 'Dots'],
  ];

  const metricTabs: Array<[ShotMetric, string]> = [
    ['pps', 'PPS'],
    ['vsAvg', 'vs Avg'],
    ['volume', 'Scoring'],
  ];

  const volumeTabs: Array<[VolumeFilterPreset, string]> = [
    ['top5', 'Top 5'],
    ['10', '10+ FGA'],
    ['20', '20+ FGA'],
    ['35', '35+ FGA'],
    ['all', 'All'],
  ];

  const displayedCount = top5Players.length + extraQualifiedPlayers.length;
  const leagueTag = leagueShortName ? leagueShortName.toUpperCase() : 'LEAGUE';

  const renderPlayerCard = (player: ScoutingPlayerEntry, rankNum: number) => {
    if (!shotsResult) return null;
    const playerShots = player.shots;
    const metaLine = formatPlayerMetaParts(player.roster);
    const eff = computeShotEfficiencySummary(
      playerShots,
      shotsResult.leagueBaseline
    );
    const playerZones = aggregateZones(playerShots, shotsResult.leagueBaseline);
    const topZones = playerZones
      .filter((z) => z.attempts > 0)
      .sort((a, b) => b.points - a.points || b.attempts - a.attempts)
      .slice(0, 2);
    const compactNote =
      playerShots.length > 0
        ? generateCompactPlayerNote({
            zoneStats: playerZones,
            summary: eff,
            baseline: shotsResult.leagueBaseline,
            metric,
            mode,
          })
        : null;

    const openModal = () =>
      setModalPlayer({
        id: player.id,
        name: player.name,
        imageURL: player.imageURL,
        ppgLabel: player.ppgLabel,
        rank: rankNum,
        roster: player.roster,
        shots: playerShots,
      });

    return (
      <div
        key={player.id}
        className="card scouting-player-card"
        role="button"
        tabIndex={0}
        aria-label={`Open full scouting modal for ${player.name}`}
        onClick={openModal}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            openModal();
          }
        }}
      >
        {/* Player Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            width: '100%',
            textAlign: 'left',
            marginBottom: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span
              style={{
                width: 20,
                fontSize: 12,
                fontWeight: 800,
                color:
                  rankNum === 1
                    ? '#facc15'
                    : rankNum <= 5
                    ? 'var(--text-secondary)'
                    : 'var(--text-muted)',
                flexShrink: 0,
              }}
            >
              #{rankNum}
            </span>
            {player.imageURL ? (
              <img
                src={player.imageURL}
                alt={player.name}
                style={{
                  width: 36,
                  height: 36,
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
                  width: 36,
                  height: 36,
                  borderRadius: 999,
                  background: '#22242c',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: 12,
                  flexShrink: 0,
                }}
              >
                {player.roster?.bib ? `#${player.roster.bib}` : '?'}
              </div>
            )}

            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 14,
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {player.name}
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {metaLine ? `${metaLine} · ` : ''}
                {playerShots.length} FGA
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              flexShrink: 0,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <div style={{ textAlign: 'right', lineHeight: 1.15 }}>
              <div style={{ fontSize: 15, fontWeight: 800 }}>
                {player.ppgLabel}
              </div>
              <div
                style={{
                  fontSize: 9,
                  color: 'var(--text-secondary)',
                  fontWeight: 600,
                }}
              >
                PPG
              </div>
            </div>
            <Maximize2 size={13} color="var(--text-muted)" />
          </div>
        </div>

        {playerShots.length > 0 ? (
          <>
            {/* Mini Scouting Split Strip */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: 5,
                marginBottom: 8,
                textAlign: 'center',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <div
                style={{
                  background: 'var(--surface-elevated)',
                  borderRadius: 7,
                  padding: '5px 2px',
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                  {eff.efgPct.toFixed(1)}%
                </div>
                <div style={{ fontSize: 9, color: 'var(--text-secondary)' }}>
                  eFG%
                </div>
              </div>
              <div
                style={{
                  background: 'var(--surface-elevated)',
                  borderRadius: 7,
                  padding: '5px 2px',
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                  {eff.pps.toFixed(2)}
                </div>
                <div style={{ fontSize: 9, color: 'var(--text-secondary)' }}>
                  PPS
                </div>
              </div>
              <div
                style={{
                  background: 'var(--surface-elevated)',
                  borderRadius: 7,
                  padding: '5px 2px',
                }}
              >
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 800,
                    color:
                      eff.pointsOverExpected >= 0.5
                        ? '#4ade80'
                        : eff.pointsOverExpected <= -0.5
                        ? '#f87171'
                        : 'var(--text)',
                  }}
                >
                  {formatSignedNumber(eff.pointsOverExpected, 1)}
                </div>
                <div style={{ fontSize: 9, color: 'var(--text-secondary)' }}>
                  vs Exp
                </div>
              </div>
              <div
                style={{
                  background: 'var(--surface-elevated)',
                  borderRadius: 7,
                  padding: '5px 2px',
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800 }}>
                  {Math.round(eff.diet.rimPct)}/{Math.round(eff.diet.threePct)}%
                </div>
                <div style={{ fontSize: 9, color: 'var(--text-secondary)' }}>
                  Paint/3PT
                </div>
              </div>
            </div>

            {/* Court Visualization (clicks bubble up to open interactive modal) */}
            <div style={{ pointerEvents: 'none' }}>
              <CourtShotPlot
                key={`${player.id}-${mode}-${metric}`}
                shots={playerShots}
                homeColor={teamColor}
                awayColor={teamColor}
                showTeamLegend={false}
                defaultMode={mode}
                defaultMetric={metric}
                leagueBaseline={shotsResult.leagueBaseline}
                leagueLabel={leagueShortName}
                subjectName={player.name}
                showEfficiencyAnalytics={false}
                showInsights={false}
                hideControls={true}
              />
            </div>

            {/* Compact View-Aware Player Takeaway */}
            {compactNote && (
              <div
                style={{
                  marginTop: 9,
                  padding: '7px 9px',
                  borderRadius: 9,
                  background: 'rgba(255, 255, 255, 0.035)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 7,
                  fontSize: 11.5,
                  lineHeight: 1.38,
                  color: 'var(--text-secondary)',
                }}
              >
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '1px 7px',
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.08)',
                    color: 'var(--text)',
                    whiteSpace: 'nowrap',
                    marginTop: 1,
                    flexShrink: 0,
                  }}
                >
                  {compactNote.archetype}
                </span>
                <span>{compactNote.text}</span>
              </div>
            )}
          </>
        ) : (
          <div
            style={{
              textAlign: 'center',
              padding: '16px 8px',
              fontSize: 12.5,
              color: 'var(--text-secondary)',
              background: 'rgba(255,255,255,0.02)',
              borderRadius: 10,
            }}
          >
            No tracked field-goal coordinates recorded across{' '}
            {shotsResult.trackedGames} games.
          </div>
        )}

        {/* Top Scoring Zones & Full Profile Footer */}
        <div
          className="scouting-card-footer"
          style={{
            borderTop: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 6,
            flexWrap: 'wrap',
            fontSize: 11,
            color: 'var(--text-secondary)',
          }}
        >
          <span>
            {topZones.length > 0 ? (
              <>
                Top zones:{' '}
                <strong style={{ color: 'var(--text)' }}>
                  {topZones
                    .map(
                      (z) =>
                        `${z.zone.shortLabel} ${Math.round(z.pct)}% (${z.made}-${z.attempts})`
                    )
                    .join(' · ')}
                </strong>
              </>
            ) : (
              'Click card for scouting modal'
            )}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenPerson(player.id);
            }}
            style={{
              color: '#60a5fa',
              fontWeight: 600,
              fontSize: 11.5,
              padding: '2px 4px',
              borderRadius: 6,
            }}
          >
            Full Profile ›
          </button>
        </div>
      </div>
    );
  };

  return (
    <div>
      {/* Scouting Hero Header */}
      <section className="hero-wrap">
        <div
          className="hero-glow"
          style={{
            background: `radial-gradient(circle at 50% 15%, ${teamColor}66 0%, transparent 65%)`,
          }}
        />
        <div className="hero-content scouting-hero-content">
          <div className="scouting-hero-top">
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
              <ArrowLeft size={15} /> Back to Team
            </button>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {onSwitchTeam && leagueTeams.length > 1 && (
                <TeamSelectPill
                  teams={leagueTeams}
                  activeEntityId={entityId}
                  onSelectTeam={onSwitchTeam}
                />
              )}
              <ShareButton />
            </div>
          </div>

          <div className="scouting-hero-body">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
              {teamLogo && (
                <img
                  src={teamLogo}
                  alt={teamName}
                  style={{ width: 44, height: 44, objectFit: 'contain', flexShrink: 0 }}
                />
              )}
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 10.5,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: '#fb923c',
                    marginBottom: 2,
                  }}
                >
                  <Flame size={12} /> Team Scouting Report
                </div>
                <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.2 }}>
                  {teamName}
                </div>
                <div style={{ marginTop: 2, fontSize: 12, color: 'var(--text-secondary)' }}>
                  {standingRow
                    ? `#${standingRow.position} (${standingRow.results.wins}-${standingRow.results.losses})`
                    : ''}
                  {standingRow && shotsResult ? ' · ' : ''}
                  {shotsResult
                    ? `${shotsResult.trackedGames} tracked games · ${shotsResult.teamShots.length} team FGA`
                    : ''}
                </div>
              </div>
            </div>

            {onSwitchTeam && leagueTeams.length > 1 && (
              <TeamQuickStrip
                teams={leagueTeams}
                activeEntityId={entityId}
                onSelectTeam={onSwitchTeam}
              />
            )}
          </div>
        </div>
      </section>

      <div className="section-stack scouting-stack">
        {/* Global Controls Toolbar */}
        <div className="card" style={{ padding: 10 }}>
          <div className="scouting-controls-bar">
            <div className="scouting-mode-tabs">
              {modeTabs.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleModeChange(id)}
                  style={{
                    padding: '6px 6px',
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                    background: mode === id ? '#ffffff' : 'transparent',
                    color: mode === id ? '#000000' : 'var(--text-secondary)',
                    boxShadow: mode === id ? '0 1px 5px rgba(0,0,0,0.45)' : 'none',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {mode !== 'dots' && (
              <div style={{ display: 'flex', justifyContent: 'center' }}>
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
                      onClick={() => handleMetricChange(id)}
                      style={{
                        padding: '5px 14px',
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 700,
                        background:
                          metric === id ? 'rgba(255,255,255,0.18)' : 'transparent',
                        color: metric === id ? '#ffffff' : 'var(--text-secondary)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {shotsResult && allTeamPlayers.length > 0 && (
              <div className="scouting-volume-scroll">
                {volumeTabs.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`pill-btn ${volumeFilter === id ? 'active' : ''}`}
                    onClick={() => {
                      setUserPickedFilter(true);
                      setVolumeFilter(id);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Team Shot Profile & Automated Team Scouting Summary */}
        {teamSummary && shotsResult && (
          <div
            className="card"
            style={{
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                <span className="card-title" style={{ margin: 0 }}>
                  Team Shot Profile
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  vs {leagueShortName || 'League'} Avg
                  {shotsResult.leagueBaseline.isEmpirical
                    ? ` (${shotsResult.leagueBaseline.sampleShots.toLocaleString()} shots)`
                    : ''}
                </span>
              </div>

              {!isDesktop && (
                <button
                  type="button"
                  onClick={() => setShowTeamCourt((v) => !v)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid var(--border)',
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--text)',
                  }}
                >
                  <span>
                    {showTeamCourt
                      ? 'Hide Team Shot Map'
                      : `Team Shot Map (${shotsResult.teamShots.length} FGA)`}
                  </span>
                  {showTeamCourt ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              )}
            </div>

            <div className={`scouting-summary-grid ${effectiveShowTeamCourt ? 'with-court' : ''}`}>
              {/* Left Column: Scorecard + Shooting Splits + Diet */}
              <div className="scouting-left-col">

            {/* 4-Column Team Scorecard */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: 6,
                textAlign: 'center',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {[
                {
                  label: 'eFG%',
                  val: `${teamSummary.efgPct.toFixed(1)}%`,
                  color:
                    teamSummary.efgPct >= shotsResult.leagueBaseline.overallEfgPct + 1.5
                      ? '#4ade80'
                      : teamSummary.efgPct <= shotsResult.leagueBaseline.overallEfgPct - 1.5
                      ? '#f87171'
                      : 'var(--text)',
                },
                {
                  label: 'PPS',
                  val: teamSummary.pps.toFixed(2),
                  color: 'var(--text)',
                },
                {
                  label: 'xPPS',
                  val: teamSummary.xPps.toFixed(2),
                  color: 'var(--text)',
                },
                {
                  label: 'vs Exp',
                  val: formatSignedNumber(teamSummary.pointsOverExpected, 1),
                  color:
                    teamSummary.pointsOverExpected >= 1
                      ? '#4ade80'
                      : teamSummary.pointsOverExpected <= -1
                      ? '#f87171'
                      : 'var(--text)',
                },
              ].map((tile) => (
                <div
                  key={tile.label}
                  style={{
                    background: 'var(--surface-elevated)',
                    borderRadius: 9,
                    padding: '8px 4px',
                  }}
                >
                  <div
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontSize: 17,
                      fontWeight: 800,
                      color: tile.color,
                      lineHeight: 1.15,
                    }}
                  >
                    {tile.val}
                  </div>
                  <div
                    style={{
                      fontSize: 10,
                      color: 'var(--text-secondary)',
                      marginTop: 2,
                    }}
                  >
                    {tile.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Team Shot Diet vs League Stacked Bar */}
            <div
              style={{
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '9px 11px 10px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: '0.05em',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>TEAM SHOT DIET vs {leagueTag}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span
                    style={{
                      width: 2,
                      height: 9,
                      background: 'rgba(255,255,255,0.8)',
                      borderRadius: 1,
                      display: 'inline-block',
                    }}
                  />
                  <span>{leagueShortName || 'League'} Avg</span>
                </span>
              </div>

              <div style={{ position: 'relative', height: 9, marginBottom: 8 }}>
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
                  {teamSummary.diet.rimPct > 0 && (
                    <div
                      style={{
                        width: `${teamSummary.diet.rimPct}%`,
                        background: 'linear-gradient(90deg, #dc2626, #ef4444)',
                        height: '100%',
                      }}
                    />
                  )}
                  {teamSummary.diet.midPct > 0 && (
                    <div
                      style={{
                        width: `${teamSummary.diet.midPct}%`,
                        background: '#38bdf8',
                        height: '100%',
                      }}
                    />
                  )}
                  {teamSummary.diet.threePct > 0 && (
                    <div
                      style={{
                        width: `${teamSummary.diet.threePct}%`,
                        background: 'linear-gradient(90deg, #f59e0b, #fbbf24)',
                        height: '100%',
                      }}
                    />
                  )}
                </div>

                {[
                  shotsResult.leagueBaseline.diet.rimPct,
                  shotsResult.leagueBaseline.diet.rimPct +
                    shotsResult.leagueBaseline.diet.midPct,
                ].map((pos, idx) => (
                  <div
                    key={idx}
                    style={{
                      position: 'absolute',
                      left: `${Math.max(2, Math.min(98, pos))}%`,
                      top: -3,
                      bottom: -3,
                      width: 2,
                      transform: 'translateX(-50%)',
                      background: 'rgba(255,255,255,0.9)',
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
                  gap: 6,
                  fontSize: 11,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {[
                  {
                    label: 'Paint',
                    pct: teamSummary.diet.rimPct,
                    delta:
                      teamSummary.diet.rimPct -
                      shotsResult.leagueBaseline.diet.rimPct,
                    dot: '#ef4444',
                  },
                  {
                    label: 'Mid',
                    pct: teamSummary.diet.midPct,
                    delta:
                      teamSummary.diet.midPct -
                      shotsResult.leagueBaseline.diet.midPct,
                    dot: '#38bdf8',
                  },
                  {
                    label: '3PT',
                    pct: teamSummary.diet.threePct,
                    delta:
                      teamSummary.diet.threePct -
                      shotsResult.leagueBaseline.diet.threePct,
                    dot: '#f59e0b',
                  },
                ].map((seg) => (
                  <div
                    key={seg.label}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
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
                    <span style={{ color: 'var(--text-secondary)' }}>{seg.label}</span>
                    <strong style={{ color: 'var(--text)' }}>
                      {Math.round(seg.pct)}%
                    </strong>
                    <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                      ({seg.delta >= 0 ? '+' : ''}
                      {Math.round(seg.delta)})
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 3-Column FG / 2PT / 3PT Shooting Splits */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 6,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {teamShootingSplits.map((item) => (
                <div
                  key={item.label}
                  style={{
                    background: 'rgba(255, 255, 255, 0.035)',
                    border: '1px solid var(--border)',
                    borderRadius: 9,
                    padding: '7px 6px',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: 10, color: 'var(--text-secondary)', fontWeight: 600 }}>
                    {item.label}
                  </div>
                  <div style={{ fontSize: 14.5, fontWeight: 800, marginTop: 1 }}>
                    {item.made}-{item.att}
                  </div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                    {item.att ? ((item.made / item.att) * 100).toFixed(1) : '0.0'}%
                  </div>
                </div>
              ))}
            </div>
            </div>

            {/* Middle Column: Team Shot Chart */}
            {effectiveShowTeamCourt && (
              <div className="scouting-team-court-col">
                <CourtShotPlot
                  key={`team-${entityId}-${mode}-${metric}`}
                  shots={shotsResult.teamShots}
                  homeColor={teamColor}
                  awayColor={teamColor}
                  showTeamLegend={false}
                  compact={true}
                  hideSummaryTiles={true}
                  defaultMode={mode}
                  defaultMetric={metric}
                  leagueBaseline={shotsResult.leagueBaseline}
                  leagueLabel={leagueShortName}
                  subjectName={teamName}
                  showEfficiencyAnalytics={false}
                  showInsights={false}
                  hideControls={true}
                />
              </div>
            )}

            {/* Right Column: Automated Team Scouting Notes */}
            {teamInsights && (
              <div className="scouting-insights-col">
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
                    <span>{teamInsights.viewTitle}</span>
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
                    {teamInsights.archetype}
                  </span>
                </div>

                <div
                  style={{
                    fontSize: 10.5,
                    color: 'var(--text-muted)',
                    marginBottom: 6,
                  }}
                >
                  {teamInsights.colorKeyHint}
                </div>

                <p
                  style={{
                    margin: '0 0 7px',
                    fontSize: 12,
                    lineHeight: 1.4,
                    color: 'var(--text)',
                    fontWeight: 500,
                  }}
                >
                  {teamInsights.headline}
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {teamInsights.bullets.map((b, idx) => (
                    <div
                      key={`${b.kind}-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 7,
                        fontSize: 11.5,
                        lineHeight: 1.38,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 99,
                          background: bulletDotColor(b.kind),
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
                  ))}
                </div>
              </div>
            )}
            </div>
          </div>
        )}

        {/* Loading Progress */}
        {(loadingEntity || (loadingShots && !shotsResult)) && (
          <div className="card">
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
              Loading scouting heatmaps…{' '}
              {progress.total > 0 ? `(${progress.done}/${progress.total} games)` : ''}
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
                    progress.total > 0
                      ? Math.round((progress.done / progress.total) * 100)
                      : 18
                  }%`,
                  background: teamColor,
                  transition: 'width 0.2s ease',
                }}
              />
            </div>
            <div className="scouting-players-grid">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div key={idx} className="skeleton" style={{ height: 340 }} />
              ))}
            </div>
          </div>
        )}

        {/* Top 5 Scoring Leaders (5-column panoramic grid on desktop) */}
        {shotsResult && top5Players.length > 0 && (
          <>
            <div className="scouting-section-label">
              <span>Top {top5Players.length} Scoring Leaders</span>
              <span>{displayedCount} Players Shown</span>
            </div>
            <div className="scouting-players-grid">
              {top5Players.map((player, idx) => renderPlayerCard(player, idx + 1))}
            </div>
          </>
        )}

        {/* Additional Qualified Rotation Players */}
        {shotsResult && extraQualifiedPlayers.length > 0 && (
          <>
            <div className="scouting-section-label" style={{ paddingTop: 6 }}>
              <span>
                Rotation Depth ·{' '}
                {volumeFilter === 'all'
                  ? 'All Remaining Shooters'
                  : `${minFgaThreshold}+ FGA`}
              </span>
              <span>
                {extraQualifiedPlayers.length}{' '}
                {extraQualifiedPlayers.length === 1 ? 'player' : 'players'}
              </span>
            </div>
            <div className="scouting-players-grid">
              {extraQualifiedPlayers.map((player, idx) =>
                renderPlayerCard(player, 6 + idx)
              )}
            </div>
          </>
        )}

        {/* Hidden Low-Volume Bench Notice */}
        {shotsResult && hiddenLowVolumeCount > 0 && (
          <div
            className="card"
            style={{
              padding: '10px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              fontSize: 12,
              color: 'var(--text-secondary)',
            }}
          >
            <span>
              {hiddenLowVolumeCount}{' '}
              {hiddenLowVolumeCount === 1 ? 'player' : 'players'}{' '}
              {volumeFilter === 'top5'
                ? 'outside Top 5 hidden'
                : `under ${minFgaThreshold} FGA hidden`}
            </span>
            <button
              type="button"
              onClick={() => {
                setUserPickedFilter(true);
                setVolumeFilter('all');
              }}
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: '#60a5fa',
                whiteSpace: 'nowrap',
              }}
            >
              Show all
            </button>
          </div>
        )}
      </div>

      {shotsResult && (
        <PlayerScoutingModal
          player={modalPlayer}
          teamName={teamName}
          teamColor={teamColor}
          trackedGames={shotsResult.trackedGames}
          leagueBaseline={shotsResult.leagueBaseline}
          leagueShortName={leagueShortName}
          initialMode={mode}
          initialMetric={metric}
          onOpenPerson={onOpenPerson}
          onClose={() => setModalPlayer(null)}
        />
      )}
    </div>
  );
}
