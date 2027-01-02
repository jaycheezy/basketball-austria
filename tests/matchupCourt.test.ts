import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateMatchupTeam, summarizeShots, type MatchupTeam } from '../src/matchupScouting.ts';
import { buildCourtComparison, cellShare, cellAppearance, canCompareCellEfficiency, topOverlapCells } from '../src/matchupCourt.ts';
import type { NormalizedShot } from '../src/shotZones.ts';

function shots(id:string,n:number,at:[number,number],made=true,isThree=false):NormalizedShot[] {
  return Array.from({length:n},(_,i)=>({eventId:id+'-'+i,entityId:id,personId:id+'-p',name:id+' player',periodId:1,made,isThree,svgX:at[0],svgY:at[1]}));
}
const team=(id:string,offenseShots:NormalizedShot[],allowedShots:NormalizedShot[],tracked=4):MatchupTeam=>({
  ...aggregateMatchupTeam({entityId:id,name:id,isHome:false},[]),tracked,eligible:4,
  offenseShots,allowedShots,offense:summarizeShots(offenseShots),allowed:summarizeShots(allowedShots)
});
test('matched grids and normalized share: 10/40 and 5/20 share identical scale with side-coded tints',()=>{
  const a=team('A',[...shots('a',10,[70,40]),...shots('a2',30,[30,60])],[]);
  const d=team('D',[],[...shots('d',5,[70,40]),...shots('d2',15,[110,70])]);
  const comparison=buildCourtComparison(a,d);
  const shared=comparison.cells.find(c=>c.taken&&c.allowed)!;
  assert.equal(cellShare(shared,0,comparison),.25);assert.equal(cellShare(shared,1,comparison),.25);
  const takenStyle=cellAppearance(shared,0,'frequency',comparison);
  const allowedStyle=cellAppearance(shared,1,'frequency',comparison);
  assert.equal(takenStyle.state,allowedStyle.state);
  assert.equal(takenStyle.radius,allowedStyle.radius);
  assert.equal(takenStyle.opacity,allowedStyle.opacity);
  assert.equal(takenStyle.fill,'#fb923c');
  assert.equal(allowedStyle.fill,'#60a5fa');
  assert.equal(shared.zoneLabel,'Paint (Non-RA)');
  assert.equal(canCompareCellEfficiency(shared,comparison),false);
  assert.equal(cellAppearance(shared,0,'efficiency',comparison).state,'low');
  assert.equal(cellAppearance(shared,1,'efficiency',comparison).state,'low');
});
test('topOverlapCells ranks genuine two-sided convergence and ignores one-sided volume',()=>{
  const a=team('A',[...shots('a-rim',18,[75,18]),...shots('a-top3',14,[75,105],true,true),...shots('a-only',20,[20,100],true,true)],[]);
  const d=team('D',[],[...shots('d-rim',15,[75,18]),...shots('d-top3',12,[75,105],true,true),...shots('d-only',20,[130,100],true,true)]);
  const comparison=buildCourtComparison(a,d);
  const top=topOverlapCells(comparison,3);
  assert.equal(top.length,2);
  assert.equal(top[0].zoneLabel,'Restricted Area');
  assert.equal(top[1].zoneLabel,'Top of Key 3');
});
test('1/1 is not an efficient spot; true no attempts differs from missing data or 0 makes',()=>{
  const a=team('A',[...shots('a',1,[70,20]),...shots('amiss',12,[40,55],false)],[]);
  const d=team('D',[],[...shots('d',13,[70,20]),...shots('d2',12,[40,55]),...shots('d3',2,[110,70])]);
  const comparison=buildCourtComparison(a,d), tiny=comparison.cells.find(c=>c.taken?.attempts===1)!;
  assert.equal(cellAppearance(tiny,0,'efficiency',comparison).state,'low');
  const zero=comparison.cells.find(c=>!c.taken)!;
  assert.equal(cellShare(zero,0,comparison),0);
  assert.equal(cellAppearance(zero,0,'efficiency',comparison).state,'zero');
  const misses=comparison.cells.find(c=>c.taken?.attempts===12)!;
  assert.equal(misses.taken?.made,0);
  assert.ok(canCompareCellEfficiency(misses,comparison));
  assert.equal(cellAppearance(misses,0,'efficiency',comparison).state,'observed');
  assert.notEqual(cellAppearance(misses,0,'efficiency',comparison).fill,cellAppearance(misses,1,'efficiency',comparison).fill);
  const missing=buildCourtComparison(team('A',[],[]),d);
  assert.equal(cellShare(missing.cells[0],0,missing),null);
  assert.equal(cellAppearance(missing.cells[0],0,'frequency',missing).state,'missing');
  const low=buildCourtComparison({...a,tracked:1},d);
  assert.ok(low.cells.every(c=>!canCompareCellEfficiency(c,low)));
});
