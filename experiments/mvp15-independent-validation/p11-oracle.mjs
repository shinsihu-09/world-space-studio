// Independent P11 audit: no import of contract implementation; compare actual P10 forks.
import assert from 'node:assert/strict';import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';import os from 'node:os';
import * as B from '../w09-recovery/generated/world-p03.mjs';import {openSession} from '../mvp15-p07-session/session.mjs';
const out='p11-independent-evidence';mkdirSync(out,{recursive:true});const start=performance.now(),rows=[];
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000)}
const state=(a,k)=>JSON.parse(JSON.parse(a[k]).payload).state,cmp=(a,b)=>a<b?-1:a>b?1:0,near=(a,b)=>assert(Math.abs(a-b)<1e-10),key=(w,id)=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id});
function opts(a,cooperation=true){return {mode:'sensed',sidecar:a.sidecar,spatial:{save:a.spatial},psychology:{save:a.psychology},planning:{save:a.planning},learning:{save:a.learning},...(cooperation?{cooperation:{save:a.cooperation}}:{})}}
function ledger(w){const m=B.metrics(w);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const c of ['A','B'])assert(Math.abs(m.regions.residual[c][k])<1e-6)}}
const receiptKey=r=>JSON.stringify([r.agentId,r.kind,r.amount,r.unit,r.destination,r.accepted,r.reason]);
for(const [seed,scenario,society] of [[61,'normal','infrastructure'],[73,'shortage','welfare'],[89,'normal','fragmented']]){
 const n=100,ticks=64,w=B.createVillage(n,scenario,'normal','normal',society,'adaptive','normal',seed),raw=await B.save(w),s=await openSession(raw,{mode:'sensed',spatial:{initialize:true,seed},psychology:{initialize:true,seed},planning:{initialize:true},learning:{initialize:true,seed},cooperation:{initialize:true}});
 let saved=await s.save(),prior=state(saved,'cooperation'),oldWorld=w,offered=0,settled=0,declined=0,failed=0,paid=0,changes=0,forked=0,exactEconomic=0,exactPaid=0,eligible=0,raised=0,trust=0,matched=0,guarded=0;
 const h=s.bind(key(w,w.life.people[0].id));
 for(let t=0;t<ticks;t++){
  const old=new Map(prior.people.map(p=>[p.id,p])),minds=new Map(oldWorld.life.cognition.people.map(m=>[m.id,m])),body=new Map(oldWorld.life.people.map(p=>[p.id,p]));let base=null;
  if(prior.offers.length){const f=await openSession(saved.world,opts(saved,false));f.advance(t);base=await B.restore((await f.save()).world);ledger(base);forked++}
  s.advance(t);const a=await s.save(),world=await B.restore(a.world),next=state(a,'cooperation'),learn=state(a,'learning'),rs=new Map(world.life.last.map(r=>[r.agentId,r])),neu=new Map(next.people.map(p=>[p.id,p])),lc=new Map(learn.people.map(p=>[p.id,p])),outcomes=next.history.filter(h=>h.revision===world.revision),baseR=base?new Map(base.life.last.map(r=>[r.agentId,r])):null;
  assert.equal(outcomes.length,prior.offers.length);let tickPaid=0,tickSettled=0;const participants=new Set();
  for(const o of prior.offers){const r=rs.get(o.worker),x=outcomes.find(x=>x.offer.id===o.id),b=baseR.get(o.worker),tr=r.alternatives[0].p11,bid=r.alternatives[0].p11Bid,worker=old.get(o.worker),sponsor=old.get(o.sponsor);assert(!participants.has(o.worker)&&!participants.has(o.sponsor));participants.add(o.worker);participants.add(o.sponsor);
   assert.deepEqual(x.offer,o);assert.equal(tr.id,o.id);assert.equal(tr.worker,o.worker);assert.equal(tr.revision,t);assert.equal(x.receiptKind,r.kind);assert.equal(x.receiptAccepted,r.accepted);
   // P09 may boost its chosen alternative; derive pre-plan score from the independently forked
   // P10 annotations, then verify modeled opportunity and price.
   const original=b.alternatives.map(v=>({kind:v.kind,score:v.p10.baselineScore+v.p10.delta})).sort((a,b)=>b.score-a.score||cmp(a.kind,b.kind)),top=original[0],work=original.find(v=>v.kind==='work'),m=minds.get(o.worker),risk=world.life.sites.find(v=>v.id===o.cell).risk;
   const critical=risk>=.5||m.health<.5||m.hunger>=.7||m.thirst>=.7||original.some(v=>!['work','rest','study','observe'].includes(v.kind)&&v.score>=1.4);
   const gap=work?Math.max(0,top.score-work.score):null,utility=.12*o.price+.10*worker.trust;
   assert.equal(bid.baseline,top.kind);assert.equal(bid.gap,gap);near(bid.utility,utility);const can=!critical&&body.get(o.worker).ageDays>=6570&&!!work&&gap<=utility;assert.equal(bid.eligible,can);assert.equal(tr.accepted,can&&r.kind==='work');guarded+=Number(critical);eligible+=Number(can);
   if(critical)assert(!tr.accepted);
   if(r.kind!==b.kind){changes++;assert(can||r.alternatives[0].p09?.status==='planned')}
   const oldOptions=new Map(b.alternatives.map(v=>[v.kind,v]));for(const v of r.alternatives){const bv=oldOptions.get(v.kind);assert(bv);for(const k of ['kind','amount','unit','destination','base','expected'])assert.equal(v[k],bv[k])}
   const after=neu.get(o.sponsor),recipient=neu.get(o.worker);near(after.trust,sponsor.trust+.05*(Number(x.status==='settled')-sponsor.trust));near(recipient.trust,worker.trust+.05*(Number(x.status==='settled')-worker.trust));trust+=2;
   if(x.status==='settled'){assert(tr.accepted&&r.accepted&&r.kind==='work');assert.equal(x.paid,o.price);assert.equal(after.counters.paid-sponsor.counters.paid,o.price);assert.equal(recipient.counters.earned-worker.counters.earned,o.price);tickPaid+=o.price;tickSettled++;settled++}
   else{assert.equal(x.paid,0);if(x.status==='declined'){assert(!tr.accepted);declined++}else{assert(tr.accepted);failed++}}
   matched++;
  }
  if(base&&world.life.last.every(r=>receiptKey(r)===receiptKey(baseR.get(r.agentId)))){const reversed=structuredClone(world.economy);for(const x of outcomes.filter(x=>x.status==='settled')){reversed.wallets[x.offer.sponsor]+=x.paid;reversed.wallets[x.offer.worker]-=x.paid}assert.deepEqual(reversed,base.economy);exactEconomic++;exactPaid+=tickPaid}
  assert.equal(world.society.householdTransfers-oldWorld.society.householdTransfers,tickPaid);assert.equal(world.society.counts.cooperation-oldWorld.society.counts.cooperation,tickSettled);paid+=tickPaid;
  for(const o of next.offers){const r=rs.get(o.sponsor),p=neu.get(o.sponsor);assert(!r.accepted&&['work','seekFood','seekWater'].includes(r.kind));assert(lc.get(o.sponsor).last.publicEvents.some(e=>e.actor===o.worker&&e.kind==='work'&&e.cell===o.cell));assert.equal(o.issued,world.revision);assert.equal(o.expires,world.revision+1);const expected=p.last&&p.last.offer.sponsor===o.sponsor&&p.last.status!=='settled'?Math.min(3,p.last.offer.price+1):1;assert.equal(o.price,expected);raised+=Number(o.price>1);offered++}
  const vote=world.society.vote,mandate=vote.eligible>0&&vote.support*2>vote.eligible;assert.equal(world.society.organization==='council',mandate);assert.equal(world.society.counts.projects,world.h10.governance.projects);assert(world.h10.governance.termProjects<=2);assert.equal(world.regions.counts.requests,world.regions.counts.stockDenied+world.regions.counts.budgetDenied+world.regions.counts.routeDenied+world.regions.counts.serviceDenied+world.regions.counts.completed);
  assert.equal(h.read().cooperation.id,h.read().identity.agentId);assert(h.read().cooperation.offers.every(x=>x.sponsor===h.read().identity.agentId||x.worker===h.read().identity.agentId));ledger(world);saved=a;prior=next;oldWorld=world;guard()
 }
 assert(offered>0&&settled>0&&declined>0&&paid>0&&exactEconomic>0&&exactPaid>0&&trust>0);
 const r=await openSession(saved.world,opts(saved));assert.deepEqual(await r.save(),saved);r.advance(ticks);s.advance(ticks);assert.deepEqual(await s.save(),await r.save());s.revoke(h);assert.throws(()=>h.read());assert.equal(s.bind(key(w,w.life.people[0].id)).read().feedback,null);
 rows.push({seed,scenario,society,ticks,offered,settled,declined,failed,paid,changes,forked,matched,exactEconomic,exactPaid,eligible,raised,trust,guarded,council:oldWorld.society.organization,policy:oldWorld.society.policy,projects:oldWorld.society.counts.projects,welfare:oldWorld.society.counts.welfarePayments,freight:oldWorld.regions.counts.completed,grievances:oldWorld.society.counts.grievances,restoreExact:true})
}
console.log('P11_ORACLE_COVERAGE',JSON.stringify(rows));assert(rows.reduce((a,b)=>a+b.changes,0)>0,'INCENTIVE_CAUSAL_COVERAGE');assert(rows.reduce((a,b)=>a+b.raised,0)>0,'NEGOTIATION_COVERAGE');
const result={status:'P11_INDEPENDENT_PASS',rows,peakRSS:peak,wallMs:performance.now()-start,scope:'same-state P10 forks, bilateral modeled consent, exact reversed economic settlement, governance/trade oracle'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
