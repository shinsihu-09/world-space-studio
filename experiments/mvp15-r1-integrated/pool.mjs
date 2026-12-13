import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
// Real worker execution of existing native functions, on immutable-by-isolation inputs.
// All writes remain in the unpublished native draft, on the coordinator.
export class Pool{
 constructor(count){assert([1,2,4].includes(count));this.count=count;this.serial=0;this.records=[];this.closed=false;this.failNext=false;this.busy=false;this.workers=Array.from({length:count},()=>new Worker(new URL('./worker.mjs',import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:256}}));for(const w of this.workers)w.on('error',()=>{});}
 async call(worker,job,revision){
  const id=++this.serial,inject=this.failNext;this.failNext=false;
  return new Promise((resolve,reject)=>{
   let timer;const finish=(err,value)=>{clearTimeout(timer);worker.off('message',msg);worker.off('error',errfn);worker.off('exit',exit);err?reject(err):resolve(value)};
   const errfn=e=>finish(e),exit=code=>finish(Error('R1_WORKER_EXIT '+code));
   const msg=m=>{if(m.id!==id||m.kind!==job.kind||m.revision!==revision||m.threadId!==worker.threadId){finish(Error('R1_WORKER_PROTOCOL'));return}if(m.error){finish(Error(m.error));return}finish(null,m)};
   worker.once('message',msg);worker.once('error',errfn);worker.once('exit',exit);
   timer=setTimeout(()=>finish(Error('R1_WORKER_TIMEOUT')),30000);
   try{worker.postMessage({id,...job,revision,inject})}catch(e){finish(e)}
  })
 }
 async batch(phase,jobs,revision){
  assert(!this.closed&&!this.busy,'R1_POOL_BUSY');assert(Number.isSafeInteger(revision));assert.equal(new Set(jobs.map(j=>j.kind)).size,jobs.length);
  this.busy=true;const begin=performance.now(),rows=[],result={};
  try{
   for(let i=0;i<jobs.length;i+=this.count){
    const wave=jobs.slice(i,i+this.count),out=await Promise.allSettled(wave.map((j,k)=>this.call(this.workers[(Math.floor(i/this.count)+k)%this.count],j,revision)));
    const err=out.find(x=>x.status==='rejected');if(err)throw err.reason;
    for(const x of out){const {kind,threadId,ms,value}=x.value;assert.equal(value.revision,revision+1);result[kind]=value;rows.push({kind,threadId,ms})}
   }
   this.records.push({revision,phase,rows,wallMs:performance.now()-begin});return result
  }finally{this.busy=false}
 }
 report(){return {workerCount:this.count,threadIds:[...new Set(this.records.flatMap(x=>x.rows.map(r=>r.threadId)))],jobs:this.records.flatMap(x=>x.rows).length,batches:this.records.length,records:this.records}}
 async close(){this.closed=true;await Promise.all(this.workers.map(w=>w.terminate()))}
}
