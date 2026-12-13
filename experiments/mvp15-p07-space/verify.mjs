import assert from 'node:assert/strict';import {mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';import {join} from 'node:path';import os from 'node:os';
import * as B from '../w09-recovery/generated/world-p03.mjs';import {openSession} from '../mvp15-p07-session/session.mjs';
const out='p07-space-evidence';mkdirSync(out,{recursive:true});const start=performance.now(),mode=process.argv[2],rows=[];
const key=(w,id)=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id});
const state=raw=>JSON.parse(JSON.parse(raw.spatial).payload).space;
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);let peak=0;
function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000)}
function ledger(w){const m=B.metrics(w);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const c of ['A','B'])assert(Math.abs(m.regions.residual[c][k])<1e-6)}}
function oracle(old,next,w){const prev=new Map(old.positions.map(p=>[p.id,p])),live=new Set(w.life.cognition.people.filter(m=>m.alive).map(m=>m.id)),bodies=new Map(w.life.people.map(p=>[p.id,p])),receipts=new Map(w.life.last.map(r=>[r.agentId,r]));let moves=0,stays=0,birth=0;
 assert.equal(next.positions.length,live.size);assert.equal(new Set(next.positions.map(p=>p.id)).size,live.size);for(const p of next.positions){assert(live.has(p.id));assert.equal(p.cellId,bodies.get(p.id).cellId);assert(p.position.every(x=>x>=0&&x<=100));const prior=prev.get(p.id);if(!prior){birth++;continue}const r=receipts.get(p.id);assert(r);if(r.accepted&&r.kind==='move'){moves++;assert.equal(p.cellId,r.destination);assert.deepEqual(p.position,[10,10]);assert.equal(p.since,w.revision)}else{stays++;assert.deepEqual(p,prior)}}return {moves,stays,birth}}
function locate(d,n){for(const e of readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory()){const f=locate(p,n);if(f)return f}else if(e.name===n)return p}}
if(mode==='live'){
 for(const [n,seed,ticks] of [[100,1,24],[100,2,24],[1000,3,12]]){
  const w=B.createVillage(n,'shortage','normal','normal','infrastructure','adaptive','normal',seed),raw=await B.save(w),s=await openSession(raw,{mode:'sensed',spatial:{initialize:true,seed},maxObservers:128});let saved=await s.save(),old=state(saved),moves=0,stays=0,counts={},examples=[];
  const ids=old.positions.filter(p=>p.cellId==='A').slice(0,100).map(p=>p.id),handles=ids.map(id=>s.bind(key(w,id)));
  assert.equal(saved.world,raw);assert.equal(old.initializedAt,0);assert.deepEqual(state(await (await openSession(raw,{mode:'sensed',spatial:{initialize:true,seed}})).save()),old);
  for(let t=0;t<ticks;t++){const r=s.advance(t);saved=await s.save();const next=state(saved),world=await B.restore(saved.world),a=oracle(old,next,world);moves+=a.moves;stays+=a.stays;ledger(world);
   for(const [k,v] of Object.entries(r.counts))counts[k]=(counts[k]??0)+v;
   const prev=new Map(old.positions.map(p=>[p.id,p]));for(const h of handles){const x=h.read(),p=prev.get(x.identity.agentId);assert.equal(x.currentSpace.revision,t+1);assert.deepEqual(x.decisionEvidence.position,p.position);assert.equal(x.decisionEvidence.source,'owned-modeled-space');assert.equal(x.feedback.revision,t+1);for(const e of x.social.events){const q=prev.get(e.subjectId);assert.equal(q.cellId,p.cellId);assert(Math.hypot(p.position[0]-q.position[0],p.position[1]-q.position[1])<=10);assert(!x.social.hypotheses.find(y=>y.subjectId===e.subjectId).knownIntent)}if(t===0&&examples.length<3&&!examples.some(y=>y.status===x.decisionEvidence.status))examples.push({id:x.identity.agentId,status:x.decisionEvidence.status,position:p.position,kind:x.feedback.kind,accepted:x.feedback.accepted})}
   old=next;guard();
  }
  assert(moves>0&&stays>0);assert((counts.fused??0)+(counts.single??0)>0);assert((counts.unknown??0)>0);
  const resumed=await openSession(saved.world,{mode:'sensed',sidecar:saved.sidecar,spatial:{save:saved.spatial}});assert.deepEqual(await resumed.save(),saved);
  await assert.rejects(()=>openSession(saved.world,{mode:'sensed',sidecar:saved.sidecar,spatial:{save:saved.spatial.replace(/"sha256":"./,'sha256":"x')}}));
  await assert.rejects(()=>openSession(raw,{mode:'sensed',spatial:{save:saved.spatial}}));
  assert.throws(()=>s.advance(-1));assert.deepEqual(await s.save(),saved);s.advance(ticks);resumed.advance(ticks);assert.deepEqual(await resumed.save(),await s.save());
  const h=handles[0];s.revoke(h);assert.throws(()=>h.read());const fresh=s.bind(key(w,ids[0])).read();assert.equal(fresh.decisionEvidence,null);assert.equal(fresh.feedback,null);assert(fresh.currentSpace);
  rows.push({n,seed,ticks,moves,stays,counts,examples,restoreExact:true,rollback:true,privateView:true});
 }
}else if(mode==='archive'){
 for(const day of [1,7,45,90]){const path=locate('archived','human-'+day+'.json');assert(path);const raw=readFileSync(path,'utf8'),w=await B.restore(raw),s=await openSession(raw,{mode:'sensed',spatial:{initialize:true,seed:2}});const a=await s.save();assert.equal(a.world,raw);assert.equal(state(a).initializedAt,w.revision);s.advance(w.revision);const b=await s.save(),q=await B.restore(b.world);oracle(state(a),state(b),q);ledger(q);const resumed=await openSession(b.world,{mode:'sensed',sidecar:b.sidecar,spatial:{save:b.spatial}});resumed.advance(q.revision);s.advance(q.revision);assert.deepEqual(await resumed.save(),await s.save());rows.push({day,initialRevision:w.revision,people:state(a).positions.length,originalBytes:true,restoreExact:true});guard()}
}else if(mode==='lifecycle'){
 let w=B.createVillage(100,'normal','normal','normal','infrastructure','adaptive','normal',2);for(let i=0;i<1439;i++){w=B.advance(w);if(i%60===0)guard()}
 const mother=w.life.people.find(p=>p.sex==='F'&&w.life.cognition.people.find(m=>m.id===p.id)?.alive),victim=w.life.cognition.people.find(m=>m.alive&&m.id!==mother.id);mother.pregnancyDays=279;victim.health=1e-9;victim.thirst=1;victim.h07.water.initial+=100;victim.h07.water.deficit+=100;
 const raw=await B.save(w),s=await openSession(raw,{mode:'sensed',spatial:{initialize:true,seed:2}}),h=s.bind(key(w,victim.id)),a=await s.save();s.advance(w.revision);const b=await s.save(),q=await B.restore(b.world),next=state(b);ledger(q);const o=oracle(state(a),next,q);assert.equal(o.birth,1);assert(!next.positions.some(p=>p.id===victim.id));assert.throws(()=>h.read());const born=next.positions.find(p=>!state(a).positions.some(r=>r.id===p.id));assert(s.bind(key(q,born.id)).read().currentSpace);rows.push({birth:born.id,death:victim.id,controlled:true,spaceCoverage:next.positions.length});guard()
}else throw Error('MODE');
const result={status:'P07_OWNED_SPACE_PASS',mode,rows,peakRSS:peak,wallMs:performance.now()-start,scope:'new simulated local coordinates; native region moves remain discrete P03 receipts'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result))
