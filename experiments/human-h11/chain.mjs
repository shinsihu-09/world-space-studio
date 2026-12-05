import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createUrban,advanceUrban,metrics,save,load} from '../human-h10/urban.mjs';
export const DAY=1440,GOAL=90*DAY;
const digest=s=>createHash('sha256').update(s).digest('hex'),hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s),flat=o=>typeof o==='number'?[o]:Object.values(o).flatMap(flat);
const config=n=>[n,'outage','crossReserve','open','regional','majority','open','community','adaptive','cargo','legacy'];
export function initial(n=1000){return createUrban(...config(n));}
export function envelope(e,identity,prior=null){
 const raw=save(e),minute=e.life.revision,m=metrics(e);
 assert.ok(flat(m.market.residual).every(x=>Number.isFinite(x)&&Math.abs(x)<=1e-9),'H11_LONG_LEDGER');
 assert.equal(m.population,e.life.initial.population+e.life.counts.births-e.life.counts.deaths);
 const entry={minute,stateHash:digest(raw),previous:prior?.head??null,population:m.population,births:e.life.counts.births,deaths:e.life.counts.deaths,residual:m.market.residual,policy:{completed:m.planner.completed,failed:m.planner.failed},freight:m.road.trips.freight,stocks:m.market.regionalStocks};
 const head=digest(JSON.stringify([identity,entry]));
 return {schema:'ws-h11-chain-v1',identity,raw,head,records:[...(prior?.records??[]),{...entry,head}]};
}
export function restoreEnvelope(q,identity,minute){
 assert.equal(q?.schema,'ws-h11-chain-v1');assert.deepEqual(q.identity,identity);assert.ok(Array.isArray(q.records)&&q.records.length>0&&q.records.length<=91);
 let prev=null,last=-1;for(const r of q.records){const {head,...entry}=r;assert.ok(Number.isSafeInteger(r.minute)&&r.minute>=0&&r.minute>last&&r.minute<=GOAL&&hex(r.stateHash));assert.equal(r.previous,prev);assert.equal(head,digest(JSON.stringify([identity,entry])));prev=head;last=r.minute;}
 assert.equal(q.records[0].minute,0);assert.equal(last,minute);assert.equal(q.head,prev);assert.equal(digest(q.raw),q.records.at(-1).stateHash);
 const e=load(q.raw);assert.equal(e.life.revision,minute);assert.equal(e.life.initial.population,identity.n);
 assert.equal(e.h10.scenario,'outage');assert.equal(e.h10.allocation?.mode,'crossReserve');assert.equal(e.h11?.mode,'adaptive');assert.ok(e.h11Trade);assert.ok(!e.life.cognition.h11Cohort);
 const rebuilt=envelope(e,identity,q.records.length===1?null:{head:q.records.at(-2).head,records:q.records.slice(0,-1)});
 assert.deepEqual(rebuilt.records,q.records);assert.equal(rebuilt.head,q.head);return e;
}
export function atomicWrite(file,q){const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(q));fs.renameSync(tmp,file);return file;}
export function runSegment({identity,start,end,input=null,outDir,interval=DAY,log=console.log}){
 assert.ok(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>start&&end<=GOAL&&Number.isSafeInteger(interval)&&interval>0);
 fs.mkdirSync(outDir,{recursive:true});let q,e;
 if(start===0){assert.equal(input,null);e=initial(identity.n);q=envelope(e,identity);atomicWrite(path.join(outDir,'checkpoint.json'),q);}
 else {assert.ok(input);q=JSON.parse(fs.readFileSync(input,'utf8'));e=restoreEnvelope(q,identity,start);}
 const began=performance.now();
 for(let minute=start+1;minute<=end;minute++){
  const next=advanceUrban(e);assert.equal(next.life.revision,minute);e=next;
  if(minute%interval===0||minute===end){
   const candidate=envelope(e,identity,q),restored=restoreEnvelope(candidate,identity,minute);
   assert.equal(save(restored),candidate.raw);assert.deepEqual(advanceUrban(restored),advanceUrban(e));
   atomicWrite(path.join(outDir,'checkpoint.json'),candidate);q=candidate;
   log('H11_CHAIN_DAY',JSON.stringify({...q.records.at(-1),elapsedMs:performance.now()-began,rss:process.memoryUsage().rss}));
  }
 }
 assert.equal(e.life.revision,end);assert.equal(q.records.at(-1).minute,end);
 const result={identity,start,end,head:q.head,records:q.records.length,elapsedMs:performance.now()-began};
 atomicWrite(path.join(outDir,'segment.json'),result);log('H11_CHAIN_PASS',JSON.stringify(result));return q;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [startRaw,endRaw,inputRaw,outDir]=process.argv.slice(2),start=Number(startRaw),end=Number(endRaw);
 assert.ok(start%DAY===0&&end%DAY===0&&end-start<=15*DAY);
 assert.ok(/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA??'')&&/^\d+$/.test(process.env.GITHUB_RUN_ID??''));
 const identity={source:process.env.GITHUB_SHA,run:process.env.GITHUB_RUN_ID,n:1000,scenario:'outage-adaptive-cargo-individual-v1'};
 const q=runSegment({identity,start,end,input:inputRaw==='-'?null:inputRaw,outDir});
 if(end===GOAL){assert.equal(q.records.length,91);assert.ok(q.records.every((r,i)=>r.minute===i*DAY));console.log('H11_90DAY_PASS',JSON.stringify({minute:end,population:q.records.at(-1).population,head:q.head,records:91}));}
}
