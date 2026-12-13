import assert from 'node:assert/strict';import {mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';import {join} from 'node:path';import os from 'node:os';import * as B from '../w09-recovery/generated/world-p03.mjs';
import {openSession} from '../mvp15-p07-session/session.mjs';
const out='p12-evidence';mkdirSync(out,{recursive:true});const start=performance.now(),mode=process.argv[2],rows=[];
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000)}
const key=(w,id)=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id}),decode=x=>JSON.parse(JSON.parse(x.invention).payload).state;
function ledger(w){const m=B.metrics(w);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const c of ['A','B'])assert(Math.abs(m.regions.residual[c][k])<1e-6)}}
function locate(d,n){for(const e of readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory()){const f=locate(p,n);if(f)return f}else if(e.name===n)return p}}
function opts(seed){return {mode:'sensed',spatial:{initialize:true,seed},psychology:{initialize:true,seed},planning:{initialize:true},learning:{initialize:true,seed},cooperation:{initialize:true}}}
function restoreOpts(a,lab=true){return {mode:'sensed',sidecar:a.sidecar,spatial:{save:a.spatial},psychology:{save:a.psychology},planning:{save:a.planning},learning:{save:a.learning},cooperation:{save:a.cooperation},...(lab?{invention:{save:a.invention}}:{})}}
if(mode==='live'){
 const seed=Number(process.argv[3]),n=100,ticks=240,scenario=seed===29?'shortage':'normal',w=B.createVillage(n,scenario,'normal','normal','infrastructure','adaptive','normal',seed),raw=await B.save(w),s=await openSession(raw,{...opts(seed),invention:{initialize:true,seed}}),neutral=await openSession(raw,{...opts(seed),invention:{initialize:true,seed,influence:false}}),base=await openSession(raw,opts(seed));let saved=await s.save(),prev=decode(saved),trials=0,energy=0,loans=0,improved=0,failed=0,matched=0,history=[],paidResearch=0;
 const h=s.bind(key(w,w.life.people[0].id));
 for(let t=0;t<ticks;t++){
  // A same-state independent P11 fork only on hourly windows or actual research tick.
  // To know actual eligibility without predicting hidden receipts, fork after the actual run using its saved prior state.
  s.advance(t);const a=await s.save(),world=await B.restore(a.world),next=decode(a),events=['A','B'].flatMap(id=>next.zones[id].history.filter(e=>e.revision===t));
  if(t<8){base.advance(t);neutral.advance(t);const b=await base.save(),c=await neutral.save();for(const k of ['world','sidecar','spatial','psychology','planning','learning','cooperation'])assert.equal(b[k],c[k])}
  if(events.length){const fork=await openSession(saved.world,restoreOpts(saved,false));fork.advance(t);const b=await B.restore((await fork.save()).world);assert.deepEqual(world.life.last,b.life.last);assert.deepEqual(world.economy,b.economy);assert.deepEqual(world.technology,b.technology);
   for(const id of ['A','B']){const e=events.filter(x=>x.region===id),cost=e.reduce((a,b)=>a+b.energyJ,0),x=world.city.zones[id],y=b.city.zones[id];assert.equal(x.energyJ,y.energyJ-cost);assert.equal(x.dissipatedJ,y.dissipatedJ+cost);assert.equal(x.rawKg,y.rawKg);assert.equal(x.installedKg,y.installedKg)}
   for(const e of events){const r=world.life.last.find(r=>r.agentId===e.actor);assert(r.accepted&&r.kind==='work'&&r.reason===e.source&&r.cellId===e.region);assert.equal(e.loanKg,e.returnedKg);assert.equal(e.workMinutes,1);history.push(e);paidResearch++;trials++;energy+=e.energyJ;loans+=e.loanKg;improved+=Number(e.improved);failed+=Number(!e.improved)}matched++;
  }
  assert.equal(h.read().invention.id,h.read().identity.agentId);ledger(world);saved=a;prev=next;guard();
 }
 assert(trials>0&&energy>0&&matched>0);const z=prev.zones;assert.equal(trials,z.A.trials+z.B.trials);assert.equal(energy,z.A.energyJ+z.B.energyJ);
 const r=await openSession(saved.world,restoreOpts(saved));assert.deepEqual(await r.save(),saved);await assert.rejects(()=>openSession(saved.world,{...restoreOpts(saved),invention:{save:saved.invention.replace(/"sha256":"./,'sha256":"x')}}));assert.throws(()=>s.advance(-1));assert.deepEqual(await s.save(),saved);s.advance(ticks);r.advance(ticks);assert.deepEqual(await r.save(),await s.save());
 rows.push({seed,n,ticks,scenario,trials,energy,loans,improved,failed,matched,paidResearch,history,zones:z,neutralExact8:true,restoreExact:true});
}else if(mode==='archive'){
 for(const day of [1,7,45,90]){const p=locate('archived','human-'+day+'.json');assert(p);const raw=readFileSync(p,'utf8'),w=await B.restore(raw),s=await openSession(raw,{...opts(1),psychology:{initialize:true,influence:false},planning:{initialize:true,influence:false},learning:{initialize:true,influence:false},cooperation:{initialize:true,influence:false},invention:{initialize:true,influence:false}}),a=await s.save();assert.equal(a.world,raw);s.advance(w.revision);const b=await s.save(),q=await B.restore(b.world);ledger(q);const r=await openSession(b.world,restoreOpts(b));s.advance(q.revision);r.advance(q.revision);assert.deepEqual(await r.save(),await s.save());rows.push({day,originalBytes:true,restoreExact:true,people:decode(a).people.length});guard()}
}else throw Error('MODE');
const result={status:'P12_NATIVE_PASS',mode,rows,peakRSS:peak,wallMs:performance.now()-start,scope:'native paid research authorization, actual extra energy, reversible material loan, abstract tool bench'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
