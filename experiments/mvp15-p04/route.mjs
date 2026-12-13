import table from './calibration.json' with {type:'json'};
import {availableParallelism,freemem} from 'node:os';
import {Pool,session,cap,guard} from './pool.mjs';
import {K} from './base.mjs';
// Each observed wall already includes IPC, queueing, synchronization and validation.
// Charge only additional wait and cold admission here. Do not sum overlapping spans.
export function route(c,count,{busy=0,ready=0,waitingMs=0}={}){
 const cpu=availableParallelism()-1-busy,ram=Math.min(freemem()*.7,cap-process.memoryUsage.rss());
 const choices=table.filter(r=>r.c===c).map(r=>{
  const scale=count/240,serial=r.base*scale,estimate=r.wall*scale+(ready===r.n?0:r.startup)+waitingMs;
  const reasons=[];
  if(!r.accepted)reasons.push('paired gate');
  if(r.n>cpu)reasons.push('CPU');
  if(r.bytes>ram)reasons.push('RAM');
  if(estimate>serial*.95)reasons.push('cost');
  return {...r,serial,estimate,reasons};
 });
 const best=choices.filter(r=>!r.reasons.length).sort((a,b)=>a.estimate-b.estimate)[0];
 return {workers:best?.n??0,mode:best?'region':'serial',cpu,ram,choices};
}
export async function compute(raw,c,count,signal){
 guard(signal);
 const serial=await K.restore(raw);
 const decision=route(serial.summary().logical===parseInt(c)?c:'unknown',count);
 const p=decision.workers?new Pool(decision.workers):null;
 try{
  const k=p?await session(raw,p):serial;
  guard(signal);
  const fallback=await k.run(count,...(p?[{retry:true,signal}]:[]));
  guard(signal);const value=await k.save();guard(signal);
  return {decision,fallback,value};
 }finally{await p?.close()}
}
