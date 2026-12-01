import test from 'node:test';
import assert from 'node:assert/strict';
import {createLife,advanceLife,metrics,serialize,restore,migrateLegacy} from './life.mjs';
import {createUnifiedManager} from '../../preview/unified-core.js';
const run=(t,n)=>{for(let i=0;i<n;i++)t=advanceLife(t);return t;};
for(const n of [10,100])test('one day normal and scarcity '+n,()=>{
 const init=createLife(n),start=performance.now(),normal=run(init,1440),ms=performance.now()-start;
 assert.equal(normal.cognition.tick,'86400000000');assert.equal(normal.counts.births,1);assert.ok(normal.counts.studies>0);assert.ok(normal.people.some(p=>p.ageDays===0));assert.equal(metrics(normal).residual.population,0);assert.equal(init.revision,0);
 const scarceStart=performance.now(),scarce=run(createLife(n,{scarce:true}),1440),scarceMs=performance.now()-scarceStart;assert.ok(scarce.counts.deaths>0);assert.equal(metrics(scarce).residual.population,0);assert.ok(scarce.counts.rejected>0);assert.ok(Math.abs(metrics(scarce).residual.water)<=1e-10);
 assert.deepEqual(advanceLife(restore(serialize(normal))),advanceLife(normal));assert.deepEqual(run(createLife(n),60),run(createLife(n),60));
 console.log('H01_DAY',JSON.stringify({n,ms,scarceMs,normal:metrics(normal),scarce:metrics(scarce)}));
});
test('risk and blocked movement with one action per minute',()=>{
 const seed=createLife(10,{risk:true}),before=serialize(seed),open=run(seed,10),closed=run(createLife(10,{risk:true,blocked:true}),10);
 assert.ok(open.counts.moves>0);assert.ok(closed.counts.blocked>0);assert.equal(closed.counts.moves,0);assert.equal(metrics(open).population,10);assert.equal(serialize(seed),before);
 assert.ok(closed.cognition.people.some(p=>p.memory.some(m=>m.kind==='move'&&!m.accepted)));assert.ok(new Set(open.last.map(r=>r.agentId)).size===open.last.length);assert.equal(metrics(open).regional.A+metrics(open).regional.B,10);
 const bad=JSON.parse(serialize(open));bad.people[0].waterM3=-1;assert.throws(()=>restore(JSON.stringify(bad)),/PERSON/);const corrupt=JSON.parse(serialize(open));corrupt.counts.births++;assert.throws(()=>restore(JSON.stringify(corrupt)),/BALANCE/);console.log('H01_RISK',JSON.stringify({open:metrics(open),blocked:metrics(closed)}));
});
test('native legacy observation into isolated persisted state',async()=>{
 const m=createUnifiedManager();let requestId=0,worldId=null,revision=0;
 const accept=async(kind,extra={})=>{const r=await m.dispatch({kind,requestId:++requestId,worldId,expectedRevision:revision,...extra});worldId=r.snapshot.worldId;revision=r.snapshot.revision;return r;};
 await accept('initialize',{source:'public'});await accept('step');const foodCellId='PX/7/0/21',waterCellId='PX/7/0/6';
 await accept('defineRegions',{regions:[{id:'r',cellIds:[foodCellId,waterCellId]}]});await accept('enableEcology');await accept('enableVillage',{regionId:'r',foodCellId,waterCellId});const r=await accept('step'),before=JSON.stringify(r.snapshot),status=m.status(),h=migrateLegacy(r.snapshot);
 assert.equal(h.people.length,10);assert.equal(h.cognition.tick,r.snapshot.tick);assert.deepEqual(restore(serialize(h)),h);assert.equal(JSON.stringify(r.snapshot),before);assert.deepEqual(m.status(),status);assert.equal(advanceLife(h).revision,1);
});
