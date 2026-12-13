import {K,read,check,sha,assert,os,fs} from './base.mjs';
import {Pool,session,guard,cap} from './pool.mjs';
const [c,num,pair]=process.argv.slice(2),n=+num,now=()=>performance.now(),start=now(),raw=read(c),pool=n?new Pool(n):null;
const open=()=>pool?session(raw,pool):K.restore(raw);
let k=await open(),peak=0;
const sample=()=>{guard();peak=Math.max(peak,process.memoryUsage.rss())};
try{
 sample();const t=now();await k.run(12);const cold=now()-t;
 sample();k=await open();
 const warm=now()-start,blocks=[],startStats={...pool?.stats},b=now();
 for(let i=0;i<20;i++){
  const x=now();await k.run(12);blocks.push(now()-x);sample();
 }
 const wall=now()-b,stats={};
 if(pool)for(const [key,v] of Object.entries(pool.stats))stats[key]=typeof v==='number'?v-startStats[key]:v;
 const a=now(),save=await k.save(),saveMs=now()-a;
 const verify=check(k,parseInt(c)),snap=k.summary();
 const d=now(),next=pool?await session(save,pool):await K.restore(save),restoreMs=now()-d;
 await next.run(1);await k.run(1);const after=await next.save();assert(after===await k.save());
 const sorted=blocks.toSorted((a,b)=>a-b);
 console.log(JSON.stringify({c,n,pair,cpu:os.availableParallelism(),node:process.version,cap,initial:sha(raw),cold,warm,blocks,wall,p50:sorted[9],p95:sorted[18],mean:wall/20,msTick:wall/240,tps:240000/wall,amortized:(warm+wall)/240,elapsed:now()-start,peak,maxRSS:process.resourceUsage().maxRSS*1024,saveMs,restoreMs,stats,startStats,coordinatorMs:wall-(stats.wall||0),util:n?stats.active/(wall*n):0,logical:snap.logical,active:snap.active,verify,final:sha(save),next:sha(after)}));
}catch(e){fs.writeFileSync('p04-data/last-valid.json',await k.save());throw e}
finally{await pool?.close()}
