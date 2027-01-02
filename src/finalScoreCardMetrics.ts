import {
  formatPeriodShort,
  formatShortPlayerName,
  isGameFinished,
  isGameLive,
  normalizeTeamGlowColor,
  parseMinutesToSeconds,
} from './api';
import type { AppLanguage } from './i18n';
import { extractNormalizedShots } from './seasonShots';
import type { NormalizedShot } from './shotZones';
import { computeGameAdvancedStats } from './teamAnalytics';
import type {
  Competitor,
  FixtureDetailData,
  FixtureSummary,
  PlayByPlayEvent,
  PlayerBoxRow,
  StandingRow,
} from './types';

export interface FinalScoreTeamSide {
  entityId: string;
  name: string;
  shortName: string;
  code: string;
  logo: string | null;
  color: string;
  score: number;
  record: string | null;
  isHome: boolean;
  isWinner: boolean;
  quarterScores: number[];
}

export interface FinalScoreQuarterCol {
  periodId: number;
  label: string;
  topScore: number;
  bottomScore: number;
}

export interface FinalScoreFlowSample {
  t: number; // elapsed seconds
  margin: number; // topSide score minus bottomSide score
  topScore: number;
  bottomScore: number;
  periodId: number;
}

export interface FinalScoreFlow {
  samples: FinalScoreFlowSample[];
  totalDuration: number;
  periodEndTimes: number[];
  periodLabels: string[];
  maxTopLead: number;
  maxTopLeadT: number;
  maxBottomLead: number;
  maxBottomLeadT: number;
  leadChanges: number;
  ties: number;
}

export interface FinalScoreMvp {
  personId: string;
  name: string;
  shortName: string;
  bib: string;
  teamCode: string;
  teamColor: string;
  portraitUrl: string | null;
  points: number;
  rebounds: number;
  assists: number;
  efficiency: number | null;
  shots: NormalizedShot[];
}

export interface FinalScoreFourFactorRow {
  key: 'efg' | 'tov' | 'orb' | 'ftr';
  label: string;
  topValue: number;
  bottomValue: number;
  topDisplay: string;
  bottomDisplay: string;
  topBetter: boolean;
}

export interface FinalScoreCardData {
  leagueName: string;
  dateLabel: string;
  statusPill: string;
  isFinished: boolean;
  isLive: boolean;
  livePeriodLabel: string | null;
  venue: string | null;
  /** Winner appears first (top row) when finished; home appears first on tie/live */
  topTeam: FinalScoreTeamSide;
  bottomTeam: FinalScoreTeamSide;
  homeCode: string;
  awayCode: string;
  quarters: FinalScoreQuarterCol[];
  flow: FinalScoreFlow | null;
  mvp: FinalScoreMvp | null;
  fourFactors: FinalScoreFourFactorRow[];
}

export interface BuildFinalScoreCardInput {
  detail?: FixtureDetailData | null;
  summary?: FixtureSummary | null;
  pbpDetail?: FixtureDetailData | null;
  standingsByEntity?: Record<string, StandingRow>;
  leagueName?: string;
  lang?: AppLanguage;
}

function formatEditorialDate(
  iso: string | null | undefined,
  lang: AppLanguage
): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (lang === 'de') {
    const weekday = d
      .toLocaleDateString('de-AT', { weekday: 'long' })
      .toUpperCase();
    const day = d.getDate();
    const month = d
      .toLocaleDateString('de-AT', { month: 'short' })
      .replace(/\.$/, '')
      .toUpperCase();
    return `${weekday}, ${day}. ${month}.`;
  }
  const weekday = d
    .toLocaleDateString('en-US', { weekday: 'long' })
    .toUpperCase();
  const month = d
    .toLocaleDateString('en-US', { month: 'short' })
    .toUpperCase();
  const day = d.getDate();
  return `${weekday}, ${month} ${day}`;
}

function compactClubDisplayName(name: string): string {
  const cleaned = name.trim();
  if (cleaned.length <= 22) return cleaned;
  // Trim common long Austrian sponsor prefixes when display space is tight
  const stripped = cleaned
    .replace(/^(UNGER STEEL|Raiffeisen|HEFTE HELFEN|Hefte Helfen|COLDAMARIS|druck\.at|BK Karbon-X|BOSCO|CITIES|SKN)\s+/i, '')
    .trim();
  return stripped.length >= 6 ? stripped : cleaned;
}

function pickGameMvp(
  detail: FixtureDetailData | null | undefined,
  winnerTeam: FinalScoreTeamSide,
  loserTeam: FinalScoreTeamSide,
  allShots: NormalizedShot[]
): FinalScoreMvp | null {
  const statsRoot =
    detail?.statistics?.data?.advanced || detail?.statistics?.data?.base;
  if (!statsRoot) return null;

  const homeRows = statsRoot.home?.persons?.[0]?.rows || [];
  const awayRows = statsRoot.away?.persons?.[0]?.rows || [];
  const winnerRows = winnerTeam.isHome ? homeRows : awayRows;
  const loserRows = winnerTeam.isHome ? awayRows : homeRows;

  const scoreCandidate = (row: PlayerBoxRow): number => {
    if (row.participated === false) return -999;
    const s = row.statistics || {};
    const eff = s.efficiency != null ? Number(s.efficiency) : null;
    const pts = Number(s.points ?? 0);
    const reb = Number(s.rebounds ?? 0);
    const ast = Number(s.assists ?? 0);
    if (eff != null && Number.isFinite(eff)) {
      return eff * 10 + pts * 1.2 + reb * 0.3 + ast * 0.4;
    }
    return pts * 10 + reb * 3 + ast * 4;
  };

  const pickBest = (rows: PlayerBoxRow[]): PlayerBoxRow | null => {
    const eligible = rows.filter(
      (r) =>
        r.participated !== false &&
        ((r.statistics?.points ?? 0) > 0 ||
          (r.statistics?.rebounds ?? 0) > 0 ||
          (r.statistics?.assists ?? 0) > 0)
    );
    if (!eligible.length) return null;
    return [...eligible].sort((a, b) => scoreCandidate(b) - scoreCandidate(a))[0];
  };

  let chosenRow = pickBest(winnerRows);
  let chosenTeam = winnerTeam;
  if (!chosenRow) {
    chosenRow = pickBest(loserRows);
    chosenTeam = loserTeam;
  }
  if (!chosenRow) return null;

  const s = chosenRow.statistics || {};
  const playerShots = allShots.filter((sh) => sh.personId === chosenRow!.personId);

  return {
    personId: chosenRow.personId,
    name: chosenRow.personName,
    shortName: formatShortPlayerName(chosenRow.personName),
    bib: chosenRow.bib || '',
    teamCode: chosenTeam.code,
    teamColor: chosenTeam.color,
    portraitUrl: chosenRow.personImage || null,
    points: Number(s.points ?? 0),
    rebounds: Number(s.rebounds ?? 0),
    assists: Number(s.assists ?? 0),
    efficiency:
      s.efficiency != null && Number.isFinite(Number(s.efficiency))
        ? Number(s.efficiency)
        : null,
    shots: playerShots,
  };
}

function buildFinalScoreFlow(
  pbpDetail: FixtureDetailData | null | undefined,
  topTeamId: string,
  bottomTeamId: string
): FinalScoreFlow | null {
  const periods = pbpDetail?.periodData || [];
  if (!periods.length) return null;

  const regPeriods = pbpDetail?.fixture?.profile?.numberOfPeriods || 4;
  const regLen = pbpDetail?.fixture?.profile?.periodLength || 10;
  const otLen = pbpDetail?.fixture?.profile?.overtimeLength || 5;

  const samples: FinalScoreFlowSample[] = [
    { t: 0, margin: 0, topScore: 0, bottomScore: 0, periodId: 1 },
  ];
  const periodEndTimes: number[] = [];
  const periodLabels: string[] = [];

  let cursorSec = 0;
  let lastTop = 0;
  let lastBottom = 0;
  let lastSign = 0;
  let maxTopLead = 0;
  let maxTopLeadT = 0;
  let maxBottomLead = 0;
  let maxBottomLeadT = 0;
  let leadChanges = 0;
  let ties = 0;
  let sawAnyScore = false;

  for (const p of periods) {
    const events = (p.events || []) as PlayByPlayEvent[];
    if (!p.started && events.length === 0) continue;

    const isOt = Boolean(p.isOvertime || p.periodId > regPeriods);
    const durSec = (p.durationMinutes || (isOt ? otLen : regLen)) * 60;
    const startSec =
      p.elapsedMinutesBeforePeriod != null
        ? p.elapsedMinutesBeforePeriod * 60
        : cursorSec;
    const endSec = startSec + durSec;
    periodEndTimes.push(endSec);
    periodLabels.push(formatPeriodShort(p.periodId));

    for (const ev of events) {
      if (!ev.scores) continue;
      const ts = ev.scores[topTeamId];
      const bs = ev.scores[bottomTeamId];
      if (ts == null || bs == null) continue;
      sawAnyScore = true;

      if (ts === lastTop && bs === lastBottom) continue;

      const remSec = parseMinutesToSeconds(ev.clock);
      const elapsedInP = Math.max(0, Math.min(durSec, durSec - remSec));
      const t = startSec + elapsedInP;
      const margin = ts - bs;

      samples.push({
        t,
        margin,
        topScore: ts,
        bottomScore: bs,
        periodId: p.periodId,
      });

      if (margin > maxTopLead) {
        maxTopLead = margin;
        maxTopLeadT = t;
      }
      if (-margin > maxBottomLead) {
        maxBottomLead = -margin;
        maxBottomLeadT = t;
      }

      const sign = margin > 0 ? 1 : margin < 0 ? -1 : 0;
      if (sign === 0 && lastSign !== 0) {
        ties += 1;
      } else if (sign !== 0 && lastSign !== 0 && sign !== lastSign) {
        leadChanges += 1;
      }
      if (sign !== 0) lastSign = sign;

      lastTop = ts;
      lastBottom = bs;
    }

    if (endSec > cursorSec) cursorSec = endSec;
  }

  if (!sawAnyScore || samples.length < 2) return null;

  const totalDuration = Math.max(2400, cursorSec);
  const last = samples[samples.length - 1];
  if (last.t < totalDuration) {
    samples.push({ ...last, t: totalDuration });
  }

  return {
    samples,
    totalDuration,
    periodEndTimes,
    periodLabels,
    maxTopLead,
    maxTopLeadT,
    maxBottomLead,
    maxBottomLeadT,
    leadChanges,
    ties,
  };
}

export function buildFinalScoreCardData(
  input: BuildFinalScoreCardInput
): FinalScoreCardData | null {
  const {
    detail,
    summary,
    pbpDetail,
    standingsByEntity = {},
    leagueName,
    lang = 'de',
  } = input;

  const source = detail?.fixture || summary;
  if (!source || !source.competitors?.length) return null;

  const home: Competitor | undefined =
    source.competitors.find((c) => c.isHome) || source.competitors[0];
  const away: Competitor | undefined =
    source.competitors.find((c) => !c.isHome) || source.competitors[1];
  if (!home || !away) return null;

  const statusValue = detail ? detail.fixture.status : summary?.status?.value;
  const finished = isGameFinished(statusValue);
  const live = isGameLive(statusValue);

  const homeScore = home.score != null ? Number(home.score) : 0;
  const awayScore = away.score != null ? Number(away.score) : 0;
  const periodData = detail?.periodData || [];

  const makeSide = (c: Competitor, isHome: boolean): FinalScoreTeamSide => {
    const sc = c.score != null ? Number(c.score) : 0;
    const otherSc = isHome ? awayScore : homeScore;
    const st = standingsByEntity[c.entityId];
    return {
      entityId: c.entityId,
      name: c.name,
      shortName: compactClubDisplayName(c.name),
      code: c.code || c.name.slice(0, 3).toUpperCase(),
      logo: c.logo || null,
      color: normalizeTeamGlowColor(
        c.colors?.primary,
        isHome ? '#22c55e' : '#ef4444'
      ),
      score: sc,
      record: st ? `${st.results.wins}-${st.results.losses}` : null,
      isHome,
      isWinner: finished && sc > otherSc,
      quarterScores: periodData.map((p) => Number(p.teamScore?.[c.entityId] ?? 0)),
    };
  };

  const homeSide = makeSide(home, true);
  const awaySide = makeSide(away, false);

  // Winner goes on top when the game is finished (matching the gallery showcase)
  const swapOrder = finished && awaySide.score > homeSide.score;
  const topTeam = swapOrder ? awaySide : homeSide;
  const bottomTeam = swapOrder ? homeSide : awaySide;

  const quarters: FinalScoreQuarterCol[] = periodData
    .filter((p) => p.started !== false || p.ended || p.teamScore != null)
    .map((p) => ({
      periodId: p.periodId,
      label: formatPeriodShort(p.periodId),
      topScore: Number(p.teamScore?.[topTeam.entityId] ?? 0),
      bottomScore: Number(p.teamScore?.[bottomTeam.entityId] ?? 0),
    }));

  const currentPeriod =
    periodData.find((p) => p.started && !p.ended) ||
    periodData[periodData.length - 1];
  const livePeriodLabel =
    live && currentPeriod ? formatPeriodShort(currentPeriod.periodId) : null;

  const compName =
    detail?.fixture.competitionName ||
    detail?.banner?.competition?.name ||
    leagueName ||
    'Basketball Austria';

  const statusPill = live
    ? `LIVE${livePeriodLabel ? ` · ${livePeriodLabel}` : ''}`
    : finished
    ? lang === 'de'
      ? 'ENDERGEBNIS'
      : 'FINAL SCORE'
    : lang === 'de'
    ? 'SPIELTAG'
    : 'GAMEDAY';

  const dateLabel = formatEditorialDate(
    source.startTimeLocal || source.startTimeUTC,
    lang
  );

  const allShots = pbpDetail ? extractNormalizedShots(pbpDetail) : [];
  const mvp = pickGameMvp(detail, topTeam, bottomTeam, allShots);
  const flow = buildFinalScoreFlow(pbpDetail, topTeam.entityId, bottomTeam.entityId);

  const fourFactors: FinalScoreFourFactorRow[] = [];
  if (detail) {
    const adv = computeGameAdvancedStats(detail);
    if (adv) {
      const topAdv = topTeam.isHome ? adv.home : adv.away;
      const botAdv = topTeam.isHome ? adv.away : adv.home;

      const push = (
        key: FinalScoreFourFactorRow['key'],
        label: string,
        tv: number | null,
        bv: number | null,
        lowerBetter = false
      ) => {
        if (tv == null || bv == null) return;
        fourFactors.push({
          key,
          label,
          topValue: tv,
          bottomValue: bv,
          topDisplay: `${tv.toFixed(1)}%`,
          bottomDisplay: `${bv.toFixed(1)}%`,
          topBetter: lowerBetter ? tv < bv : tv > bv,
        });
      };

      push('efg', 'eFG%', topAdv.efgPct, botAdv.efgPct, false);
      push('orb', 'ORB%', topAdv.orbPct, botAdv.orbPct, false);
      push('tov', 'TOV%', topAdv.tovPct, botAdv.tovPct, true);
      push('ftr', 'FTr', topAdv.ftRate, botAdv.ftRate, false);
    }
  }

  return {
    leagueName: compName,
    dateLabel,
    statusPill,
    isFinished: finished,
    isLive: live,
    livePeriodLabel,
    venue: source.venue || null,
    topTeam,
    bottomTeam,
    homeCode: homeSide.code,
    awayCode: awaySide.code,
    quarters,
    flow,
    mvp,
    fourFactors,
  };
}
