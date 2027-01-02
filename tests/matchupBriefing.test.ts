import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMatchupBrief, buildMatchupFourFactors, buildTaleOfTheTape, leadingRange, selectTopFiveShooters,
} from '../src/matchupBriefing.ts';
import { aggregateMatchupTeam, summarizeShots, type MatchupTeam } from '../src/matchupScouting.ts';
import { FIBA_ZONES, type LeagueBaselineSnapshot, type NormalizedShot, type TeamSeasonBoxTotals, type ZoneId } from '../src/shotZones.ts';
import { computeLeagueTeamAnalytics } from '../src/teamAnalytics.ts';

function team(id: string, range: 'three' | 'paint', games = 5): MatchupTeam {
  const t = aggregateMatchupTeam({entityId:id, name:id, code:id, isHome:false}, []);
  const shots: NormalizedShot[] = Array.from({length:40}, (_,i)=>({
    eventId: id+i, entityId:id, personId:id+'-scorer', name:id+' scorer', periodId:1, made:i%2===0,
    isThree:range==='three', svgX:75, svgY:range==='three'?120:16,
  }));
  const prof=summarizeShots(shots);
  return {...t, tracked:games, eligible:5, offense:prof, allowed:prof, players:[{id:id+'-scorer',name:id+' scorer',games,shots,profile:prof}]};
}
test('first read uses opposite personnel and exact offense/allowance directions with signal badges',()=>{
  const own=team('OWN','paint'), opp=team('OPP','three');
  own.allowed=opp.offense; opp.allowed=own.offense;
  const {keys}=buildMatchupBrief(own,opp);
  assert.deepEqual(keys.map(k=>k.action),['person','defend','attack']);
  assert.equal(keys[0].badge,'Top scorer');
  assert.equal(keys[0].player?.id,'OPP-scorer');
  assert.equal(keys[0].chips[0].label,'FG pts/G');
  assert.equal(keys[1].area,'three');
  assert.equal(keys[1].tacticalZone,'arc_three');
  assert.equal(keys[1].tone,'hot');
  assert.equal(keys[1].badge,'High alert');
  assert.equal(keys[2].area,'paint');
  assert.equal(keys[2].badge,'High volume');
  assert.match(keys[0].title,/OPP scorer/);
  assert.match(keys[1].body,/OPP makes 50%.*three-point range.*opponents make 50%.*OWN/);
  assert.match(keys[2].body,/paint.*100%.*OWN.*OPP/);
  assert.match(buildMatchupBrief(opp,own).keys[0].title,/OWN scorer/);
});
test('withholds unsupported keys instead of padding the brief',()=>{
  const own=team('OWN','paint'), opp=team('OPP','three');
  assert.deepEqual(buildMatchupBrief(own,opp).keys.map(k=>k.action),['person']);
  assert.deepEqual(buildMatchupBrief(own,{...opp,tracked:1}).keys,[]);
});
test('tied player volume does not claim one preferred area',()=>{
  const a=team('A','paint'), b=team('B','three'), p=b.players[0];
  const shots=[...p.shots,...a.players[0].shots];
  const tied={...p,shots,profile:summarizeShots(shots)};
  assert.equal(leadingRange(tied),null);
  const report=buildMatchupBrief(a,{...b,offense:tied.profile,players:[tied]});
  assert.equal(report.keys[0].subtitle,'Scores from everywhere');
  assert.doesNotMatch(report.keys[0].body,/came from|came in|in the paint|from three/);
});

test('distinguishes moderate volume watch from hot prime mismatch in game plan cards',()=>{
  const makePaintShots=(id:string,total:number,made:number):NormalizedShot[]=>
    Array.from({length:total},(_,i)=>({
      eventId:`${id}-${i}`,entityId:id,personId:`${id}-p`,name:`${id} scorer`,
      periodId:1,made:i<made,isThree:false,svgX:75,svgY:18,
    }));
  const gmuOff=makePaintShots('GMU',50,30); // 60% FG = 1.20 PPS
  const gmuAll=makePaintShots('OPP_G',50,27); // 54% FG = 1.08 PPS (near baseline)
  const bcvOff=makePaintShots('BCV',50,26); // 52% FG = 1.04 PPS (near baseline)
  const bcvAll=makePaintShots('OPP_B',50,35); // 70% FG = 1.40 PPS (hot mismatch)

  const gmu:MatchupTeam={
    ...aggregateMatchupTeam({entityId:'GMU',name:'Swans',code:'GMU',isHome:true},[]),
    eligible:5,tracked:5,offenseShots:gmuOff,allowedShots:gmuAll,
    offense:summarizeShots(gmuOff),allowed:summarizeShots(gmuAll),
    players:[{id:'GMU-p',name:'GMU scorer',games:5,shots:gmuOff,profile:summarizeShots(gmuOff)}],
  };
  const bcv:MatchupTeam={
    ...aggregateMatchupTeam({entityId:'BCV',name:'Vienna',code:'BCV',isHome:false},[]),
    eligible:5,tracked:5,offenseShots:bcvOff,allowedShots:bcvAll,
    offense:summarizeShots(bcvOff),allowed:summarizeShots(bcvAll),
    players:[{id:'BCV-p',name:'BCV scorer',games:5,shots:bcvOff,profile:summarizeShots(bcvOff)}],
  };

  const {keys}=buildMatchupBrief(gmu,bcv);
  const defend=keys.find(k=>k.action==='defend')!;
  const attack=keys.find(k=>k.action==='attack')!;
  assert.equal(defend.badge,'High volume');
  assert.equal(defend.tone,'cool');
  assert.equal(defend.title,'Limit paint volume');
  assert.equal(attack.badge,'Prime mismatch');
  assert.equal(attack.tone,'hot');
  assert.equal(attack.tacticalZone,'rim');
  assert.equal(attack.focusFibaZone,'rim');
  assert.equal(attack.title,'Attack the rim');
});

test('Four Factors clashes win over neutral shot zones while yielding to prime shot mismatches', () => {
  const makePaintShots=(id:string,total:number,made:number):NormalizedShot[]=>
    Array.from({length:total},(_,i)=>({
      eventId:`${id}-${i}`,entityId:id,personId:`${id}-p`,name:`${id} scorer`,
      periodId:1,made:i<made,isThree:false,svgX:75,svgY:18,
    }));
  const gmuOff=makePaintShots('GMU',50,31); // 62% FG = 1.24 PPS at rim
  const gmuAll=makePaintShots('OPP_G',50,27); // 54% FG = 1.08 PPS (below rim floor, near paint baseline)
  const bcvOff=makePaintShots('BCV',50,26); // 52% FG = 1.04 PPS (neutral paint)
  const bcvAll=makePaintShots('OPP_B',50,36); // 72% FG = 1.44 PPS (massive rim mismatch)

  const gmu:MatchupTeam={
    ...aggregateMatchupTeam({entityId:'GMU',name:'Swans',code:'GMU',isHome:true},[]),
    eligible:5,tracked:5,offenseShots:gmuOff,allowedShots:gmuAll,
    offense:summarizeShots(gmuOff),allowed:summarizeShots(gmuAll),
    players:[{id:'GMU-p',name:'GMU scorer',games:5,shots:gmuOff,profile:summarizeShots(gmuOff)}],
  };
  const bcv:MatchupTeam={
    ...aggregateMatchupTeam({entityId:'BCV',name:'Vienna',code:'BCV',isHome:false},[]),
    eligible:5,tracked:5,offenseShots:bcvOff,allowedShots:bcvAll,
    offense:summarizeShots(bcvOff),allowed:summarizeShots(bcvAll),
    players:[{id:'BCV-p',name:'BCV scorer',games:5,shots:bcvOff,profile:summarizeShots(bcvOff)}],
  };

  // 4-team league box where BCV is #4 (turnover-prone) & GMU is #1 in forced TOVs,
  // while BCV's rim defense is still getting torched (1.44 PPS).
  const box = (tov: number, oppTov: number, orb: number, oppOrb: number, ftm: number, oppFtm: number): TeamSeasonBoxTotals => ({
    games: 5, minutes: 200,
    pts: 400, fg2m: 100, fg2a: 180, fg3m: 45, fg3a: 130,
    ftm: ftm * 5, fta: (ftm + 4) * 5, orb: orb * 5, drb: 125,
    ast: 90, stl: 35, blk: 15, tov: tov * 5, pf: 95,
    oppPts: 390, oppFg2m: 98, oppFg2a: 180, oppFg3m: 42, oppFg3a: 125,
    oppFtm: oppFtm * 5, oppFta: (oppFtm + 4) * 5, oppOrb: oppOrb * 5, oppDrb: 125, oppTov: oppTov * 5,
  });
  const emptyZones = Object.fromEntries(FIBA_ZONES.map((z) => [z.id, [0, 0]])) as Record<ZoneId, [number, number]>;
  const snap: LeagueBaselineSnapshot = {
    version: 1, leagueKey: '260', leagueSlug: 'bsl', websiteId: '260', seasonId: 'bsl-s1',
    updatedAt: '2027-01-01T00:00:00Z', gamesCount: 15, finishedGamesTotal: 15, totalShots: 1200,
    processedFixtureIds: [], zones: emptyZones, byTeam: {},
    teamBox: {
      GMU: box(10, 19, 10, 9, 14, 13),  // #1 forced TOVs
      BCV: box(19, 11, 10, 9, 14, 13),  // #4 (worst) ball security
      T3:  box(13, 14, 10, 9, 14, 13),
      T4:  box(14, 13, 10, 9, 14, 13),
    },
  };
  const analytics = computeLeagueTeamAnalytics(snap, { websiteId: '260', seasonId: 'bsl-s1' })!;
  const { keys } = buildMatchupBrief(gmu, bcv, analytics);
  const defend = keys.find((k) => k.action === 'defend')!;
  const attack = keys.find((k) => k.action === 'attack')!;
  // Defend picks Turnovers (Four Factor) instead of mediocre 1.04 vs 1.08 paint!
  assert.equal(defend.kind, 'factor');
  assert.equal(defend.factor?.id, 'turnovers');
  assert.equal(defend.title, 'Force turnovers');
  assert.match(defend.body, /turns the ball over on \d+% of possessions.*leads the league in forcing turnovers/);
  // Attack keeps the massive 1.24 vs 1.44 Rim mismatch!
  assert.equal(attack.kind, 'shot');
  assert.equal(attack.tacticalZone, 'rim');
  assert.equal(attack.title, 'Attack the rim');
});

test('buildMatchupFourFactors pairs offense vs opponent defense on both sides and honors scope', () => {
  const box = (pts: number, oppPts: number, fg2m: number, fg3m: number, tov: number, orb: number, drb: number, ftm: number, games = 5): TeamSeasonBoxTotals => ({
    games, minutes: games * 40,
    pts: pts * games, fg2m: fg2m * games, fg2a: 34 * games, fg3m: fg3m * games, fg3a: 26 * games,
    ftm: ftm * games, fta: (ftm + 4) * games, orb: orb * games, drb: drb * games,
    ast: 18 * games, stl: 7 * games, blk: 3 * games, tov: tov * games, pf: 19 * games,
    oppPts: oppPts * games, oppFg2m: 19 * games, oppFg2a: 36 * games, oppFg3m: 8 * games, oppFg3a: 25 * games,
    oppFtm: 12 * games, oppFta: 16 * games, oppOrb: 9 * games, oppDrb: 25 * games, oppTov: 13 * games,
  });
  const emptyZones = Object.fromEntries(FIBA_ZONES.map((z) => [z.id, [0, 0]])) as Record<ZoneId, [number, number]>;
  const snap: LeagueBaselineSnapshot = {
    version: 1, leagueKey: '260', leagueSlug: 'bsl', websiteId: '260', seasonId: 'bsl-s1',
    updatedAt: '2027-01-01T00:00:00Z', gamesCount: 15, finishedGamesTotal: 15, totalShots: 1200,
    processedFixtureIds: [], zones: emptyZones, byTeam: {},
    teamBox: {
      OWN: box(86, 75, 22, 10, 11, 11, 27, 12, 5),
      OPP: box(82, 80, 20, 9, 15, 9, 24, 15, 5),
      MID: box(78, 79, 19, 8, 13, 10, 25, 16, 5),
    },
  };
  const analytics = computeLeagueTeamAnalytics(snap, { websiteId: '260', seasonId: 'bsl-s1' });
  assert.ok(analytics);
  // Mismatched season must return null.
  assert.equal(computeLeagueTeamAnalytics(snap, { websiteId: '260', seasonId: 'other' }), null);

  const own = team('OWN', 'paint'), opp = team('OPP', 'three');
  const defend = buildMatchupFourFactors(analytics, own, opp, 'defend');
  assert.ok(defend);
  assert.equal(defend.attacking.entityId, 'OPP');
  assert.equal(defend.defending.entityId, 'OWN');
  assert.equal(defend.factors.length, 4);
  assert.equal(defend.showPercentiles, true);
  assert.equal(defend.smallSample, false);
  assert.equal(defend.factors[0].offenseVal, analytics.teams.OPP.metrics.efgPct);
  assert.equal(defend.factors[0].defenseVal, analytics.teams.OWN.metrics.oppEfgPct);
  assert.match(defend.factors[2].defenseSubNote || '', /DRB$/);

  const attack = buildMatchupFourFactors(analytics, own, opp, 'attack');
  assert.ok(attack);
  assert.equal(attack.attacking.entityId, 'OWN');
  assert.equal(attack.defending.entityId, 'OPP');
  assert.equal(attack.factors[1].offenseVal, analytics.teams.OWN.metrics.tovPct);
  assert.equal(attack.factors[1].defenseVal, analytics.teams.OPP.metrics.oppTovPct);

  // Missing team in snapshot safely returns null.
  assert.equal(buildMatchupFourFactors(analytics, team('UNKNOWN', 'paint'), opp, 'defend'), null);
});

test('buildTaleOfTheTape computes streaks, polarity winners, shot mix, and descriptive takeaway', () => {
  const makeMixedShots = (id: string, paint: number, paintMade: number, mid: number, midMade: number, three: number, threeMade: number): NormalizedShot[] => {
    const out: NormalizedShot[] = [];
    for (let i = 0; i < paint; i++) out.push({ eventId: `${id}-p-${i}`, entityId: id, personId: `${id}-1`, name: id, periodId: 1, made: i < paintMade, isThree: false, svgX: 75, svgY: 16 });
    for (let i = 0; i < mid; i++) out.push({ eventId: `${id}-m-${i}`, entityId: id, personId: `${id}-1`, name: id, periodId: 1, made: i < midMade, isThree: false, svgX: 75, svgY: 70 });
    for (let i = 0; i < three; i++) out.push({ eventId: `${id}-t-${i}`, entityId: id, personId: `${id}-1`, name: id, periodId: 1, made: i < threeMade, isThree: true, svgX: 75, svgY: 120 });
    return out;
  };
  const kapOff = summarizeShots(makeMixedShots('KAP', 48, 30, 5, 2, 47, 17)); // ~57.5% eFG, 48/5/47 mix
  const kapAll = summarizeShots(makeMixedShots('K_OPP', 50, 26, 10, 4, 40, 13)); // ~49.5% eFG
  const obwOff = summarizeShots(makeMixedShots('OBW', 50, 34, 8, 3, 42, 16)); // ~61.0% eFG, 50/8/42 mix
  const obwAll = summarizeShots(makeMixedShots('O_OPP', 50, 30, 10, 4, 40, 14)); // ~55.0% eFG

  const kap: MatchupTeam = {
    ...aggregateMatchupTeam({ entityId: 'KAP', name: 'Bulls Kapfenberg', code: 'KAP', isHome: true }, []),
    eligible: 14, tracked: 14,
    record: { wins: 10, losses: 4, form: ['L', 'L', 'W', 'W', 'L'], ptsFor: 91.1, ptsAgainst: 80.5, scoredGames: 14 },
    offense: kapOff, allowed: kapAll,
  };
  const obw: MatchupTeam = {
    ...aggregateMatchupTeam({ entityId: 'OBW', name: 'Gunners Oberwart', code: 'OBW', isHome: false }, []),
    eligible: 15, tracked: 15,
    record: { wins: 10, losses: 5, form: ['W', 'W', 'W', 'W', 'W'], ptsFor: 95.9, ptsAgainst: 79.2, scoredGames: 15 },
    offense: obwOff, allowed: obwAll,
  };

  const tape = buildTaleOfTheTape(kap, obw);
  assert.equal(tape.own.recordLabel, '10–4');
  assert.equal(tape.own.streak, null);
  assert.deepEqual(tape.opp.streak, { type: 'W', count: 5, label: 'W5' });
  assert.deepEqual(tape.own.shotMix, { hasData: true, paintPct: 48, midPct: 5, threePct: 47 });
  assert.deepEqual(tape.opp.shotMix, { hasData: true, paintPct: 50, midPct: 8, threePct: 42 });

  const byId = Object.fromEntries(tape.rows.map((r) => [r.id, r]));
  assert.equal(byId.ptsFor.winner, 'opp');
  assert.equal(byId.ptsFor.subtitle, 'avg margin +10.6 vs +16.7');
  assert.equal(byId.ptsAgainst.winner, 'opp');
  assert.equal(byId.ptsAgainst.lowerBetter, true);
  assert.equal(byId.offEfg.winner, 'opp');
  assert.equal(byId.allEfg.winner, 'own');
  assert.equal(byId.allEfg.lowerBetter, true);

  const summary = (tape.atAGlance || []).map((s) => s.text).join('');
  assert.match(summary, /OBW enters on a 5-game win streak with higher scoring \(\+16\.7 avg margin\) and hotter shooting/);
  assert.match(summary, /KAP holds opponents to tougher shooting \(49\.5% vs 55\.0%\) and takes 47% threes\./);
});

test('buildTaleOfTheTape handles ties, losing streaks, and empty data without fabricating edges', () => {
  const ownBase = team('OWN', 'paint', 5);
  const oppBase = team('OPP', 'paint', 5);
  const ownTied: MatchupTeam = {
    ...ownBase,
    record: { wins: 3, losses: 2, form: ['W', 'L', 'W', 'W'], ptsFor: 82.0, ptsAgainst: 78.0, scoredGames: 5 },
  };
  const oppTied: MatchupTeam = {
    ...oppBase,
    record: { wins: 3, losses: 2, form: ['L', 'W', 'L', 'W'], ptsFor: 82.1, ptsAgainst: 78.1, scoredGames: 5 },
  };
  const tiedTape = buildTaleOfTheTape(ownTied, oppTied);
  assert.equal(tiedTape.own.streak, null); // W2 does not trigger 3+ streak pill
  assert.ok(tiedTape.rows.every((r) => r.winner === null));
  const tiedText = (tiedTape.atAGlance || []).map((s) => s.text).join('');
  assert.match(tiedText, /Evenly matched|Closely matched/);

  // Losing streak of 3+ is detected honestly
  const skid = buildTaleOfTheTape(
    { ...ownTied, record: { ...ownTied.record, form: ['W', 'L', 'L', 'L'] } },
    oppTied
  );
  assert.deepEqual(skid.own.streak, { type: 'L', count: 3, label: 'L3' });
  assert.match((skid.atAGlance || []).map((s) => s.text).join(''), /OWN has dropped 3 straight\./);

  // Empty sample returns '—', neutral bars, and null atAGlance
  const emptyA = aggregateMatchupTeam({ entityId: 'A', name: 'Team A', code: 'A', isHome: true }, []);
  const emptyB = aggregateMatchupTeam({ entityId: 'B', name: 'Team B', code: 'B', isHome: false }, []);
  const emptyTape = buildTaleOfTheTape(emptyA, emptyB);
  assert.equal(emptyTape.atAGlance, null);
  assert.equal(emptyTape.own.shotMix.hasData, false);
  assert.ok(emptyTape.rows.every((r) => r.ownDisplay === '—' && r.oppDisplay === '—' && r.winner === null && r.ownWidthPct === 0));
});

test('selectTopFiveShooters caps qualified threats at 5 and marks small-sample fallback honestly', () => {
  const mkPlayer = (idx: number, games: number, attempts: number) => {
    const shots: NormalizedShot[] = Array.from({ length: attempts }, (_, i) => ({
      eventId: `p${idx}-${i}`, entityId: 'T1', personId: `p${idx}`, name: `Player ${idx}`,
      periodId: 1, made: i < Math.ceil(attempts / 2), isThree: false, svgX: 75, svgY: 16,
    }));
    return { id: `p${idx}`, name: `Player ${idx}`, games, shots, profile: summarizeShots(shots) };
  };
  const base = aggregateMatchupTeam({ entityId: 'T1', name: 'Team 1', code: 'T1', isHome: true }, []);

  // 7 qualified players -> returns top 5 marked qualified
  const sevenPlayers = Array.from({ length: 7 }, (_, i) => mkPlayer(i + 1, 5, 30 - i * 2));
  const fullTeam: MatchupTeam = { ...base, eligible: 5, tracked: 5, players: sevenPlayers };
  const top5 = selectTopFiveShooters(fullTeam);
  assert.equal(top5.qualified, true);
  assert.equal(top5.players.length, 5);
  assert.deepEqual(top5.players.map((p) => p.id), ['p1', 'p2', 'p3', 'p4', 'p5']);

  // Only 3 qualified players + 2 unqualified -> never pads with unqualified players
  const mixed: MatchupTeam = {
    ...base, eligible: 5, tracked: 5,
    players: [mkPlayer(1, 5, 20), mkPlayer(2, 5, 16), mkPlayer(3, 4, 12), mkPlayer(4, 1, 5), mkPlayer(5, 1, 2)],
  };
  const onlyQualified = selectTopFiveShooters(mixed);
  assert.equal(onlyQualified.qualified, true);
  assert.deepEqual(onlyQualified.players.map((p) => p.id), ['p1', 'p2', 'p3']);

  // Insufficient team coverage -> falls back to observed players marked qualified: false
  const early: MatchupTeam = {
    ...base, eligible: 1, tracked: 1,
    players: [mkPlayer(1, 1, 8), mkPlayer(2, 1, 6)],
  };
  const fallback = selectTopFiveShooters(early);
  assert.equal(fallback.qualified, false);
  assert.deepEqual(fallback.players.map((p) => p.id), ['p1', 'p2']);
});

test('buildMatchupFourFactors generates plain-English verdicts, tempo labels, and matchup takeaway', () => {
  const mkBox = (opts: {
    fg2m: number; fg3m: number; tov: number; orb: number; ftm: number; fta: number;
    oppFg2m: number; oppFg3m: number; oppTov: number; oppOrb: number; oppFtm: number; oppFta: number;
    fga2?: number; fga3?: number;
  }): TeamSeasonBoxTotals => {
    const fg2a = (opts.fga2 ?? 34) * 5;
    const fg3a = (opts.fga3 ?? 26) * 5;
    return {
      games: 5, minutes: 200,
      pts: (opts.fg2m * 2 + opts.fg3m * 3 + opts.ftm) * 5,
      fg2m: opts.fg2m * 5, fg2a, fg3m: opts.fg3m * 5, fg3a,
      ftm: opts.ftm * 5, fta: opts.fta * 5, orb: opts.orb * 5, drb: 130,
      ast: 95, stl: 35, blk: 15, tov: opts.tov * 5, pf: 95,
      oppPts: (opts.oppFg2m * 2 + opts.oppFg3m * 3 + opts.oppFtm) * 5,
      oppFg2m: opts.oppFg2m * 5, oppFg2a: 180, oppFg3m: opts.oppFg3m * 5, oppFg3a: 125,
      oppFtm: opts.oppFtm * 5, oppFta: opts.oppFta * 5, oppOrb: opts.oppOrb * 5, oppDrb: 130, oppTov: opts.oppTov * 5,
    };
  };
  const emptyZones = Object.fromEntries(FIBA_ZONES.map((z) => [z.id, [0, 0]])) as Record<ZoneId, [number, number]>;
  const snap: LeagueBaselineSnapshot = {
    version: 1, leagueKey: '260', leagueSlug: 'bsl', websiteId: '260', seasonId: 'bsl-s1',
    updatedAt: '2027-01-01T00:00:00Z', gamesCount: 25, finishedGamesTotal: 25, totalShots: 1500,
    processedFixtureIds: [], zones: emptyZones, byTeam: {},
    teamBox: {
      // OBW: #1 shooting, #1 ball security (low tov), weak ORB (#4), low FTR (#5), slow pace
      OBW: mkBox({ fg2m: 26, fg3m: 12, tov: 8, orb: 7, ftm: 8, fta: 11, oppFg2m: 20, oppFg3m: 9, oppTov: 13, oppOrb: 10, oppFtm: 13, oppFta: 17, fga2: 32, fga3: 24 }),
      // KAP: #1 shot defense (low oppFg), avg forced TOV (#3), #1 def glass (low oppOrb), worst fouling (#5), slow pace
      KAP: mkBox({ fg2m: 22, fg3m: 10, tov: 13, orb: 10, ftm: 13, fta: 17, oppFg2m: 15, oppFg3m: 6, oppTov: 13, oppOrb: 6, oppFtm: 22, oppFta: 28, fga2: 32, fga3: 24 }),
      T3:  mkBox({ fg2m: 20, fg3m: 9, tov: 14, orb: 11, ftm: 14, fta: 18, oppFg2m: 19, oppFg3m: 8, oppTov: 14, oppOrb: 9, oppFtm: 14, oppFta: 18, fga2: 38, fga3: 30 }),
      T4:  mkBox({ fg2m: 19, fg3m: 8, tov: 15, orb: 12, ftm: 15, fta: 19, oppFg2m: 21, oppFg3m: 9, oppTov: 15, oppOrb: 11, oppFtm: 15, oppFta: 19, fga2: 40, fga3: 30 }),
      T5:  mkBox({ fg2m: 18, fg3m: 7, tov: 17, orb: 13, ftm: 16, fta: 21, oppFg2m: 22, oppFg3m: 10, oppTov: 10, oppOrb: 12, oppFtm: 12, oppFta: 16, fga2: 42, fga3: 30 }),
    },
  };

  const analytics = computeLeagueTeamAnalytics(snap, { websiteId: '260', seasonId: 'bsl-s1' })!;
  const kap = team('KAP', 'paint');
  const obw = team('OBW', 'three');
  const defend = buildMatchupFourFactors(analytics, kap, obw, 'defend')!;
  const byId = Object.fromEntries(defend.factors.map((f) => [f.id, f]));

  assert.equal(defend.tempoLabel, 'Slow, half-court');
  assert.equal(byId.efg.verdict.kind, 'marquee');
  assert.equal(byId.efg.verdict.badge, 'Strength vs. strength');
  assert.equal(byId.tov.verdict.kind, 'offense');
  assert.equal(byId.tov.verdict.badge, 'Edge OBW');
  assert.equal(byId.orb.verdict.kind, 'defense');
  assert.equal(byId.orb.verdict.badge, 'Edge KAP');
  assert.equal(byId.ftr.verdict.kind, 'watch');
  assert.equal(byId.ftr.verdict.badge, 'Foul watch');

  const takeawayText = (defend.takeaway || []).map((s) => s.text).join('');
  assert.match(takeawayText, /OBW’s #1 offense meets KAP’s #1 defense at a deliberate, half-court pace\./);
  assert.match(takeawayText, /OBW protects the ball \(#1\), while KAP controls the defensive glass \(#1\)\./);
});
