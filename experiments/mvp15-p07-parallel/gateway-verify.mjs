import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import os from 'node:os';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import {openGateway} from './gateway.mjs';
const start=performance.now(),out='p07-gateway-evidence';mkdirSync(out,{recursive:true});
const rows=[];let example=null,peak=0;
const num=p=>{try{let x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);
const guard=()=>{peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30));assert(performance.now()-start<115000)};
function ledger(w){const m=B.metrics(w);assert.equal(m.population,w.life.initial.population+m.births-m.deaths);for(const v of Object.values(m.balance))assert(Math.abs(v)<1e-6);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0)}
const key=(g,id)=>({namespace:'P03_NATIVE',worldId:g.summary().worldId,agentId:id});
for(const [n,scenario,seed,ticks] of [[100,'normal',1,12],[100,'shortage',2,12],[100,'shortage',3,12],[100,'shock',1,12],[1000,'shortage',2,8]]){
 let w=B.createVillage(n,scenario==='shortage'?'shortage':'normal','normal','normal','infrastructure','adaptive',scenario==='shock'?'shock':'normal',seed);
 // Follow the pinned P03 shock fixture: reach the actual shock activation boundary.
 if(scenario==='shock')for(let i=0;i<2880;i++){w=B.advance(w);if(i%60===0)guard()}
 const raw=await B.save(w),g=await openGateway(raw,{maxObservers:Math.min(n,128),limit:5});
 const ids=w.life.people.slice(0,Math.min(n,128)).map(p=>p.id),caps=new Map(ids.map(id=>[id,g.open(key(g,id))]));
 const id=ids[0],h=caps.get(id);
 assert.deepEqual(Object.keys(h),['read']);assert.throws(()=>g.open({...key(g,id),worldId:'foreign'}));assert.throws(()=>g.open({...key(g,id),namespace:'P05_RESEARCH'}));assert.throws(()=>g.open({...key(g,id),receipt:{}}));assert.throws(()=>g.open(key(g,id)));assert.throws(()=>g.advanceOne(-1));assert.equal(await g.save(),raw);
 // Explicit revocation frees capacity. Old handle stays invalid after rebinding.
 g.close(h);assert.throws(()=>h.read());assert.throws(()=>g.close(h));const k=key(g,id),newH=g.open(k);k.agentId='forged';assert.equal(newH.read().identity.agentId,id);caps.set(id,newH);
 if(n>128)assert.throws(()=>g.open(key(g,w.life.people[128].id)));
 let observations=0,events=0,moves=0;
 for(let tick=0;tick<ticks;tick++){
  guard();const old=w,prior=await B.save(old);w=B.advance(old);g.advanceOne(old.revision);
  assert.equal(await g.save(),await B.save(w));assert.equal(await B.save(old),prior);ledger(w);
  const before=new Map(old.life.people.map(p=>[p.id,p.cellId])),after=new Map(w.life.people.map(p=>[p.id,p])),mind=new Map(w.life.cognition.people.map(p=>[p.id,p])),receipts=new Map(w.life.last.map(r=>[r.agentId,r]));
  const departures=w.life.last.filter(r=>r.accepted&&r.kind==='move');moves+=departures.length;
  for(const [agent,handle] of caps){
   if(!mind.get(agent)?.alive){assert.throws(()=>handle.read());caps.delete(agent);continue}
   const v=handle.read(),p=after.get(agent),m=mind.get(agent),r=receipts.get(agent);
   assert.equal(v.identity.agentId,agent);assert.equal(v.revision,w.revision);assert.equal(v.region.id,p.cellId);assert.equal(v.metricPosition,null);assert.equal(v.metricDistance,null);assert.equal(v.lineOfSight,'unknown');
   assert.equal(v.observation.facts.find(f=>f.key==='health').value,m.health);assert.equal(v.observation.facts.find(f=>f.key==='waterM3').value,p.waterM3);
   assert.equal(v.feedback.kind,r.kind);assert.equal(v.feedback.accepted,r.accepted);
   const expected=before.get(agent)===p.cellId?departures.filter(d=>d.cellId===p.cellId&&d.agentId!==agent).map(d=>d.agentId).sort().slice(0,5):[];
   assert.deepEqual(v.social.events.map(e=>e.subjectId),expected);assert(v.social.hypotheses.every(x=>x.knownIntent===false&&x.confidence===.35));assert(v.belief.facts.length<=32&&Object.isFrozen(v)&&Object.isFrozen(v.social.events));assert.equal(handle.read(),v);
   observations++;events+=expected.length;if(!example&&expected.length)example=v;
  }
  assert.equal(g.summary().population,w.life.cognition.people.filter(x=>x.alive).length);
 }
 const saved=await g.save(),resumed=await openGateway(saved);const chosen=[...caps.keys()][0],restored=resumed.open(key(resumed,chosen));assert.equal(restored.read().revision,w.revision);assert.equal(restored.read().feedback,null);assert.deepEqual(restored.read().social.events,[]);assert.equal(await resumed.save(),saved);resumed.advanceOne(w.revision);assert.equal(await resumed.save(),await B.save(B.advance(w)));
 if(scenario==='shortage')assert(moves>0&&events>0);
 rows.push({n,scenario,seed,ticks,observations,events,moves,exact:true,ledger:true,restoreExact:true,revocation:true});
}
assert(example);const result={status:'P07_GATEWAY_PASS',rows,example,peakRSS:peak,capBytes:cap,node:process.version,wallMs:performance.now()-start,scope:'exact P03 tick, bounded coordinator-only read capability; synthetic regional visibility; no metric coordinates; beliefs ephemeral'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
