import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';import {resolve} from 'node:path';
const [n,ticks,scenario,seed]=process.argv.slice(2),out='r05-evidence';mkdirSync(out,{recursive:true});const rows=[];
for(let pair=0;pair<3;pair++){const row={pair};for(const mode of pair%2?['indexed','baseline']:['baseline','indexed']){
 const file=resolve(out,mode+'-'+pair+'.json'),root=mode==='baseline'?resolve('baseline'):resolve('.');
 const r=spawnSync(process.execPath,['--max-old-space-size=1024','experiments/mvp15-p04-r05/worker.mjs',root,n,ticks,scenario,seed,file],{stdio:'inherit',timeout:120000});assert.equal(r.status,0,mode);row[mode]=JSON.parse(readFileSync(file,'utf8'))
 }assert.deepEqual(row.baseline.hashes,row.indexed.hashes);assert.equal(row.baseline.next,row.indexed.next);assert(row.indexed.stats.hits>0);rows.push(row)}
const med=x=>x.toSorted((a,b)=>a-b)[1],metric=k=>({baseline:med(rows.map(r=>r.baseline[k])),indexed:med(rows.map(r=>r.indexed[k]))});
const m=Object.fromEntries(['advanceMs','p95','saveMs','peakRSS','maxRSS','wallMs'].map(k=>[k,metric(k)])),wins=rows.filter(r=>r.indexed.advanceMs<r.baseline.advanceMs).length,delta=1-m.advanceMs.indexed/m.advanceMs.baseline;
const result={status:'R05_EXACT_INDEX_PASS',n:Number(n),ticks:Number(ticks),scenario,seed:Number(seed),pairs:3,exactTicks:Number(ticks)*3,nextExact:3,wins,advanceGain:delta,metrics:m,indexStats:rows.map(r=>r.indexed.stats),cpu:rows[0].indexed.availableParallelism,cpuMax:rows[0].indexed.cpuMax,scope:'advanced P12 full session serial candidate; not P04 worker acceptance'};
writeFileSync(out+'/summary.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result))
