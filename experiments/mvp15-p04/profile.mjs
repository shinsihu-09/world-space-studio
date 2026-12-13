import assert from "node:assert/strict";
import fs from 'node:fs';
import {PerformanceObserver} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import * as K from '../mvp15-p02-soa/out-p03/kernel.mjs';
process.chdir(import.meta.dirname);
const stats={},now=()=>performance.now();
globalThis.meter=k=>{let t=now();return ()=>stats[k]=(stats[k]||0)+now()-t};
function once(s,a,b){
 assert.equal(s.split(a).length,2,'nonunique anchor '+a);
 return s.replace(a,()=>b);
}
function wrap(s,fn,key){
 const match=s.match(new RegExp('function '+fn+'\\(([^)]*)\\)\\{'));
 assert(match,fn);
 return once(s,match[0],match[0]+"const end=globalThis.meter('"+key+"');try{return measured_"+fn+"(...arguments)}finally{end()}}function measured_"+fn+"("+match[1]+"){");
}
const dir='out-profile';fs.mkdirSync(dir,{recursive:true});for(const name of fs.readdirSync('../mvp15-p02-soa/out-p03')){let s=fs.readFileSync('../mvp15-p02-soa/out-p03/'+name,'utf8');if(name.startsWith('world'))s=once(once(s,'next.cells=Object','const finish=meter("nature");next.cells=Object'),'C.begin(next.city','finish();C.begin(next.city');const prof=true;
 if(prof){
  if(name.startsWith('world'))s=wrap(s,'validate','worldValidation');
  if(name.startsWith('life')){
   s=wrap(s,'validate','lifeValidation');
   s=once(s,'const observation=',"const obsEnd=globalThis.meter('observation'); const observation=");
   s=once(s,'const intents=',"obsEnd(); const intents=");
   s=once(s,'const receipts=',"const txEnd=globalThis.meter('transaction'); const receipts=");
   s=once(s,'const old=',"txEnd();const old=");
  }
  if(name.startsWith('policy')){
   s=wrap(wrap(wrap(s,'validate','policyValidation'),'propose','propose'),'apply','apply');
  }
  if(name==='cognition.mjs')s=wrap(s,'validateH07','h07Validation');
 }
 fs.writeFileSync(dir+'/'+name,s);
}
const P=await import('./out-profile/kernel.mjs'),base=await K.restore(await B.save(B.createVillage(1000)));
base.run(60);const raw=await base.save(),k=await P.restore(raw);
let start=now();base.run(12);const plain=now()-start;
for(const key in stats)delete stats[key];
let gc=0;const obs=new PerformanceObserver(l=>{for(const x of l.getEntries())gc+=x.duration});obs.observe({entryTypes:['gc']});
const clone=structuredClone;globalThis.structuredClone=x=>{let f=meter('copy');try{return clone(x)}finally{f()}};
start=now();k.run(12);const instrumented=now()-start;
globalThis.structuredClone=clone;
await new Promise(r=>setTimeout(r,30));obs.disconnect();
const times={...stats};start=now();k.snapshot();const snapshot=now()-start;
const out=await k.save();assert(out===await base.save());
console.log(JSON.stringify({plain,instrumented,times,gc,snapshot,rss:process.memoryUsage.rss(),sha:createHash('sha256').update(out).digest('hex')}));
