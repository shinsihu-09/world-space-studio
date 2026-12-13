// Compare atomic exact batches to the original C02 single-step kernel.
// Only batching changes: 60s clock, all validators, receipts, rules stay unchanged.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import * as B from '../w09-recovery/generated/world-c02.mjs';
import * as C from '../w09-recovery/generated/world-p02.mjs';
const n=Number(process.env.N),scenario=process.env.SCENARIO,seed=1;
assert([100,1000].includes(n)&&['normal','shortage','shock'].includes(scenario));
const out='p02-evidence';mkdirSync(out,{recursive:true});
const sha=s=>createHash('sha256').update(s).digest('hex');
let ram=os.totalmem();try{const x=Number(readFileSync('/sys/fs/cgroup/memory.max','utf8').trim());if(Number.isFinite(x)&&x>0)ram=Math.min(ram,x);}catch{}
const limit=Math.min(2*1024**3,Math.floor(ram*.7)),warn=Math.min(1.5*1024**3,limit*.9);
let warned=false;function guard(){const rss=process.memoryUsage().rss;if(rss>limit)throw Error('P02_RSS_LIMIT '+rss);if(!warned&&rss>warn){warned=true;console.warn('P02_RSS_WARNING',rss);}}
const make=()=>B.createVillage(n,scenario==='shortage'?'shortage':'normal','normal','normal','infrastructure','adaptive',scenario==='shock'?'shock':'normal',seed);
let w=make();for(let i=0;i<(scenario==='shock'?2880:60);i++){w=B.advance(w);if(i%12===0)guard();}
const opening=await B.save(w),openingPath=out+'/opening.json';writeFileSync(openingPath,opening);
const baseline=await B.restore(opening);let ref=baseline,one=await C.restore(opening);const exact=[];
const checkpointTicks=[1,2,7,12,24,60];
for(let i=1;i<=60;i++){
 ref=B.advance(ref);one=C.advanceBatch(one,1);
 const x=await B.save(ref);assert.equal(await C.save(one),x,'P02_EXACT_TICK_'+i);
 exact.push(sha(x));
 if(checkpointTicks.includes(i)){
  const bulk=C.advanceBatch(baseline,i);assert.equal(await C.save(bulk),x,'P02_EXACT_BATCH_'+i);
 }
 guard();
}
assert.equal(await B.save(baseline),opening,'P02_INPUT_MUTATED');
const bulk=C.advanceBatch(baseline,60);
assert.equal(await C.save(await C.restore(await C.save(bulk))),await C.save(bulk));
assert.equal(await B.save(B.advance(ref)),await C.save(C.advance(bulk)));
assert.notEqual(bulk.life.cognition.people[0],baseline.life.cognition.people[0]);
assert.notEqual(bulk.life.cognition.people[0].h07,baseline.life.cognition.people[0].h07);
bulk.economy.wallets[bulk.life.people[0].id]+=1;
assert.equal(await B.save(baseline),opening,'P02_CROSS_GENERATION_ALIAS');
for(const count of [0,-1,241,1.5,NaN,Infinity])assert.throws(()=>C.advanceBatch(baseline,count),/P02_BATCH_COUNT/);
const bad=structuredClone(baseline);bad.initial.C+=1;assert.throws(()=>C.advanceBatch(bad,12),/BALANCE/);
// Inject a deterministic copy failure in the second tick; no public state may change.
const native=globalThis.structuredClone;let calls=0,firstTickCalls=0;
try{globalThis.structuredClone=(...args)=>{calls++;return native(...args);};C.advanceBatch(baseline,1);firstTickCalls=calls;}
finally{globalThis.structuredClone=native;}
assert(firstTickCalls>1);
calls=0;
try{globalThis.structuredClone=(...args)=>{if(++calls===firstTickCalls+1)throw Error('P02_TEST_INJECTED');return native(...args);};assert.throws(()=>C.advanceBatch(baseline,2),/P02_TEST_INJECTED/);}
finally{globalThis.structuredClone=native;}
assert.equal(calls,firstTickCalls+1);assert.equal(await B.save(baseline),opening,'P02_ROLLBACK');
assert.equal(await C.save(C.advanceBatch(baseline,60)),await B.save(ref),'P02_RETRY');
// Timed tests run independent child processes: no shared heap, serialization outside timer.
const trials=[];const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
function trial(label){
 const r=spawnSync(process.execPath,['--max-old-space-size=1536','experiments/mvp15-p02/probe.mjs',label,openingPath,String(limit)],{encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
 if(r.error||r.status!==0)throw Error('P02_PROBE '+label+' '+r.error+' '+r.stderr+' '+r.stdout);
 const t=JSON.parse(r.stdout.trim());assert(t.peakRssBytes<=limit,'P02_RSS_LIMIT');
 console.log('P02_PROBE',JSON.stringify(t));return t;
}
for(let i=0;i<3;i++){
 const pair=i%2?[trial('candidate'),trial('baseline')]:[trial('baseline'),trial('candidate')];
 assert.equal(pair[0].hash,pair[1].hash,'P02_240_EXACT');
 assert.equal(pair[0].nextHash,pair[1].nextHash,'P02_241_EXACT');
 assert.equal(pair[0].population,pair[1].population);
 trials.push(pair);
}
// Separate instrumented clone attribution, not part of timings.
async function clones(engine,label){
 let s=await engine.restore(opening);const stats=new Map(),base=globalThis.structuredClone;
 try{globalThis.structuredClone=(...args)=>{
  const key=(new Error().stack?.split('\n')[2]??'unknown').trim();const t=performance.now();
  try{return base(...args);}finally{const old=stats.get(key)??{calls:0,ms:0};old.calls++;old.ms+=performance.now()-t;stats.set(key,old);}
 };
 if(label==='candidate')s=engine.advanceBatch(s,12);else for(let i=0;i<12;i++)s=engine.advance(s);
 }finally{globalThis.structuredClone=base;}
 return {hash:sha(await engine.save(s)),sites:[...stats].map(([site,x])=>({site,...x})).sort((a,b)=>b.ms-a.ms)};
}
const cloneBase=await clones(B,'baseline'),cloneCandidate=await clones(C,'candidate');
assert.equal(cloneBase.hash,cloneCandidate.hash);
const b=trials.flat().filter(t=>t.label==='baseline'),c=trials.flat().filter(t=>t.label==='candidate');
const bm=median(b.map(t=>t.wallMs)),cm=median(c.map(t=>t.wallMs));
const summary={schema:'ws-p02-batch-v1',n,scenario,seed,startRevision:w.revision,startPopulation:B.metrics(w).population,exactTicks:60,exactBatchPrefixes:checkpointTicks,exactBlockTicks:720,blockSize:12,repeats:3,rollbackInjectedAfterFirstTick:true,sourceUnchanged:true,restoreExact:true,baselineMs:bm,candidateMs:cm,speedup:bm/cm,wallReduction:1-cm/bm,improvedPairs:trials.filter(p=>p.find(x=>x.label==='candidate').wallMs<p.find(x=>x.label==='baseline').wallMs).length,baselineP95BlockMs:median(b.map(t=>t.p95BlockMs)),candidateP95BlockMs:median(c.map(t=>t.p95BlockMs)),baselinePeakRssBytes:median(b.map(t=>t.peakRssBytes)),candidatePeakRssBytes:median(c.map(t=>t.peakRssBytes)),trials,cloneBase,cloneCandidate,resourceLimitBytes:limit,environment:{cpu:os.cpus()[0]?.model,node:process.version,logicalCpus:os.cpus().length,platform:os.platform(),arch:os.arch()}};
writeFileSync(out+'/summary.json',JSON.stringify(summary,null,2));writeFileSync(out+'/exact.json',JSON.stringify(exact));
// Opening checkpoint is a reproducible input and is retained as evidence.
console.log(JSON.stringify(summary));console.log('P02_BATCH_EXACT_PASS');
