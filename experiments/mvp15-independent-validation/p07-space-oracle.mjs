// Independent acceptance oracle. Does not import spatial projection or sensor implementation.
import assert from 'node:assert/strict';import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';import os from 'node:os';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import {openSession} from '../mvp15-p07-session/session.mjs';
const start=performance.now(),out='p07-independent-evidence';mkdirSync(out,{recursive:true});
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);let peak=0;
function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000)}
const decode=s=>JSON.parse(JSON.parse(s.spatial).payload).space;
const key=(w,id)=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id});
function wall(a,b){if(a[0]===b[0])return a[0]===15&&Math.max(a[1],b[1])>=0&&Math.min(a[1],b[1])<=35;const q=(15-a[0])/(b[0]-a[0]);const y=a[1]+q*(b[1]-a[1]);return q>=0&&q<=1&&y>=0&&y<=35}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const visible=(a,b)=>dist(a,b)<=10&&!wall(a,b);
function ledger(w){const m=B.metrics(w);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.energyResidualJ,0);assert.equal(m.city.materialResidual,0);for(const k of ['water','C','N','P'])assert(Math.abs(m.balance[k])<1e-6)}
const rows=[];
for(const [n,seed,ticks] of [[100,17,12],[100,29,12],[1000,37,8]]){
 const w=B.createVillage(n,'shortage','normal','normal','infrastructure','adaptive','normal',seed),raw=await B.save(w),s=await openSession(raw,{mode:'sensed',spatial:{initialize:true,seed},maxObservers:128}),initial=await s.save();
 let previous=decode(initial),oldWorld=w,checks=0,blocked=0,distant=0,visibleCount=0,events=0,filtered=0,moves=0,denied=0,nearActions=0,farActions=0,noiseChecks=0;
 // All for 100; stratified 128 for 1000. No use of position data inside agent API except own.
 // E2: first 128 lexicographic IDs missed *positive* social visibility in n=1000
 // although all observed negative/filtered assertions were exact. Select extra
 // witnesses from an independently run same-state first-tick receipt fixture.
 // Retain the per-seed positive and negative coverage requirements unchanged.
 let targeted=[];
 if(n>128){
  const preview=await openSession(raw,{mode:'sensed',spatial:{initialize:true,seed}});preview.advance(0);
  const candidate=await B.restore((await preview.save()).world),old=new Map(previous.positions.map(p=>[p.id,p])),now=new Map(candidate.life.people.map(p=>[p.id,p.cellId]));
  targeted=previous.positions.filter(p=>now.get(p.id)===p.cellId&&candidate.life.last.filter(q=>q.accepted&&q.kind==='move'&&q.cellId===p.cellId&&q.agentId!==p.id).sort((u,v)=>u.agentId<v.agentId?-1:u.agentId>v.agentId?1:0).slice(0,32).some(q=>visible(p.position,old.get(q.agentId).position))).slice(0,32).map(p=>p.id);
  assert(targeted.length>0,'POSITIVE_WITNESS_FIXTURE');
 }
 const ids=[...new Set([...targeted,...previous.positions.map(p=>p.id)])].slice(0,Math.min(n,128)),handles=new Map(ids.map(id=>[id,s.bind(key(w,id))]));
 for(let t=0;t<ticks;t++){
  const old=new Map(previous.positions.map(p=>[p.id,p])),r=s.advance(t),saved=await s.save(),next=decode(saved),world=await B.restore(saved.world),newMap=new Map(next.positions.map(p=>[p.id,p])),receipts=world.life.last,by=new Map(receipts.map(q=>[q.agentId,q]));
  ledger(world);assert.equal(next.positions.length,world.life.cognition.people.filter(m=>m.alive).length);
  for(const [id,p] of old){const q=newMap.get(id),receipt=by.get(id);if(!q)continue;assert(receipt);if(receipt.kind==='move'&&receipt.accepted){assert.equal(q.cellId,receipt.destination);assert.deepEqual(q.position,[10,10]);moves++}else{assert.deepEqual(q,p);if(receipt.kind==='move')denied++}}
  for(const [id,h] of handles){const a=old.get(id),b=newMap.get(id),x=h.read(),ev=x.decisionEvidence,p=a.position;assert.equal(ev.revision,t);assert.deepEqual(ev.position,p);assert.deepEqual(x.currentSpace.position,b.position);const marker=ev.visible.find(z=>z.id==='portal'),see=visible(p,[10,10]);assert.equal(Boolean(marker),see);
   if(see){visibleCount++;assert(Math.abs(marker.distanceM-dist(p,[10,10]))<1e-12);assert(ev.status==='fused'||ev.status==='single'||ev.status==='memory');const site=oldWorld.life.sites.find(z=>z.id!==a.cellId);assert(Math.abs(ev.risk-site.risk)<=.0100000001);noiseChecks++;if(a.cellId==='A'&&t===0&&x.feedback.kind==='move')nearActions++}
   else{if(dist(p,[10,10])>10)distant++;else blocked++;if(t===0&&a.cellId==='A'&&x.feedback.kind==='move')farActions++}
   const candidates=a.cellId===b.cellId?receipts.filter(q=>q.accepted&&q.kind==='move'&&q.cellId===a.cellId&&q.agentId!==id).sort((u,v)=>u.agentId<v.agentId?-1:u.agentId>v.agentId?1:0).slice(0,32):[];
   const expected=candidates.filter(q=>visible(p,old.get(q.agentId).position)).map(q=>q.agentId);assert.deepEqual(x.social.events.map(e=>e.subjectId),expected);assert.deepEqual(x.social.hypotheses.map(e=>e.subjectId),expected);assert(x.social.hypotheses.every(e=>!e.knownIntent&&e.confidence<=.5));events+=expected.length;filtered+=candidates.length-expected.length;
   checks++;
  }
  previous=next;oldWorld=world;guard()
 }
 console.log('P07_COVERAGE',JSON.stringify({n,seed,ticks,checks,visibleCount,blocked,distant,events,filtered,moves,denied,nearActions,farActions,noiseChecks}));
 assert(moves>0&&visibleCount>0&&blocked>0&&distant>0&&events>0&&filtered>0&&noiseChecks>0&&nearActions>0&&farActions===0,'COVERAGE');
 const pair=await s.save(),resumed=await openSession(pair.world,{mode:'sensed',sidecar:pair.sidecar,spatial:{save:pair.spatial}});assert.deepEqual(await resumed.save(),pair);s.advance(ticks);resumed.advance(ticks);assert.deepEqual(await s.save(),await resumed.save());
 const h=handles.values().next().value,id=h.read().identity.agentId;s.revoke(h);assert.throws(()=>h.read());const fresh=s.bind(key(w,id)).read();assert.equal(fresh.feedback,null);assert.equal(fresh.social,null);assert.equal(fresh.decisionEvidence,null);
 rows.push({n,seed,ticks,checks,visibleCount,blocked,distant,events,filtered,moves,denied,nearActions,farActions,noiseChecks,restoreExact:true,capability:true})
}
const result={status:'P07_INDEPENDENT_SPACE_PASS',rows,peakRSS:peak,wallMs:performance.now()-start,scope:'independent geometric oracle, receipt and bounded privacy; modeled local space only'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
