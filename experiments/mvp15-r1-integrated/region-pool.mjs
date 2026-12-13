import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
export class RegionPool{
 constructor(n){assert([1,2,3].includes(n));this.n=n;this.seq=0;this.workers=Array.from({length:n},()=>new Worker(new URL('./region-worker.mjs',import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:256}}));this.stats={jobs:0,rows:0,personActions:0,workerMs:0,maxConcurrent:0,threads:{}};this.busy=false;this.failNext=false;for(const w of this.workers)w.on('error',()=>{})}
 call(w,task){const id=++this.seq,inject=this.failNext;this.failNext=false;return new Promise((resolve,reject)=>{
 let timer;const done=(err,val)=>{clearTimeout(timer);w.off('message',msg);w.off('error',errfn);w.off('exit',exit);err?reject(err):resolve(val)};
 const msg=m=>{if(m.id!==id||m.threadId!==w.threadId)return done(Error('REGION_PROTOCOL'));if(m.error)return done(Error(m.error));done(null,m)};
 const errfn=e=>done(e),exit=c=>done(Error('REGION_EXIT '+c));w.once('message',msg);w.once('error',errfn);w.once('exit',exit);timer=setTimeout(()=>done(Error('REGION_TIMEOUT')),30000);try{w.postMessage({id,task,inject})}catch(e){done(e)}
 })}
 async batch(tasks,time){assert(!this.busy&&tasks.every(t=>t.time===time));this.busy=true;const out=new Array(tasks.length);
 try{this.stats.maxConcurrent=Math.max(this.stats.maxConcurrent,Math.min(this.n,tasks.length));
 const settled=await Promise.allSettled(this.workers.map(async(w,i)=>{for(let j=i;j<tasks.length;j+=this.n){
 const task=tasks[j],m=await this.call(w,task);out[j]=m.result;this.stats.jobs++;this.stats.rows+=task.rows.length;this.stats.personActions+=task.rows.reduce((a,g)=>a+g.hi-g.lo,0);this.stats.workerMs+=m.ms;this.stats.threads[m.threadId]=(this.stats.threads[m.threadId]??0)+1
 }}));const bad=settled.find(x=>x.status==='rejected');if(bad)throw bad.reason;assert(out.every(Boolean));return out
 }finally{this.busy=false}}
 report(){return structuredClone(this.stats)}
 async close(){await Promise.all(this.workers.map(w=>w.terminate()))}
}
