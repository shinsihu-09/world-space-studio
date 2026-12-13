// A research-only proposal partition; never exposes the committed engine.
import {Worker} from 'node:worker_threads';
import {availableParallelism,freemem} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {propose} from '../mvp15-p02-soa/out-p03/policy-c02.mjs';
const now=()=>performance.now(),digest=x=>createHash('sha256').update(x).digest('hex');
let cgroup=Infinity;
try{const v=fs.readFileSync('/sys/fs/cgroup/memory.max','utf8').trim();if(v!=='max')cgroup=Number(v);}catch{}
const cap=Math.min(2**31,.7*Math.min(cgroup,freemem()));
const guard=()=>assert(process.memoryUsage.rss()<=cap,'R02_MEMORY_CAP');
const compare=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
function partition(s,o,n){
 assert(s.h07&&!s.h11Cohort,'R02_UNSUPPORTED');
 assert(s.people.length>=1&&s.people.length<=2048&&s.people.length===o.people.length,'R02_SHAPE');
 assert(s.worldId===o.worldId&&s.tick===o.tick&&Number.isSafeInteger(o.revision)&&o.revision>=0,'R02_GENERATION');
 const people=[...s.people].sort(compare),ids=new Set(people.map(p=>p.id)),obs=new Map(o.people.map(p=>[p.id,p]));
 assert(ids.size===people.length&&obs.size===people.length&&people.every(p=>obs.has(p.id)),'R02_IDS');
 // Each shard still executes the complete existing proposal validator.
 // The cross-shard ID/observation checks above must precede dispatch.
 const parts=[];
 for(let i=0;i<n;i++){
  const ps=people.slice(Math.floor(i*people.length/n),Math.floor((i+1)*people.length/n));
  if(ps.length)parts.push({s:{...s,people:ps},o:{...o,people:ps.map(p=>obs.get(p.id))}});
 }
 return parts;
}
class SharedPool{
 constructor(n){assert([1,2,4].includes(n)&&n<availableParallelism(),'R02_CPU');this.n=n;this.workers=[];this.busy=false;}
 async open(){
  if(this.workers.length)return;
  await Promise.all(Array.from({length:this.n},()=>new Promise((ok,no)=>{
   const w=new Worker(new URL('./r02-worker.mjs',import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:128}});
   const slot={w,dead:false};this.workers.push(slot);
   w.on('error',e=>{slot.dead=true;slot.fail?.(e);no(e)});
   w.on('exit',code=>{slot.dead=true;const e=Error('R02_EXIT '+code);slot.fail?.(e);no(e)});
   w.on('message',m=>slot.reply?.(m));w.once('online',ok);
  })));
 }
 async close(){await Promise.all(this.workers.splice(0).map(s=>{s.fail?.(Error('R02_DRAIN'));return s.w.terminate()}));}
 call(slot,msg){
  return new Promise((resolve,reject)=>{
   let response;
   const timer=setTimeout(()=>fail(Error('R02_TIMEOUT')),15000);
   function clear(){clearTimeout(timer);slot.reply=slot.fail=null;}
   function fail(e){clear();reject(e);}
   slot.fail=fail;
   slot.reply=r=>{
    try{
     if(r.error)throw Error(r.error);
     if(r.done){assert(response&&r.done===msg.token,'R02_DONE');clear();resolve(response);return;}
     assert(!response,'R02_DUPLICATE');
     assert(r.token===msg.token&&r.generation===msg.generation,'R02_STALE');
     assert(Array.isArray(r.result)&&r.hash===digest(JSON.stringify(r.result)),'R02_RESULT_HASH');
     response=r;
    }catch(e){fail(e);}
   };
   try{assert(!slot.dead,'R02_EXIT');slot.w.postMessage(msg);}catch(e){fail(e);}
  });
 }
 async run(s,o,fault=null){
  assert(!this.busy,'R02_BUSY');this.busy=true;
  try{
   guard();await this.open();
   const start=now(),parts=partition(s,o,this.n),partitionMs=now()-start;
   const t=now(),encoded=parts.map(p=>Buffer.from(JSON.stringify(p))),length=encoded.reduce((sum,b)=>sum+b.length,0);
   assert(length<=32*1024**2,'R02_SNAPSHOT_LIMIT');
   const buffer=new SharedArrayBuffer(length),bytes=Buffer.from(buffer),messages=[];let offset=0;
   for(let i=0;i<encoded.length;i++){const b=encoded[i];b.copy(bytes,offset);messages.push({buffer,offset,length:b.length,generation:o.revision,token:randomUUID(),inputHash:digest(b),fault:i===0?fault:null});offset+=b.length;}
   const hash=digest(bytes),packMs=now()-t;
   const d=now(),replies=await Promise.all(messages.map((msg,i)=>this.call(this.workers[i],msg))),dispatchMs=now()-d;
   const v=now();assert.equal(digest(bytes),hash,'R02_MUTATED');
   const result=replies.flatMap(r=>r.result);
   const living=parts.flatMap(p=>p.s.people.filter(x=>x.alive).map(x=>x.id));
   assert.equal(result.length,living.length,'R02_COUNT');
   assert(result.every((q,i)=>q.agentId===living[i]&&q.id===living[i]+':'+s.tick&&q.tick===s.tick&&q.worldId===s.worldId&&q.expectedRevision===o.revision),'R02_RESULT_OWNER');
   guard();return {result,stats:{wall:now()-start,partitionMs,packMs,dispatchMs,joinMs:now()-v,workerActive:replies.reduce((sum,r)=>sum+r.active,0),bytes:length}};
  }catch(e){await this.close();throw e;}
  finally{this.busy=false;}
 }
}
const [mode,c,num,pair]=process.argv.slice(2),n=Number(num),root='p04-r02-evidence';
const load=i=>JSON.parse(fs.readFileSync('p04-r02-data/'+c+'-'+i+'.json','utf8'));
const check=(out,expected)=>assert.deepEqual(out,expected);
fs.mkdirSync(root,{recursive:true});
if(mode==='exact'){
 const pool=new SharedPool(n);
 try{
  for(let i=0;i<12;i++){const f=load(i),before=digest(JSON.stringify(f));check((await pool.run(f.s,f.o)).result,f.expected);assert.equal(digest(JSON.stringify(f)),before);}
  const f=load(0),before=digest(JSON.stringify(f));
  for(const fault of ['stale','badHash','duplicate','mutate','exit']){
   await assert.rejects(pool.run(f.s,f.o,fault));
   assert.equal(digest(JSON.stringify(f)),before);
   check((await pool.run(f.s,f.o)).result,f.expected);
  }
  const bad=structuredClone(f.o);bad.people[1].id=bad.people[0].id;
  await assert.rejects(pool.run(f.s,bad),/R02_IDS/);
  check((await pool.run(f.s,f.o)).result,f.expected);
  const r={kind:'R02_EXACT',c,n,epochs:12,faults:6,unchanged:true,recovery:true};
  fs.writeFileSync(root+'/'+c+'-'+n+'-exact.json',JSON.stringify(r));console.log(JSON.stringify(r));
 }finally{await pool.close();}
}else if(mode==='bench'){
 assert([0,1,2,4].includes(n));
 const pool=n?new SharedPool(n):null;
 let peak=0;const rows=[],start=now();
 try{
  if(pool)await pool.open();
  const warm=load(0),one=pool?await pool.run(warm.s,warm.o):{result:propose(warm.s,warm.o)};check(one.result,warm.expected);
  const startupMs=now()-start;
  for(let rep=0;rep<3;rep++)for(let i=0;i<12;i++){
   const f=load(i);guard();const t=now();
   const x=pool?await pool.run(f.s,f.o):{result:propose(f.s,f.o)};
   const elapsed=now()-t;check(x.result,f.expected);guard();peak=Math.max(peak,process.memoryUsage.rss());
   rows.push({elapsed,...x.stats});
  }
  const sorted=rows.map(r=>r.elapsed).sort((a,b)=>a-b),wall=rows.reduce((sum,r)=>sum+r.elapsed,0);
  const r={kind:'R02_BENCH',scope:'proposal-only real captured P03 epochs',c,n,pair:+pair,node:process.version,cpu:availableParallelism(),cap,startupMs,wall,p50:sorted[17],p95:sorted[34],peak,maxRSS:process.resourceUsage().maxRSS*1024,rows,exact:true};
  fs.writeFileSync(root+'/'+c+'-'+pair+'-'+n+'.json',JSON.stringify(r));console.log(JSON.stringify({...r,rows:undefined}));
 }finally{await pool?.close();}
}else throw Error('R02_MODE');
