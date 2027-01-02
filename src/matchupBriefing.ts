import {
  chooseTacticalShotFocus, MATCHUP_REGIONS, qualifiedThreats, shortTeamTag,
  type MatchupTeam, type PlayerThreat, type RegionId, type ShotCounts,
  type ShotProfile, type TacticalShotFocus, type TacticalZoneId,
} from './matchupScouting';
import type { ZoneId } from './shotZones';
import {
  METRIC_POLARITY, type LeagueTeamAnalyticsSummary, type MetricPolarity,
  type MetricRankInfo, type RankedMetricKey,
} from './teamAnalytics';

export type CourtSide = 'defend' | 'attack';
export type BriefSignalTone = 'neutral' | 'cool' | 'warm' | 'hot';
export type FactorFocusId = 'turnovers' | 'rebounding' | 'free_throws';
export interface BriefFactorVisual {
  id: FactorFocusId;
  offPct: number;
  defPct: number;
  offTag: string;
  defTag: string;
}
export interface BriefMetricChip {
  label: string;
  value: string;
  detail?: string;
  tone?: BriefSignalTone;
}
export type BriefKey = {
  label: string;
  action: 'person' | CourtSide;
  kind: 'person' | 'shot' | 'factor';
  area?: RegionId;
  tacticalZone?: TacticalZoneId | null;
  focusFibaZone?: ZoneId;
  factor?: BriefFactorVisual;
  badge: string;
  tone: BriefSignalTone;
  subtitle: string;
  title: string;
  body: string;
  chips: BriefMetricChip[];
  player?: PlayerThreat;
};
export const pct = (share: number) => Math.round(share * 100) + '%';
export const pps = (v: ShotCounts) => v.pps == null ? '—' : v.pps.toFixed(2);
export const fgPct = (v: ShotCounts) => v.fgPct == null ? '—' : Math.round(v.fgPct) + '%';
export const efgPct = (v: ShotCounts) => v.efgPct == null ? '—' : v.efgPct.toFixed(1) + '%';
export const tag = (t: MatchupTeam) => shortTeamTag(t.team);
export const areaText: Record<RegionId, string> = {
  paint: 'in the paint', mid: 'from mid-range', three: 'from three',
};
const playerStyleSubtitle: Record<RegionId, string> = {
  paint: 'Attacks the paint',
  mid: 'Mid-range scorer',
  three: 'Shoots mostly from three',
};
const playerZoneChip: Record<RegionId, string> = {
  paint: 'in the paint',
  mid: 'mid-range',
  three: 'from 3',
};

function ordinalRank(rank: number): string {
  const mod100 = rank % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${rank}th`;
  const mod10 = rank % 10;
  if (mod10 === 1) return `${rank}st`;
  if (mod10 === 2) return `${rank}nd`;
  if (mod10 === 3) return `${rank}rd`;
  return `${rank}th`;
}

function rankPhrase(rank: number, total: number): string {
  return rank === 1 ? '1st in the league' : `${ordinalRank(rank)} of ${total}`;
}

function shotFocusTitle(action: CourtSide, focus: TacticalShotFocus, severity: 'hot' | 'eff' | 'vol'): string {
  const tz = focus.tacticalZone;
  if (tz === 'rim') {
    return action === 'defend'
      ? (severity === 'hot' ? 'Protect the rim' : severity === 'eff' ? 'Tighten rim defense' : 'Limit rim touches')
      : (severity === 'hot' ? 'Attack the rim' : severity === 'eff' ? 'Finish at the rim' : 'Keep rim pressure');
  }
  if (tz === 'short_paint') {
    return action === 'defend'
      ? (severity === 'hot' ? 'Contest short paint' : 'Limit paint floaters')
      : (severity === 'hot' ? 'Work the short paint' : 'Look for paint touches');
  }
  if (tz === 'corner_three') {
    return action === 'defend'
      ? (severity === 'hot' ? 'Stay home on corners' : 'Contest corner 3s')
      : (severity === 'hot' ? 'Hunt corner 3s' : 'Work the corners');
  }
  if (tz === 'arc_three') {
    return action === 'defend'
      ? (severity === 'hot' ? 'Contest the three-point line' : severity === 'eff' ? 'Close out on threes' : 'Limit three-point volume')
      : (severity === 'hot' ? 'Hunt three-point looks' : severity === 'eff' ? 'Stretch the floor' : 'Look beyond the arc');
  }
  if (tz === 'mid' || focus.region === 'mid') {
    return action === 'defend'
      ? (severity === 'hot' ? 'Contest mid-range looks' : 'Check mid-range volume')
      : (severity === 'hot' ? 'Exploit the mid-range' : 'Take open mid-range');
  }
  if (focus.region === 'three') {
    return action === 'defend'
      ? (severity === 'hot' ? 'Contest the three-point line' : severity === 'eff' ? 'Close out on threes' : 'Limit three-point volume')
      : (severity === 'hot' ? 'Hunt three-point looks' : severity === 'eff' ? 'Stretch the floor' : 'Look beyond the arc');
  }
  return action === 'defend'
    ? (severity === 'hot' ? 'Protect the paint' : severity === 'eff' ? 'Tighten paint defense' : 'Limit paint volume')
    : (severity === 'hot' ? 'Attack the paint' : severity === 'eff' ? 'Work inside' : 'Keep paint pressure');
}

interface FactorCandidate {
  id: FactorFocusId;
  score: number;
  key: BriefKey;
}

/**
 * Evaluate non-shooting Four Factors clashes (Turnovers, Offensive Glass, Free Throws)
 * on the same calibrated mismatch scale as tactical shot zones.
 */
function chooseFourFactorFocus(
  analytics: LeagueTeamAnalyticsSummary | null | undefined,
  attacking: MatchupTeam,
  defending: MatchupTeam,
  action: CourtSide
): FactorCandidate | null {
  if (!analytics || analytics.teamCount < 4) return null;
  const att = analytics.teams[attacking.team.entityId];
  const def = analytics.teams[defending.team.entityId];
  if (!att || !def || att.metrics.games < 3 || def.metrics.games < 3) return null;

  const aTag = tag(attacking);
  const dTag = tag(defending);
  const totalTeams = analytics.teamCount;
  const candidates: FactorCandidate[] = [];

  // 1. Ball security vs. turnover pressure (turnover-prone offense <=38th pct vs disruptive defense >=62nd pct)
  const attTov = att.metrics.tovPct;
  const defTov = def.metrics.oppTovPct;
  const attTovRank = att.ranks.tovPct;
  const defTovRank = def.ranks.oppTovPct;
  if (
    attTov != null && defTov != null &&
    attTovRank?.percentile != null && defTovRank?.percentile != null &&
    attTovRank.percentile <= 38 && defTovRank.percentile >= 62
  ) {
    const offLeak = (100 - attTovRank.percentile) / 100;
    const defStrength = defTovRank.percentile / 100;
    const score = ((offLeak - 0.5) + (defStrength - 0.5)) * 0.95;
    const isHot = score >= 0.55;
    const defPhrase = defTovRank.rank === 1
      ? `leads the league in forcing turnovers (${Math.round(defTov)}%)`
      : `ranks ${ordinalRank(defTovRank.rank)} of ${totalTeams} in forcing turnovers (${Math.round(defTov)}%)`;
    candidates.push({
      id: 'turnovers',
      score,
      key: {
        action,
        kind: 'factor',
        label: action === 'defend' ? 'Defend' : 'Attack',
        badge: action === 'defend' ? (isHot ? 'Pressure edge' : 'Turnover watch') : (isHot ? 'Ball-security alert' : 'Turnover watch'),
        tone: isHot ? 'hot' : 'warm',
        title: action === 'defend' ? 'Force turnovers' : 'Protect the ball',
        subtitle: action === 'defend' ? 'Ball pressure · League stats' : 'Ball security · League stats',
        body: `${aTag} turns the ball over on ${Math.round(attTov)}% of possessions (${rankPhrase(attTovRank.rank, totalTeams)}), while ${dTag} ${defPhrase}.`,
        chips: [
          { label: `${aTag} turnovers`, value: `${attTov.toFixed(1)}%`, detail: `#${attTovRank.rank}`, tone: attTovRank.percentile <= 25 ? 'hot' : 'warm' },
          { label: `${dTag} forces`, value: `${defTov.toFixed(1)}%`, detail: `#${defTovRank.rank}`, tone: defTovRank.percentile >= 75 ? 'warm' : 'neutral' },
        ],
        factor: {
          id: 'turnovers',
          offPct: Math.round(offLeak * 100),
          defPct: Math.round(defStrength * 100),
          offTag: `${aTag} TOV`,
          defTag: `${dTag} FRC`,
        },
      },
    });
  }

  // 2. Offensive glass (strong ORB% >=62nd pct vs weak defensive glass Opp ORB% <=38th pct)
  const attOrb = att.metrics.orbPct;
  const defOppOrb = def.metrics.oppOrbPct;
  const attOrbRank = att.ranks.orbPct;
  const defOppOrbRank = def.ranks.oppOrbPct;
  if (
    attOrb != null && defOppOrb != null &&
    attOrbRank?.percentile != null && defOppOrbRank?.percentile != null &&
    attOrbRank.percentile >= 62 && defOppOrbRank.percentile <= 38
  ) {
    const offStrength = attOrbRank.percentile / 100;
    const defLeak = (100 - defOppOrbRank.percentile) / 100;
    const score = ((offStrength - 0.5) + (defLeak - 0.5)) * 0.95;
    const isHot = score >= 0.55;
    candidates.push({
      id: 'rebounding',
      score,
      key: {
        action,
        kind: 'factor',
        label: action === 'defend' ? 'Defend' : 'Attack',
        badge: action === 'attack' ? (isHot ? 'Glass edge' : 'Rebound watch') : (isHot ? 'Glass alert' : 'Rebound watch'),
        tone: isHot ? 'hot' : 'warm',
        title: action === 'defend' ? 'Box out the glass' : 'Crash the offensive glass',
        subtitle: action === 'defend' ? 'Defensive rebounding · League stats' : 'Second-chance boards · League stats',
        body: `${aTag} rebounds ${Math.round(attOrb)}% of its own misses (${rankPhrase(attOrbRank.rank, totalTeams)}), while ${dTag} gives up offensive boards on ${Math.round(defOppOrb)}% of misses (${rankPhrase(defOppOrbRank.rank, totalTeams)}).`,
        chips: [
          { label: `${aTag} off. boards`, value: `${attOrb.toFixed(1)}%`, detail: `#${attOrbRank.rank}`, tone: attOrbRank.percentile >= 75 ? 'warm' : 'neutral' },
          { label: `${dTag} allows`, value: `${defOppOrb.toFixed(1)}%`, detail: `#${defOppOrbRank.rank}`, tone: defOppOrbRank.percentile <= 25 ? 'hot' : 'warm' },
        ],
        factor: {
          id: 'rebounding',
          offPct: Math.round(offStrength * 100),
          defPct: Math.round(defLeak * 100),
          offTag: `${aTag} ORB`,
          defTag: `${dTag} ALL`,
        },
      },
    });
  }

  // 3. Free-throw rate (high FT/FGA >=62nd pct vs foul-prone defense Opp FT/FGA <=38th pct)
  const attFt = att.metrics.ftRate;
  const defOppFt = def.metrics.oppFtRate;
  const attFtRank = att.ranks.ftRate;
  const defOppFtRank = def.ranks.oppFtRate;
  if (
    attFt != null && defOppFt != null &&
    attFtRank?.percentile != null && defOppFtRank?.percentile != null &&
    attFtRank.percentile >= 62 && defOppFtRank.percentile <= 38
  ) {
    const offStrength = attFtRank.percentile / 100;
    const defLeak = (100 - defOppFtRank.percentile) / 100;
    const score = ((offStrength - 0.5) + (defLeak - 0.5)) * 0.95;
    const isHot = score >= 0.55;
    candidates.push({
      id: 'free_throws',
      score,
      key: {
        action,
        kind: 'factor',
        label: action === 'defend' ? 'Defend' : 'Attack',
        badge: action === 'attack' ? (isHot ? 'Foul-line edge' : 'Free-throw watch') : (isHot ? 'Foul trouble alert' : 'Foul watch'),
        tone: isHot ? 'hot' : 'warm',
        title: action === 'defend' ? 'Defend without fouling' : 'Get to the free-throw line',
        subtitle: action === 'defend' ? 'Foul discipline · League stats' : 'Free-throw pressure · League stats',
        body: `${aTag} gets to the free-throw line often (${rankPhrase(attFtRank.rank, totalTeams)}), while ${dTag} puts opponents on the line heavily (${rankPhrase(defOppFtRank.rank, totalTeams)}).`,
        chips: [
          { label: `${aTag} FT rate`, value: `${attFt.toFixed(1)}%`, detail: `#${attFtRank.rank}`, tone: attFtRank.percentile >= 75 ? 'warm' : 'neutral' },
          { label: `${dTag} allows`, value: `${defOppFt.toFixed(1)}%`, detail: `#${defOppFtRank.rank}`, tone: defOppFtRank.percentile <= 25 ? 'hot' : 'warm' },
        ],
        factor: {
          id: 'free_throws',
          offPct: Math.round(offStrength * 100),
          defPct: Math.round(defLeak * 100),
          offTag: `${aTag} FTR`,
          defTag: `${dTag} ALL`,
        },
      },
    });
  }

  if (!candidates.length) return null;
  candidates.sort((x, y) => y.score - x.score);
  return candidates[0];
}

/** Do not invent a single preferred zone when two have the same attempt count. */
export function leadingRange(p: PlayerThreat): RegionId | null {
  const best = Math.max(...MATCHUP_REGIONS.map(r => p.profile.regions[r.id].attempts));
  const top = MATCHUP_REGIONS.filter(r => best > 0 && p.profile.regions[r.id].attempts === best);
  return top.length === 1 ? top[0].id : null;
}

/** Presentation of the existing scouting screens; never fill a missing key for symmetry. */
export function buildMatchupBrief(
  own: MatchupTeam,
  opp: MatchupTeam,
  analytics?: LeagueTeamAnalyticsSummary | null
) {
  const players = qualifiedThreats(opp);
  const keys: BriefKey[] = [];
  if (players[0]) {
    const p = players[0];
    const zone = leadingRange(p);
    const oppTag = tag(opp);
    const volume = pct(p.profile.attempts / Math.max(1, opp.offense.attempts));
    const perGame = (p.profile.points / Math.max(1, p.games)).toFixed(1);
    const chips: BriefMetricChip[] = [
      { value: perGame, label: 'FG pts/G' },
      { value: volume, label: `of ${oppTag} shots` },
    ];
    if (zone) {
      chips.push({
        value: pct(p.profile.regions[zone].share),
        label: playerZoneChip[zone],
        tone: zone === 'three' ? 'warm' : 'neutral',
      });
    } else {
      chips.push({ value: fgPct(p.profile), label: 'shooting' });
    }
    const body = zone
      ? `${oppTag}’s top scorer from the field (${fgPct(p.profile)} overall) — ${pct(p.profile.regions[zone].share)} of their shots are ${areaText[zone]} (${fgPct(p.profile.regions[zone])} made).`
      : `${oppTag}’s top scorer from the field, making ${fgPct(p.profile)} overall with a balanced mix across the floor.`;
    keys.push({
      action: 'person',
      kind: 'person',
      label: 'Personnel',
      badge: 'Top scorer',
      tone: 'neutral',
      title: (p.bib ? '#' + p.bib + ' ' : '') + p.name,
      subtitle: zone ? playerStyleSubtitle[zone] : 'Scores from everywhere',
      body,
      chips,
      player: p,
    });
  }

  for (const action of ['defend', 'attack'] as const) {
    const [a, d] = action === 'defend' ? [opp, own] : [own, opp];
    const shotFocus = chooseTacticalShotFocus(a, d);
    const factorFocus = chooseFourFactorFocus(analytics, a, d, action);

    if (factorFocus && (!shotFocus || factorFocus.score > shotFocus.score)) {
      keys.push(factorFocus.key);
      continue;
    }
    if (!shotFocus) continue;

    const { off: offReg, all: allReg, basePps } = shotFocus;
    const offPps = offReg.pps ?? 0;
    const allPps = allReg.pps ?? 0;
    const offLift = (offPps - basePps) / basePps;
    const allLift = (allPps - basePps) / basePps;

    const isHot = (offLift >= 0.07 && allLift >= 0.09) || allLift >= 0.16;
    const isEff = !isHot && (offLift >= 0.05 || allLift >= 0.05);
    const severity = isHot ? 'hot' : isEff ? 'eff' : 'vol';

    const badge = action === 'attack'
      ? (isHot ? 'Prime mismatch' : isEff ? 'Scoring edge' : 'High volume')
      : (isHot ? 'High alert' : isEff ? 'Scoring watch' : 'High volume');
    const tone: BriefSignalTone = isHot ? 'hot' : isEff ? 'warm' : (action === 'defend' ? 'cool' : 'warm');

    const aTag = tag(a);
    const dTag = tag(d);
    const chips: BriefMetricChip[] = [
      {
        label: aTag,
        value: fgPct(offReg),
        detail: `${pct(offReg.share)} of shots`,
        tone: offLift >= 0.07 ? 'warm' : 'neutral',
      },
      {
        label: `${dTag} allows`,
        value: fgPct(allReg),
        detail: `${pct(allReg.share)} of shots`,
        tone: allLift >= 0.13 ? 'hot' : allLift >= 0.05 ? 'warm' : 'neutral',
      },
    ];

    const body = isHot
      ? `${aTag} makes ${fgPct(offReg)} of its shots ${shotFocus.areaText}, while opponents make ${fgPct(allReg)} there against ${dTag}.`
      : isEff
        ? `${aTag} makes ${fgPct(offReg)} ${shotFocus.areaText} (${pct(offReg.share)} of its shots), while opponents shoot ${fgPct(allReg)} there against ${dTag}.`
        : `Heavy traffic ${shotFocus.areaText}: ${pct(offReg.share)} of ${aTag}’s shots come there (${fgPct(offReg)} made), and ${pct(allReg.share)} of shots against ${dTag} do too.`;

    keys.push({
      action,
      kind: 'shot',
      area: shotFocus.region,
      tacticalZone: shotFocus.tacticalZone,
      focusFibaZone: shotFocus.focusFibaZone,
      label: action === 'defend' ? 'Defend' : 'Attack',
      badge,
      tone,
      title: shotFocusTitle(action, shotFocus, severity),
      subtitle: shotFocus.label,
      body,
      chips,
    });
  }
  return { players, keys };
}

export type FactorVerdictKind = 'marquee' | 'offense' | 'defense' | 'watch' | 'even';

export interface FactorVerdict {
  kind: FactorVerdictKind;
  badge: string;
  description: string;
}

export interface MatchupFactorPair {
  id: 'efg' | 'tov' | 'orb' | 'ftr';
  label: string;
  plainLabel: string;
  offenseLabel: string;
  defenseLabel: string;
  offensePlain: string;
  defensePlain: string;
  offenseKey: RankedMetricKey;
  defenseKey: RankedMetricKey;
  offenseVal: number | null;
  defenseVal: number | null;
  offenseRank?: MetricRankInfo;
  defenseRank?: MetricRankInfo;
  offensePolarity: MetricPolarity;
  defensePolarity: MetricPolarity;
  leagueAvg: number | null;
  defenseSubNote?: string;
  verdict: FactorVerdict;
}

export interface MatchupFourFactorsData {
  side: CourtSide;
  attacking: {
    entityId: string;
    tag: string;
    name: string;
    games: number;
    ortg: number | null;
    ortgRank?: MetricRankInfo;
    netRtg: number | null;
    netRtgRank?: MetricRankInfo;
    pace: number | null;
    paceRank?: MetricRankInfo;
    tsPct: number | null;
    astPct: number | null;
    astToRatio: number | null;
  };
  defending: {
    entityId: string;
    tag: string;
    name: string;
    games: number;
    drtg: number | null;
    drtgRank?: MetricRankInfo;
    netRtg: number | null;
    netRtgRank?: MetricRankInfo;
    pace: number | null;
    paceRank?: MetricRankInfo;
    tsPct: number | null;
    astPct: number | null;
    astToRatio: number | null;
  };
  ownNetRtg: { val: number | null; rank?: MetricRankInfo; tag: string };
  oppNetRtg: { val: number | null; rank?: MetricRankInfo; tag: string };
  ownPace: { val: number | null; rank?: MetricRankInfo; tag: string };
  oppPace: { val: number | null; rank?: MetricRankInfo; tag: string };
  paceNote: string | null;
  tempoLabel: string;
  tempoDetail: string;
  takeaway: TaleGlanceSegment[] | null;
  leagueAvg: { ortg: number | null; drtg: number | null; pace: number | null };
  teamCount: number;
  showPercentiles: boolean;
  smallSample: boolean;
  factors: MatchupFactorPair[];
}

function buildFactorVerdict(
  id: MatchupFactorPair['id'],
  attTag: string,
  defTag: string,
  offRank: MetricRankInfo | undefined,
  defRank: MetricRankInfo | undefined,
  showPercentiles: boolean,
  drbPct: number | null
): FactorVerdict {
  const offPct = offRank?.percentile;
  const defPct = defRank?.percentile;
  if (!showPercentiles || offPct == null || defPct == null || !offRank || !defRank) {
    return {
      kind: 'even',
      badge: 'Matchup',
      description: 'Side-by-side comparison across tracked box scores',
    };
  }

  const oR = `#${offRank.rank}`;
  const dR = `#${defRank.rank}`;
  const total = offRank.total;

  if (offPct >= 65 && defPct >= 65) {
    const descById: Record<MatchupFactorPair['id'], string> = {
      efg: `${attTag}’s ${oR} shooting vs. ${defTag}’s ${dR} shot defense`,
      tov: `${attTag}’s ${oR} ball security vs. ${defTag}’s ${dR} turnover pressure`,
      orb: `${attTag}’s ${oR} offensive glass vs. ${defTag}’s ${dR} box-out`,
      ftr: `${attTag}’s ${oR} foul drawing vs. ${defTag}’s ${dR} foul discipline`,
    };
    return { kind: 'marquee', badge: 'Strength vs. strength', description: descById[id] };
  }

  if (offPct <= 35 && defPct <= 35) {
    if (id === 'ftr') {
      return {
        kind: 'watch',
        badge: 'Foul watch',
        description: `${defTag} fouls often (${dR}), though ${attTag} rarely hunts the line (${oR})`,
      };
    }
    const descById: Record<'efg' | 'tov' | 'orb', string> = {
      efg: `Neither side stands out (${attTag} ${oR} shooting vs. ${defTag} ${dR} defense)`,
      tov: `${attTag} turns it over (${oR}), though ${defTag} forces few (${dR})`,
      orb: `${defTag} gives up boards (${dR}), though ${attTag} rarely crashes (${oR})`,
    };
    return { kind: 'even', badge: 'Even', description: descById[id] };
  }

  const gap = offPct - defPct;
  if (gap >= 20 || (offPct >= 65 && defPct < 65)) {
    const descById: Record<MatchupFactorPair['id'], string> = {
      efg: `${attTag} shoots better (${oR}) than ${defTag} contests (${dR})`,
      tov: `${attTag} protects the ball (${oR}) against ${defTag}’s ${dR} pressure`,
      orb: `${attTag} chases second chances (${oR}) vs. ${defTag} (${dR})`,
      ftr: defPct <= 35
        ? `${attTag} draws fouls (${oR}) against foul-prone ${defTag} (${dR})`
        : `${attTag} gets to the line (${oR}) vs. ${defTag}’s ${dR} foul defense`,
    };
    return { kind: 'offense', badge: `Edge ${attTag}`, description: descById[id] };
  }

  if (-gap >= 20 || (defPct >= 65 && offPct < 65)) {
    const descById: Record<MatchupFactorPair['id'], string> = {
      efg: `${defTag} holds teams down (${dR}) vs. ${attTag}’s ${oR} shooting`,
      tov: `${defTag} forces turnovers (${dR}) against ${attTag}’s ${oR} ball security`,
      orb: drbPct != null
        ? `${defTag} cleans up ${Math.round(drbPct)}% of defensive misses (${dR})`
        : `${defTag} controls the defensive glass (${dR})`,
      ftr: `${defTag} defends without fouling (${dR}) vs. ${attTag} (${oR})`,
    };
    return { kind: 'defense', badge: `Edge ${defTag}`, description: descById[id] };
  }

  return {
    kind: 'even',
    badge: 'Even',
    description: `Closely matched — ${attTag} ranks ${oR} vs. ${defTag} ${dR} of ${total}`,
  };
}

function summarizeTempo(
  ownTag: string,
  oppTag: string,
  ownPace: number | null,
  oppPace: number | null,
  ownRank: MetricRankInfo | undefined,
  oppRank: MetricRankInfo | undefined,
  showPercentiles: boolean
): { label: string; detail: string } {
  const rankDetail =
    showPercentiles && ownRank && oppRank
      ? `${ownTag} #${ownRank.rank} · ${oppTag} #${oppRank.rank}`
      : ownPace != null && oppPace != null
        ? `${ownTag} ${ownPace.toFixed(1)} · ${oppTag} ${oppPace.toFixed(1)} poss/40m`
        : 'Possessions per 40 min';

  if (showPercentiles && ownRank?.percentile != null && oppRank?.percentile != null) {
    const a = ownRank.percentile;
    const b = oppRank.percentile;
    if (a <= 45 && b <= 45) return { label: 'Slow, half-court', detail: rankDetail };
    if (a >= 60 && b >= 60) return { label: 'Fast-paced', detail: rankDetail };
    if (Math.abs(a - b) >= 35) {
      const faster = a > b ? ownTag : oppTag;
      return { label: `Pace clash (${faster} pushes)`, detail: rankDetail };
    }
    return { label: 'Balanced tempo', detail: rankDetail };
  }
  return { label: 'Game tempo', detail: rankDetail };
}

function buildFourFactorsTakeaway(
  attTag: string,
  defTag: string,
  attOrtg: number | null,
  defDrtg: number | null,
  attOrtgRank: MetricRankInfo | undefined,
  defDrtgRank: MetricRankInfo | undefined,
  tempoLabel: string,
  factors: MatchupFactorPair[],
  showPercentiles: boolean
): TaleGlanceSegment[] | null {
  if (!showPercentiles || !attOrtgRank || !defDrtgRank) return null;

  const out: TaleGlanceSegment[] = [
    { text: `${attTag}’s #${attOrtgRank.rank} offense`, emphasis: 'own' },
    { text: ' meets ' },
    { text: `${defTag}’s #${defDrtgRank.rank} defense`, emphasis: 'opp' },
  ];

  if (tempoLabel === 'Slow, half-court') {
    out.push({ text: ' at a deliberate, half-court pace.' });
  } else if (tempoLabel === 'Fast-paced') {
    out.push({ text: ' in a fast-paced matchup.' });
  } else if (tempoLabel.startsWith('Pace clash')) {
    out.push({ text: ' with a sharp pace contrast.' });
  } else if (attOrtg != null && defDrtg != null) {
    out.push({ text: ` (${attOrtg.toFixed(1)} vs ${defDrtg.toFixed(1)} pts/100).` });
  } else {
    out.push({ text: '.' });
  }

  const offPhrase: Record<MatchupFactorPair['id'], (r: number) => string> = {
    efg: (r) => `holds the shooting edge (#${r})`,
    tov: (r) => `protects the ball (#${r})`,
    orb: (r) => `crashes the offensive glass (#${r})`,
    ftr: (r) => `gets to the free-throw line (#${r})`,
  };
  const defPhrase: Record<MatchupFactorPair['id'], (r: number) => string> = {
    efg: (r) => `holds teams down from the field (#${r})`,
    tov: (r) => `forces turnovers (#${r})`,
    orb: (r) => `controls the defensive glass (#${r})`,
    ftr: (r) => `defends without fouling (#${r})`,
  };
  const factorGap = (f: MatchupFactorPair) =>
    Math.abs((f.offenseRank?.percentile ?? 50) - (f.defenseRank?.percentile ?? 50));

  const offEdges = factors
    .filter((f) => f.verdict.kind === 'offense' && f.offenseRank)
    .sort((a, b) => factorGap(b) - factorGap(a));
  const defEdges = factors
    .filter((f) => f.verdict.kind === 'defense' && f.defenseRank)
    .sort((a, b) => factorGap(b) - factorGap(a));
  const marquees = factors.filter((f) => f.verdict.kind === 'marquee' && f.offenseRank && f.defenseRank);

  if (offEdges.length > 0 && defEdges.length > 0) {
    const oe = offEdges[0];
    const de = defEdges[0];
    out.push({
      text: ` ${attTag} ${offPhrase[oe.id](oe.offenseRank!.rank)}, while ${defTag} ${defPhrase[de.id](de.defenseRank!.rank)}.`,
    });
  } else if (offEdges.length > 0) {
    const top = offEdges.slice(0, 2);
    const joined = top.length === 2
      ? `${offPhrase[top[0].id](top[0].offenseRank!.rank)} and ${offPhrase[top[1].id](top[1].offenseRank!.rank)}`
      : offPhrase[top[0].id](top[0].offenseRank!.rank);
    out.push({ text: ` ${attTag} ${joined}.` });
  } else if (defEdges.length > 0) {
    const top = defEdges.slice(0, 2);
    const joined = top.length === 2
      ? `${defPhrase[top[0].id](top[0].defenseRank!.rank)} and ${defPhrase[top[1].id](top[1].defenseRank!.rank)}`
      : defPhrase[top[0].id](top[0].defenseRank!.rank);
    out.push({ text: ` ${defTag} ${joined}.` });
  } else if (marquees.length > 0) {
    const m = marquees[0];
    out.push({
      text: ` Headline clash: ${m.plainLabel.toLowerCase()} (#${m.offenseRank!.rank} vs #${m.defenseRank!.rank}).`,
    });
  }

  return out;
}

/** Pair offense vs. opponent defense Four Factors & Tempo from verified league box analytics. */
export function buildMatchupFourFactors(
  analytics: LeagueTeamAnalyticsSummary | null | undefined,
  own: MatchupTeam,
  opp: MatchupTeam,
  side: CourtSide
): MatchupFourFactorsData | null {
  if (!analytics) return null;
  const ownTeam = analytics.teams[own.team.entityId];
  const oppTeam = analytics.teams[opp.team.entityId];
  if (!ownTeam || !oppTeam || ownTeam.metrics.games <= 0 || oppTeam.metrics.games <= 0) return null;

  const attMeta = side === 'defend' ? opp : own;
  const defMeta = side === 'defend' ? own : opp;
  const att = side === 'defend' ? oppTeam : ownTeam;
  const def = side === 'defend' ? ownTeam : oppTeam;
  const avg = analytics.leagueAvg;

  const ownTag = tag(own);
  const oppTag = tag(opp);
  const attTag = tag(attMeta);
  const defTag = tag(defMeta);
  const showPercentiles = analytics.teamCount >= 3;
  const ownPaceVal = ownTeam.metrics.pace;
  const oppPaceVal = oppTeam.metrics.pace;
  let paceNote: string | null = null;
  if (ownPaceVal != null && oppPaceVal != null) {
    const diff = ownPaceVal - oppPaceVal;
    paceNote = Math.abs(diff) >= 2
      ? `Faster tempo: ${diff > 0 ? ownTag : oppTag} (+${Math.abs(diff).toFixed(1)})`
      : `Similar tempo (${Math.abs(diff).toFixed(1)} gap)`;
  }

  const tempo = summarizeTempo(
    ownTag, oppTag, ownPaceVal, oppPaceVal,
    ownTeam.ranks.pace, oppTeam.ranks.pace, showPercentiles
  );

  const factors: MatchupFactorPair[] = [
    {
      id: 'efg',
      label: 'Shooting',
      plainLabel: 'Shot making',
      offenseLabel: 'eFG%',
      defenseLabel: 'Opp eFG%',
      offensePlain: `${attTag} shoots`,
      defensePlain: `${defTag} allows`,
      offenseKey: 'efgPct',
      defenseKey: 'oppEfgPct',
      offenseVal: att.metrics.efgPct,
      defenseVal: def.metrics.oppEfgPct,
      offenseRank: att.ranks.efgPct,
      defenseRank: def.ranks.oppEfgPct,
      offensePolarity: METRIC_POLARITY.efgPct,
      defensePolarity: METRIC_POLARITY.oppEfgPct,
      leagueAvg: avg.efgPct,
      verdict: buildFactorVerdict('efg', attTag, defTag, att.ranks.efgPct, def.ranks.oppEfgPct, showPercentiles, null),
    },
    {
      id: 'tov',
      label: 'Turnovers',
      plainLabel: 'Ball security',
      offenseLabel: 'TOV%',
      defenseLabel: 'Forced TOV%',
      offensePlain: `${attTag} turnovers`,
      defensePlain: `${defTag} forces`,
      offenseKey: 'tovPct',
      defenseKey: 'oppTovPct',
      offenseVal: att.metrics.tovPct,
      defenseVal: def.metrics.oppTovPct,
      offenseRank: att.ranks.tovPct,
      defenseRank: def.ranks.oppTovPct,
      offensePolarity: METRIC_POLARITY.tovPct,
      defensePolarity: METRIC_POLARITY.oppTovPct,
      leagueAvg: avg.tovPct,
      verdict: buildFactorVerdict('tov', attTag, defTag, att.ranks.tovPct, def.ranks.oppTovPct, showPercentiles, null),
    },
    {
      id: 'orb',
      label: 'Rebounding',
      plainLabel: 'Second chances',
      offenseLabel: 'ORB%',
      defenseLabel: 'Opp ORB%',
      offensePlain: `${attTag} off. boards`,
      defensePlain: `${defTag} gives up`,
      offenseKey: 'orbPct',
      defenseKey: 'oppOrbPct',
      offenseVal: att.metrics.orbPct,
      defenseVal: def.metrics.oppOrbPct,
      offenseRank: att.ranks.orbPct,
      defenseRank: def.ranks.oppOrbPct,
      offensePolarity: METRIC_POLARITY.orbPct,
      defensePolarity: METRIC_POLARITY.oppOrbPct,
      leagueAvg: avg.orbPct,
      defenseSubNote: def.metrics.drbPct != null ? `${def.metrics.drbPct.toFixed(1)}% DRB` : undefined,
      verdict: buildFactorVerdict('orb', attTag, defTag, att.ranks.orbPct, def.ranks.oppOrbPct, showPercentiles, def.metrics.drbPct),
    },
    {
      id: 'ftr',
      label: 'Free Throws',
      plainLabel: 'Free throws',
      offenseLabel: 'FT/FGA',
      defenseLabel: 'Opp FT/FGA',
      offensePlain: `${attTag} draws`,
      defensePlain: `${defTag} allows`,
      offenseKey: 'ftRate',
      defenseKey: 'oppFtRate',
      offenseVal: att.metrics.ftRate,
      defenseVal: def.metrics.oppFtRate,
      offenseRank: att.ranks.ftRate,
      defenseRank: def.ranks.oppFtRate,
      offensePolarity: METRIC_POLARITY.ftRate,
      defensePolarity: METRIC_POLARITY.oppFtRate,
      leagueAvg: avg.ftRate,
      verdict: buildFactorVerdict('ftr', attTag, defTag, att.ranks.ftRate, def.ranks.oppFtRate, showPercentiles, null),
    },
  ];

  const takeaway = buildFourFactorsTakeaway(
    attTag, defTag,
    att.metrics.ortg, def.metrics.drtg,
    att.ranks.ortg, def.ranks.drtg,
    tempo.label, factors, showPercentiles
  );

  return {
    side,
    attacking: {
      entityId: attMeta.team.entityId,
      tag: attTag,
      name: attMeta.team.name,
      games: att.metrics.games,
      ortg: att.metrics.ortg,
      ortgRank: att.ranks.ortg,
      netRtg: att.metrics.netRtg,
      netRtgRank: att.ranks.netRtg,
      pace: att.metrics.pace,
      paceRank: att.ranks.pace,
      tsPct: att.metrics.tsPct,
      astPct: att.metrics.astPct,
      astToRatio: att.metrics.astToRatio,
    },
    defending: {
      entityId: defMeta.team.entityId,
      tag: defTag,
      name: defMeta.team.name,
      games: def.metrics.games,
      drtg: def.metrics.drtg,
      drtgRank: def.ranks.drtg,
      netRtg: def.metrics.netRtg,
      netRtgRank: def.ranks.netRtg,
      pace: def.metrics.pace,
      paceRank: def.ranks.pace,
      tsPct: def.metrics.tsPct,
      astPct: def.metrics.astPct,
      astToRatio: def.metrics.astToRatio,
    },
    ownNetRtg: { val: ownTeam.metrics.netRtg, rank: ownTeam.ranks.netRtg, tag: ownTag },
    oppNetRtg: { val: oppTeam.metrics.netRtg, rank: oppTeam.ranks.netRtg, tag: oppTag },
    ownPace: { val: ownPaceVal, rank: ownTeam.ranks.pace, tag: ownTag },
    oppPace: { val: oppPaceVal, rank: oppTeam.ranks.pace, tag: oppTag },
    paceNote,
    tempoLabel: tempo.label,
    tempoDetail: tempo.detail,
    takeaway,
    leagueAvg: { ortg: avg.ortg, drtg: avg.drtg, pace: avg.pace },
    teamCount: analytics.teamCount,
    showPercentiles,
    smallSample: att.metrics.games < 3 || def.metrics.games < 3,
    factors,
  };
}

export interface TaleStreak {
  type: 'W' | 'L';
  count: number;
  label: string;
}

export interface TaleRow {
  id: 'ptsFor' | 'ptsAgainst' | 'offEfg' | 'allEfg';
  label: string;
  subtitle: string;
  ownVal: number | null;
  oppVal: number | null;
  ownDisplay: string;
  oppDisplay: string;
  ownWidthPct: number;
  oppWidthPct: number;
  winner: 'own' | 'opp' | null;
  lowerBetter: boolean;
}

export interface TaleShotMix {
  hasData: boolean;
  paintPct: number;
  midPct: number;
  threePct: number;
}

export interface TaleSideSummary {
  tag: string;
  name: string;
  scoredGames: number;
  recordLabel: string | null;
  recentForm: Array<'W' | 'L'>;
  streak: TaleStreak | null;
  margin: number | null;
  shotMix: TaleShotMix;
}

export interface TaleGlanceSegment {
  text: string;
  emphasis?: 'strong' | 'own' | 'opp' | 'win' | 'loss';
}

export interface TaleOfTheTape {
  own: TaleSideSummary;
  opp: TaleSideSummary;
  rows: TaleRow[];
  atAGlance: TaleGlanceSegment[] | null;
}

function fmtSigned(val: number): string {
  const fixed = Math.abs(val).toFixed(1);
  if (val > 0.04) return `+${fixed}`;
  if (val < -0.04) return `-${fixed}`;
  return '0.0';
}

function computeTrailingStreak(form: Array<'W' | 'L'>): TaleStreak | null {
  if (form.length < 3) return null;
  const last = form[form.length - 1];
  let count = 0;
  for (let i = form.length - 1; i >= 0; i--) {
    if (form[i] !== last) break;
    count++;
  }
  return count >= 3 ? { type: last, count, label: `${last}${count}` } : null;
}

function computeShotMix(offense: ShotProfile): TaleShotMix {
  if (!offense.attempts) {
    return { hasData: false, paintPct: 0, midPct: 0, threePct: 0 };
  }
  const paintPct = Math.round(offense.regions.paint.share * 100);
  const midPct = Math.min(Math.round(offense.regions.mid.share * 100), Math.max(0, 100 - paintPct));
  const threePct = Math.max(0, 100 - paintPct - midPct);
  return { hasData: true, paintPct, midPct, threePct };
}

function makeTaleRow(
  id: TaleRow['id'],
  label: string,
  subtitle: string,
  ownVal: number | null,
  oppVal: number | null,
  format: (v: number) => string,
  lowerBetter: boolean,
  tieThreshold: number
): TaleRow {
  const ownDisplay = ownVal != null ? format(ownVal) : '—';
  const oppDisplay = oppVal != null ? format(oppVal) : '—';
  let ownWidthPct = 0;
  let oppWidthPct = 0;
  let winner: 'own' | 'opp' | null = null;

  if (ownVal != null && oppVal != null) {
    const maxVal = Math.max(ownVal, oppVal, 1);
    ownWidthPct = Math.max(18, Math.round((ownVal / maxVal) * 100));
    oppWidthPct = Math.max(18, Math.round((oppVal / maxVal) * 100));
    const diff = ownVal - oppVal;
    if (Math.abs(diff) >= tieThreshold) {
      winner = lowerBetter ? (diff < 0 ? 'own' : 'opp') : (diff > 0 ? 'own' : 'opp');
    }
  } else if (ownVal != null) {
    ownWidthPct = 100;
  } else if (oppVal != null) {
    oppWidthPct = 100;
  }

  return {
    id,
    label,
    subtitle,
    ownVal,
    oppVal,
    ownDisplay,
    oppDisplay,
    ownWidthPct,
    oppWidthPct,
    winner,
    lowerBetter,
  };
}

function joinSegmentPhrases(phrases: TaleGlanceSegment[][]): TaleGlanceSegment[] {
  const out: TaleGlanceSegment[] = [];
  phrases.forEach((phrase, idx) => {
    if (idx > 0) {
      if (phrases.length === 2) out.push({ text: ' and ' });
      else if (idx === phrases.length - 1) out.push({ text: ', and ' });
      else out.push({ text: ', ' });
    }
    out.push(...phrase);
  });
  return out;
}

interface SideGlanceSignals {
  side: 'own' | 'opp';
  tag: string;
  streak: TaleStreak | null;
  offTraits: TaleGlanceSegment[][];
  defVerb: TaleGlanceSegment[] | null;
  defNoun: TaleGlanceSegment[] | null;
  mixVerb: TaleGlanceSegment[] | null;
}

function buildSideClause(
  s: SideGlanceSignals,
  isSecond: boolean,
  otherHadWinStreak: boolean,
  allowMixOnly: boolean
): TaleGlanceSegment[] | null {
  const hasWinStreak = s.streak?.type === 'W';
  const hasLossStreak = s.streak?.type === 'L';

  if (hasWinStreak && s.streak) {
    const out: TaleGlanceSegment[] = [
      { text: isSecond && otherHadWinStreak ? `${s.tag} also brings a ` : `${s.tag} enters on a ` },
      { text: `${s.streak.count}-game win streak`, emphasis: 'win' },
    ];
    const nounExtras = [...s.offTraits, ...(s.defNoun ? [s.defNoun] : [])];
    if (nounExtras.length > 0) {
      out.push({ text: ' with ' }, ...joinSegmentPhrases(nounExtras));
    } else if (s.defVerb) {
      out.push({ text: ' and ' }, ...s.defVerb);
    } else if (s.mixVerb) {
      out.push({ text: ' and ' }, ...s.mixVerb);
    }
    return out;
  }

  if (s.offTraits.length > 0) {
    const nounExtras = [...s.offTraits, ...(s.defNoun ? [s.defNoun] : [])];
    const out: TaleGlanceSegment[] = [
      { text: `${s.tag} brings ` },
      ...joinSegmentPhrases(nounExtras),
    ];
    if (hasLossStreak && s.streak && nounExtras.length === 1) {
      out.push({ text: ' despite dropping ' }, { text: `${s.streak.count} straight`, emphasis: 'loss' });
    }
    return out;
  }

  if (s.defVerb) {
    const out: TaleGlanceSegment[] = [{ text: `${s.tag} ` }, ...s.defVerb];
    if (s.mixVerb) {
      out.push({ text: ' and ' }, ...s.mixVerb);
    } else if (hasLossStreak && s.streak) {
      out.push({ text: ' despite dropping ' }, { text: `${s.streak.count} straight`, emphasis: 'loss' });
    }
    return out;
  }

  if (hasLossStreak && s.streak) {
    return [
      { text: `${s.tag} has dropped ` },
      { text: `${s.streak.count} straight`, emphasis: 'loss' },
    ];
  }

  if (allowMixOnly && s.mixVerb) {
    return [{ text: `${s.tag} ` }, ...s.mixVerb];
  }

  return null;
}

function buildAtAGlance(
  own: MatchupTeam,
  opp: MatchupTeam,
  ownSide: TaleSideSummary,
  oppSide: TaleSideSummary
): TaleGlanceSegment[] | null {
  const hasScoring =
    own.record.scoredGames >= 2 &&
    opp.record.scoredGames >= 2 &&
    own.record.ptsFor != null &&
    opp.record.ptsFor != null &&
    own.record.ptsAgainst != null &&
    opp.record.ptsAgainst != null;
  const hasShooting =
    own.offense.attempts >= 40 &&
    opp.offense.attempts >= 40 &&
    own.offense.efgPct != null &&
    opp.offense.efgPct != null;
  const hasDefense =
    own.allowed.attempts >= 40 &&
    opp.allowed.attempts >= 40 &&
    own.allowed.efgPct != null &&
    opp.allowed.efgPct != null;

  const ownSig: SideGlanceSignals = {
    side: 'own',
    tag: ownSide.tag,
    streak: ownSide.streak,
    offTraits: [],
    defVerb: null,
    defNoun: null,
    mixVerb: null,
  };
  const oppSig: SideGlanceSignals = {
    side: 'opp',
    tag: oppSide.tag,
    streak: oppSide.streak,
    offTraits: [],
    defVerb: null,
    defNoun: null,
    mixVerb: null,
  };

  if (hasScoring) {
    const ownPts = own.record.ptsFor!;
    const oppPts = opp.record.ptsFor!;
    const ownMargin = ownSide.margin!;
    const oppMargin = oppSide.margin!;
    const ptsGap = ownPts - oppPts;
    const marginGap = ownMargin - oppMargin;

    if (Math.abs(ptsGap) >= 3.0) {
      const target = ptsGap > 0 ? ownSig : oppSig;
      const winPts = ptsGap > 0 ? ownPts : oppPts;
      const losePts = ptsGap > 0 ? oppPts : ownPts;
      const winMargin = ptsGap > 0 ? ownMargin : oppMargin;
      const loseMargin = ptsGap > 0 ? oppMargin : ownMargin;
      if (winMargin > 0 && winMargin >= loseMargin + 2.0) {
        target.offTraits.push([{ text: `higher scoring (${fmtSigned(winMargin)} avg margin)` }]);
      } else {
        target.offTraits.push([{ text: `higher scoring (${winPts.toFixed(1)} vs ${losePts.toFixed(1)} pts/g)` }]);
      }
    } else if (Math.abs(marginGap) >= 5.0) {
      const target = marginGap > 0 ? ownSig : oppSig;
      const winMargin = marginGap > 0 ? ownMargin : oppMargin;
      const loseMargin = marginGap > 0 ? oppMargin : ownMargin;
      if (winMargin > 0) {
        target.offTraits.push([{ text: `a ${fmtSigned(winMargin)} avg margin (vs ${fmtSigned(loseMargin)})` }]);
      }
    }
  }

  if (hasShooting) {
    const ownEfg = own.offense.efgPct!;
    const oppEfg = opp.offense.efgPct!;
    const efgGap = ownEfg - oppEfg;
    if (Math.abs(efgGap) >= 2.5) {
      const target = efgGap > 0 ? ownSig : oppSig;
      const winEfg = efgGap > 0 ? ownEfg : oppEfg;
      const loseEfg = efgGap > 0 ? oppEfg : ownEfg;
      if (target.offTraits.length > 0) {
        target.offTraits.push([{ text: 'hotter shooting' }]);
      } else {
        target.offTraits.push([
          { text: 'hotter shooting (' },
          { text: `${winEfg.toFixed(1)}%`, emphasis: target.side },
          { text: ` vs ${loseEfg.toFixed(1)}%)` },
        ]);
      }
    }

    if (ownSide.shotMix.threePct >= 44 && ownSide.shotMix.threePct - oppSide.shotMix.threePct >= 4) {
      ownSig.mixVerb = [{ text: `takes ${ownSide.shotMix.threePct}% threes` }];
    } else if (ownSide.shotMix.paintPct >= 56 && ownSide.shotMix.paintPct - oppSide.shotMix.paintPct >= 5) {
      ownSig.mixVerb = [{ text: `takes ${ownSide.shotMix.paintPct}% of its shots in the paint` }];
    }

    if (oppSide.shotMix.threePct >= 44 && oppSide.shotMix.threePct - ownSide.shotMix.threePct >= 4) {
      oppSig.mixVerb = [{ text: `takes ${oppSide.shotMix.threePct}% threes` }];
    } else if (oppSide.shotMix.paintPct >= 56 && oppSide.shotMix.paintPct - ownSide.shotMix.paintPct >= 5) {
      oppSig.mixVerb = [{ text: `takes ${oppSide.shotMix.paintPct}% of its shots in the paint` }];
    }
  }

  if (hasDefense && Math.abs(own.allowed.efgPct! - opp.allowed.efgPct!) >= 2.0) {
    const ownBetter = own.allowed.efgPct! < opp.allowed.efgPct!;
    const target = ownBetter ? ownSig : oppSig;
    const lowEfg = ownBetter ? own.allowed.efgPct! : opp.allowed.efgPct!;
    const highEfg = ownBetter ? opp.allowed.efgPct! : own.allowed.efgPct!;
    target.defVerb = [
      { text: 'holds opponents to tougher shooting (' },
      { text: `${lowEfg.toFixed(1)}%`, emphasis: target.side },
      { text: ` vs ${highEfg.toFixed(1)}%)` },
    ];
    target.defNoun = [
      { text: 'tougher shot defense (' },
      { text: `${lowEfg.toFixed(1)}%`, emphasis: target.side },
      { text: ` vs ${highEfg.toFixed(1)}%)` },
    ];
  } else if (hasScoring && Math.abs(own.record.ptsAgainst! - opp.record.ptsAgainst!) >= 3.5) {
    const ownBetter = own.record.ptsAgainst! < opp.record.ptsAgainst!;
    const target = ownBetter ? ownSig : oppSig;
    const lowAg = ownBetter ? own.record.ptsAgainst! : opp.record.ptsAgainst!;
    const highAg = ownBetter ? opp.record.ptsAgainst! : own.record.ptsAgainst!;
    target.defVerb = [
      { text: 'allows fewer points (' },
      { text: lowAg.toFixed(1), emphasis: target.side },
      { text: ` vs ${highAg.toFixed(1)}/game)` },
    ];
    target.defNoun = [
      { text: 'stingier defense (' },
      { text: lowAg.toFixed(1), emphasis: target.side },
      { text: ` vs ${highAg.toFixed(1)}/game)` },
    ];
  }

  const signalWeight = (s: SideGlanceSignals) =>
    (s.streak?.type === 'W' ? 3 : 0) +
    s.offTraits.length * 2 +
    (s.defVerb ? 2 : 0) +
    (s.streak?.type === 'L' ? 1 : 0);

  const ownW = signalWeight(ownSig);
  const oppW = signalWeight(oppSig);

  if (ownW === 0 && oppW === 0) {
    if (!hasScoring || !hasShooting) return null;
    const ptsGap = Math.abs(own.record.ptsFor! - opp.record.ptsFor!);
    const efgGap = Math.abs(own.offense.efgPct! - opp.offense.efgPct!);
    const base: TaleGlanceSegment[] =
      ptsGap < 0.1 && efgGap < 0.1
        ? [{ text: 'Evenly matched on paper across scoring and shooting' }]
        : ptsGap < 0.1
          ? [{ text: `Evenly matched on paper — tied in scoring and within ${efgGap.toFixed(1)}% in effective FG%` }]
          : efgGap < 0.1
            ? [{ text: `Evenly matched on paper — within ${ptsGap.toFixed(1)} pts/game in scoring and tied in effective FG%` }]
            : [{ text: `Closely matched on paper — within ${ptsGap.toFixed(1)} pts/game in scoring and ${efgGap.toFixed(1)}% in effective FG%` }];
    const mixSide = ownSig.mixVerb ? ownSig : oppSig.mixVerb ? oppSig : null;
    if (mixSide?.mixVerb) {
      base.push({ text: `; ${mixSide.tag} ` }, ...mixSide.mixVerb);
    }
    base.push({ text: '.' });
    return base;
  }

  const [first, second] = oppW > ownW ? [oppSig, ownSig] : [ownSig, oppSig];
  const firstClause = buildSideClause(first, false, false, false);
  const secondClause = buildSideClause(
    second,
    true,
    first.streak?.type === 'W',
    firstClause != null
  );

  if (!firstClause && !secondClause) return null;
  const result: TaleGlanceSegment[] = [];
  if (firstClause) result.push(...firstClause);
  if (firstClause && secondClause) result.push({ text: '; ' });
  if (secondClause) result.push(...secondClause);
  result.push({ text: '.' });
  return result;
}

/** Build the Direction C "Pre-game Tale of the Tape" comparison data from the active pre-cutoff window. */
export function buildTaleOfTheTape(own: MatchupTeam, opp: MatchupTeam): TaleOfTheTape {
  const ownMargin =
    own.record.ptsFor != null && own.record.ptsAgainst != null
      ? own.record.ptsFor - own.record.ptsAgainst
      : null;
  const oppMargin =
    opp.record.ptsFor != null && opp.record.ptsAgainst != null
      ? opp.record.ptsFor - opp.record.ptsAgainst
      : null;

  const ownSide: TaleSideSummary = {
    tag: tag(own),
    name: own.team.name,
    scoredGames: own.record.scoredGames,
    recordLabel: own.record.scoredGames > 0 ? `${own.record.wins}–${own.record.losses}` : null,
    recentForm: own.record.form.slice(-5),
    streak: computeTrailingStreak(own.record.form),
    margin: ownMargin,
    shotMix: computeShotMix(own.offense),
  };

  const oppSide: TaleSideSummary = {
    tag: tag(opp),
    name: opp.team.name,
    scoredGames: opp.record.scoredGames,
    recordLabel: opp.record.scoredGames > 0 ? `${opp.record.wins}–${opp.record.losses}` : null,
    recentForm: opp.record.form.slice(-5),
    streak: computeTrailingStreak(opp.record.form),
    margin: oppMargin,
    shotMix: computeShotMix(opp.offense),
  };

  const ptsSubtitle =
    ownMargin != null && oppMargin != null
      ? `avg margin ${fmtSigned(ownMargin)} vs ${fmtSigned(oppMargin)}`
      : 'per game';

  const rows: TaleRow[] = [
    makeTaleRow(
      'ptsFor',
      'Points / game',
      ptsSubtitle,
      own.record.ptsFor,
      opp.record.ptsFor,
      (v) => v.toFixed(1),
      false,
      0.2
    ),
    makeTaleRow(
      'ptsAgainst',
      'Points allowed',
      'per game · lower is better',
      own.record.ptsAgainst,
      opp.record.ptsAgainst,
      (v) => v.toFixed(1),
      true,
      0.2
    ),
    makeTaleRow(
      'offEfg',
      'Team shooting',
      'effective FG% · 3s = 1.5×',
      own.offense.attempts > 0 ? own.offense.efgPct : null,
      opp.offense.attempts > 0 ? opp.offense.efgPct : null,
      (v) => `${v.toFixed(1)}%`,
      false,
      0.4
    ),
    makeTaleRow(
      'allEfg',
      'Shot defense',
      'opp. effective FG% · lower is better',
      own.allowed.attempts > 0 ? own.allowed.efgPct : null,
      opp.allowed.attempts > 0 ? opp.allowed.efgPct : null,
      (v) => `${v.toFixed(1)}%`,
      true,
      0.4
    ),
  ];

  return {
    own: ownSide,
    opp: oppSide,
    rows,
    atAGlance: buildAtAGlance(own, opp, ownSide, oppSide),
  };
}

export interface TopShootersResult {
  players: PlayerThreat[];
  qualified: boolean;
}

/**
 * Select up to 5 top field-goal scorers for the side-by-side shot chart gallery.
 * Uses qualified threats when matchup evidence is met; otherwise falls back to
 * observed scorers with >= 1 mapped attempt and marks `qualified: false`.
 */
export function selectTopFiveShooters(team: MatchupTeam): TopShootersResult {
  const qualified = qualifiedThreats(team, 5);
  if (qualified.length > 0) {
    return { players: qualified, qualified: true };
  }
  const observed = team.players.filter((p) => p.profile.attempts > 0).slice(0, 5);
  return { players: observed, qualified: false };
}
