import test from 'node:test';
import assert from 'node:assert/strict';
import {createCognition,migrateVillageObservation,propose,applyReceipts} from './policy.mjs';
import {createTrial,advanceTrial} from './sandbox.mjs';
import {createUnifiedManager} from '../../preview/unified-core.js';
test('actual legacy U05 observation read-only migration',async()=>{
 const m=createUnifiedManager();let requestId=0,worldId=null,revision=0;
 const accept=async(kind,extra={})=>{const r=await m.dispatch({kind,requestId:++requestId,worldId,expectedRevision:revision,...extra});worldId=r.snapshot.worldId;revision=r.snapshot.revision;return r;};
 await accept('initialize',{source:'public'});await accept('step');
 const foodCellId='PX/7/0/21',waterCellId='PX/7/0/6';
 await accept('defineRegions',{regions:[{id:'r',cellIds:[foodCellId,waterCellId]}]});await accept('enableEcology');await accept('enableVillage',{regionId:'r',foodCellId,waterCellId});const r=await accept('step');
 const before=JSON.stringify(r.snapshot),status=m.status();const l=migrateVillageObservation(r.snapshot),s=createCognition(l);
 assert.equal(s.people.length,10);assert.equal(s.tick,r.snapshot.tick);assert.deepEqual(s.people.map(p=>p.id).sort(),r.snapshot.agents.people.map(p=>p.id).sort());assert.equal(JSON.stringify(r.snapshot),before);assert.deepEqual(m.status(),status);
});
test('restricted observation, deterministic sorting, stale and duplicate rejection',()=>{
 const t=createTrial(10),s=t.cognition;
 const obs={worldId:s.worldId,tick:s.tick,revision:0,people:t.people.map(p=>({id:p.id,cellId:p.cellId,waterM3:null,foodKgC:null,localWaterM3:null,localFoodKgC:null,risk:null}))};
 const before=structuredClone(s),q=propose(s,obs);assert.ok(q.every(a=>a.kind==='observe'));assert.deepEqual(q,propose(s,{...obs,people:[...obs.people].reverse()}));assert.deepEqual(s,before);
 assert.throws(()=>propose(s,{...obs,tick:'60000000'}),/OBSERVATION/);assert.throws(()=>propose(s,{...obs,people:Array(10).fill(obs.people[0])}),/OBS_IDS/);
 const receipts=q.map(x=>({...x,accepted:true,reason:'mock',amount:x.amount}));assert.throws(()=>applyReceipts(s,obs,[...receipts.slice(1),receipts[1]]),/RECEIPT_COUNT/);
 assert.throws(()=>applyReceipts(s,obs,receipts.map((x,i)=>i?x:{...x,expectedRevision:2})),/RECEIPT/);
 const next=applyReceipts(s,obs,receipts);assert.equal(next.tick,'60000000');assert.ok(next.people.every(p=>p.memory.length===1));assert.deepEqual(s,before);
});
for(const count of [10,100])test('synthetic bounded 60-minute deterministic trial '+count,()=>{
 const run=(scarce)=>{let t=createTrial(count,scarce);const start=performance.now();let kinds=new Set(),rejected=0;for(let i=0;i<60;i++){const before=JSON.stringify(t);const n=advanceTrial(t);assert.equal(JSON.stringify(t),before);n.last.forEach(r=>{kinds.add(r.kind);if(!r.accepted)rejected++;});t=n;}return {t,kinds:[...kinds],rejected,ms:performance.now()-start};};
 const a=run(false),b=run(false),c=run(true);assert.deepEqual(a.t,b.t);assert.ok(a.kinds.length>=3);assert.ok(c.rejected>0);assert.equal(a.t.cognition.tick,'3600000000');assert.ok(a.t.cognition.people.every(p=>p.memory.length===16));const restored=JSON.parse(JSON.stringify(a.t));assert.deepEqual(advanceTrial(restored),advanceTrial(a.t));console.log('H_F10_TRIAL',JSON.stringify({count,normalMs:a.ms,scarceMs:c.ms,kinds:a.kinds,scarceRejected:c.rejected,normalResidual:a.t.history.at(-1).residual,scarceResidual:c.t.history.at(-1).residual}));
});
