// Performance trial: separate timed, profiled and correctness measurements.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {Session} from 'node:inspector/promises';
import {createHash} from 'node:crypto';
import os from 'node:os';
import * as B from '../w09-recovery/generated/world-c01.mjs';
import * as C from '../w09-recovery/generated/world-c02.mjs';
const n=Number(process.env.N),scenario=process.env.SCENARIO,seed=1;
assert([100,1000].includes(n)&&['normal','shortage','shock'].includes(scenario));
const make=()=>B.createVillage(n,scenario==='shortage'?'shortage':'normal','normal','normal','infrastructure','adaptive',scenario==='shock'?'shock':'normal',seed);
const sha=s=>createHash('sha256').update(s).digest('hex');
const out='c02-evidence';mkdirSync(out,{recursive:true});
let w=make();const warmup=scenario==='shock'?2880:60;
for(let i=0;i<warmup;i++)w=B.advance(w);
const opening=await B.save(w),startRevision=w.revision,startPopulation=B.metrics(w).population;
// Verify no input mutation and no aliasing between committed world generations.
const probe=await C.restore(opening),before=await C.save(probe),advanced=C.advance(probe);
assert.equal(await C.save(probe),before,'C02_INPUT_MUTATION');
assert.notEqual(advanced.life.cognition.people[0],probe.life.cognition.people[0]);
assert.notEqual(advanced.life.cognition.people[0].h07,probe.life.cognition.people[0].h07);
const exact=[];let b=await B.restore(opening),c=await C.restore(opening);
for(let i=0;i<60;i++){b=B.advance(b);c=C.advance(c);const x=await B.save(b),y=await C.save(c);assert.equal(y,x,'C02_EXACT_'+(i+1));exact.push(sha(x));}
assert.equal(await C.save(await C.restore(await C.save(c))),await C.save(c));
assert.equal(await B.save(B.advance(b)),await C.save(C.advance(c)));
const bad=structuredClone(w);bad.initial.C+=1;
assert.throws(()=>B.advance(bad),/BALANCE/);assert.throws(()=>C.advance(bad),/BALANCE/);
const trials=[],median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
async function trial(engine,label){
 let s=await engine.restore(opening);const times=[],start=performance.now();let rss=process.memoryUsage().rss;
 for(let i=0;i<240;i++){const t=performance.now();s=engine.advance(s);times.push(performance.now()-t);if(i%60===0)rss=Math.max(rss,process.memoryUsage().rss);}
 const wallMs=performance.now()-start,timesSorted=[...times].sort((a,b)=>a-b);
 return {label,wallMs,p50:timesSorted[119],p95:timesSorted[227],mean:times.reduce((a,b)=>a+b,0)/times.length,rss,population:engine.metrics(s).population,hash:sha(await engine.save(s))};
}
for(let i=0;i<3;i++){const pair=i%2?[await trial(C,'candidate'),await trial(B,'baseline')]:[await trial(B,'baseline'),await trial(C,'candidate')];assert.equal(pair[0].hash,pair[1].hash,'C02_LONG_EXACT');trials.push(pair);console.log(JSON.stringify({trial:i+1,pair}));}
async function profile(engine,label){
 let s=await engine.restore(opening);const session=new Session();session.connect();
 await session.post('Profiler.enable');await session.post('Profiler.setSamplingInterval',{interval:1000});await session.post('Profiler.start');
 for(let i=0;i<120;i++)s=engine.advance(s);
 const {profile}=await session.post('Profiler.stop');session.disconnect();
 writeFileSync(out+'/'+label+'.cpuprofile',JSON.stringify(profile));
 const counts=new Map(),nodes=new Map(profile.nodes.map(n=>[n.id,n.callFrame]));
 for(const id of profile.samples??[]){const f=nodes.get(id),key=(f?.functionName||'(anonymous)')+' @ '+(f?.url||'(native)')+':'+(f?.lineNumber??0);counts.set(key,(counts.get(key)??0)+1);}
 const total=profile.samples?.length??0;assert(total>0);
 return {samples:total,top:[...counts].sort((a,b)=>b[1]-a[1]).slice(0,20).map(([frame,count])=>({frame,count,share:count/total}))};
}
const baselineProfile=await profile(B,'baseline'),candidateProfile=await profile(C,'candidate');
const bp=median(trials.flat().filter(t=>t.label==='baseline').map(t=>t.wallMs)),cp=median(trials.flat().filter(t=>t.label==='candidate').map(t=>t.wallMs));
const summary={schema:'ws-c02-trial-v1',n,scenario,seed,startRevision,startPopulation,exactTicks:60,exactBlockTicks:720,blockRepeats:3,invalidConservationRejected:true,restoreExact:true,baselineMs:bp,candidateMs:cp,speedup:bp/cp,wallReduction:1-cp/bp,trials,baselineProfile,candidateProfile,environment:{node:process.version,platform:os.platform(),arch:os.arch(),cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length}};
writeFileSync(out+'/summary.json',JSON.stringify(summary,null,2));writeFileSync(out+'/exact.json',JSON.stringify(exact));
console.log(JSON.stringify(summary));console.log('C02_EXACT_PROFILE_PASS');
// No minimum speedup is asserted in this discovery trial. Adoption needs evidence.
