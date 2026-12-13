// Real P03 persistent-kernel comparisons; never label serial work parallel.
import {K as B,read,check,sha,assert,fs,os,cases} from './base.mjs';
import * as A from '../mvp15-p02-soa/out-p04-r01/kernel.mjs';
const mode=process.argv[2],c=process.argv[3],n=parseInt(c);
const root='p04-r01-evidence';fs.mkdirSync(root,{recursive:true});
const raw=read(c);
if(mode==='exact'){
 const b=await B.restore(raw),a=await A.restore(raw);
 for(let i=0;i<60;i++){b.run(1);a.run(1);assert.equal(await a.save(),await b.save(),'exact '+i);}
 for(const count of [1,2,7,12,24,60]){
  const x=await A.restore(raw),y=await B.restore(raw);x.run(count);y.run(count);
  assert.equal(await x.save(),await y.save(),'prefix '+count);
 }
 const before=await a.save();assert.throws(()=>a.run(12,7),/SOA_INJECTED/);assert.equal(await a.save(),before);
 a.run(12);b.run(12);assert.equal(await a.save(),await b.save());
 const restored=await A.restore(await a.save());restored.run(1);a.run(1);b.run(1);
 assert.equal(await restored.save(),await b.save());assert.equal(await a.save(),await b.save());
 const r={kind:'R01_EXACT',c,consecutive:60,prefixes:6,rollback:true,nextExact:true,hash:sha(await a.save()),ledger:check(a,n)};
 fs.writeFileSync(root+'/'+c+'-exact.json',JSON.stringify(r,null,2));console.log(JSON.stringify(r));
}else if(mode==='bench'){
 const engine=process.argv[4],pair=Number(process.argv[5]),K=engine==='candidate'?A:B;
 assert(['candidate','reference'].includes(engine));assert([1,2,3].includes(pair));
 const cap=Math.min(2*1024**3,Math.floor(os.totalmem()*.7));
 let peak=0;
 function guard(){const rss=process.memoryUsage.rss();peak=Math.max(peak,rss);assert(rss<=cap,'R01_MEMORY_CAP');}
 const begin=performance.now();let k=await K.restore(raw);k.run(12);guard();k=await K.restore(raw);
 const warm=performance.now()-begin,t=performance.now(),blocks=[];
 for(let i=0;i<20;i++){const x=performance.now();k.run(12);blocks.push(performance.now()-x);guard();}
 const wall=performance.now()-t,save=await k.save(),next=await K.restore(save);next.run(1);k.run(1);assert.equal(await next.save(),await k.save());guard();
 const sorted=[...blocks].sort((a,b)=>a-b),r={kind:'R01_BENCH',c,engine,pair,node:process.version,cpu:os.availableParallelism(),warm,wall,blocks,p50:sorted[9],p95:sorted[18],peak,maxRSS:process.resourceUsage().maxRSS*1024,final:sha(save),next:sha(await next.save()),ledger:check(k,n)};
 fs.writeFileSync(root+'/'+c+'-'+pair+'-'+engine+'.json',JSON.stringify(r));console.log(JSON.stringify(r));
}else throw Error('R01_MODE');
