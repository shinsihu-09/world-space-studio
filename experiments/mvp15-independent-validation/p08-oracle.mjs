// Independent audit: no import of the memory implementation. Reconstruct history, score effects and physiology.
import assert from 'node:assert/strict';import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';import os from 'node:os';
import * as B from '../w09-recovery/generated/world-p03.mjs';import {openSession} from '../mvp15-p07-session/session.mjs';
const out='p08-independent-evidence';mkdirSync(out,{recursive:true});const start=performance.now(),rows=[];
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000)}
const decode=x=>JSON.parse(JSON.parse(x.psychology).payload).state,clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),flex=['work','rest','study','observe'],essential=['drink','eat','seekWater','seekFood','shelter','move'];
const near=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const choose=a=>[...a].sort((x,y)=>y.score-x.score||(x.kind<y.kind?-1:x.kind>y.kind?1:0))[0].kind;
for(const [seed,scenario] of [[61,'normal'],[73,'normal'],[89,'shortage']]){
 const n=100,ticks=60,w=B.createVillage(n,scenario,'normal','normal','infrastructure','adaptive','normal',seed),raw=await B.save(w),s=await openSession(raw,{mode:'sensed',spatial:{initialize:true,seed},psychology:{initialize:true,seed,influence:true}});
 let prior=decode(await s.save()),oldWorld=w,records=new Map(),events=0,forgotten=0,corrections=0,historyChoices=0,traitChoices=0,eligible=0,physiology=0;
 for(let t=0;t<ticks;t++){
  s.advance(t);const saved=await s.save(),world=await B.restore(saved.world),next=decode(saved),old=new Map(prior.people.map(p=>[p.id,p])),newM=new Map(next.people.map(p=>[p.id,p])),oldBody=new Map(oldWorld.life.cognition.people.map(m=>[m.id,m])),newBody=new Map(world.life.cognition.people.map(m=>[m.id,m]));
  for(const r of world.life.last){const p=old.get(r.agentId),q=newM.get(r.agentId),a=oldBody.get(r.agentId),b=newBody.get(r.agentId),history=records.get(p.id)??[],k=r.cellId+':'+r.kind;
   // Unbounded oracle tracks actual receipts, not a bounded memory module.
   const local=history.filter(e=>e.cell===r.cellId&&e.kind===r.kind),success=local.filter(e=>e.accepted).length,failure=local.length-success,pred=(1+success)/(2+local.length);
   assert.equal(q.semantic[k].success,success+Number(r.accepted));assert.equal(q.semantic[k].failure,failure+Number(!r.accepted));
   const corrected=(pred>=.65&&!r.accepted)||(pred<=.35&&r.accepted);const updated=(1+q.semantic[k].success)/(2+q.semantic[k].success+q.semantic[k].failure);
   if(corrected){assert(r.accepted?updated>pred:updated<pred);corrections++}
   assert.equal(q.core.corrections,p.core.corrections+Number(corrected));
   const e=q.core.last;assert.equal(e.kind,r.kind);assert.equal(e.accepted,r.accepted);assert.equal(e.source,'P03-receipt');history.push(e);records.set(p.id,history);
   assert.deepEqual(q.core.first,history[0]);assert.equal(q.core.accepted,history.filter(e=>e.accepted).length);assert.equal(q.core.denied,history.filter(e=>!e.accepted).length);assert.equal(q.core.forgotten,history.length-q.episodes.length);assert(q.episodes.length<=24&&q.work.recall.length<=4);
   for(const x of q.episodes)assert(history.some(y=>JSON.stringify(x)===JSON.stringify(y)));for(const x of q.work.recall)assert(x.revision<t&&t-x.revision<=60&&x.cell===r.cellId);
   forgotten+=q.core.forgotten-p.core.forgotten;events++;
   // Independently recompute the no-experience and no-preference scores, using actual alternative scores.
   // All unchanged essential scores are shared. Apply only when actual local risk guard certainly permits:
   // current pre-tick regional risk may differ, so establish eligibility from winning non-essential
   // score and known alternative score shift via an isolated no-memory counterfactual below.
   const critical=r.alternatives.some(x=>essential.includes(x.kind)&&x.score>=.8);
   assert.equal(choose(r.alternatives),r.kind);
   const actualRisk=world.life.sites.find(site=>site.id===r.cellId).risk;
   if(!critical&&actualRisk<.5&&r.cellId==='B'&&scenario==='normal'){
    eligible++;
    const noMemory={work:(p.trait.industry-.5)*.9-p.affect.stress*.1,rest:(p.trait.restPreference-.5)*.9+p.affect.stress*.1,study:(p.trait.studyPreference-.5)*.9-p.affect.stress*.1,observe:(p.trait.curiosity-.5)*.5};
    const noHistory=r.alternatives.map(x=>({...x,score:flex.includes(x.kind)?x.score-q.work.bias[x.kind]+clamp(noMemory[x.kind],-.6,.6):x.score}));
    const neutral=r.alternatives.map(x=>({...x,score:flex.includes(x.kind)?x.score-q.work.bias[x.kind]:x.score}));
    if(choose(noHistory)!==r.kind)historyChoices++;
    if(choose(neutral)!==r.kind)traitChoices++;
   }
   // Original H07 physiological accounting, independently derived from actual receipt.
   const activity=r.accepted&&['work','move'].includes(r.kind)?1.8:r.accepted&&r.kind==='study'?1.2:r.accepted&&['rest','shelter'].includes(r.kind)?.8:1;
   near(b.h07.energy.spent-a.h07.energy.spent,1.25*a.h07.scale*activity);near(b.h07.energy.intake-a.h07.energy.intake,r.accepted&&r.kind==='eat'?r.amount*10000:0);
   near(b.h07.water.spent-a.h07.water.spent,.0014*a.h07.scale*activity);near(b.h07.water.intake-a.h07.water.intake,r.accepted&&r.kind==='drink'?r.amount*1000:0);
   near(b.h07.rest.spent-a.h07.rest.spent,r.accepted&&['rest','shelter'].includes(r.kind)?0:.4);near(b.h07.rest.intake-a.h07.rest.intake,r.accepted&&['rest','shelter'].includes(r.kind)?1:0);physiology++;
  }
  const m=B.metrics(world);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P'])assert(Math.abs(m.balance[k])<1e-6);
  prior=next;oldWorld=world;guard()
 }
 assert(events===n*ticks&&forgotten>0&&physiology===events);rows.push({seed,scenario,ticks,events,forgotten,corrections,historyChoices,traitChoices,eligible,physiology});
}
console.log('P08_ORACLE_COVERAGE',JSON.stringify(rows));assert(rows.reduce((a,b)=>a+b.corrections,0)>0,'CORRECTION_COVERAGE');assert(rows.reduce((a,b)=>a+b.historyChoices,0)>0,'HISTORY_CHOICE_COVERAGE');assert(rows.reduce((a,b)=>a+b.traitChoices,0)>0,'TRAIT_CHOICE_COVERAGE');
const result={status:'P08_INDEPENDENT_PASS',rows,peakRSS:peak,wallMs:performance.now()-start,scope:'unbounded receipt oracle; same feasible options counterfactual; physiological arithmetic'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
