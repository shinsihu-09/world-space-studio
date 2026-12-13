import assert from 'node:assert/strict';import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';import {join} from 'node:path';import {createHash} from 'node:crypto';import os from 'node:os';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import * as K from '../mvp15-p02-soa/out-p03/kernel.mjs';
import * as C from '../mvp15-p02-soa/out-p06/kernel.mjs';
import {beginReport,endReport,abortReport,createMarketCohorts} from './market-cohorts.mjs';
const out='p06-evidence';mkdirSync(out,{recursive:true});
const sha=s=>createHash('sha256').update(s).digest('hex'),start=performance.now(),mode=process.argv[2],rows=[];
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);
let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap,'P06_RESOURCE');assert(performance.now()-start<115000,'P06_TIME')}
function check(w){const m=B.metrics(w);assert.equal(m.population,w.life.initial.population+m.births-m.deaths);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const cell of ['A','B'])assert(Math.abs(m.regions.residual[cell][k])<1e-6)}}
function locate(d,n){for(const e of readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory()){const f=locate(p,n);if(f)return f}else if(e.name===n)return p}}
function runMeasured(k,count){const t=performance.now();k.run(count);const wall=performance.now()-t;guard();return wall}
function reportRun(k,n){beginReport();try{k.run(n);return endReport()}catch(e){abortReport();throw e}}
async function exact(raw,count=8){
 const a=await K.restore(raw),b=await C.restore(raw);
 assert.equal(await a.save(),raw);assert.equal(await b.save(),raw);
 let stats={passes:0,queries:0,hits:0,misses:0,guarded:0,groups:0,maxEntries:0};
 for(let i=0;i<count;i++){a.run(1);const q=reportRun(b,1);for(const k of Object.keys(stats))stats[k]=k==='maxEntries'?Math.max(stats[k],q[k]):stats[k]+q[k];assert.equal(await a.save(),await b.save(),'EXACT_TICK');guard()}
 assert(stats.hits+stats.misses+stats.guarded===stats.queries);assert(stats.queries>0,'NATIVE_MARKET_PATH_NOT_EXECUTED');
 const save=await b.save();assert.throws(()=>b.run(4,2),/SOA_INJECTED/);assert.equal(await b.save(),save);
 const resumed=await C.restore(save);resumed.run(1);a.run(1);assert.equal(await resumed.save(),await a.save(),'RESTORE_NEXT');check(resumed.snapshot());
 return {stats,exactTicks:count,rollback:true,restoreExact:true,hash:sha(save)};
}
function unit(){
 beginReport();let calls=0;const f=o=>{calls++;return o.cash},cohort=createMarketCohorts();
 const p={health:.9},o={risk:0,cash:20,fee:1,localFoodKgC:.01,marketQuotes:[{stockKgC:.02,price:2},{stockKgC:.03,price:3}]};
 assert.equal(cohort(p,o,f),20);assert.equal(cohort(p,structuredClone(o),f),20);assert.equal(calls,1);
 assert.equal(cohort(p,{...o,cash:21},f),21);
 assert.equal(cohort(p,{...o,risk:.9},f),20);
 assert.equal(cohort({health:.1},o,f),20);
 assert.equal(calls,4);const s=endReport();assert.equal(s.hits,1);assert.equal(s.misses,2);assert.equal(s.guarded,2);
 // New generation/pass cannot reuse previous computation.
 const fresh=createMarketCohorts();fresh(p,o,f);assert.equal(calls,5);
 const single={risk:0,cash:20,fee:1,foodLotPrice:2,localFoodKgC:.01};assert.equal(fresh(p,single,f),20);assert.equal(fresh(p,single,f),20);assert.equal(calls,6);assert.equal(fresh(p,{...single,foodLotPrice:3},f),20);assert.equal(calls,7);
 return s;
}
if(mode==='archive'){
 for(const d of [1,7,45,90]){const path=locate('archived','human-'+d+'.json');assert(path);const raw=readFileSync(path,'utf8');rows.push({day:d,...await exact(raw,2)})}
}else if(mode==='exact'){
 rows.push({unit:unit()});
 for(const [n,scenario,seed] of [[100,'normal',1],[100,'shortage',2],[1000,'shortage',3]]){
  const w=B.createVillage(n,scenario,'normal','normal','infrastructure','adaptive','normal',seed);rows.push({n,scenario,seed,...await exact(await B.save(w),12)});
 }
}else if(mode==='bench'){
 const n=Number(process.env.N),scenario=process.env.SCENARIO;assert([100,1000].includes(n)&&['normal','shortage'].includes(scenario));
 const w=B.createVillage(n,scenario,'normal','normal','infrastructure','adaptive','normal',1);const prep=await K.restore(await B.save(w));prep.run(12);const raw=await prep.save();
 const pairs=[];
 // Three paired trials on the same job, sequential and alternating order. No profiling during timing.
 for(let pair=0;pair<3;pair++){
  const result={pair:pair+1},finals={};
  for(const name of (pair%2?['candidate','serial']:['serial','candidate'])){
   const k=await (name==='serial'?K:C).restore(raw),times=[];
   for(let j=0;j<5;j++)times.push(runMeasured(k,12));
   result[name]={wall:times.reduce((a,b)=>a+b,0),p95:times.toSorted((a,b)=>a-b)[4],blocks:times};
   finals[name]=await k.save();check(k.snapshot());
  }
  assert.equal(finals.serial,finals.candidate,'BENCH_EXACT');
  result.gain=1-result.candidate.wall/result.serial.wall;result.exact=true;pairs.push(result);
 }
 const stat=await C.restore(raw),metrics=reportRun(stat,12);
 const median=x=>x.toSorted((a,b)=>a-b)[1],serial=median(pairs.map(p=>p.serial.wall)),candidate=median(pairs.map(p=>p.candidate.wall));
 rows.push({n,scenario,ticks:60,pairs,serialMedianMs:serial,candidateMedianMs:candidate,gain:1-candidate/serial,wins:pairs.filter(p=>p.gain>0).length,metrics});
}else throw Error('P06_MODE');
const result={status:'P06_EXACT_RESEARCH_PASS',mode,rows,peakRSS:peak,capBytes:cap,node:process.version,wallMs:performance.now()-start,scope:'exact subcomputation sharing only; all individuals still execute; no hybrid tolerance or P04 gate claim'};
writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
