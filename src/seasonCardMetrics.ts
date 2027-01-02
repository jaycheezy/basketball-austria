import { normalizeTeamGlowColor } from './api';
import type { AppLanguage } from './i18n';
import { computePlayerSeasonAdvanced } from './pbpAnalytics';
import {
  aggregateHexbins,
  aggregateZones,
  computeShotEfficiencySummary,
  DEFAULT_LEAGUE_BASELINE,
  formatSignedPct,
  type HexBin,
  type LeagueBaseline,
  type NormalizedShot,
  type ZoneId,
  type ZoneStats,
} from './shotZones';
import type { PersonDetailData, StatHeader } from './types';

export interface SeasonCardCalloutChip {
  text: string;
  tone: 'emerald' | 'amber' | 'sky';
}

export interface PlayerSeasonCardData {
  leagueName: string;
  seasonLabel: string;
  gamesPlayed: number | null;
  playerName: string;
  bib: string;
  position: string;
  teamName: string;
  teamLogoUrl: string | null;
  teamColor: string;
  portraitUrl: string | null;
  // Headline 3-tile stats
  ppg: string;
  rpg: string;
  apg: string;
  // Efficiency sub-strip items (e.g. ["61.4% TS%", "41.2% 3P%", "20.1 EFF", "2.9 AST/TO"])
  efficiencyStrip: string[];
  // Shot chart & hex data
  shots: NormalizedShot[];
  hexbins: HexBin[];
  /** True when player has enough tracked shots for a rich honeycomb hex map; else crisp dot fallback */
  useHexMap: boolean;
  baseline: LeagueBaseline;
  comparatorShortLabel: string;
  callouts: SeasonCardCalloutChip[];
  diet: {
    rimPct: number;
    midPct: number;
    threePct: number;
    totalAtt: number;
  };
}

export interface BuildPlayerSeasonCardInput {
  personDetail: PersonDetailData | null | undefined;
  statisticsDetail?: PersonDetailData | null;
  shots: NormalizedShot[];
  baseline?: LeagueBaseline | null;
  leagueShortName?: string;
  seasonName?: string;
  lang?: AppLanguage;
}

const HEX_MIN_SHOTS = 14;
const HEX_MIN_BINS = 5;
export const SEASON_CARD_HEX_RADIUS = 3.8;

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

function readNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function formatZoneChipName(zoneId: ZoneId, lang: AppLanguage): string {
  switch (zoneId) {
    case 'rim':
      return lang === 'de' ? 'am Korb' : 'at Rim';
    case 'paint':
      return lang === 'de' ? 'in der Zone' : 'in Paint';
    case 'three_corner_l':
    case 'three_corner_r':
      return lang === 'de' ? 'Eck-3er' : 'Corner 3';
    case 'three_wing_l':
    case 'three_wing_r':
      return lang === 'de' ? 'Flügel-3er' : 'Wing 3';
    case 'three_top':
      return lang === 'de' ? 'Top-3er' : 'Top 3';
    default:
      return lang === 'de' ? 'Mitteldistanz' : 'Mid-Range';
  }
}

/**
 * Selects up to 2 concise, high-signal shooting callout chips modeled after the gallery card:
 *   Chip 1 (emerald): Best zone vs league avg (e.g. "+8.4% Corner 3 (47%)")
 *   Chip 2 (amber):   Best high-efficiency PPS zone (e.g. "1.36 PPS at Rim (68%)")
 */
export function selectSeasonCalloutChips(
  zoneStats: ZoneStats[],
  shots: NormalizedShot[],
  lang: AppLanguage
): SeasonCardCalloutChip[] {
  if (shots.length === 0) return [];

  // Merge left/right symmetric zones (corners, wings, mids) for stronger sample callouts
  type MergedZone = {
    id: ZoneId;
    label: string;
    attempts: number;
    made: number;
    points: number;
    baselinePct: number;
  };

  const groups: Array<{ id: ZoneId; members: ZoneId[] }> = [
    { id: 'rim', members: ['rim'] },
    { id: 'paint', members: ['paint'] },
    { id: 'three_corner_l', members: ['three_corner_l', 'three_corner_r'] },
    { id: 'three_wing_l', members: ['three_wing_l', 'three_wing_r'] },
    { id: 'three_top', members: ['three_top'] },
    { id: 'mid_center', members: ['mid_left', 'mid_center', 'mid_right'] },
  ];

  const byId = new Map(zoneStats.map((z) => [z.zone.id, z]));
  const merged: MergedZone[] = [];

  for (const g of groups) {
    let att = 0;
    let made = 0;
    let pts = 0;
    let baseWeighted = 0;
    for (const mid of g.members) {
      const zs = byId.get(mid);
      if (!zs || zs.attempts === 0) continue;
      att += zs.attempts;
      made += zs.made;
      pts += zs.points;
      baseWeighted += zs.baselinePct * zs.attempts;
    }
    if (att > 0) {
      merged.push({
        id: g.id,
        label: formatZoneChipName(g.id, lang),
        attempts: att,
        made,
        points: pts,
        baselinePct: baseWeighted / att,
      });
    }
  }

  const minSample = shots.length >= 30 ? 5 : 2;
  const eligible = merged.filter((m) => m.attempts >= minSample);
  const pool = eligible.length ? eligible : merged;
  if (!pool.length) return [];

  const chips: SeasonCardCalloutChip[] = [];

  // 1) Top positive vs-avg shooting zone (prefer 3PT or perimeter if positive, else strongest overall)
  const byRel = [...pool].sort((a, b) => {
    const relA = (a.made / a.attempts) * 100 - a.baselinePct;
    const relB = (b.made / b.attempts) * 100 - b.baselinePct;
    return relB - relA || b.attempts - a.attempts;
  });
  const bestRel = byRel[0];
  if (bestRel) {
    const pct = (bestRel.made / bestRel.attempts) * 100;
    const rel = pct - bestRel.baselinePct;
    const signed = formatSignedPct(rel, 1);
    const chipLabel =
      bestRel.id === 'rim'
        ? lang === 'de'
          ? 'Korb'
          : 'Rim'
        : bestRel.label;
    chips.push({
      text: `${signed} ${chipLabel} (${Math.round(pct)}%)`,
      tone: rel >= 0 ? 'emerald' : 'sky',
    });
  }

  // 2) Best PPS zone (different from chip 1 when possible)
  const remaining = pool.filter((m) => m.id !== bestRel?.id);
  const ppsPool = remaining.length ? remaining : [];
  const byPps = [...ppsPool].sort((a, b) => {
    const ppsA = a.points / a.attempts;
    const ppsB = b.points / b.attempts;
    return ppsB - ppsA || b.attempts - a.attempts;
  });
  const bestPps = byPps[0];
  if (bestPps) {
    const pps = bestPps.points / bestPps.attempts;
    const pct = (bestPps.made / bestPps.attempts) * 100;
    const prefix =
      bestPps.id === 'rim' || bestPps.id === 'paint'
        ? `${pps.toFixed(2)} PPS ${bestPps.label}`
        : `${pps.toFixed(2)} PPS ${bestPps.label}`;
    chips.push({
      text: `${prefix} (${Math.round(pct)}%)`,
      tone: 'amber',
    });
  }

  return chips;
}

export function buildPlayerSeasonCardData(
  input: BuildPlayerSeasonCardInput
): PlayerSeasonCardData | null {
  const {
    personDetail,
    statisticsDetail,
    shots,
    baseline: rawBaseline,
    leagueShortName,
    seasonName,
    lang = 'de',
  } = input;

  const person = personDetail?.person || statisticsDetail?.person;
  if (!person) return null;

  const baseline = rawBaseline || DEFAULT_LEAGUE_BASELINE;
  const log = personDetail?.log;
  const stats = statisticsDetail?.statistics || personDetail?.statistics;

  // Resolve season name & active stats row
  let resolvedSeasonName = seasonName || '';
  if (!resolvedSeasonName && log?.activeSeason && log.competitions) {
    for (const comp of Object.values(log.competitions)) {
      const match = comp.seasons?.find((s) => s.seasonId === log.activeSeason);
      if (match?.nameLocal) {
        resolvedSeasonName = match.nameLocal;
        break;
      }
    }
  }
  const primaryStatsRow =
    (resolvedSeasonName &&
      stats?.rows?.find((r) => r.seasonName === resolvedSeasonName)) ||
    stats?.rows?.[0] ||
    null;

  if (!resolvedSeasonName && primaryStatsRow?.seasonName) {
    resolvedSeasonName = primaryStatsRow.seasonName;
  }

  const statMap =
    primaryStatsRow && stats?.headers
      ? buildStatMap(stats.headers, primaryStatsRow.statistics)
      : null;

  // Resolve headline PPG / RPG / APG from person.averages or primaryStatsRow
  const findAvg = (key: string): number | null => {
    const fromAvg = person.averages?.find((a) => a.key === key)?.value;
    const n1 = readNum(fromAvg);
    if (n1 != null) return n1;
    if (statMap) return readNum(statMap[key]);
    return null;
  };

  const ppgVal = findAvg('pointsPerGame');
  const rpgVal = findAvg('reboundsPerGame');
  const apgVal = findAvg('assistsPerGame');

  // Resolve GP
  let gamesPlayed: number | null = log?.rows?.length || null;
  if (!gamesPlayed && statMap && ppgVal && ppgVal > 0) {
    const totalPts =
      (readNum(statMap.pointsTwoMade) ?? 0) * 2 +
      (readNum(statMap.pointsThreeMade) ?? 0) * 3 +
      (readNum(statMap.freeThrowsMade) ?? 0);
    if (totalPts > 0) {
      gamesPlayed = Math.max(1, Math.round(totalPts / ppgVal));
    }
  }

  // Resolve position from person.info if present
  const posInfo = person.info?.find(
    (i) => i.key.toLowerCase() === 'position' && i.value != null
  );
  const position = posInfo?.value ? String(posInfo.value) : '';

  // Efficiency sub-strip: TS% · 3P% · EFF · AST/TO (with fallbacks from tracked shots)
  const efficiencyStrip: string[] = [];
  const summary = computeShotEfficiencySummary(shots, baseline);

  if (statMap) {
    const adv = computePlayerSeasonAdvanced(statMap, gamesPlayed);
    if (adv.tsPct != null) {
      efficiencyStrip.push(`${adv.tsPct.toFixed(1)}% TS%`);
    }
    const threePct = readNum(statMap.pointsThreePercentage);
    if (threePct != null && (readNum(statMap.pointsThreeAttempted) ?? 0) > 0) {
      efficiencyStrip.push(`${threePct.toFixed(1)}% 3P%`);
    }
    const effTotal = readNum(statMap.efficiency);
    const effPg =
      readNum(statMap.efficiencyPerGame) ??
      (effTotal != null && gamesPlayed ? effTotal / gamesPlayed : null);
    if (effPg != null) {
      efficiencyStrip.push(`${effPg.toFixed(1)} EFF`);
    }
    if (adv.astToRatio != null) {
      efficiencyStrip.push(`${adv.astToRatio.toFixed(1)} AST/TO`);
    }
  }

  // Fallback efficiency items from shot-chart summary if statistics tab hasn't loaded
  if (efficiencyStrip.length === 0 && summary.attempts > 0) {
    efficiencyStrip.push(`${summary.efgPct.toFixed(1)}% eFG%`);
    efficiencyStrip.push(`${summary.fgPct.toFixed(1)}% FG%`);
    efficiencyStrip.push(`${summary.pps.toFixed(2)} PPS`);
    efficiencyStrip.push(`${summary.attempts} FGA`);
  }

  const hexbins = aggregateHexbins(shots, SEASON_CARD_HEX_RADIUS, baseline);
  const zoneStats = aggregateZones(shots, baseline);
  const useHexMap = shots.length >= HEX_MIN_SHOTS && hexbins.length >= HEX_MIN_BINS;
  const callouts = selectSeasonCalloutChips(zoneStats, shots, lang);

  // Integer shot diet percentages guaranteed to sum to 100 when attempts > 0
  let rimPct = Math.round(summary.diet.rimPct);
  let midPct = Math.round(summary.diet.midPct);
  let threePct = summary.attempts > 0 ? Math.max(0, 100 - rimPct - midPct) : 0;
  if (summary.attempts > 0 && rimPct + midPct > 100) {
    midPct = Math.max(0, 100 - rimPct);
    threePct = 0;
  }

  const shortLeague = leagueShortName || 'BSL';
  const comparatorShortLabel = !baseline.isEmpirical || baseline.source === 'prior'
    ? lang === 'de'
      ? 'FIBA Ø'
      : 'FIBA AVG'
    : baseline.source === 'opponents'
    ? lang === 'de'
      ? 'GEGNER Ø'
      : 'OPP AVG'
    : lang === 'de'
    ? `${shortLeague.toUpperCase()} Ø`
    : `${shortLeague.toUpperCase()} AVG`;

  return {
    leagueName: shortLeague,
    seasonLabel: resolvedSeasonName || '2026/27',
    gamesPlayed,
    playerName: person.name,
    bib: person.bib || '',
    position,
    teamName: person.teamName || '',
    teamLogoUrl: person.teamImage || null,
    teamColor: normalizeTeamGlowColor(person.colors?.primary, '#3b82f6'),
    portraitUrl: person.imageURL || null,
    ppg: ppgVal != null ? ppgVal.toFixed(1) : '—',
    rpg: rpgVal != null ? rpgVal.toFixed(1) : '—',
    apg: apgVal != null ? apgVal.toFixed(1) : '—',
    efficiencyStrip: efficiencyStrip.slice(0, 4),
    shots,
    hexbins,
    useHexMap,
    baseline,
    comparatorShortLabel,
    callouts,
    diet: {
      rimPct,
      midPct,
      threePct,
      totalAtt: summary.attempts,
    },
  };
}
