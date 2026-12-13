// R03 transport audit, separate from the blocked R02 4-worker acceptance run.
import {Worker,isMainThread,parentPort} from 'node:worker_threads';
import {serialize,deserialize} from 'node:v8';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {propose} from '../mvp15-p02-soa/out-p03/policy-c02.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),now=()=>performance.now();
const cap=Math.min(2**31,.7*os.freemem(),.7*Number(fs.readFileSync('/sys/fs/cgroup/memory.max','utf8').trim()));
function guard(){assert(process.memoryUsage.rss()<cap,'R03_RESOURCE');}
if(!isMainThread){
 parentPort.on('message',m=>{try{const t=now();let x=m.input;if(m.mode==='sab')x=JSON.parse(Buffer.from(m.input,m.offset,m.length).toString());if(m.mode==='v8')x=deserialize(Buffer.from(m.input));const decode=now()-t,r=propose(x.s,x.o),compute=now()-t-decode;parentPort.postMessage({id:m.id,result:r,decode,compute,hash:sha(JSON.stringify(r))});}catch(e){parentPort.postMessage({id:m.id,error:e.message});}});
}else{
 const [action,c,mode,pair]=process.argv.slice(2),root='p04-r03-data',out='p04-r03-evidence';fs.mkdirSync(root,{recursive:true});fs.mkdirSync(out,{recursive:true});
 if(action==='capture'){
  const src='experiments/mvp15-p02-soa/out-p03',dst='experiments/mvp15-p02-soa/out-p04-r03';assert(!fs.existsSync(dst));
  for(const line of fs.readFileSync('experiments/mvp15-p04/pins','utf8').trim().split('\n')){const [h,name]=line.split(/ +/);assert.equal(sha(fs.readFileSync(src+'/'+name)),h);}
  fs.cpSync(src,dst,{recursive:true});const file=dst+'/policy-c02.mjs';let s=fs.readFileSync(file,'utf8');const anchor='export function propose(s,observation,cohortStats=null){';assert.equal(s.split(anchor).length,2);fs.writeFileSync(file,s.replace(anchor,anchor+'\n globalThis.__r03?.(s,observation);'));
  const {K,B}=await import('./base.mjs'),C=await import('../mvp15-p02-soa/out-p04-r03/kernel.mjs');
  for(const name of ['100-early','1000-early','1000-day90']){
   let raw;if(name.endsWith('day90')){raw=fs.readFileSync('../p03-original/human-90.json','utf8');assert.equal(sha(raw),'acc5e8dc7da92d4f0f1c573ac573982db8846eae6dded3cb1b91830c55761c4f');}else{const w=B.createVillage(parseInt(name),'normal','normal','normal','infrastructure','adaptive','normal',1);const k=await K.restore(await B.save(w));k.run(60);raw=await k.save();}
   const a=await C.restore(raw),b=await K.restore(raw),rows=[];let sample=null;
   globalThis.__r03=(s,o)=>{if(sample)return;assert(s.h07&&!s.h11Cohort);sample=JSON.parse(JSON.stringify({s,o}));sample.expected=propose(s,o);assert.deepEqual(propose(sample.s,sample.o),sample.expected);};
   try{for(let i=0;i<8;i++){sample=null;a.run(1);b.run(1);assert(sample);assert.equal(await a.save(),await b.save());const f=JSON.stringify(sample);fs.writeFileSync(root+'/'+name+'-'+i+'.json',f);rows.push({revision:sample.o.revision,people:sample.s.people.length,hash:sha(f),worldHash:sha(await a.save())});guard();}}finally{delete globalThis.__r03;}
   fs.writeFileSync(out+'/'+name+'-capture.json',JSON.stringify(rows));console.log(JSON.stringify({kind:'capture',name,rows:rows.length,first:rows[0],last:rows.at(-1)}));
  }
 }else if(action==='bench'){
  assert(['serial','sab','clone','v8'].includes(mode));assert(os.availableParallelism()>=3);let seq=0;const workers=[];
  const call=(w,m,transfer=[])=>new Promise((ok,no)=>{const timer=setTimeout(()=>{clear();no(Error('TIMEOUT'));},10000);const clear=()=>{clearTimeout(timer);w.off('message',got);w.off('error',fail);w.off('exit',fail)};const fail=e=>{clear();no(Error(String(e)))};const got=r=>{clear();try{assert.equal(r.id,m.id);assert(!r.error,r.error);assert.equal(r.hash,sha(JSON.stringify(r.result)));ok(r);}catch(e){no(e)}};w.once('message',got);w.once('error',fail);w.once('exit',fail);w.postMessage(m,transfer);});
  function partition(s,o){assert(s.h07&&!s.h11Cohort&&s.people.length===o.people.length&&s.worldId===o.worldId&&s.tick===o.tick);const p=[...s.people].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),map=new Map(o.people.map(x=>[x.id,x]));assert.equal(new Set(p.map(x=>x.id)).size,p.length);assert.equal(map.size,p.length);assert(p.every(x=>map.has(x.id)));return [p.slice(0,Math.floor(p.length/2)),p.slice(Math.floor(p.length/2))].map(people=>({s:{...s,people},o:{...o,people:people.map(x=>map.get(x.id))}}));}
  const run=async f=>{const t=now();if(mode==='serial')return {r:propose(f.s,f.o),wall:now()-t};const parts=partition(f.s,f.o),partitionMs=now()-t,b=now();let messages,transfers=[[],[]],bytes=0,sharedHash=null,shared=null;
   if(mode==='sab'){const buffers=parts.map(x=>Buffer.from(JSON.stringify(x)));bytes=buffers.reduce((s,x)=>s+x.length,0);shared=new SharedArrayBuffer(bytes);let offset=0;messages=buffers.map(x=>{x.copy(Buffer.from(shared),offset);const m={input:shared,offset,length:x.length};offset+=x.length;return m});sharedHash=sha(Buffer.from(shared));}
   else if(mode==='v8'){messages=parts.map((x,i)=>{const b=serialize(x),a=new Uint8Array(b.length);a.set(b);bytes+=a.byteLength;transfers[i]=[a.buffer];return {input:a.buffer};});}
   else{messages=parts.map(input=>({input}));}
   const packMs=now()-b,d=now(),replies=await Promise.all(messages.map((m,i)=>call(workers[i],{...m,mode,id:++seq},transfers[i]))),dispatchMs=now()-d,v=now();if(shared)assert.equal(sha(Buffer.from(shared)),sharedHash,'MUTATED');const r=replies.flatMap(x=>x.result);return {r,wall:now()-t,partitionMs,packMs,dispatchMs,joinMs:now()-v,decode:replies.reduce((s,x)=>s+x.decode,0),compute:replies.reduce((s,x)=>s+x.compute,0),bytes};};
  try{const start=now();if(mode!=='serial')for(let i=0;i<2;i++){const w=new Worker(new URL(import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:128}});workers.push(w);await new Promise((ok,no)=>{w.once('online',ok);w.once('error',no)});}const warm=JSON.parse(fs.readFileSync(root+'/'+c+'-0.json'));assert.deepEqual((await run(warm)).r,warm.expected);const startup=now()-start,rows=[];let peak=0;
   for(let j=0;j<3;j++)for(let i=0;i<8;i++){const f=JSON.parse(fs.readFileSync(root+'/'+c+'-'+i+'.json'));guard();const before=sha(JSON.stringify(f));const {r,...stats}=await run(f);assert.deepEqual(r,f.expected);assert.equal(sha(JSON.stringify(f)),before);guard();peak=Math.max(peak,process.memoryUsage.rss());rows.push(stats);}
   const sorted=rows.map(r=>r.wall).sort((a,b)=>a-b),result={kind:'bench',case:c,mode,pair:+pair,rows,node:process.version,cpu:os.availableParallelism(),cap,startup,wall:rows.reduce((s,r)=>s+r.wall,0),p50:sorted[11],p95:sorted[22],peak,maxRSS:process.resourceUsage().maxRSS*1024,exact:rows.length};fs.writeFileSync(out+'/'+c+'-'+pair+'-'+mode+'.json',JSON.stringify(result));console.log(JSON.stringify({...result,rows:undefined}));
  }finally{await Promise.all(workers.map(w=>w.terminate()));}
 }else throw Error('ACTION');
}
