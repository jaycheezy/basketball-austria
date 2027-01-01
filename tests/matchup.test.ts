import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateMatchupTeam, chooseReviewArea, fixtureTime, hasMatchupEvidence,
  inspectGame, loadMatchupReport, qualifiedThreats, selectPriorGames, summarizeShots,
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
  assert.equal(chooseReviewArea(a,b), 'paint');
  assert.equal(chooseReviewArea(b,a), 'paint');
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
