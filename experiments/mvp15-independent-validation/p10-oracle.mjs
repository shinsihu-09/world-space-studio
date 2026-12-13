// Independent oracle: no import of P10 learning or update implementation.
import assert from 'node:assert/strict';import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';import {createHash} from 'node:crypto';import os from 'node:os';
import * as B from '../w09-recovery/generated/world-p03.mjs';import {openSession} from '../mvp15-p07-session/session.mjs';
const start=performance.now(),out='p10-independent-evidence';mkdirSync(out,{recursive:true});
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000)}
const decode=(a,k)=>JSON.parse(JSON.parse(a[k]).payload),digest=x=>createHash('sha256').update(x).digest('hex'),near=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} != ${b}`),clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),cmp=(a,b)=>a<b?-1:a>b?1:0;
const flex=new Set(['work','rest','study','observe']),key=(w,id)=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id});
function wall(a,b){if(a[0]===b[0])return a[0]===15&&Math.max(a[1],b[1])>=0&&Math.min(a[1],b[1])<=35;const q=(15-a[0])/(b[0]-a[0]),y=a[1]+q*(b[1]-a[1]);return q>=0&&q<=1&&y>=0&&y<=35}
function oracleEvents(id,old,receipts){const p=old.get(id),own=receipts.get(id);if(!p||own.accepted&&own.kind==='move')return [];
 const out=[];for(const r of receipts.values()){if(!r.accepted||!['work','study'].includes(r.kind)||id===r.agentId||r.cellId!==p.cellId)continue;const a=old.get(r.agentId);assert(a);const distance=Math.hypot(a.position[0]-p.position[0],a.position[1]-p.position[1]);if(distance>10||wall(p.position,a.position))continue;out.push({actor:r.agentId,kind:r.kind,cell:r.cellId,revision:own.expectedRevision,confidence:1-.5*distance/10,source:'modeled-public-demonstration'})}
 return out.sort((a,b)=>b.confidence-a.confidence||cmp(a.actor,b.actor)).slice(0,4)
}
function opts(a,learning=true){return {mode:'sensed',sidecar:a.sidecar,spatial:{save:a.spatial},psychology:{save:a.psychology},planning:{save:a.planning},...(learning?{learning:{save:a.learning}}:{})}}
function noHints(a){const payload=decode(a,'learning');for(const p of payload.state.people)p.hints=[];const x=JSON.stringify(payload);return {...a,learning:JSON.stringify({payload:x,sha256:digest(x)})}}
function ledger(w){const m=B.metrics(w);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const c of ['A','B'])assert(Math.abs(m.regions.residual[c][k])<1e-6)}}
const rows=[];
for(const [seed,scenario] of [[61,'normal'],[73,'shortage'],[89,'normal']]){
 const n=100,ticks=64,w=B.createVillage(n,scenario,'normal','normal','infrastructure','adaptive','normal',seed),raw=await B.save(w),s=await openSession(raw,{mode:'sensed',spatial:{initialize:true,seed},psychology:{initialize:true,seed,influence:true},planning:{initialize:true},learning:{initialize:true,seed,trainTicks:24,holdoutTicks:12}});
 let saved=await s.save(),oldWorld=w,prior=decode(saved,'learning').state,events=0,updated=0,frozen=0,demonstrated=0,trust=0,skill=0,socialPred=0,matched=0,sameStateChanged=0,hintChanged=0,hintForks=0,baseAccepted=0,activeAccepted=0,baseReward=0,activeReward=0,corrections=0,exchanges=0,baseWall=0,activeWall=0;
 const h=s.bind(key(w,w.life.people[0].id));
 for(let t=0;t<ticks;t++){
  const old=new Map(prior.people.map(p=>[p.id,p])),pos=new Map(decode(saved,'spatial').space.positions.map(p=>[p.id,p])),oldM=new Map(oldWorld.life.cognition.people.map(p=>[p.id,p]));
  let base=null,masked=null;if(t%8===0){const b=await openSession(saved.world,opts(saved,false));let now=performance.now();b.advance(t);baseWall+=performance.now()-now;base=await B.restore((await b.save()).world);ledger(base);if(t>0){const m=await openSession(saved.world,opts(noHints(saved)));m.advance(t);masked=await B.restore((await m.save()).world);ledger(masked);hintForks++}}
  let now=performance.now();s.advance(t);activeWall+=performance.now()-now;const a=await s.save(),world=await B.restore(a.world),next=decode(a,'learning').state,neu=new Map(next.people.map(p=>[p.id,p])),rs=new Map(world.life.last.map(r=>[r.agentId,r])),newM=new Map(world.life.cognition.people.map(m=>[m.id,m])),baseR=base?new Map(base.life.last.map(r=>[r.agentId,r])):null,maskR=masked?new Map(masked.life.last.map(r=>[r.agentId,r])):null,baseM=base?new Map(base.life.cognition.people.map(p=>[p.id,p])):null;
  for(const [id,r] of rs){const p=old.get(id),q=neu.get(id),m=oldM.get(id),z=newM.get(id),l=q.last,receipt=z.h07.memory.at(-1),k=r.cellId+':'+r.kind,estimate=p.estimates[k]??{p:.5,q:0,n:0},y=Number(r.accepted);
   const hints=p.hints.filter(v=>v.cell===r.cellId&&v.kind===r.kind&&t-v.revision<=6),weight=hints.length?Math.min(.15,.08*hints.reduce((a,v)=>a+(p.peers[v.actor]?.trust??.5)*v.confidence,0)/hints.length)/(1+estimate.n*.1):0;
   near(l.prediction,estimate.p*(1-weight)+weight);if(weight>0&&estimate.p<1)socialPred++;
   assert.equal(l.kind,r.kind);assert.equal(l.accepted,r.accepted);assert.equal(l.reward,receipt.reward);assert.equal(l.revision,t);
   const ph=t<24?'train':t<36?'holdout':'adapt';assert.equal(l.phase,ph);
   near(q.metrics[ph].learnedLoss-p.metrics[ph].learnedLoss,(l.prediction-y)**2);near(q.metrics[ph].baselineLoss-p.metrics[ph].baselineLoss,(l.baseline-y)**2);
   if(ph==='holdout'){assert.deepEqual(q.estimates,p.estimates);assert.deepEqual(q.peers,p.peers);assert.equal(q.counters.updates,p.counters.updates);frozen++}
   else{const e=q.estimates[k];assert.equal(e.n,estimate.n+1);near(e.p,.8*estimate.p+.2*y);near(e.q,.8*estimate.q+.2*receipt.reward);const corr=(estimate.p>=.65&&!r.accepted)||(estimate.p<=.35&&r.accepted);assert.equal(q.counters.corrections-p.counters.corrections,Number(corr));corrections+=Number(corr);updated++;
    for(const hint of hints){const peer=p.peers[hint.actor],npeer=q.peers[hint.actor];if(peer&&npeer){near(npeer.trust,.8*peer.trust+.2*y);assert.equal(npeer.checked,peer.checked+1);trust++}}
   }
   const ex=oracleEvents(id,pos,rs);assert.deepEqual(l.publicEvents,ex);demonstrated+=ex.length;assert(q.hints.every(x=>x.actor!==id&&x.revision<t+1));
   near(z.skill,clamp(m.skill+(r.accepted&&r.kind==='work'?.0003:r.accepted&&r.kind==='study'?.0005:0)));skill+=Number(r.accepted&&['work','study'].includes(r.kind));
   const risk=world.life.sites.find(x=>x.id===r.cellId).risk;
   for(const alt of r.alternatives){assert(alt.p10);if(risk>=.5||m.health<.5||m.hunger>=.7||m.thirst>=.7){assert(alt.p10.guarded);assert.equal(alt.p10.delta,0)}if(!flex.has(alt.kind))assert.equal(alt.p10.delta,0);assert(Math.abs(alt.p10.delta)<=.35+1e-12);if(ph==='holdout')assert(!alt.p10.probe)}
   if(baseR){const br=baseR.get(id),by=new Map(br.alternatives.map(a=>[a.kind,a]));assert.equal(r.alternatives.length,by.size);for(const alt of r.alternatives){const b=by.get(alt.kind);assert(b);for(const k of ['kind','amount','unit','destination','expected','base'])assert.equal(alt[k],b[k])}matched++;sameStateChanged+=Number(r.kind!==br.kind);baseAccepted+=Number(br.accepted);activeAccepted+=y;baseReward+=baseM.get(id).h07.memory.at(-1).reward;activeReward+=receipt.reward}
   if(maskR)hintChanged+=Number(maskR.get(id).kind!==r.kind);events++;
  }
  exchanges+=world.technology.infoSent-oldWorld.technology.infoSent;
  assert.equal(world.technology.infoEnergyJ,world.technology.infoSent*200);ledger(world);saved=a;prior=next;oldWorld=world;guard()
 }
 assert(events===n*ticks&&updated===n*52&&frozen===n*12&&demonstrated>0&&trust>0&&socialPred>0&&skill>0&&matched===800);
 const r=await openSession(saved.world,opts(saved));assert.deepEqual(await r.save(),saved);r.advance(ticks);s.advance(ticks);assert.deepEqual(await s.save(),await r.save());s.revoke(h);assert.throws(()=>h.read());assert.equal(s.bind(key(w,w.life.people[0].id)).read().feedback,null);
 rows.push({seed,scenario,ticks,events,updated,frozen,demonstrated,trust,skill,socialPred,matched,sameStateChanged,hintChanged,hintForks,baseAccepted,activeAccepted,baseReward,activeReward,corrections,exchanges,baseWall,activeWall,restoreExact:true})
}
assert(rows.reduce((a,b)=>a+b.hintChanged,0)>0,'SOCIAL_CAUSAL_COVERAGE');assert(rows.reduce((a,b)=>a+b.corrections,0)>0,'CORRECTION_COVERAGE');
const result={status:'P10_INDEPENDENT_PASS',rows,peakRSS:peak,wallMs:performance.now()-start,scope:'same-state P09 baseline and hint-removal counterfactual; independent geometry, receipt learning, skill, conservation'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
