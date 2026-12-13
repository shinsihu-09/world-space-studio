import assert from 'node:assert/strict';import * as B from '../w09-recovery/generated/world-p03.mjs';import {createSocialChannel} from './social.mjs';import {writeFileSync,readFileSync} from 'node:fs';import os from 'node:os';
const readNum=p=>{try{const v=readFileSync(p,'utf8').trim();return /^\d+$/.test(v)?Number(v):Infinity}catch{return Infinity}};
const cg=readNum('/sys/fs/cgroup/memory.max'),used=readNum('/sys/fs/cgroup/memory.current'),cap=Math.min(2*1024**3,Math.floor(os.freemem()*.7),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor((cg-used)*.7):Infinity);assert(cap>0);let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<cap&&process.resourceUsage().maxRSS*1024<cap,'P07_SOCIAL_RESOURCE')}
const cases=[],start=performance.now();
for(const [n,ticks] of [[100,24],[1000,6]]){
 let w=B.createVillage(n,'shortage','normal','normal','infrastructure','adaptive','normal',1);const c=createSocialChannel(w,{maxObservers:128}),d=createSocialChannel(w,{maxObservers:128});const observers=new Map(),peers=new Map();
 // Balanced selection from each cell; not a claim of all-person visibility.
 for(const cell of ['A','B'])for(const x of w.life.people.filter(p=>p.cellId===cell).slice(0,64)){observers.set(x.id,c.bind(x.id));peers.set(x.id,d.bind(x.id))}
 let accepted=0,observed=0,hypotheses=0,empty=0,privacyPairs=0,example=null;const times=[];
 for(let i=0;i<ticks;i++){
  guard();const before=await B.save(w),next=B.advance(w),saved=await B.save(next);
  const alt=structuredClone(next);for(const m of alt.life.cognition.people){m.hunger=0;m.thirst=1;m.health=.42;m.privateGoal='SYNTHETIC_PRIVATE_CANARY'}
  for(const p of alt.life.people){p.cash=123456;p.privateNote='SYNTHETIC_PRIVATE_CANARY'}
  for(const q of alt.life.last){q.reason='SYNTHETIC_PRIVATE_CANARY';q.alternatives=[]}
  const a=performance.now();c.advance(next);const snapshots=[...observers].map(([id,o])=>[id,o.read()]);times.push(performance.now()-a);d.advance(alt);
  const previous=new Map(w.life.people.map(p=>[p.id,p.cellId])),current=new Map(next.life.people.map(p=>[p.id,p.cellId])),moves=next.life.last.filter(q=>q.accepted&&q.kind==='move');
  accepted+=moves.length;assert.equal(c.summary().publicDepartures,moves.length);
  for(const [id,x] of snapshots){
   assert.deepEqual(x,peers.get(id).read(),'PRIVATE_NONINTERFERENCE');privacyPairs++;
   const expected=previous.get(id)===current.get(id)?moves.filter(q=>q.cellId===current.get(id)&&q.agentId!==id).sort((a,b)=>a.agentId<b.agentId?-1:a.agentId>b.agentId?1:0).slice(0,32):[];
   assert.deepEqual(x.events.map(e=>e.subjectId),expected.map(q=>q.agentId),'PUBLIC_SCOPE');
   assert.equal(x.events.length,x.hypotheses.length);assert(!/SYNTHETIC_PRIVATE_CANARY|alternatives|hunger|cash|privateGoal/.test(JSON.stringify(x)));
   for(const h of x.hypotheses)assert(h.confidence<=.5&&!h.knownIntent&&h.observedAtRevision===next.revision);
   observed+=x.events.length;hypotheses+=x.hypotheses.length;if(!x.events.length)empty++;
   if(!example&&x.events.length)example={observerId:id,event:x.events[0],hypothesis:x.hypotheses[0]};
  }
  assert.equal(await B.save(w),before);assert.equal(await B.save(next),saved);const m=B.metrics(next);assert.equal(m.population,n+m.births-m.deaths);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P'])assert(Math.abs(m.balance[k])<1e-6);w=next;
 }
 assert(accepted>0&&observed>0&&empty>0&&example,'FIXTURE');times.sort((a,b)=>a-b);
 const restored=await B.restore(await B.save(w));const c2=createSocialChannel(restored);const id=w.life.people[0].id,a=c2.bind(id);assert.equal(a.read().events.length,0); // ephemeral observations deliberately not replayed
 cases.push({n,ticks,observers:observers.size,accepted,observed,hypotheses,empty,privacyPairs,example,medianChannelMs:times[Math.floor(times.length/2)],ledger:true,readOnly:true,privacy:true,ephemeralRestore:true});guard();
}
const result={status:'P07_SOCIAL_PASS',fixture:'same-cell stationary witness of accepted departure only; synthetic regional access; no true intent access',cases,wallMs:performance.now()-start,peakSampledRssBytes:peak,processHighWaterBytes:process.resourceUsage().maxRSS*1024,capBytes:cap,node:process.version,cpu:os.cpus()[0].model};writeFileSync('p07-evidence/social.json',JSON.stringify(result,null,2));console.log('P07_SOCIAL_PASS',JSON.stringify(result));
