import {Worker} from 'node:worker_threads';
import {availableParallelism,freemem} from 'node:os';
import {readFileSync} from 'node:fs';
import {digest} from './wire.mjs';
import {observeWorld} from '../../preview/w02-natural/world-manager.js';
import {restore as candidate} from './out/kernel.mjs';
import {restore as reference} from '../mvp15-p02-soa/out-p03/kernel.mjs';
const now=()=>performance.now(),freeze=Object.freeze;
const requireOK=(x,m)=>{if(!x)throw Error(m)};
let limit=Infinity;
try{limit=Number(readFileSync('/sys/fs/cgroup/memory.max','utf8'))||Infinity}catch{}
export const cap=Math.min(2**31,.7*Math.min(limit,freemem()));
export function guard(signal){
 requireOK(!signal?.aborted,'CANCEL');
 requireOK(process.memoryUsage.rss()<=cap,'RESOURCE');
}
export function job(id,revision,kind,cost,after=[]){
 return freeze({id,revision,kind,version:1,cost,eligible:kind!=='join',token:crypto.randomUUID(),
 reads:freeze(after.length?[...after]:[id+'@'+revision]),writes:freeze([id]),after:freeze([...after])});
}
export function dag(jobs,revision){
 requireOK(jobs.length<=16,'QUEUE');
 const ids=new Set(),todo=new Set(jobs),seen=new Set(),order=[];
 for(const j of jobs){
  requireOK(!ids.has(j.id),'DUPLICATE');ids.add(j.id);
  requireOK(j.revision===revision,'STALE');
 }
 while(todo.size){
  const ready=[...todo].filter(j=>j.after.every(k=>seen.has(k))).sort((a,b)=>b.cost-a.cost||a.id.localeCompare(b.id));
  requireOK(ready.length,'CYCLE_OR_MISSING');
  for(const j of ready){todo.delete(j);seen.add(j.id)}order.push(ready);
 }
 return order;
}
export class Pool{
 constructor(n,{worker='./worker.mjs',hash=digest,timeout=30000}={}){
  requireOK([1,2,4].includes(n)&&n<availableParallelism(),'CPU');
  this.n=n;this.worker=worker;this.hash=hash;this.timeout=timeout;this.slots=[];this.cost=new Map();this.stats={startup:0,active:0,queue:0,ipc:0,copy:0,verify:0,wall:0,jobs:0,failures:0,assign:Array(n).fill(0)};
 }
 async open(){
  if(this.slots.length)return;
  guard();const t=now();
  await Promise.all(Array.from({length:this.n},(_,i)=>new Promise((resolve,reject)=>{
   const w=new Worker(new URL(this.worker,import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:256}});
   const s={w,dead:false,i};this.slots.push(s);
   const die=e=>{s.dead=true;s.fail?.(e);reject(e)};
   w.on('error',die);w.on('exit',()=>die(Error('EXIT')));
   w.on('message',m=>s.on?.(m));w.once('online',resolve);
  })));this.stats.startup+=now()-t;
 }
 async close(){await Promise.all(this.slots.splice(0).map(s=>{s.fail?.(Error('DRAIN'));return s.w.terminate()}))}
 call(s,j,input,fault,signal){
  const t=now(),m=this.stats;
  return new Promise((resolve,reject)=>{
   let reply;
   const timer=setTimeout(()=>fail(Error('TIMEOUT')),fault==='missing'?500:this.timeout);
   const abort=()=>fail(Error('CANCEL'));
   function clear(){clearTimeout(timer);signal?.removeEventListener('abort',abort);s.fail=s.on=null}
   function fail(e){clear();reject(e)}
   s.fail=fail;signal?.addEventListener('abort',abort,{once:true});
   s.on=r=>{
    try{
     if(r.done){
      requireOK(reply&&r.done===j.token,'MISSING');
      clear();m.jobs++;m.assign[s.i]++;m.active+=reply.active;m.ipc+=now()-t-reply.active;
      this.cost.set(j.id,reply.active);resolve(reply.result);return;
     }
     requireOK(!reply,'DUPLICATE');
     requireOK(['id','token','version','revision'].every(k=>r[k]===j[k]),'STALE_OWNER');
     const a=now();requireOK(r.result&&r.hash===this.hash(r.result),'INVALID');
     if(j.kind==='region'){requireOK(r.result.ticks===input.cell.ticks+60000000n,'CLOCK');observeWorld(r.result)}
     m.verify+=now()-a;reply=r;
    }catch(e){fail(e)}
   };
   try{guard(signal);requireOK(!s.dead,'EXIT');s.w.postMessage({job:j,input,fault},input.transfer??[]);m.copy+=now()-t}catch(e){fail(e)}
  });
 }
 async batch(rows,rev,kind,{signal,fault,at=0}={}){
  requireOK(!this.busy,'BUSY');if(!rows.length)return [];
  const affine=rows.some(r=>r.slot!==undefined);
  requireOK(!affine||(rows.length===this.n&&rows.every((r,i)=>r.slot===i)),'AFFINITY');
  const jobs=rows.map(r=>job(r.id,rev,kind,this.cost.get(r.id)??r.cost??1));
  const layers=dag([...jobs,job('commit',rev,'join',0,jobs.map(j=>j.id))],rev);
  const results=new Map(),start=now();this.busy=true;
  try{
   await this.open();
   for(const ready of layers){
    const q=ready.filter(j=>j.eligible),queued=now();
    await Promise.all(this.slots.slice(0,q.length).map(async s=>{
     while(q.length){
      const index=affine?q.findIndex(j=>rows[jobs.indexOf(j)].slot===s.i):0;
      if(index<0)return;
      const [j]=q.splice(index,1),i=jobs.indexOf(j);this.stats.queue+=now()-queued;
      results.set(j.id,await this.call(s,j,rows[i],i===at?fault:null,signal));
     }
    }));
   }
   guard(signal);requireOK(results.size===rows.length,'MISSING');
   return jobs.map(j=>results.get(j.id));
  }catch(e){this.stats.failures++;await this.close();throw e}
  finally{this.stats.wall+=now()-start;this.busy=false}
 }
}
export async function session(raw,pool){
 let k=await candidate(raw),busy=false;
 function idle(){requireOK(!busy,'BUSY')}
 return freeze({save(){idle();return k.save()},summary(){idle();return k.summary()},snapshot(){idle();return k.snapshot()},
 async run(count,opt={}){
  idle();busy=true;let ticks=0;
  try{
   await k.run(count,0,async(rev,rows)=>{
    const results=await pool.batch(rows,rev,'region',{...opt,fault:++ticks===(opt.tick??1)?opt.fault:null});
    return Object.fromEntries(rows.map((r,i)=>[r.id,results[i]]));
   },()=>guard(opt.signal));
  }catch(e){
   if(!opt.retry||['RESOURCE','CANCEL'].includes(e.message))throw e;
   const serial=await reference(await k.save());serial.run(count);const next=await candidate(await serial.save());guard(opt.signal);k=next;return e.message;
  }finally{busy=false}
 }});
}
