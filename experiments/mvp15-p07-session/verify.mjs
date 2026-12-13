import assert from 'node:assert/strict';import {mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';import {join} from 'node:path';import os from 'node:os';
import * as B from '../w09-recovery/generated/world-p03.mjs';import {openSession} from './session.mjs';
const out='p07-session-evidence';mkdirSync(out,{recursive:true});
const start=performance.now(),mode=process.argv[2],rows=[];
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);
let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000)}
const key=(w,id)=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id});
function ledger(w){const m=B.metrics(w);assert.equal(m.population,w.life.initial.population+m.births-m.deaths);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const c of ['A','B'])assert(Math.abs(m.regions.residual[c][k])<1e-6)}}
function model(kind){
 return d=>{
  assert(Object.isFrozen(d)&&Object.isFrozen(d.people));assert.deepEqual(Object.keys(d.people[0]).sort(),['cellId','id']);assert.deepEqual(Object.keys(d).sort(),['people','regions','revision','worldId']);
  if(kind==='unknown')return null;
  const cells=d.regions.map(id=>({id,bounds:[0,0,20,20],walls:kind==='occluded'?[[[1.5,0],[1.5,5]]]:[],targets:[{id:'marker',kind:'hazard',position:[2,1],public:true,reliability:.95}]}));
  const routes=d.regions.map(id=>({cellId:id,neighborId:d.regions.find(x=>x!==id),signals:[
   {id:'sight',group:'sight',modality:'sight',position:[2,1],risk:0,reliability:.95,public:true},
   {id:'sound',group:'sound',modality:'hearing',position:[2,1],risk:kind==='conflict'?.95:0,reliability:kind==='occluded'?.1:.95,public:true},
   {id:'private-canary',group:'secret',modality:'sight',position:[1,1],risk:1,reliability:1,public:false}]}));
  return {geometry:{schema:'ws-p07-geometry-v1',source:'synthetic-model',modelId:'explicit-route-sensor-v1',worldId:d.worldId,revision:d.revision+(kind==='invalid'?1:0),cells,positions:d.people.map(p=>({id:p.id,cellId:p.cellId,position:[1,1],range:10}))},routeSignals:routes};
 };
}
async function audit(s,n){const raw=await s.save(),w=await B.restore(raw.world);ledger(w);assert.equal(s.population().population,B.metrics(w).population);assert.equal(s.population().revision,w.revision);return {w,raw}}
function locate(d,n){for(const e of readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory()){const f=locate(p,n);if(f)return f}else if(e.name===n)return p}}
if(mode==='archive'){
 for(const day of [1,7,45,90]){const path=locate('archived','human-'+day+'.json');assert(path);const raw=readFileSync(path,'utf8'),w=await B.restore(raw),s=await openSession(raw);const h=s.bind(key(w,w.life.people[0].id));assert.equal((await s.save()).world,raw);let next=w;for(let i=0;i<2;i++){s.advance(next.revision);next=B.advance(next);assert.equal((await s.save()).world,await B.save(next));assert.equal(h.read().revision,next.revision);ledger(next);guard()}const saved=await s.save(),resumed=await openSession(saved.world,{sidecar:saved.sidecar});s.advance(next.revision);resumed.advance(next.revision);assert.deepEqual(await s.save(),await resumed.save());rows.push({day,exact:true,restoreExact:true,revision:s.summary().revision})}
}else if(mode==='causal'){
 for(const [n,seed,ticks] of [[100,1,12],[100,2,12],[1000,3,8]]){
  const initial=B.createVillage(n,'shortage','normal','normal','infrastructure','adaptive','normal',seed),raw=await B.save(initial),sessions={},handles={};
  const kinds=['legacy','agree','conflict','occluded','unknown'];const chosen=initial.life.people.find(p=>p.cellId==='A').id;
  for(const k of kinds){sessions[k]=await openSession(raw,{mode:k==='legacy'?'legacy':'sensed',provider:k==='legacy'?null:model(k),maxObservers:2});handles[k]=sessions[k].bind(key(initial,chosen));assert.deepEqual(Object.keys(handles[k]),['read']);assert.throws(()=>sessions[k].bind({...key(initial,chosen),coordinate:[1,1]}))}
  let base=initial,first=null,observed=0,change=0;
  for(let t=0;t<ticks;t++){
   const rec={};for(const k of kinds){const s=sessions[k],r=s.advance(t),a=await audit(s,n);observed+=r.observed;const moves=a.w.life.last.filter(q=>q.cellId==='A'&&q.kind==='move');rec[k]={moves:moves.length,accepted:moves.filter(q=>q.accepted).length,counts:r.counts};const h=handles[k].read();assert.equal(h.current.agentId,chosen);assert.equal(h.decisionEvidence.revision,t);assert.equal(h.feedback.revision,t+1);assert(!JSON.stringify(h.decisionEvidence).includes('private-canary'))}
   base=B.advance(base);assert.equal((await sessions.legacy.save()).world,await B.save(base));assert.equal(rec.conflict.moves,0);assert.equal(rec.occluded.moves,0);assert.equal(rec.unknown.moves,0);
   if(t===0){assert(rec.agree.moves>0&&rec.conflict.moves===0);first={...rec,agent:handles.agree.read(),conflicted:handles.conflict.read()}}
   change+=rec.agree.moves;guard();
  }
  const s=sessions.agree,saved=await s.save(),r=await openSession(saved.world,{mode:'sensed',provider:model('agree'),sidecar:saved.sidecar});
  assert.deepEqual(await r.save(),saved);assert.throws(()=>s.advance(-1));assert.deepEqual(await s.save(),saved);
  await assert.rejects(()=>openSession(saved.world,{mode:'sensed',sidecar:saved.sidecar.replace(/"sha256":"./,'sha256":"x')}));await assert.rejects(()=>openSession(raw,{mode:'sensed',sidecar:saved.sidecar}));
  s.advance(ticks);r.advance(ticks);assert.deepEqual(await s.save(),await r.save());assert(change>0);
  let kind='agree';const bad=await openSession(raw,{mode:'sensed',provider:d=>model(kind)(d)}),h=bad.bind(key(initial,chosen));bad.advance(0);const before=await bad.save(),view=h.read();kind='invalid';assert.throws(()=>bad.advance(1),/P07_GEOMETRY_BINDING/);assert.deepEqual(await bad.save(),before);assert.equal(h.read(),view);kind='agree';bad.advance(1);
  rows.push({n,seed,ticks,observed,moveProposals:change,first,legacyExact:true,ledger:true,restoreExact:true,rollback:true});
 }
 // Explicit memory expiration: after one real sensed step hide all modeled signals.
 let k='agree';const w=B.createVillage(100,'shortage','normal','normal','infrastructure','adaptive','normal',1),s=await openSession(await B.save(w),{mode:'sensed',provider:d=>model(k)(d)});s.advance(0);k='unknown';const history=[];for(let i=1;i<=3;i++)history.push(s.advance(i).counts);assert((history[0].memory??0)>0);assert.equal(history[2].memory??0,0);assert.equal(history[2].unknown,100);rows.push({memoryExpiration:history});
}else if(mode==='lifecycle'){
 let w=B.createVillage(100,'normal','normal','normal','infrastructure','adaptive','normal',2);for(let i=0;i<1439;i++){w=B.advance(w);if(i%60===0)guard()}
 const mother=w.life.people.find(p=>p.sex==='F'&&w.life.cognition.people.find(m=>m.id===p.id)?.alive),victim=w.life.cognition.people.find(m=>m.alive&&m.id!==mother.id);mother.pregnancyDays=279;victim.health=1e-9;victim.thirst=1;victim.h07.water.initial+=100;victim.h07.water.deficit+=100;
 const raw=await B.save(w),s=await openSession(raw),h=s.bind(key(w,victim.id));s.advance(w.revision);const next=B.advance(w),a=await audit(s,100);assert.equal(a.raw.world,await B.save(next));const born=next.life.people.find(p=>!w.life.people.some(q=>q.id===p.id));assert(born);assert.throws(()=>h.read());assert.equal(s.bind(key(next,born.id)).read().identity.agentId,born.id);const resumed=await openSession(a.raw.world,{sidecar:a.raw.sidecar});assert.deepEqual(await resumed.save(),a.raw);rows.push({birth:born.id,death:victim.id,syntheticIntervention:true,restoreExact:true});
}else throw Error('MODE');
const report={status:'P07_CAUSAL_SESSION_PASS',mode,rows,peakRSS:peak,capBytes:cap,wallMs:performance.now()-start,node:process.version,scope:'explicit modeled sensory evidence; P03 physical authority; no actual native coordinates'};writeFileSync(out+'/result.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
