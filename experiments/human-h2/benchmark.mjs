import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import inspector from 'node:inspector/promises';
import {performance, PerformanceObserver} from 'node:perf_hooks';
import {createUrban, advanceUrban, save, load, metrics} from '../human-h10/urban.mjs';
const contract=JSON.parse(fs.readFileSync(new URL('./contract.json',import.meta.url),'utf8'));
const cfg=contract.benchmark;
export const initial=n=>createUrban(n,...cfg.scenarioArgs);
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const quantile=(a,p)=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1];
const sum=a=>a.reduce((x,y)=>x+y,0);
const sleep=()=>new Promise(resolve=>setImmediate(resolve));
function category(frame){
 const name=frame.functionName||'',url=frame.url||'';
 if(name==='(garbage collector)')return 'gc';
 if(/validat|assert|check|residual|balance/i.test(name))return 'validation';
 if(/JSON|serialize|structuredClone|clone|^save$|^load$|^parse$|^stringify$/i.test(name))return 'serialization-copy';
 if(/observ|perceiv/i.test(name))return 'observation';
 if(/rank|propos|policy|cognition|plan|learn|intent/i.test(name)||/cognition\.mjs|policy\.mjs|planner\.mjs|cohort\.mjs/.test(url))return 'policy';
 if(/trade|market|buy|sell|transact|receipt|transfer|wage|deposit|credit|order|freight|cost|supply/i.test(name)||/market\.mjs|economy\.mjs|trade\.mjs|industry\.mjs|supply\.mjs/.test(url))return 'transaction-economy';
 return 'other';
}
function profileSummary(p){const nodes=new Map(p.nodes.map(n=>[n.id,n.callFrame])),c={},frames={};for(let i=0;i<p.samples.length;i++){const f=nodes.get(p.samples[i]);if(!f)continue;const k=category(f),us=p.timeDeltas[i]??0;c[k]=(c[k]||0)+us;const key=`${f.functionName||'(anonymous)'} @ ${(f.url||'').split('/').at(-1)}:${f.lineNumber+1}`;frames[key]=(frames[key]||0)+us;}return {method:'V8 sampled self time, heuristic categories; not exact inclusive function timings',samples:p.samples.length,categoryUs:c,topFrames:Object.entries(frames).sort((a,b)=>b[1]-a[1]).slice(0,20)};}
async function execute(n,minutes,profile,dir,rep){
 const session=profile?new inspector.Session():null;let gcs=[];const observer=new PerformanceObserver(l=>{gcs.push(...l.getEntries().map(e=>e.duration));});
 let e=initial(n);const startHash=hash(save(e)),ticks=[],pop=[];
 observer.observe({entryTypes:['gc']});
 if(session){session.connect();await session.post('Profiler.enable');await session.post('Profiler.setSamplingInterval',{interval:cfg.sampleIntervalUs});await session.post('Profiler.start');}
 let profileData=null;const cpu=process.cpuUsage(),start=performance.now();let peak=process.memoryUsage().rss;
 try {for(let t=0;t<minutes;t++){pop.push(e.life.cognition.people.filter(x=>x.alive).length);const begin=performance.now();e=advanceUrban(e);ticks.push(performance.now()-begin);assert.equal(e.life.revision,t+1);peak=Math.max(peak,process.memoryUsage().rss);assert.ok(peak<=cfg.rssBudgetBytes,'H2_RSS_BUDGET');if((t+1)%60===0)console.log('H2_PROGRESS',JSON.stringify({n,minutes,rep,tick:t+1,population:e.life.cognition.people.filter(x=>x.alive).length}));}
 }finally{if(session){profileData=(await session.post('Profiler.stop')).profile;session.disconnect();}}
 const wallMs=performance.now()-start,cpuUse=process.cpuUsage(cpu);await sleep();await sleep();observer.disconnect();
 const t=performance.now(),raw=save(e),saveMs=performance.now()-t;const u=performance.now(),restored=load(raw),loadMs=performance.now()-u;assert.equal(save(restored),raw);const m=metrics(e);const next=save(advanceUrban(restored));assert.equal(next,save(advanceUrban(e)));assert.equal(save(e),raw);const finalHash=hash(raw);
 if(dir){fs.writeFileSync(`${dir}/rep-${rep}-ticks.json`,JSON.stringify({ticks,pop}));if(profileData)fs.writeFileSync(`${dir}/rep-${rep}.cpuprofile`,JSON.stringify(profileData));fs.writeFileSync(`${dir}/rep-${rep}-checkpoint.json`,raw);}
 return {rep,n,minutes,startHash,finalHash,nextHash:hash(next),population:m.population,agentMinutes:sum(pop),wallMs,cpuUserMs:cpuUse.user/1000,cpuSystemMs:cpuUse.system/1000,p50Ms:quantile(ticks,.5),p95Ms:quantile(ticks,.95),meanTickMs:sum(ticks)/minutes,msPerAgentMinute:sum(ticks)/sum(pop),peakSampledRssBytes:peak,processHighWaterRssBytes:process.resourceUsage().maxRSS*1024,saveMs,loadMs,saveBytes:Buffer.byteLength(raw),gcEvents:gcs.length,gcMs:sum(gcs),profile:profileData?profileSummary(profileData):null,residual:m.market.residual};
}
export async function benchmark(n,minutes,dir,{repeats=cfg.repeats}={}){
 assert.ok(cfg.populations.includes(n)&&cfg.minutes.includes(minutes)&&repeats===cfg.repeats);fs.mkdirSync(dir,{recursive:false});
 let warm=initial(n);for(let i=0;i<cfg.warmupTicks;i++)warm=advanceUrban(warm);
 const runs=[];for(let r=1;r<=repeats;r++){const result=await execute(n,minutes,true,dir,r);runs.push(result);assert.equal(result.finalHash,runs[0].finalHash);assert.equal(result.nextHash,runs[0].nextHash);fs.writeFileSync(`${dir}/partial.json`,JSON.stringify({status:'INCOMPLETE_UNTIL_PASS',n,minutes,runs},null,2));console.log('H2_REP',JSON.stringify(result));}
 const result={status:'PASS',mode:'exact-reference-profiled',baseline:contract.baseline,commit:process.env.GITHUB_SHA||'local-restored-source',environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model,availableParallelism:os.availableParallelism(),hostTotalMemoryBytes:os.totalmem()},n,minutes,repeats,warmupTicks:cfg.warmupTicks,runs};fs.writeFileSync(`${dir}/result.json`,JSON.stringify(result,null,2));console.log('H2_BENCH_PASS',JSON.stringify({n,minutes,repeats,finalHash:runs[0].finalHash}));return result;
}
export async function smoke(){const plain=await execute(10,60,false,null,0),profiled=await execute(10,60,true,null,1);assert.equal(plain.startHash,profiled.startHash);assert.equal(plain.finalHash,profiled.finalHash);assert.equal(plain.nextHash,profiled.nextHash);console.log('H2_PROFILE_EQUIVALENCE_PASS',JSON.stringify({plain,profiled}));}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href){if(process.argv[2]==='smoke')await smoke();else await benchmark(Number(process.argv[2]),Number(process.argv[3]),process.argv[4]);}
