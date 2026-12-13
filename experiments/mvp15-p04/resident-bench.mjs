import {K,read,check,sha,assert,os,fs} from './base.mjs';
import {guard,cap} from './pool.mjs';
import {residentSession} from './resident.mjs';
import {cpuBudget} from './resident-route.mjs';
const [c,num,pair]=process.argv.slice(2),n=+num,now=()=>performance.now(),start=now(),raw=read(c);
const sessions=[];
async function open(value=raw){
 if(!n)return K.restore(value);
 const k=await residentSession(value,n);sessions.push(k);return k;
}
let k=await open(),peak=0;
const sampler=setInterval(()=>{peak=Math.max(peak,process.memoryUsage.rss());},20);sampler.unref();
const sample=()=>{guard();peak=Math.max(peak,process.memoryUsage.rss())};
try{
 sample();const t=now();await k.run(12);const cold=now()-t;
 sample();await k.close?.();k=await open();
 const warm=now()-start,blocks=[],startStats=k.diagnostics?.(),b=now();
 for(let i=0;i<20;i++){
  const x=now();await k.run(12);blocks.push(now()-x);sample();
 }
 const wall=now()-b,stats=k.diagnostics?.();
 const a=now(),save=await k.save(),saveMs=now()-a;
 const verify=check(k,parseInt(c)),snap=k.summary();await k.close?.();
 const d=now(),next=await open(save),restoreMs=now()-d;
 await next.run(1);const oracle=await K.restore(save);oracle.run(1);const after=await next.save();assert(after===await oracle.save());
 const sorted=blocks.toSorted((a,b)=>a-b);
 console.log(JSON.stringify({c,n,pair,host:os.hostname(),cpu:os.availableParallelism(),quota:Number.isFinite(cpuBudget().quota)?cpuBudget().quota:null,node:process.version,cap,initial:sha(raw),cold,warm,blocks,wall,p50:sorted[9],p95:sorted[18],mean:wall/20,msTick:wall/240,tps:240000/wall,amortized:(warm+wall)/240,elapsed:now()-start,peak,maxRSS:process.resourceUsage().maxRSS*1024,saveMs,restoreMs,stats,startStats,coordinatorMs:wall-(stats?.pool.wall||0),util:n?stats.pool.active/(wall*n):0,logical:snap.logical,active:snap.active,verify,final:sha(save),next:sha(after)}));
}catch(e){fs.writeFileSync('p04-data/last-valid.json',await k.save());throw e}
finally{clearInterval(sampler);for(const value of sessions)await value.close()}
