import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateMatchupTeam, chooseReviewArea, chooseTacticalShotFocus, clearMatchupCachesForTest,
  computeWingCornerSplit, extractHeadToHead, fixtureTime, hasMatchupEvidence, inspectGame,
  loadMatchupReport, qualifiedThreats, selectPriorGames, shortTeamTag, sliceMatchupTeamWindow,
  summarizeShots, type MatchupHeaderContext,
} from '../src/matchupScouting.ts';
import { buildAppPath, parseAppRoute } from '../src/routing.ts';
import { parseEdgeUrl } from '../netlify/shared/sportradar.ts';
import type { Competitor, FixtureDetailData, FixtureSummary, PlayByPlayEvent } from '../src/types.ts';

const LIONS = { entityId: 'lions', name: 'Lions', isHome: true };
const DUKES = { entityId: 'dukes', name: 'Dukes', isHome: false };
const THIRD = { entityId: 'third', name: 'Third', isHome: false };
const time = (day: number) => `2027-01-${String(day).padStart(2, '0')}T16:30:00Z`;
const match = (id: string, day: number, home = LIONS, away = DUKES, final = true): FixtureSummary => ({
  fixtureId: id, startTimeUTC: time(day), status: { value: final ? 'CONFIRMED' : 'SCHEDULED' },
  competitors: [{ ...home, isHome: true }, { ...away, isHome: false }],
});
function gameDetail(game: FixtureSummary, season = 'cup-s1'): FixtureDetailData {
  const periodData = Array.from({ length: 4 }, (_, q) => ({
    periodId: q + 1,
    events: game.competitors.flatMap((team, side) => Array.from({ length: 8 }, (_, idx): PlayByPlayEvent => ({
      eventId: `${game.fixtureId}-${q}-${side}-${idx}`, entityId: team.entityId,
      personId: `${team.entityId}-p${idx % 2}`, name: `Synthetic ${team.name} ${idx % 2 + 1}`,
      periodId: q + 1, eventType: idx < 6 ? '2pt' : '3pt',
      success: idx % 4 !== 1, x: idx < 6 ? 7 : 31, y: 50,
    }))),
  }));
  return {
    seasonId: season, fixture: {
      fixtureId: game.fixtureId, seasonId: season, status: 'CONFIRMED',
      competitors: game.competitors, startTimeUTC: game.startTimeUTC, profile: { numberOfPeriods: 4 },
    }, periodData,
  };
}

test('matchup link preserves fixture, season and prepared team through browser and edge routing', async () => {
  for (const id of ['cup-leg-one', 'cup-leg-two']) {
    const route = parseAppRoute(`/cup/game/${id}/matchup`, '?season=cup-s1&team=dukes');
    assert.equal(route.screen, 'matchup');
    assert.equal(route.fixtureId, id);
    assert.equal(route.entityId, 'dukes');
    assert.equal(route.seasonOverride, 'cup-s1');
    assert.equal(buildAppPath(route), `/cup/game/${id}/matchup?season=cup-s1&team=dukes`);
    const switched = buildAppPath({ ...route, entityId: 'lions' });
    assert.match(switched, new RegExp(`/game/${id}/matchup.*team=lions`));
    const edge = await parseEdgeUrl(new URL(`https://test.invalid${switched}`));
    assert.equal(edge.tab, 'matchup');
    assert.equal(edge.canonicalPath, switched);
  }
  assert.equal(parseAppRoute('/cup/game/cup-leg-one/shotchart', '').screen, 'match');
});

test('two reversed cup legs bind to actual fixture and pre-tipoff cutoff, not unordered pair', () => {
  const legOne = match('leg-1', 6, LIONS, DUKES);
  const legTwo = match('leg-2', 15, DUKES, LIONS, false);
  const earlier = match('prior', 2, DUKES, THIRD);
  const sameTime = match('same-time', 6, LIONS, THIRD);
  const future = match('future', 20, LIONS, THIRD);
  const notFinal = match('unfinished', 5, DUKES, THIRD, false);
  const missingTime = { ...earlier, fixtureId: 'unknown', startTimeUTC: undefined, startTimeLocal: '2027-01-03T11:00:00' };
  const games = [legOne, legTwo, earlier, earlier, sameTime, future, notFinal, missingTime];
  const beforeFirst = selectPriorGames(games, legOne, Date.parse(time(8)));
  assert.deepEqual(beforeFirst.teams.map(t => t.entityId), ['lions','dukes']);
  assert.deepEqual(beforeFirst.eligible.map(g => g.fixtureId), ['prior']);
  assert.equal(beforeFirst.unknownDateGames, 1);
  const beforeSecond = selectPriorGames(games, legTwo, Date.parse(time(12)));
  assert.deepEqual(beforeSecond.teams.map(t => t.entityId), ['dukes','lions']);
  assert.deepEqual(beforeSecond.eligible.map(g => g.fixtureId), ['prior','leg-1','same-time']);
  assert.equal(fixtureTime({ startTimeLocal: '2027-01-02T15:00:00' }), null);
  assert.throws(() => selectPriorGames(games, { ...legTwo, timesUnconfirmed: true }, Date.now()), /confirmed tip-off/);
});

test('shot calculations use real 2 and 3 values; empty regions have no PPS', () => {
  const fixture = match('good', 1);
  const detail = gameDetail(fixture);
  const sample = inspectGame(fixture, detail, 'cup-s1');
  assert.equal(sample.status, 'usable');
  assert.equal(sample.shots.length, 64);
  const prof = summarizeShots(sample.shots.filter(s => s.entityId === LIONS.entityId));
  assert.equal(prof.attempts, 32);
  assert.equal(prof.made, 24);
  assert.equal(prof.points, 56);
  assert.equal(prof.pps, 1.75);
  assert.equal(prof.regions.mid.pps, null);
  assert.equal(prof.regions.three.share, .25);
});

test('reject wrong fixture, wrong teams, wrong season, nonfinal and partial feed', () => {
  const fixture = match('valid', 1);
  const good = gameDetail(fixture);
  assert.equal(inspectGame(fixture, gameDetail(fixture, 'superliga-s1'), 'cup-s1').status, 'failed');
  assert.equal(inspectGame(fixture, { ...good, fixture: { ...good.fixture, fixtureId: 'other' } }, 'cup-s1').status, 'failed');
  assert.equal(inspectGame(fixture, { ...good, fixture: { ...good.fixture, competitors: [LIONS, THIRD] } }, 'cup-s1').status, 'failed');
  assert.equal(inspectGame(fixture, { ...good, fixture: { ...good.fixture, status: 'IN_PROGRESS' } }, 'cup-s1').status, 'failed');
  assert.equal(inspectGame(fixture, { ...good, periodData: good.periodData!.slice(0, 3) }, 'cup-s1').status, 'partial');
  assert.equal(inspectGame(fixture, { ...good, periodData: [] }, 'cup-s1').status, 'missing');
  const unknown = gameDetail(fixture);
  unknown.periodData!.forEach(p => p.events!.filter(e => e.entityId === LIONS.entityId).forEach(e => e.success = null));
  assert.equal(inspectGame(fixture, unknown, 'cup-s1').status, 'partial');
});

test('duplicate events do not inflate attempts and contradictory duplicate results block the sample', () => {
  const fixture = match('dupe', 1);
  const detail = gameDetail(fixture);
  const first = detail.periodData![0].events![0];
  detail.periodData![0].events!.push({...first});
  assert.equal(inspectGame(fixture, detail, 'cup-s1').shots.length, 64);
  detail.periodData![0].events!.push({ ...first, success: !first.success });
  assert.equal(inspectGame(fixture, detail, 'cup-s1').status, 'partial');
});

test('attack and defend are true perspective reversals; sparse/empty data produces no priority', () => {
  const samples = [1,2,3].map(day => {
    const fixture = match(`valid-${day}`, day);
    return inspectGame(fixture, gameDetail(fixture), 'cup-s1');
  });
  const a = aggregateMatchupTeam(LIONS as Competitor,samples);
  const b = aggregateMatchupTeam(DUKES as Competitor,samples);
  assert.equal(a.offense.attempts, b.allowed.attempts);
  assert.equal(a.allowed.attempts, b.offense.attempts);
  assert.equal(a.tracked, 3);
  assert.ok(hasMatchupEvidence(a));
  // Synthetic fixture makes 100% of 3PTs (3.00 PPS) vs 67% of paint 2s (1.33 PPS); both perspectives mirror.
  assert.equal(chooseReviewArea(a,b), 'three');
  assert.equal(chooseReviewArea(b,a), 'three');
  assert.ok(qualifiedThreats(a).every(p => p.games === 3 && p.profile.attempts >= 10));
  const low = aggregateMatchupTeam(DUKES,samples.slice(0,1));
  assert.equal(chooseReviewArea(a,low),null);
  assert.deepEqual(qualifiedThreats(low),[]);
  assert.equal(aggregateMatchupTeam(DUKES,[]).offense.pps,null);
  const incomplete = aggregateMatchupTeam(DUKES,[...samples,...[4,5,6].map(day => {
    const f=match(`missing-${day}`,day);
    return inspectGame(f,{...gameDetail(f),periodData:[]},'cup-s1');
  })]);
  assert.equal(incomplete.tracked,3);
  assert.equal(incomplete.eligible,6);
  assert.equal(chooseReviewArea(a,incomplete),null);
});

test('real loader reads only unique prior fixture IDs and returns explicit partial coverage', async (t) => {
  const target = match('next-cup',15,DUKES,LIONS,false);
  const shared = match('shared-cup',6);
  const failed = match('empty-cup',5,DUKES,THIRD);
  const future = match('not-yet',20,DUKES,THIRD);
  const calls: string[] = [];
  t.mock.method(globalThis,'fetch',async (request: string | URL | Request) => {
    const url = new URL(String(request));
    if (url.pathname.endsWith('/fixtures')) {
      return Response.json({data:{seasonId:'cup-s1',fixtures:url.searchParams.has('state')?[shared,failed,shared,future]:[target,shared]}});
    }
    const id = url.searchParams.get('fixtureId')!;
    calls.push(id);
    const item = id === shared.fixtureId ? shared : failed;
    return Response.json({data:id===failed.fixtureId ? {...gameDetail(item),periodData:[]} : gameDetail(item)});
  });
  const report = await loadMatchupReport({websiteId:'test-cup',seasonId:'cup-s1',fixtureId:target.fixtureId,now:Date.parse(time(12))});
  assert.deepEqual(calls.sort(),['empty-cup','shared-cup']);
  assert.equal(report.teams[0].team.entityId,'dukes');
  assert.equal(report.teams[0].eligible,2);
  assert.equal(report.teams[0].tracked,1);
  assert.equal(report.teams[0].missing,1);
  assert.equal(report.teams[1].eligible,1);
  assert.equal(report.teams[1].tracked,1);
});

test('wrong season / result failures / absent fixture do not fall back to another schedule', async (t) => {
  t.mock.method(globalThis,'fetch',async (request: string | URL | Request) => {
    const url=new URL(String(request));
    if(url.pathname.includes('other')) return Response.json({data:{seasonId:'wrong',fixtures:[]}});
    if(url.searchParams.has('state')) return new Response('unavailable',{status:503});
    return Response.json({data:{seasonId:'cup-s1',fixtures:[match('target',15,DUKES,LIONS,false)]}});
  });
  await assert.rejects(loadMatchupReport({websiteId:'other',seasonId:'cup-s1',fixtureId:'target'}),/requested season/);
  await assert.rejects(loadMatchupReport({websiteId:'right',seasonId:'cup-s1',fixtureId:'target'}),/503/);
});

test('official box FGA exposes partially missing PBP even when all periods are present', () => {
  const fixture = match('official',1);
  const detail = gameDetail(fixture);
  const side=(two:number,three:number)=>({entity:{pointsTwoAttempted:two,pointsThreeAttempted:three},persons:[]});
  detail.statistics={data:{base:{home:side(50,15),away:side(24,8)}}};
  const sample=inspectGame(fixture,detail,'cup-s1');
  assert.equal(sample.status,'partial');
  assert.equal(sample.recorded.lions,65);
  assert.equal(sample.mapped.lions,32);
});

test('missing season echo must be corroborated by the target fixture and not silently accepted', async (t) => {
  const target=match('scope-target',15,DUKES,LIONS,false);
  const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async (request: string | URL | Request) => {
    const url=new URL(String(request));
    if (url.pathname.endsWith('/fixtures')) return Response.json({data:{fixtures:url.searchParams.has('state')?[]:[target]}});
    calls.push(url.searchParams.get('fixtureId')!);
    return Response.json({data:gameDetail(target,'different-season')});
  });
  await assert.rejects(loadMatchupReport({websiteId:'ambiguous-scope',seasonId:'cup-s1',fixtureId:target.fixtureId}),/could not be verified/);
  assert.deepEqual(calls,[target.fixtureId]);
});

test('verified prior game cache is reusable, but explicit recheck replaces a stale sample', async (t) => {
  const target=match('cache-target',15,LIONS,DUKES,false);
  const completed=match('cache-prior',5);
  let reads=0;
  let corrected=false;
  t.mock.method(globalThis,'fetch',async (request: string | URL | Request) => {
    const url=new URL(String(request));
    if (url.pathname.endsWith('/fixtures')) return Response.json({data:{seasonId:'cup-s1',fixtures:url.searchParams.has('state')?[completed]:[target]}});
    reads++;
    const detail=gameDetail(completed);
    if(corrected) detail.periodData=[];
    return Response.json({data:detail});
  });
  const params={websiteId:'cache-test',seasonId:'cup-s1',fixtureId:target.fixtureId,now:Date.parse(time(12))};
  const first=await loadMatchupReport(params);
  const cached=await loadMatchupReport(params);
  assert.equal(first.teams[0].tracked,1);
  assert.equal(cached.teams[0].tracked,1);
  assert.equal(reads,1);
  corrected=true;
  const fresh=await loadMatchupReport({...params,force:true});
  assert.equal(reads,2);
  assert.equal(fresh.teams[0].tracked,0);
});

test('portraits use verified team/person identity; shared jersey numbers cannot cross teams', () => {
  const fixtures=[1,2,3].map(day=>match('portraits-'+day,day));
  const samples=fixtures.map(fixture=>{
    const detail=gameDetail(fixture);
    for(const period of detail.periodData!) for(const ev of period.events!) {
      const first=ev.personId?.endsWith('p0');
      ev.bib='12'; // Even the same jersey number and person-id string across teams must not collide.
      if(first) ev.personId='exact-ambiguous-id';
      ev.personImage=first ? `https://example.test/${ev.entityId}.png` : undefined;
    }
    return inspectGame(fixture,detail,'cup-s1');
  });
  const a=aggregateMatchupTeam(LIONS,samples), b=aggregateMatchupTeam(DUKES,samples);
  const aPhoto=a.players.find(p=>p.id==='exact-ambiguous-id'), bPhoto=b.players.find(p=>p.id==='exact-ambiguous-id');
  assert.equal(aPhoto?.portraitUrl,'https://example.test/lions.png');
  assert.equal(bPhoto?.portraitUrl,'https://example.test/dukes.png');
  assert.equal(aPhoto?.bib,bPhoto?.bib);
  assert.ok(qualifiedThreats(a).some(p=>!p.portraitUrl),'photo absence does not diminish shot eligibility');
  const sparse=aggregateMatchupTeam(LIONS,samples.slice(0,1));
  assert.ok(sparse.players.some(p=>p.portraitUrl));
  assert.deepEqual(qualifiedThreats(sparse),[],'a verified image does not qualify a sparse player');
});

test('photo conflicts, malformed URLs and unverified games do not provide portrait evidence', () => {
  const fixture=match('portrait-conflict',1);
  const detail=gameDetail(fixture);
  for(const period of detail.periodData!) for(const ev of period.events!) {
    if(ev.entityId===LIONS.entityId) ev.personImage=ev.periodId===1?'https://example.test/a.png':'https://example.test/b.png';
    else ev.personImage='javascript:alert(1)';
  }
  const sample=inspectGame(fixture,detail,'cup-s1');
  assert.equal(sample.status,'usable');
  assert.ok(aggregateMatchupTeam(LIONS,[sample]).players.every(p=>!p.portraitUrl));
  assert.ok(aggregateMatchupTeam(DUKES,[sample]).players.every(p=>!p.portraitUrl));
  assert.equal(inspectGame(fixture,detail,'wrong').portraits,undefined);
});

test('existing box-score portraits are used only for the exact team and person in the same game', () => {
  const fixture=match('portrait-box',1);
  const detail=gameDetail(fixture);
  detail.statistics={data:{base:{
    home:{entity:{},persons:[{headers:[],rows:[
      {entityId:LIONS.entityId,personId:'lions-p0',personName:'Matched',personImage:'https://example.test/matched.png',statistics:{}},
      {entityId:DUKES.entityId,personId:'dukes-p0',personName:'Wrong side',personImage:'https://example.test/wrong-side.png',statistics:{}},
    ]}]},
    away:{entity:{},persons:[{headers:[],rows:[
      {entityId:DUKES.entityId,personId:'dukes-p1',personName:'Matched away',personImage:'https://example.test/away.png',statistics:{}},
    ]}]},
  }}};
  const sample=inspectGame(fixture,detail,'cup-s1');
  assert.equal(sample.status,'usable');
  assert.equal(aggregateMatchupTeam(LIONS,[sample]).players.find(p=>p.id==='lions-p0')?.portraitUrl,'https://example.test/matched.png');
  assert.equal(aggregateMatchupTeam(DUKES,[sample]).players.find(p=>p.id==='dukes-p0')?.portraitUrl,undefined);
  assert.equal(aggregateMatchupTeam(DUKES,[sample]).players.find(p=>p.id==='dukes-p1')?.portraitUrl,'https://example.test/away.png');
});

test('shortTeamTag keeps short codes and safely compresses long codeless team names', () => {
  assert.equal(shortTeamTag({ code: 'DUK', name: 'BK IMMOunited Dukes Klosterneuburg' }), 'DUK');
  assert.equal(shortTeamTag({ code: null, name: 'Lions' }), 'Lions');
  assert.equal(shortTeamTag({ code: '', name: 'BK IMMOunited Dukes Klosterneuburg' }), 'BKI');
});

test('inspectGame reports explicit exclusion reasons for partial and missing samples', () => {
  const fixture = match('reason-check', 1);
  const base = gameDetail(fixture);
  assert.equal(inspectGame(fixture, { ...base, periodData: base.periodData!.slice(0, 3) }, 'cup-s1').reason, 'Missing regulation period');
  assert.equal(inspectGame(fixture, { ...base, periodData: [] }, 'cup-s1').reason, 'No mapped shots');
  const dup = gameDetail(fixture);
  const first = dup.periodData![0].events![0];
  dup.periodData![0].events!.push({ ...first, success: !first.success });
  assert.equal(inspectGame(fixture, dup, 'cup-s1').reason, 'Conflicting shot events');
  const under = gameDetail(fixture);
  under.statistics = { data: { base: { home: { entity: { pointsTwoAttempted: 50, pointsThreeAttempted: 15 }, persons: [] }, away: { entity: { pointsTwoAttempted: 24, pointsThreeAttempted: 8 }, persons: [] } } } };
  assert.match(inspectGame(fixture, under, 'cup-s1').reason || '', /<75% FGA mapped/);
});

test('summarizeShots populates all 10 FIBA zones with FG% and eFG%', () => {
  const fixture = match('zones', 1);
  const sample = inspectGame(fixture, gameDetail(fixture), 'cup-s1');
  const prof = summarizeShots(sample.shots.filter((s) => s.entityId === LIONS.entityId));
  assert.equal(prof.zones.rim.attempts, 24);
  assert.equal(prof.zones.three_top.attempts, 8);
  assert.equal(prof.zones.three_corner_l.attempts, 0);
  assert.equal(prof.zones.three_corner_l.fgPct, null);
  assert.ok(prof.efgPct! > prof.fgPct!);
});

test('team record, prior head-to-head meetings, and last-5 window slicing stay strictly scoped', () => {
  const scoredMatch = (id: string, day: number, home: Competitor, away: Competitor, hScore: number, aScore: number): FixtureSummary => ({
    fixtureId: id, startTimeUTC: time(day), status: { value: 'CONFIRMED' },
    competitors: [{ ...home, isHome: true, score: hScore }, { ...away, isHome: false, score: aScore }],
  });
  const fixtures = [
    scoredMatch('g1', 1, LIONS, DUKES, 82, 75),
    scoredMatch('g2', 3, LIONS, THIRD, 70, 80),
    scoredMatch('g3', 5, THIRD, LIONS, 68, 76),
    scoredMatch('g4', 7, LIONS, THIRD, 90, 84),
    scoredMatch('g5', 9, DUKES, LIONS, 88, 81),
    scoredMatch('g6', 11, LIONS, THIRD, 95, 79),
  ];
  const samples = fixtures.map((f) => inspectGame(f, gameDetail(f), 'cup-s1'));
  const lions = aggregateMatchupTeam(LIONS, samples);
  const dukes = aggregateMatchupTeam(DUKES, samples);
  assert.equal(lions.record.wins, 4);
  assert.equal(lions.record.losses, 2);
  assert.deepEqual(lions.record.form, ['W', 'L', 'W', 'W', 'L', 'W']);
  assert.equal(lions.record.ptsFor, (82 + 70 + 76 + 90 + 81 + 95) / 6);

  const h2h = extractHeadToHead(lions, dukes);
  assert.equal(h2h.length, 2);
  assert.equal(h2h[0].fixture.fixtureId, 'g5');
  assert.equal(h2h[0].outcome, 'L');
  assert.equal(h2h[0].ownIsHome, false);
  assert.equal(h2h[1].fixture.fixtureId, 'g1');
  assert.equal(h2h[1].outcome, 'W');
  assert.ok(h2h[0].ownOffense && h2h[0].oppOffense);

  const last5 = sliceMatchupTeamWindow(lions, 5);
  assert.equal(last5.eligible, 5);
  assert.equal(last5.tracked, 5);
  assert.deepEqual(last5.record.form, ['L', 'W', 'W', 'L', 'W']);
  assert.equal(last5.evidence[0].fixture.fixtureId, 'g2');
});

test('chooseReviewArea surfaces realistic 3PT and mid-range mismatches instead of always defaulting to paint', () => {
  const makeShots = (
    entityId: string,
    spec: Array<{ n: number; made: number; isThree: boolean; svgX: number; svgY: number }>
  ) => spec.flatMap((s, gi) => Array.from({ length: s.n }, (_, i) => ({
    eventId: `${entityId}-${gi}-${i}`, entityId, personId: `${entityId}-p1`, name: 'Player',
    periodId: 1, made: i < s.made, isThree: s.isThree, svgX: s.svgX, svgY: s.svgY,
  })));
  const buildTeam = (id: string, off: ReturnType<typeof makeShots>, all: ReturnType<typeof makeShots>) => ({
    ...aggregateMatchupTeam({ entityId: id, name: id, code: id, isHome: false }, []),
    eligible: 5, tracked: 5, offenseShots: off, allowedShots: all,
    offense: summarizeShots(off), allowed: summarizeShots(all),
  });

  // 3PT mismatch: offense shoots 37% 3PT (42% share) vs defense allowing 36% 3PT (44% share) while packing paint (38% allowed share, 52% FG).
  const off3 = makeShots('A', [
    { n: 46, made: 25, isThree: false, svgX: 75, svgY: 18 },
    { n: 12, made: 5, isThree: false, svgX: 30, svgY: 45 },
    { n: 42, made: 16, isThree: true, svgX: 75, svgY: 108 },
  ]);
  const def3 = makeShots('B', [
    { n: 38, made: 20, isThree: false, svgX: 75, svgY: 18 },
    { n: 18, made: 7, isThree: false, svgX: 30, svgY: 45 },
    { n: 44, made: 16, isThree: true, svgX: 75, svgY: 108 },
  ]);
  assert.equal(chooseReviewArea(buildTeam('A', off3, []), buildTeam('B', [], def3)), 'three');

  // Mid-range mismatch: mid-range clears its 0.88 PPS floor while paint & 3PT fall below theirs.
  const offMid = makeShots('C', [
    { n: 40, made: 18, isThree: false, svgX: 75, svgY: 18 },
    { n: 26, made: 12, isThree: false, svgX: 30, svgY: 45 },
    { n: 34, made: 10, isThree: true, svgX: 75, svgY: 108 },
  ]);
  const defMid = makeShots('D', [
    { n: 40, made: 18, isThree: false, svgX: 75, svgY: 18 },
    { n: 25, made: 12, isThree: false, svgX: 30, svgY: 45 },
    { n: 35, made: 10, isThree: true, svgX: 75, svgY: 108 },
  ]);
  assert.equal(chooseReviewArea(buildTeam('C', offMid, []), buildTeam('D', [], defMid)), 'mid');

  // BSL average-paint (52% share, 1.08 vs 1.08 PPS) must NOT beat an elite 3PT mismatch (38% share, 1.17 vs 1.14 PPS).
  const offAvgPaintHot3 = makeShots('E', [
    { n: 52, made: 28, isThree: false, svgX: 75, svgY: 18 },
    { n: 10, made: 4, isThree: false, svgX: 30, svgY: 45 },
    { n: 38, made: 15, isThree: true, svgX: 75, svgY: 108 },
  ]);
  const defAvgPaintHot3 = makeShots('F', [
    { n: 53, made: 29, isThree: false, svgX: 75, svgY: 18 },
    { n: 10, made: 4, isThree: false, svgX: 30, svgY: 45 },
    { n: 37, made: 14, isThree: true, svgX: 75, svgY: 108 },
  ]);
  assert.equal(chooseReviewArea(buildTeam('E', offAvgPaintHot3, []), buildTeam('F', [], defAvgPaintHot3)), 'three');

  // 5-zone tactical focus isolates Corner 3s and links directly to the hotter corner FIBA zone.
  const offCorner = makeShots('G', [
    { n: 50, made: 27, isThree: false, svgX: 75, svgY: 18 },
    { n: 26, made: 8, isThree: true, svgX: 75, svgY: 108 },
    { n: 14, made: 6, isThree: true, svgX: 4, svgY: 15 },
    { n: 10, made: 4, isThree: true, svgX: 146, svgY: 15 },
  ]);
  const defCorner = makeShots('H', [
    { n: 50, made: 27, isThree: false, svgX: 75, svgY: 18 },
    { n: 26, made: 8, isThree: true, svgX: 75, svgY: 108 },
    { n: 15, made: 6, isThree: true, svgX: 4, svgY: 15 },
    { n: 9, made: 4, isThree: true, svgX: 146, svgY: 15 },
  ]);
  const cornerFocus = chooseTacticalShotFocus(buildTeam('G', offCorner, []), buildTeam('H', [], defCorner));
  assert.equal(cornerFocus?.tacticalZone, 'corner_three');
  assert.equal(cornerFocus?.focusFibaZone, 'three_corner_l');
});

test('computeWingCornerSplit counts only perimeter wing/corner 3PT shots and ignores paint shots', () => {
  const paintOnly = Array.from({ length: 16 }, (_, i) => ({
    eventId: `p-${i}`, entityId: 'A', personId: 'p1', name: 'P',
    periodId: 1, made: true, isThree: false, svgX: 55, svgY: 35,
  }));
  assert.equal(computeWingCornerSplit(paintOnly).sample, 0);
  assert.equal(computeWingCornerSplit(paintOnly).lean, 'balanced');

  const leftThrees = Array.from({ length: 14 }, (_, i) => ({
    eventId: `t-${i}`, entityId: 'A', personId: 'p1', name: 'P',
    periodId: 1, made: true, isThree: true, svgX: i < 11 ? 15 : 135, svgY: 90,
  }));
  const split = computeWingCornerSplit(leftThrees);
  assert.equal(split.sample, 14);
  assert.equal(split.lean, 'left');
  assert.equal(split.pct, 79);
});

test('loadMatchupReport emits verified header context before PBP finishes and persists usable samples across cold memory', async (t) => {
  // Provide an isolated in-memory Storage mock on globalThis.localStorage for this test.
  const store = new Map<string, string>();
  const mockStorage = {
    get length() { return store.size; },
    clear() { store.clear(); },
    key(index: number) { return [...store.keys()][index] ?? null; },
    getItem(key: string) { return store.has(key) ? store.get(key)! : null; },
    setItem(key: string, value: string) { store.set(key, String(value)); },
    removeItem(key: string) { store.delete(key); },
  };
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: mockStorage, configurable: true, writable: true });
  t.after(() => {
    clearMatchupCachesForTest();
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else delete (globalThis as Record<string, unknown>).localStorage;
  });

  clearMatchupCachesForTest();
  const target = match('prog-target', 20, LIONS, DUKES, false);
  const prior1 = match('prog-g1', 2, LIONS, THIRD);
  const prior2 = match('prog-g2', 5, DUKES, THIRD);
  const prior3 = match('prog-g3', 8, LIONS, DUKES);
  const timeline: string[] = [];
  let pbpFetches = 0;

  t.mock.method(globalThis, 'fetch', async (request: string | URL | Request) => {
    const url = new URL(String(request));
    if (url.pathname.endsWith('/fixtures')) {
      return Response.json({
        data: { seasonId: 'cup-s1', fixtures: url.searchParams.has('state') ? [prior1, prior2, prior3] : [target] },
      });
    }
    const id = url.searchParams.get('fixtureId')!;
    pbpFetches++;
    timeline.push('pbp:' + id);
    const fx = [prior1, prior2, prior3].find((g) => g.fixtureId === id)!;
    return Response.json({ data: gameDetail(fx) });
  });

  let receivedContext: MatchupHeaderContext | null = null;
  const progressEvents: Array<[number, number, number | undefined]> = [];
  const params = {
    websiteId: 'prog-site', seasonId: 'cup-s1', fixtureId: target.fixtureId,
    now: Date.parse(time(15)),
  };

  const first = await loadMatchupReport({
    ...params,
    onContext: (ctx) => {
      receivedContext = ctx;
      timeline.push('context');
    },
    onProgress: (done, total, cached) => progressEvents.push([done, total, cached]),
  });

  assert.ok(receivedContext, 'onContext should fire once schedule is verified');
  assert.equal((receivedContext as MatchupHeaderContext).fixture.fixtureId, target.fixtureId);
  assert.equal((receivedContext as MatchupHeaderContext).eligibleCount, 3);
  assert.equal((receivedContext as MatchupHeaderContext).cachedCount, 0);
  // Header context must arrive strictly BEFORE any PBP fetch starts.
  assert.equal(timeline[0], 'context');
  assert.equal(pbpFetches, 3);
  assert.equal(progressEvents[progressEvents.length - 1]?.[0], 3);
  // Preserves chronological order even with concurrent worker pool.
  assert.deepEqual(first.teams[0].evidence.map((g) => g.fixture.fixtureId), ['prog-g1', 'prog-g3']);
  assert.ok(store.size >= 4, 'usable samples and LRU index should persist in localStorage');

  // Simulate page reload: wipe in-memory maps while keeping localStorage intact.
  const persistedSnapshot = new Map(store);
  clearMatchupCachesForTest();
  for (const [k, v] of persistedSnapshot) store.set(k, v);

  let reloadContext: MatchupHeaderContext | null = null;
  const second = await loadMatchupReport({
    ...params,
    onContext: (ctx) => { reloadContext = ctx; },
  });
  assert.equal(pbpFetches, 3, 'reload should hit persisted verified samples with zero PBP fetches');
  assert.equal((reloadContext as MatchupHeaderContext | null)?.cachedCount, 3);
  assert.equal(second.teams[0].tracked, 2);
  assert.equal(second.teams[1].tracked, 2);

  // Tampering with persisted seasonId must invalidate and re-fetch rather than trust mismatched cache.
  const g1Key = 'ba_matchup_sample_v1:prog-site:cup-s1:prog-g1';
  const tampered = JSON.parse(store.get(g1Key)!);
  tampered.seasonId = 'wrong-season';
  store.set(g1Key, JSON.stringify(tampered));
  const persistedWithTamper = new Map(store);
  clearMatchupCachesForTest();
  for (const [k, v] of persistedWithTamper) store.set(k, v);

  await loadMatchupReport(params);
  assert.equal(pbpFetches, 4, 'tampered cache entry must be rejected and re-fetched');

  // Explicit force recheck bypasses both memory and localStorage caches.
  await loadMatchupReport({ ...params, force: true });
  assert.equal(pbpFetches, 7, 'force recheck must re-fetch all eligible games');
});
