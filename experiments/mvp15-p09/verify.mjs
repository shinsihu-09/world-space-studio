import assert from 'node:assert/strict';import {mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';import {join} from 'node:path';import os from 'node:os';import * as B from '../w09-recovery/generated/world-p03.mjs';
import {openSession} from '../mvp15-p07-session/session.mjs';import {planOptions} from './planner.mjs';
const out='p09-evidence';mkdirSync(out,{recursive:true});const start=performance.now(),mode=process.argv[2],rows=[];
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000)}
const key=(w,id)=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id});
const decode=x=>JSON.parse(JSON.parse(x.planning).payload).state;
function ledger(w){const m=B.metrics(w);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const c of ['A','B'])assert(Math.abs(m.regions.residual[c][k])<1e-6)}}
function locate(d,n){for(const e of readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory()){const f=locate(p,n);if(f)return f}else if(e.name===n)return p}}
function totals(s){const a={};for(const p of s.people)for(const [k,v] of Object.entries(p.counters))a[k]=(a[k]??0)+v;return a}
function goalMet(w,id,g){const p=w.life.people.find(x=>x.id===id),m=w.life.cognition.people.find(x=>x.id===id);return (g.type==='reserve'?w.economy.wallets[id]:g.type==='study'?Math.floor(m.skill*10000+1e-9):g.type==='food'?Math.floor(p.foodKgC/.0002+1e-10):Math.floor(p.waterM3/.0001+1e-10))>=g.target}
function audit(prev,next,w){const old=new Map(prev.people.map(p=>[p.id,p])),r=new Map(w.life.last.map(x=>[x.agentId,x]));let multi=0,critical=0;
 for(const p of next.people){const q=old.get(p.id);if(!q?.alive)continue;const receipt=r.get(p.id),t=p.last;assert.equal(t.selected,receipt.kind);assert.equal(t.accepted,receipt.accepted);assert.equal(t.revision,w.revision-1);assert.equal(p.counters.ticks,q.counters.ticks+1);assert.equal(p.counters.completed-q.counters.completed,Number(t.goal!==null&&goalMet(w,p.id,t.goal)));assert(t.expanded<=48);
  if(t.status==='planned'){assert.equal(t.path[0],receipt.kind);assert.equal(receipt.alternatives[0].p09.selected,receipt.kind);assert(t.cost>0);multi+=Number(t.path.length>1)}
  if(t.status==='critical'){critical++;assert.equal(t.selected,t.baseline)}
  if(!receipt.accepted&&p.alive)assert.equal(p.blocked[receipt.cellId+':'+receipt.kind],w.revision+3);
 }ledger(w);return {multi,critical}}
function unit(){
 const p={id:'a',alive:true,health:1,hunger:.25,thirst:.1,skill:0},o={id:'a',cellId:'A',cash:1,fee:1,foodLotPrice:1,jobOffer:{open:true,wage:2},ageDays:8000,school:false,risk:0,foodKgC:0,waterM3:.0003,localFoodKgC:.02,localWaterM3:.02,p09:{revision:0,influence:true,budget:48,goal:{type:'food',target:4,created:0,deadline:12},blocked:{},semantic:{},trait:{industry:.5,studyPreference:.5}}};
 const options=[{kind:'work',score:.2,amount:0,unit:null},{kind:'rest',score:.3,amount:0,unit:null}];
 const chosen=planOptions(options,p,o).find(a=>a.p09);assert.equal(chosen.kind,'work');assert(chosen.p09.path.length>1);assert.equal(chosen.p09.path.at(-1),'seekFood');
 const budget=planOptions(options,p,{...o,p09:{...o.p09,budget:0}}).find(a=>a.p09);assert.equal(budget.kind,'rest');assert.equal(budget.p09.status,'budget');
 const blocked=planOptions(options,p,{...o,p09:{...o.p09,blocked:{'A:work':3}}}).find(a=>a.p09);assert.equal(blocked.kind,'rest');assert.equal(blocked.p09.status,'unreachable');
 const critical=planOptions(options,p,{...o,risk:.9}).find(a=>a.p09);assert.equal(critical.kind,'rest');assert.equal(critical.p09.status,'critical');
 assert.deepEqual(options,[{kind:'work',score:.2,amount:0,unit:null},{kind:'rest',score:.3,amount:0,unit:null}]);return {fundThenBuy:chosen.p09,blocked:blocked.p09,budget:budget.p09}
}
if(mode==='live'){
 rows.push({unit:unit()});
 for(const [n,seed,ticks,scenario] of [[100,17,48,'normal'],[100,29,36,'shortage'],[1000,37,8,'normal']]){
  const w=B.createVillage(n,scenario,'normal','normal','infrastructure','adaptive','normal',seed),raw=await B.save(w),opts={mode:'sensed',spatial:{initialize:true,seed},psychology:{initialize:true,seed,influence:true}},base=await openSession(raw,opts),neutral=await openSession(raw,{...opts,planning:{initialize:true,influence:false}}),active=await openSession(raw,{...opts,planning:{initialize:true}}),budget=await openSession(raw,{...opts,planning:{initialize:true,budget:0}});
  let prev=decode(await active.save()),multi=0,critical=0,changed=0,baseWall=0,planWall=0,goalOpportunities=0,baseAchieved=0,activeAchieved=0,example=null;const h=active.bind(key(w,w.life.people[0].id));
  for(let t=0;t<ticks;t++){let now=performance.now();base.advance(t);baseWall+=performance.now()-now;neutral.advance(t);now=performance.now();active.advance(t);planWall+=performance.now()-now;if(t===0)budget.advance(t);
   const a=await active.save(),b=await base.save(),c=await neutral.save();assert.equal(b.world,c.world);assert.equal(b.psychology,c.psychology);assert.equal(b.spatial,c.spatial);assert.equal(b.sidecar,c.sidecar);
   const aw=await B.restore(a.world),bw=await B.restore(b.world),after=decode(a),d=audit(prev,after,aw);multi+=d.multi;critical+=d.critical;const br=new Map(bw.life.last.map(r=>[r.agentId,r.kind]));changed+=aw.life.last.filter(r=>r.kind!==br.get(r.agentId)).length;
   // First tick identical prior states; compare actual goal achievement on the very same target.
   if(t===0){for(const p of after.people)if(p.last?.goal){goalOpportunities++;baseAchieved+=Number(goalMet(bw,p.id,p.last.goal));activeAchieved+=Number(goalMet(aw,p.id,p.last.goal))}const z=await B.restore((await budget.save()).world);for(const q of z.life.last){assert.equal(q.kind,br.get(q.agentId));assert.equal(q.alternatives[0].p09.selected,q.alternatives[0].p09.baseline)}}
   const x=h.read();assert.equal(x.planning.id,x.identity.agentId);if(!example){const p=after.people.find(p=>p.last?.status==='planned');if(p)example=p}
   prev=after;guard()
  }
  const sums=totals(prev);if(scenario==='normal')assert(sums.planned>0&&sums.completed>0&&changed>0);assert.equal(sums.ticks,n*ticks);
  const saved=await active.save(),res=await openSession(saved.world,{mode:'sensed',sidecar:saved.sidecar,spatial:{save:saved.spatial},psychology:{save:saved.psychology},planning:{save:saved.planning}});assert.deepEqual(await res.save(),saved);await assert.rejects(()=>openSession(saved.world,{psychology:{save:saved.psychology},planning:{save:saved.planning.replace(/"sha256":"./,'sha256":"x')}}));assert.throws(()=>active.advance(-1));assert.deepEqual(await active.save(),saved);active.advance(ticks);res.advance(ticks);assert.deepEqual(await active.save(),await res.save());
  rows.push({n,seed,scenario,ticks,sums,multi,critical,changed,goalOpportunities,baseAchieved,activeAchieved,baseWall,planWall,neutralExact:true,restoreExact:true,example,planningBytes:Buffer.byteLength(saved.planning)});
 }
}else if(mode==='archive'){
 for(const day of [1,7,45,90]){const path=locate('archived','human-'+day+'.json');assert(path);const raw=readFileSync(path,'utf8'),w=await B.restore(raw),s=await openSession(raw,{psychology:{initialize:true,influence:false},planning:{initialize:true,influence:false}}),a=await s.save();assert.equal(a.world,raw);s.advance(w.revision);const b=await s.save(),q=await B.restore(b.world);assert.equal(b.world,await B.save(B.advance(w)));audit(decode(a),decode(b),q);const resumed=await openSession(b.world,{sidecar:b.sidecar,psychology:{save:b.psychology},planning:{save:b.planning}});s.advance(q.revision);resumed.advance(q.revision);assert.deepEqual(await resumed.save(),await s.save());rows.push({day,originalBytes:true,restoreExact:true,people:decode(a).people.length});guard()}
}else if(mode==='lifecycle'){
 let w=B.createVillage(100,'normal','normal','normal','infrastructure','adaptive','normal',2);for(let i=0;i<1439;i++){w=B.advance(w);if(i%60===0)guard()}
 const mother=w.life.people.find(p=>p.sex==='F'&&w.life.cognition.people.find(m=>m.id===p.id)?.alive),victim=w.life.cognition.people.find(m=>m.alive&&m.id!==mother.id);mother.pregnancyDays=279;victim.health=1e-9;victim.thirst=1;victim.h07.water.initial+=100;victim.h07.water.deficit+=100;
 const raw=await B.save(w),s=await openSession(raw,{psychology:{initialize:true,influence:false},planning:{initialize:true,influence:false}}),h=s.bind(key(w,victim.id)),a=await s.save();s.advance(w.revision);const b=await s.save(),q=await B.restore(b.world),m=decode(b);audit(decode(a),m,q);assert.equal(b.world,await B.save(B.advance(w)));const born=m.people.find(p=>p.id==='BORN-1'),dead=m.people.find(p=>p.id===victim.id);assert(born&&born.goal===null&&born.counters.ticks===0&&!dead.alive);assert.throws(()=>h.read());assert.equal(s.bind(key(q,born.id)).read().planning.id,born.id);rows.push({birth:born.id,death:dead.id,controlled:true});guard()
}else throw Error('MODE');
const result={status:'P09_PLANNING_PASS',mode,rows,peakRSS:peak,wallMs:performance.now()-start,scope:'actual P03 local resource and education goals; bounded conditional forecast; no new physical authority'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result))
