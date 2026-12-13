import fs from 'node:fs';
import {createHash} from 'node:crypto';
const [which,path]=process.argv.slice(2),stats={};
globalThis.meter=k=>{
 const rec=stats[k]??={calls:0,ms:0},t=performance.now();
 return ()=>{rec.calls++;rec.ms+=performance.now()-t};
};
const ref=which==='reference';
const m=await import(ref?'./out-reference/world-p02.mjs':'./out-profile/kernel.mjs');
const x=await m.restore(fs.readFileSync(path,'utf8'));
for(const k of Object.keys(stats))delete stats[k];
const native=structuredClone;
globalThis.structuredClone=(...args)=>{
 const end=meter(args[0]?.life?.people?'cloneWhole':'cloneOther');
 try{return native(...args)}finally{end()}
};
const done=meter('block');
const y=ref?m.advanceBatch(x,12):x.run(12);
done();globalThis.structuredClone=native;
const counters=structuredClone(stats);
const raw=ref?await m.save(y):await x.save();
console.log(JSON.stringify({which,counters,diagnostics:ref?null:x.summary(),hash:createHash('sha256').update(raw).digest('hex')},null,2));
