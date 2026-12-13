import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';
import {create,check,guard} from '../mvp15-cloud-dispatch/session.mjs';
import {initial,open as exactOpen,unpack} from '../mvp15-a2-native-authority/coordinator.mjs';
import {open} from './coordinator.generated.mjs';
import {Pool} from './pool.mjs';
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs';
import * as E from '../mvp15-a3-hocf/engine.mjs';
import * as Old from '../mvp15-a2-native-input/engine.mjs';
const start=performance.now(),n=Number(process.argv[2]),scenario=process.argv[3],seed=Number(process.argv[4]),out='r1-evidence';fs.mkdirSync(out,{recursive:true});
assert(os.availableParallelism()<=4,'CPU_AFFINITY');
const native=await create({n,scenario,seed}),raw=await native.save(),base=await initial(raw),original=await exactOpen(base),refs=[],ticks=2;
const w=JSON.parse(JSON.parse(unpack(base).membership).payload); // existing compressed membership, not authoritative asset replacement
assert(w.ids.length>0);
let baselineMs=0;
for(let i=0;i<ticks;i++){let t=performance.now();await original.advance({expected:original.token()});baselineMs+=performance.now()-t;refs.push(original.checkpoint())}
let rows=[],faults=0;
for(const count of [1,2,4]){
 const pool=new Pool(count);
 try{
  const c=await open(base,{pool});let elapsed=0;
  if(n===100&&count===2){const before=c.checkpoint();pool.failNext=true;await assert.rejects(()=>c.advance({expected:c.token()}),/R1_WORKER_INJECTED/);assert.equal(c.checkpoint(),before);faults++}
  for(let i=0;i<ticks;i++){let t=performance.now();await c.advance({expected:c.token()});elapsed+=performance.now()-t;assert.equal(c.checkpoint(),refs[i],'EXACT_NATIVE_GENERATION');await check(unpack(c.checkpoint()).native,i+1,n);guard(start)}
  const reopened=await open(c.checkpoint(),{pool});const old=await exactOpen(refs.at(-1));await reopened.advance({expected:reopened.token()});await old.advance({expected:old.token()});assert.equal(reopened.checkpoint(),old.checkpoint(),'NEXT_EXACT');
  const report=pool.report();assert.equal(report.threadIds.length,count);assert(report.jobs>=ticks*5);assert(report.records.some(x=>x.phase==='learning-to-contracts'));rows.push({count,elapsed,exact:ticks,nextExact:true,...report});
  if(n===100&&count===4){const before=c.checkpoint();await assert.rejects(()=>c.advance({expected:c.token(),fail:'beforeCommit'}),/INJECTED_COMMIT/);assert.equal(c.checkpoint(),before);faults++}
 }finally{await pool.close()}
}
// Existing A3 million-person path: preserve its model and compare full checkpoint to pre-HOCF engine.
// This is not the native exact path or an authority migration.
const source=await create({n:100,scenario,seed}),a=await source.save();for(let i=0;i<24;i++)source.advance(i);
const bundle=await sourceBundle(a,await source.save());let t=performance.now();const p=E.advance(E.opening(1000000,scenario,seed,bundle),1440,'scan'),save=E.save(p.state),ms=performance.now()-t;
const q=Old.advance(Old.opening(1000000,scenario,seed,bundle),1440,'scan');assert.equal(save,Old.save(q.state),'SCALE_REGRESSION');const v=E.summary(p.state);assert.equal(v.active,1000000);guard(start);
const result={status:'R1_NATIVE_WORKER_CANDIDATE_PASS',n,scenario,seed,ticks,baselineMs,rows,faults,scale:{population:v.population,active:v.active,ms,exactExistingModel:true,counts:v.counts,ledger:v.ledger,stats:p.stats,scope:v.scope},cpu:os.availableParallelism(),peakRSS:process.resourceUsage().maxRSS*1024,wallMs:performance.now()-start,scope:'Native P03/P07–12 exact post-settlement worker candidate; original single authority; separate inherited 1m model regression, NOT native 1m or formal P04 acceptance'};
fs.writeFileSync(out+'/report.json',JSON.stringify(result));console.log(JSON.stringify({...result,rows:rows.map(({records,...x})=>x)}));
