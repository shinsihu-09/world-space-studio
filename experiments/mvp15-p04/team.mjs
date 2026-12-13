import {K,read,sha,assert,os} from './base.mjs';
import {Pool,guard} from './pool.mjs';
// Same starting revision required per region DAG. Scenario snapshots have independent clocks.
// Both admitted checkpoints here are at 60. Shock at 2880 is outside this batch.
const names=['100-normal','100-shortage'],clock=()=>performance.now();
const n=+process.argv[2],pair=+process.argv[3],p=n?new Pool(n):null;
const inputs=names.map(id=>({id,raw:read(id),cost:read(id).length}));
async function batch(count){
 const rows=inputs.map(r=>({...r,count}));
 const results=[];
 if(p)results.push(...await p.batch(rows,60,'scenario'));
 else for(const row of rows){
  const k=await K.restore(row.raw),blocks=[];
  for(let i=0;i<count;i+=12){const t=clock();k.run(12);blocks.push(clock()-t);guard()}
  results.push({raw:await k.save(),blocks});
 }
 const joins=[];
 for(const item of results){
  const k=await K.restore(item.raw);assert(k.summary().revision===60+count&&await k.save()===item.raw);
  joins.push({hash:sha(item.raw),blocks:item.blocks});
 }
 guard();return joins;
}
try{
 const t=clock();await batch(12);const start=clock(),results=await batch(240),wall=clock()-start;
 const blocks=results[0].blocks.map((v,i)=>n?Math.max(v,results[1].blocks[i]):v+results[1].blocks[i]).sort((a,b)=>a-b);
 console.log(JSON.stringify({n,pair,cpu:os.availableParallelism(),cold:start-t,wall,results,peak:process.resourceUsage().maxRSS*1024,p95Envelope:blocks[18],stats:p?.stats}));
}finally{await p?.close()}
