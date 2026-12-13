import fs from 'node:fs';
import os from 'node:os';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import * as B from '../w09-recovery/generated/world-p02.mjs';
import * as C from './out/kernel.mjs';
const [mode,id,dir]=process.argv.slice(2);
const sha=s=>createHash('sha256').update(s).digest('hex');
const raw=fs.readFileSync(dir+'/opening.json','utf8');
const manifest=JSON.parse(fs.readFileSync(new URL('layout.json',import.meta.url)));
assert.equal(sha(raw),manifest.inputs[id]);
const now=()=>performance.now(),peak=()=>process.resourceUsage().maxRSS*1024;
const limit=Number(process.env.RSS_CAP||2147483648);
function guard(){assert(peak()<limit,'RSS cap')}
const info={mode,id,input:sha(raw),cpu:os.cpus()[0].model,logical:os.cpus().length,node:process.version,platform:os.platform(),arch:os.arch(),limit};
if(mode==='exact'){
 const archive=JSON.parse(fs.readFileSync(dir+'/exact.json'));
 const initial=await B.restore(raw),k=await C.restore(raw),prefixes=[],chain=[];
 let w=initial;
 assert.ok(await k.save()===raw);
 for(let i=1;i<=60;i++){
  w=B.advanceBatch(w,1);k.run(1);
  const ref=await B.save(w),got=await k.save();
  assert.ok(ref===got,'tick '+i);chain.push(sha(ref));assert.equal(chain.at(-1),archive[i-1]);
  if(manifest.acceptance.prefix.includes(i)){
   const fresh=await C.restore(raw);fresh.run(i);assert.ok(await fresh.save()===ref,'prefix '+i);prefixes.push(i);
  }
  guard();
 }
 const reread=await C.restore(await k.save());reread.run();
 assert.ok(await reread.save()===await B.save(B.advance(w)));
 const abort=await C.restore(raw);
 for(const count of [0,241,-1,.4,Infinity,NaN])assert.throws(()=>abort.run(count),/COUNT/);
 assert.throws(()=>abort.run(60,7),/INJECTED_7/);
 assert.ok(await abort.save()===raw);abort.run(60);assert.ok(await abort.save()===await k.save());
 assert.ok(await B.save(initial)===raw);
 const bad=structuredClone(initial);bad.initial.C++;assert.throws(()=>C.admit(bad),/BALANCE/);
 const side=k.snapshot();
 const keys=Object.keys(manifest.columns.body).concat(Object.keys(manifest.columns.mind));
 for(const p of [...side.life.people,...side.life.cognition.people])for(const key of keys)delete p[key];
 const sideJsonBytes=Buffer.byteLength(JSON.stringify(side,(_,v)=>typeof v==='bigint'?v.toString():v));
 console.log(JSON.stringify({...info,chain,prefixes,diagnostics:k.summary(),sideJsonBytes,openingRevision:initial.revision,openingPopulation:initial.life.people.length,checkpoints:true,rollback:7,retry:true,badCounts:6,badLedger:true,unmodified:true,peak:peak()}));
}else{
 const ref=mode==='reference';assert(ref||mode==='soa');
 const restore=ref?B.restore:C.restore;
 const block=ref?w=>B.advanceBatch(w,12):k=>{k.run(12);return k};
 let warm=block(await restore(raw));guard();warm=null;
 let x=await restore(raw);
 let heap=process.memoryUsage().heapUsed;
 const blocks=[],start=now();
 for(let i=0;i<20;i++){
  const t=now();x=block(x);blocks.push(now()-t);
  guard();heap=Math.max(heap,process.memoryUsage().heapUsed);
 }
 const wall=now()-start,rss=peak(),times=[...blocks].sort((a,b)=>a-b);
 const save=w=>ref?B.save(w):w.save();
 const t=now(),raw240=await save(x),saved=now(),restored=await restore(raw240),loaded=now(),rssIO=peak();
 assert.ok(await save(restored)===raw240);
 const state=ref?B.advance(restored):(restored.run(),restored);
 const raw241=await save(state);guard();
 console.log(JSON.stringify({...info,wall,blocks,p50:times[9],p95:times[18],mean:wall/240,rss,heap,rssIO,peakEnd:peak(),saveMs:saved-t,restoreMs:loaded-saved,bytes:Buffer.byteLength(raw240),hash:sha(raw240),next:sha(raw241),population:ref?B.metrics(x).population:x.summary().active,diag:ref?null:x.summary()}));
}
