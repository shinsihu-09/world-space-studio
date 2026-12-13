// Independent native audit: baseline forks use identical P08/P07 state.
// No import from P09 planner or search implementation.
import assert from 'node:assert/strict';import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';import os from 'node:os';import {createHash} from 'node:crypto';
import * as B from '../w09-recovery/generated/world-p03.mjs';import {openSession} from '../mvp15-p07-session/session.mjs';
const out='p09-independent-evidence';mkdirSync(out,{recursive:true});const start=performance.now(),rows=[];
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);let peak=0;
function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000)}
const state=a=>JSON.parse(JSON.parse(a.planning).payload).state;
const key=(w,id)=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id});
const essential=new Set(['drink','eat','seekWater','seekFood','shelter','move']);
const bodyFields=['hunger','thirst','fatigue','health','skill'];
const near=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} != ${b}`);
function value(w,id,g){const p=w.life.people.find(x=>x.id===id),m=w.life.cognition.people.find(x=>x.id===id);return g.type==='reserve'?w.economy.wallets[id]:g.type==='study'?Math.floor(m.skill*10000+1e-9):g.type==='food'?Math.floor(p.foodKgC/.0002+1e-10):Math.floor(p.waterM3/.0001+1e-10)}
function ledger(w){const m=B.metrics(w);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const c of ['A','B'])assert(Math.abs(m.regions.residual[c][k])<1e-6)}}
function opts(a){return {mode:'sensed',sidecar:a.sidecar,spatial:{save:a.spatial},psychology:{save:a.psychology}}}
for(const [seed,scenario] of [[61,'normal'],[73,'shortage'],[89,'normal']]){
 const n=100,ticks=36,w=B.createVillage(n,scenario,'normal','normal','infrastructure','adaptive','normal',seed),raw=await B.save(w),s=await openSession(raw,{mode:'sensed',spatial:{initialize:true,seed},psychology:{initialize:true,seed,influence:true},planning:{initialize:true}});
 const id=w.life.people[0].id,h=s.bind(key(w,id));let saved=await s.save(),prior=state(saved),oldWorld=w;
 let receipts=0,planned=0,multi=0,critical=0,changed=0,goals=0,complete=0,blocked=0,replans=0,matched=0,matchedGoals=0,baselineMet=0,plannedMet=0,baselineWall=0,activeWall=0,opportunity=0,deniedPlans=0,budgetCases=0;
 for(let t=0;t<ticks;t++){
  // Every fourth tick is a complete one-tick counterfactual fork, not a comparison of diverged trajectories.
  let base=null,before=performance.now();if(t%4===0){const fork=await openSession(saved.world,opts(saved));before=performance.now();fork.advance(t);baselineWall+=performance.now()-before;base=await B.restore((await fork.save()).world);ledger(base)}
  before=performance.now();s.advance(t);activeWall+=performance.now()-before;const a=await s.save(),world=await B.restore(a.world),next=state(a),old=new Map(prior.people.map(p=>[p.id,p])),now=new Map(next.people.map(p=>[p.id,p])),oldMind=new Map(oldWorld.life.cognition.people.map(p=>[p.id,p])),newMind=new Map(world.life.cognition.people.map(p=>[p.id,p])),baseR=base?new Map(base.life.last.map(q=>[q.agentId,q])):null;
  for(const r of world.life.last){
   const p=old.get(r.agentId),q=now.get(r.agentId),m=oldMind.get(r.agentId),z=newMind.get(r.agentId),tr=q.last;
   assert.equal(tr.selected,r.kind);assert.equal(tr.accepted,r.accepted);assert.equal(tr.revision,t);assert.deepEqual(r.alternatives[0].p09,{revision:tr.revision,goal:tr.goal,status:tr.status,path:tr.path,cost:tr.cost,expanded:tr.expanded,generated:tr.generated,baseline:tr.baseline,selected:tr.selected,opportunity:tr.opportunity,source:tr.source});
   const actualRisk=world.life.sites.find(x=>x.id===r.cellId).risk;
   const guardRisk=actualRisk>=.5||m.health<.5||m.hunger>=.7||m.thirst>=.7;
   if(guardRisk){assert.equal(tr.status,'critical');assert.equal(r.kind,tr.baseline)}
   if(tr.status==='critical'){critical++;assert.equal(r.kind,tr.baseline)}
   if(tr.status==='planned'){planned++;assert.equal(tr.path[0],r.kind);assert(tr.path.length<=4&&tr.expanded<=48);assert(!(p.blocked[r.cellId+':'+r.kind]>t));multi+=Number(tr.path.length>1);deniedPlans+=Number(!r.accepted)}
   else assert.equal(r.kind,tr.baseline);
   if(tr.goal){goals++;const met=value(world,r.agentId,tr.goal)>=tr.goal.target;assert.equal(q.counters.completed-p.counters.completed,Number(met));if(met){complete++;assert.equal(q.goal,null)}else if(q.alive)assert.deepEqual(q.goal,tr.goal)}
   if(!r.accepted&&q.alive){assert.equal(q.blocked[r.cellId+':'+r.kind],t+4);blocked++}
   if(p.last&&!p.last.accepted&&p.last.goal&&tr.goal?.type===p.last.goal.type&&tr.selected!==p.last.selected){assert.equal(q.counters.replans,p.counters.replans+1);replans++}
   changed+=Number(tr.selected!==tr.baseline);opportunity+=tr.opportunity;receipts++;
   const activity=r.accepted&&['work','move'].includes(r.kind)?1.8:r.accepted&&r.kind==='study'?1.2:r.accepted&&['rest','shelter'].includes(r.kind)?.8:1;
   near(z.h07.energy.spent-m.h07.energy.spent,1.25*m.h07.scale*activity);near(z.h07.water.spent-m.h07.water.spent,.0014*m.h07.scale*activity);near(z.h07.energy.intake-m.h07.energy.intake,r.accepted&&r.kind==='eat'?r.amount*10000:0);near(z.h07.water.intake-m.h07.water.intake,r.accepted&&r.kind==='drink'?r.amount*1000:0);
   if(baseR){
    const b=baseR.get(r.agentId),options=new Map(b.alternatives.map(a=>[a.kind,a]));assert.equal(tr.baseline,b.kind);assert.equal(r.alternatives.length,b.alternatives.length);
    for(const alt of r.alternatives){const v=options.get(alt.kind);assert(v);for(const k of ['kind','amount','unit','destination','expected','base'])assert.equal(alt[k],v[k]);if(alt.kind!==r.kind)assert.equal(alt.score,v.score);else near(tr.opportunity,Math.max(0,b.alternatives[0].score-v.score))}
    const expected=guardRisk||b.alternatives.some(a=>essential.has(a.kind)&&a.score>=1.4);if(expected)assert.equal(tr.status,'critical');
    matched++;if(tr.goal){matchedGoals++;baselineMet+=Number(value(base,r.agentId,tr.goal)>=tr.goal.target);plannedMet+=Number(value(world,r.agentId,tr.goal)>=tr.goal.target)}
   }
  }
  if(t===4){const budget=await openSession(saved.world,{...opts(saved),planning:{initialize:true,budget:0}});budget.advance(t);const bs=await budget.save(),bw=await B.restore(bs.world);assert(base);for(const r of bw.life.last){assert.equal(r.kind,baseR.get(r.agentId).kind);assert.equal(r.alternatives[0].p09.selected,r.alternatives[0].p09.baseline);budgetCases+=Number(r.alternatives[0].p09.status==='budget')} // strip only trace, verify complete underlying world bytes
   for(const r of bw.life.last)for(const v of r.alternatives)delete v.p09;assert.equal(await B.save(bw),await B.save(base));const baseSave=await (async()=>{const fork=await openSession(saved.world,opts(saved));fork.advance(t);return fork.save()})();const digest=x=>createHash('sha256').update(x).digest('hex');const memory=(side,raw)=>{const envelope=JSON.parse(side);assert.equal(digest(envelope.payload),envelope.sha256);const payload=JSON.parse(envelope.payload);assert.equal(payload.worldSha,digest(raw));return payload.state};assert.deepEqual(memory(bs.psychology,bs.world),memory(baseSave.psychology,baseSave.world));
  }
  ledger(world);saved=a;prior=next;oldWorld=world;guard();
 }
 assert(receipts===n*ticks&&planned>0&&complete>0&&changed>0&&blocked>0&&matched===900);
 const resumed=await openSession(saved.world,{...opts(saved),planning:{save:saved.planning}});assert.deepEqual(await resumed.save(),saved);s.advance(ticks);resumed.advance(ticks);assert.deepEqual(await resumed.save(),await s.save());s.revoke(h);assert.throws(()=>h.read());assert.equal(s.bind(key(w,id)).read().feedback,null);
 rows.push({seed,scenario,ticks,receipts,planned,multi,critical,changed,goals,complete,blocked,replans,matched,matchedGoals,baselineMet,plannedMet,baselineWall,activeWall,opportunity,deniedPlans,budgetCases,restoreExact:true})
}
console.log('P09_ORACLE_COVERAGE',JSON.stringify(rows));assert(rows.reduce((a,b)=>a+b.multi,0)>0,'MULTISTEP');assert(rows.reduce((a,b)=>a+b.replans,0)>0,'REPLAN');assert(rows.reduce((a,b)=>a+b.budgetCases,0)>0,'BUDGET');
const result={status:'P09_INDEPENDENT_PASS',rows,peakRSS:peak,wallMs:performance.now()-start,scope:'same-state P08 counterfactual receipt comparison; physiological and authority oracle'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result))
