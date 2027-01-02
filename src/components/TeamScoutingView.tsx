import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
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
import {
  isSnapshotMatching,
  loadTeamSeasonShots,
  resolveBaselineWithFixtures,
  type TeamSeasonShotsResult,
} from '../seasonShots';
import {
  generateCompactPlayerNote,
  generateTeamShotInsights,
  type ShotInsightBullet,
  type TeamPlayerVolumeInfo,
} from '../shotInsights';
import {
  aggregateZones,
  computeShotEfficiencySummary,
  DEFAULT_LEAGUE_BASELINE,
  formatBaselineComparatorLabel,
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
import { TeamEfficiencyCard } from './TeamEfficiencyCard';
import { TeamNameDropdown } from './TeamSwitcher';
import { computeLeagueTeamAnalytics } from '../teamAnalytics';

interface TeamScoutingViewProps {
  leagueKey?: string;
  websiteId: string;
  entityId: string;
  seasonId?: string;
  leagueShortName?: string;
  standingRow?: StandingRow;
  leagueGames: FixtureSummary[];
  leagueGamesSeasonId?: string;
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
  officialPpg: number | null;
  statLabel: string;
  statUnit: 'PPG' | 'FG PTS';
  isTop5: boolean;
  roster?: EntityRosterPlayer;
  shots: NormalizedShot[];
  playerTrackedGames: number;
}

const DEFAULT_MIN_FGA = 20;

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
  leagueGamesSeasonId,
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
  const [showLowVolume, setShowLowVolume] = useState(false);
  const [formerExpanded, setFormerExpanded] = useState(false);
  const [modalPlayer, setModalPlayer] = useState<ScoutingModalPlayer | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 1040px)').matches
      : false
  );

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
      leagueGamesSeasonId,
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
  }, [leagueKey, websiteId, entityId, seasonId, leagueGames, leagueGamesSeasonId]);

  useEffect(() => {
    setShowLowVolume(false);
    setFormerExpanded(false);
  }, [entityId, websiteId, seasonId]);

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

  // Merge Top 5 featured leaders, full season statistics rows, and all tracked shot shooters.
  // Keep official PPG strictly separate from fallback charted FG points.
  const allTeamPlayers = useMemo<ScoutingPlayerEntry[]>(() => {
    const byId = new Map<
      string,
      {
        id: string;
        name: string;
        imageURL?: string | null;
        officialPpg: number | null;
        statLabel: string;
        statUnit: 'PPG' | 'FG PTS';
        featuredRank: number | null;
      }
    >();

    // 1) Full team statistics (averages) — gives official PPG for every player on the roster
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
          const hasPpg = numVal > -99999;
          byId.set(pid, {
            id: pid,
            name: row.person.name,
            imageURL: row.person.imageURL,
            officialPpg: hasPpg ? numVal : null,
            statLabel: hasPpg ? numVal.toFixed(1) : formatTableStatValue(rawVal),
            statUnit: 'PPG',
            featuredRank: null,
          });
        }
      }
    }

    // 2) Featured Top 5 scorers from summary — only ingest as PPG if card metric is scoring
    const featuredCard = summaryData?.team?.summary?.featuredStatLeaders?.card;
    const featuredHeaderCode = (featuredCard?.header?.code || '').trim().toUpperCase();
    const featuredHeaderName = (featuredCard?.header?.name || '').trim().toLowerCase();
    const isScoringFeatured =
      !featuredCard?.header ||
      featuredHeaderCode === 'PTS' ||
      featuredHeaderCode === 'PPG' ||
      featuredHeaderCode === 'POINTSPERGAME' ||
      featuredHeaderCode.includes('PUNKT') ||
      featuredHeaderName.includes('point') ||
      featuredHeaderName.includes('punkt') ||
      featuredHeaderName.includes('scor');

    const featured = isScoringFeatured ? featuredCard?.items || [] : [];
    featured.forEach((item, idx) => {
      const pid = item.person.id;
      const existing = byId.get(pid);
      const numVal = toSortableStatValue(item.value);
      const hasPpg = numVal > -99999;
      const resolvedPpg = hasPpg ? numVal : existing?.officialPpg ?? null;
      byId.set(pid, {
        id: pid,
        name: item.person.name || existing?.name || 'Player',
        imageURL: item.person.imageURL || existing?.imageURL,
        officialPpg: resolvedPpg,
        statLabel:
          resolvedPpg != null
            ? resolvedPpg.toFixed(1)
            : formatTableStatValue(item.value),
        statUnit: 'PPG',
        featuredRank: idx,
      });
    });

    // 3) Any shooter found in tracked PBP shots without official PPG — label as charted FG PTS, never fake PPG
    if (shotsResult) {
      for (const [pid, list] of Object.entries(shotsResult.shotsByPlayer)) {
        if (!pid || byId.has(pid)) continue;
        const rp = rosterById[pid];
        const fgPts = list.reduce(
          (sum, s) => sum + (s.made ? (s.isThree ? 3 : 2) : 0),
          0
        );
        byId.set(pid, {
          id: pid,
          name: rp?.name || list[0]?.name || 'Player',
          imageURL: rp?.imageURL,
          officialPpg: null,
          statLabel: String(fgPts),
          statUnit: 'FG PTS',
          featuredRank: null,
        });
      }
    }

    const entries = Array.from(byId.values()).map((item) => {
      const shots = shotsResult?.shotsByPlayer[item.id] || [];
      const rp = rosterById[item.id];
      const playerTrackedGames = shotsResult?.playerTrackedGames?.[item.id] || 0;
      return {
        id: item.id,
        name: rp?.name || item.name,
        imageURL: item.imageURL || rp?.imageURL,
        officialPpg: item.officialPpg,
        statLabel: item.statLabel,
        statUnit: item.statUnit,
        featuredRank: item.featuredRank,
        roster: rp,
        shots,
        playerTrackedGames,
      };
    });

    // Sort: featured Top 5 first, then official PPG players desc, then PBP-only players by tracked FGA desc
    entries.sort((a, b) => {
      const aFeat = a.featuredRank != null && a.featuredRank < 5;
      const bFeat = b.featuredRank != null && b.featuredRank < 5;
      if (aFeat && bFeat) return a.featuredRank! - b.featuredRank!;
      if (aFeat !== bFeat) return aFeat ? -1 : 1;

      const aHasPpg = a.officialPpg != null;
      const bHasPpg = b.officialPpg != null;
      if (aHasPpg && bHasPpg && b.officialPpg! !== a.officialPpg!) {
        return b.officialPpg! - a.officialPpg!;
      }
      if (aHasPpg !== bHasPpg) return aHasPpg ? -1 : 1;
      return b.shots.length - a.shots.length;
    });

    return entries.map((e, idx) => ({
      id: e.id,
      name: e.name,
      imageURL: e.imageURL,
      officialPpg: e.officialPpg,
      statLabel: e.officialPpg != null ? e.officialPpg.toFixed(1) : e.statLabel,
      statUnit: e.statUnit,
      isTop5: idx < 5,
      roster: e.roster,
      shots: e.shots,
      playerTrackedGames: e.playerTrackedGames,
    }));
  }, [summaryData, statsData, shotsResult, rosterById]);

  const hasRoster = (rosterData?.team?.roster?.players?.rows?.length || 0) > 0;

  const activeRosterPlayers = useMemo(
    () => (hasRoster ? allTeamPlayers.filter((p) => Boolean(p.roster)) : allTeamPlayers),
    [allTeamPlayers, hasRoster]
  );

  const formerRosterPlayers = useMemo(
    () =>
      hasRoster
        ? allTeamPlayers
            .filter((p) => !p.roster)
            .sort(
              (a, b) =>
                b.shots.length - a.shots.length ||
                (b.officialPpg ?? -1) - (a.officialPpg ?? -1)
            )
        : [],
    [allTeamPlayers, hasRoster]
  );

  const minFgaThreshold = DEFAULT_MIN_FGA;

  const top5Players = useMemo(
    () => activeRosterPlayers.slice(0, 5),
    [activeRosterPlayers]
  );

  useEffect(() => {
    const names = top5Players
      .slice(0, 5)
      .map((p) => `${p.name.split(' ').slice(-1)[0]} (${p.statLabel}${p.statUnit === 'FG PTS' ? 'p' : ''})`)
      .join(', ');
    onMetaChange?.({
      entityName: teamName !== 'Team' ? teamName : undefined,
      accentColor: banner?.color ? normalizeTeamGlowColor(banner.color, '#0a0a0c') : undefined,
      description: names
        ? `Top 5 shot scouting for ${teamName}: ${names}.${shotsResult ? ` ${shotsResult.trackedGames} games · ${shotsResult.teamShots.length} team FGA.` : ''}`
        : undefined,
    });
  }, [onMetaChange, teamName, banner?.color, top5Players, shotsResult]);

  const extraQualifiedPlayers = useMemo(
    () =>
      activeRosterPlayers
        .slice(5)
        .filter((p) => p.shots.length >= minFgaThreshold)
        .sort(
          (a, b) =>
            b.shots.length - a.shots.length ||
            (b.officialPpg ?? -1) - (a.officialPpg ?? -1)
        ),
    [activeRosterPlayers, minFgaThreshold]
  );

  const lowVolumePlayers = useMemo(
    () =>
      activeRosterPlayers
        .slice(5)
        .filter((p) => p.shots.length > 0 && p.shots.length < minFgaThreshold)
        .sort(
          (a, b) =>
            b.shots.length - a.shots.length ||
            (b.officialPpg ?? -1) - (a.officialPpg ?? -1)
        ),
    [activeRosterPlayers, minFgaThreshold]
  );

  // Recompute baseline reactively only when a season-matched server snapshot arrives
  const effectiveBaseline = useMemo(() => {
    if (!shotsResult) return DEFAULT_LEAGUE_BASELINE;
    if (!isSnapshotMatching(serverBaselineSnapshot, websiteId, seasonId)) {
      return shotsResult.leagueBaseline;
    }
    return resolveBaselineWithFixtures({
      websiteId,
      seasonId,
      serverSnapshot: serverBaselineSnapshot,
      shotsByFixture: shotsResult.shotsByFixture,
      excludeEntityId: entityId,
    });
  }, [shotsResult, serverBaselineSnapshot, websiteId, seasonId, entityId]);

  const leagueEfficiency = useMemo(
    () =>
      computeLeagueTeamAnalytics(serverBaselineSnapshot, {
        websiteId,
        seasonId,
      }),
    [serverBaselineSnapshot, websiteId, seasonId]
  );

  const teamSummary = useMemo(() => {
    if (!shotsResult?.teamShots.length) return null;
    return computeShotEfficiencySummary(
      shotsResult.teamShots,
      effectiveBaseline
    );
  }, [shotsResult, effectiveBaseline]);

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
    return aggregateZones(shotsResult.teamShots, effectiveBaseline);
  }, [shotsResult, effectiveBaseline]);

  const teamInsights = useMemo(() => {
    if (!shotsResult?.teamShots.length || !teamSummary) return null;
    const playerInfos: TeamPlayerVolumeInfo[] = activeRosterPlayers
      .filter((p) => p.shots.length > 0)
      .map((p) => {
        const eff = computeShotEfficiencySummary(p.shots, effectiveBaseline);
        return {
          id: p.id,
          name: p.name,
          attempts: eff.attempts,
          points: eff.points,
          efgPct: eff.efgPct,
          pps: eff.pps,
          pointsOverExpected: eff.pointsOverExpected,
          ppgLabel: p.statUnit === 'PPG' ? p.statLabel : undefined,
        };
      });

    const effectiveThreshold = DEFAULT_MIN_FGA;
    const qualifiedExtraCount = activeRosterPlayers
      .slice(5)
      .filter((p) => p.shots.length >= effectiveThreshold).length;

    return generateTeamShotInsights({
      teamName,
      teamShots: shotsResult.teamShots,
      opponentShots: shotsResult.opponentShots,
      zoneStats: teamZoneStats,
      summary: teamSummary,
      baseline: effectiveBaseline,
      metric,
      mode,
      players: playerInfos,
      extraRotationCount: qualifiedExtraCount,
      minFgaThreshold: effectiveThreshold,
      leagueLabel: leagueShortName,
    });
  }, [
    shotsResult,
    effectiveBaseline,
    teamSummary,
    teamZoneStats,
    activeRosterPlayers,
    teamName,
    metric,
    mode,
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

  const displayedCount =
    top5Players.length +
    extraQualifiedPlayers.length +
    (showLowVolume ? lowVolumePlayers.length : 0);
  const compHeaderTag =
    effectiveBaseline.source === 'prior' || !effectiveBaseline.isEmpirical
      ? 'FIBA BASELINE'
      : effectiveBaseline.source === 'opponents'
      ? 'OPPONENTS'
      : leagueShortName
      ? leagueShortName.toUpperCase()
      : 'LEAGUE';
  const compLegendTag =
    effectiveBaseline.source === 'prior' || !effectiveBaseline.isEmpirical
      ? 'FIBA Baseline'
      : effectiveBaseline.source === 'opponents'
      ? 'Opp Avg'
      : `${leagueShortName || 'League'} Avg`;

  const renderPlayerCard = (player: ScoutingPlayerEntry, rankNum: number) => {
    if (!shotsResult) return null;
    const playerShots = player.shots;
    const metaLine = formatPlayerMetaParts(player.roster);
    const eff = computeShotEfficiencySummary(playerShots, effectiveBaseline);
    const playerZones = aggregateZones(playerShots, effectiveBaseline);
    const topZones = playerZones
      .filter((z) => z.attempts > 0)
      .sort((a, b) => b.points - a.points || b.attempts - a.attempts)
      .slice(0, 2);
    const compactNote =
      playerShots.length > 0
        ? generateCompactPlayerNote({
            zoneStats: playerZones,
            summary: eff,
            baseline: effectiveBaseline,
            metric,
            mode,
            leagueLabel: leagueShortName,
          })
        : null;

    const openModal = () =>
      setModalPlayer({
        id: player.id,
        name: player.name,
        imageURL: player.imageURL,
        statLabel: player.statLabel,
        statUnit: player.statUnit,
        playerTrackedGames: player.playerTrackedGames,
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
                {player.statLabel}
              </div>
              <div
                style={{
                  fontSize: 9,
                  color: 'var(--text-secondary)',
                  fontWeight: 600,
                }}
              >
                {player.statUnit}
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
                leagueBaseline={effectiveBaseline}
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
      <section className="hero-wrap team-detail-hero">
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

            <ShareButton />
          </div>

          <div className="scouting-hero-body">
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                minWidth: 0,
              }}
            >
              {teamLogo && (
                <img
                  src={teamLogo}
                  alt={teamName}
                  style={{ width: 44, height: 44, objectFit: 'contain', flexShrink: 0 }}
                />
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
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
                {onSwitchTeam && leagueTeams.length > 1 ? (
                  <TeamNameDropdown
                    teamName={teamName}
                    teams={leagueTeams}
                    activeEntityId={entityId}
                    onSelectTeam={onSwitchTeam}
                  />
                ) : (
                  <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.2 }}>
                    {teamName}
                  </div>
                )}
                <div style={{ marginTop: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                  {standingRow
                    ? `#${standingRow.position} (${standingRow.results.wins}-${standingRow.results.losses})`
                    : ''}
                  {standingRow && shotsResult ? ' · ' : ''}
                  {shotsResult
                    ? `${
                        shotsResult.totalGames > shotsResult.trackedGames
                          ? `${shotsResult.trackedGames}/${shotsResult.totalGames}`
                          : shotsResult.trackedGames
                      } tracked games · ${shotsResult.teamShots.length} team FGA`
                    : ''}
                </div>
              </div>
            </div>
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
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className="card-title" style={{ margin: 0 }}>
                  Team Shot Profile
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {formatBaselineComparatorLabel(effectiveBaseline, leagueShortName)}
                </span>
              </div>
            </div>

            <div className="scouting-summary-grid with-court">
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
                    teamSummary.efgPct >= effectiveBaseline.overallEfgPct + 1.5
                      ? '#4ade80'
                      : teamSummary.efgPct <= effectiveBaseline.overallEfgPct - 1.5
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
                <span>TEAM SHOT DIET vs {compHeaderTag}</span>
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
                  <span>{compLegendTag}</span>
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
                  effectiveBaseline.diet.rimPct,
                  effectiveBaseline.diet.rimPct +
                    effectiveBaseline.diet.midPct,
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
                    delta: teamSummary.diet.rimPct - effectiveBaseline.diet.rimPct,
                    dot: '#ef4444',
                  },
                  {
                    label: 'Mid',
                    pct: teamSummary.diet.midPct,
                    delta: teamSummary.diet.midPct - effectiveBaseline.diet.midPct,
                    dot: '#38bdf8',
                  },
                  {
                    label: '3PT',
                    pct: teamSummary.diet.threePct,
                    delta:
                      teamSummary.diet.threePct - effectiveBaseline.diet.threePct,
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
                      ({formatSignedNumber(seg.delta, 0)})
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

            {/* Middle Column (Desktop) / Full-Width Chart (Mobile): Team Shot Chart */}
            <div className="scouting-team-court-col">
              <CourtShotPlot
                key={`team-${entityId}-${mode}-${metric}`}
                shots={shotsResult.teamShots}
                homeColor={teamColor}
                awayColor={teamColor}
                showTeamLegend={false}
                compact={isDesktop}
                hideSummaryTiles={true}
                defaultMode={mode}
                defaultMetric={metric}
                leagueBaseline={effectiveBaseline}
                leagueLabel={leagueShortName}
                subjectName={teamName}
                showEfficiencyAnalytics={false}
                showInsights={false}
                hideControls={true}
              />
            </div>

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
              <span>Rotation Depth · {minFgaThreshold}+ FGA</span>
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

        {/* Low-Volume Active Players (under 20 FGA) */}
        {shotsResult && lowVolumePlayers.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              type="button"
              className="card scouting-collapse-btn"
              aria-expanded={showLowVolume}
              onClick={() => setShowLowVolume((prev) => !prev)}
            >
              <span className="scouting-collapse-label">
                <span>Under {minFgaThreshold} FGA</span>
                <span className="scouting-collapse-count">
                  · {lowVolumePlayers.length}{' '}
                  {lowVolumePlayers.length === 1 ? 'player' : 'players'}
                </span>
              </span>
              <span className="scouting-collapse-action">
                <span>{showLowVolume ? 'Hide' : 'Show'}</span>
                <ChevronDown
                  size={15}
                  className={`scouting-collapse-chevron ${showLowVolume ? 'open' : ''}`}
                  aria-hidden="true"
                />
              </span>
            </button>
            {showLowVolume && (
              <div className="scouting-players-grid">
                {lowVolumePlayers.map((player, idx) =>
                  renderPlayerCard(player, 6 + extraQualifiedPlayers.length + idx)
                )}
              </div>
            )}
          </div>
        )}

        {/* Former / No Longer on Roster Section (Collapsed by Default) */}
        {shotsResult && formerRosterPlayers.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              type="button"
              className="card scouting-collapse-btn"
              aria-expanded={formerExpanded}
              onClick={() => setFormerExpanded((prev) => !prev)}
            >
              <span className="scouting-collapse-label">
                <span>No Longer on Roster</span>
                <span className="scouting-collapse-count">
                  · {formerRosterPlayers.length}{' '}
                  {formerRosterPlayers.length === 1 ? 'player' : 'players'}
                </span>
              </span>
              <span className="scouting-collapse-action">
                <span>{formerExpanded ? 'Hide' : 'Show'}</span>
                <ChevronDown
                  size={15}
                  className={`scouting-collapse-chevron ${formerExpanded ? 'open' : ''}`}
                  aria-hidden="true"
                />
              </span>
            </button>
            {formerExpanded && (
              <div className="scouting-players-grid">
                {formerRosterPlayers.map((player, idx) =>
                  renderPlayerCard(player, idx + 1)
                )}
              </div>
            )}
          </div>
        )}

        {/* Team Efficiency & Four Factors (league-ranked from server baseline) */}
        {leagueEfficiency && leagueEfficiency.teams[entityId] && (
          <TeamEfficiencyCard
            analytics={leagueEfficiency}
            entityId={entityId}
            leagueShortName={leagueShortName}
            compact={true}
          />
        )}
      </div>

      {shotsResult && (
        <PlayerScoutingModal
          player={modalPlayer}
          teamName={teamName}
          teamColor={teamColor}
          trackedGames={shotsResult.trackedGames}
          leagueBaseline={effectiveBaseline}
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
