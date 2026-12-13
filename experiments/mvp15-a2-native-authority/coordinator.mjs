// A2-14 single P03 authority, coupled D12 transaction boundary. Research policy opt-in only.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,openSync,closeSync,fsyncSync,renameSync,unlinkSync,existsSync,rmdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import {reopen} from '../mvp15-cloud-dispatch/session.mjs';
import {openSession} from '../mvp15-a2-event/session.generated.mjs';
import {open as membership} from '../mvp15-a1-d12/d12.mjs';
import {openScheduler} from '../mvp15-a2-event/scheduler.mjs';
const json=JSON.stringify,hash=x=>createHash('sha256').update(x).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),nat=x=>Number.isSafeInteger(x)&&x>=0;
const ok=(v,k)=>{if(!v)throw Error('D12_AUTH_'+k)};
const LIMIT=96*1024*1024,SCHEMA='ws-d12-native-authority-v1',PARTS=['world','sidecar','spatial','psychology','planning','learning','cooperation','invention'];
const research=x=>openSession(x.world,{mode:'sensed',sidecar:x.sidecar,spatial:{save:x.spatial},psychology:{save:x.psychology},planning:{save:x.planning},learning:{save:x.learning},cooperation:{save:x.cooperation},invention:{save:x.invention}});
function encode(x){const payload=json(x);ok(Buffer.byteLength(payload)<LIMIT,'SIZE');return json({payload,sha256:hash(payload)})}
function decode(raw){ok(typeof raw==='string'&&Buffer.byteLength(raw)<LIMIT,'SIZE');const e=JSON.parse(raw);ok(typeof e.payload==='string'&&hash(e.payload)===e.sha256,'HASH');return JSON.parse(e.payload)}
function ledger(w){const m=B.metrics(w);for(const k of ['water','C','N','P'])ok(Math.abs(m.balance[k])<1e-6,'MASS');for(const v of [m.economy.currencyResidual,m.economy.creditResidual,m.city.materialResidual,m.city.energyResidualJ])ok(v===0,'LEDGER');return {balance:m.balance,currency:m.economy.currencyResidual,credit:m.economy.creditResidual,material:m.city.materialResidual,energy:m.city.energyResidualJ}}
function scope(native){ok(native&&Object.keys(native).length===PARTS.length&&PARTS.every(k=>typeof native[k]==='string'),'NATIVE_PARTS')}
async function checked(raw,allowResearch){
 const x=decode(raw);ok(x.schema===SCHEMA&&['exact','research'].includes(x.mode)&&nat(x.revision)&&typeof x.worldId==='string'&&x.worldId.length>0,'SCHEMA');
 ok(x.mode==='exact'||allowResearch===true,'RESEARCH_NOT_APPROVED');ok(x.parent===null||hex(x.parent),'PARENT');scope(x.native);
 const w=await B.restore(x.native.world);ok(w.revision===x.revision&&w.life.cognition.worldId===x.worldId,'NATIVE_PAIR');ledger(w);
 const d=await membership(x.native,x.membership);ok(d.summary().revision===x.revision,'MEMBERSHIP_PAIR');
 if(x.mode==='research'){ok(typeof x.schedule==='string','SCHEDULE');openScheduler(d,x.native,x.schedule)}else ok(x.schedule===null,'EXACT_SCHEDULE');
 if(x.parent===null)ok(x.audit===null,'OPEN_AUDIT');else {const a=x.audit;ok(a&&a.from===x.revision-1&&a.to===x.revision&&hex(a.receiptSha)&&a.receiptSha===hash(json(w.life.last)),'RECEIPT_HASH');ok(a.receipts===w.life.last.length&&a.accepted+a.denied===a.receipts,'RECEIPT_COUNT');ok(a.accepted===w.life.last.filter(q=>q.accepted).length,'ACCEPTED');ok(a.membershipGeneration===d.summary().generation,'GENERATION')}
 const native=await reopen(x.native);assert.deepEqual(await native.save(),x.native,'NATIVE_RESTORE');
 return {x,w,d,native}
}
export async function initial(native,{mode='exact',allowResearch=false}={}){
 scope(native);ok(mode==='exact'||mode==='research'&&allowResearch===true,'RESEARCH_NOT_APPROVED');
 const d=await membership(native),s=d.summary(),schedule=mode==='research'?openScheduler(d,native).checkpoint(d,native):null;
 const raw=encode({schema:SCHEMA,mode,worldId:s.worldId,revision:s.revision,parent:null,native,membership:d.save(),schedule,audit:null});
 await checked(raw,allowResearch);return raw
}
function receipts(before,after,d){
 const prev=new Map(before.life.cognition.people.filter(p=>p.alive).map(p=>[p.id,p])),body=new Map(before.life.people.map(p=>[p.id,p])),seen=new Set();let accepted=0,denied=0,group=0,independent=0;
 const classes={};
 for(const q of after.life.last){ok(prev.has(q.agentId)&&!seen.has(q.agentId)&&q.expectedRevision===before.revision&&q.cellId===body.get(q.agentId).cellId&&typeof q.accepted==='boolean','RECEIPT_SCOPE');seen.add(q.agentId);
 const cls=d.person(q.agentId).assignment[1];const c=classes[cls]??={requests:0,accepted:0,denied:0};c.requests++;c[q.accepted?'accepted':'denied']++;
 if(q.accepted)accepted++;else denied++;
 if(q.alternatives?.[0]?.d12Group)group++;else independent++}
 ok(seen.size===prev.size,'RECEIPT_COVERAGE');return {receipts:seen.size,accepted,denied,group,independent,classes,receiptSha:hash(json(after.life.last))}
}
export async function open(raw,{allowResearch=false}={}){
 await checked(raw,allowResearch);let committed=raw,busy=false;
 const checkpoint=()=>committed;
 async function stage({expected,changes=[],fail=null}){
  ok(!busy,'BUSY');ok(expected===hash(committed),'STALE');ok(Array.isArray(changes)&&[null,'afterMove','afterNative','afterReconcile','beforeCommit'].includes(fail),'COMMAND');
  busy=true;const prior=committed;try{
   const {x,w,d,native}=await checked(prior,allowResearch);
   const scheduler=x.mode==='research'?openScheduler(d,x.native,x.schedule):null;
   if(changes.length){const s=d.summary();d.move({expectedGeneration:s.generation,expectedRevision:s.revision,changes})}
   if(fail==='afterMove')throw Error('D12_AUTH_INJECTED_MOVE');
   const sess=x.mode==='research'?await research(x.native):native;
   const a=x.mode==='research'?scheduler.advance(d,()=>sess.advance(x.revision)): {result:sess.advance(x.revision),metrics:null};
   const next=await sess.save(),after=await B.restore(next.world);ok(after.revision===x.revision+1,'CLOCK');
   const audit=receipts(w,after,d);ledger(after);
   if(a.metrics){ok(a.metrics.population===audit.receipts&&a.metrics.groupRequests===audit.group&&a.metrics.individualRequests===audit.independent,'POLICY_RECEIPTS')}else ok(audit.group===0,'EXACT_MODE');
   if(fail==='afterNative')throw Error('D12_AUTH_INJECTED_NATIVE');
   const rec=await d.reconcile(next,d.summary().generation),schedule=scheduler?scheduler.checkpoint(d,next):null;
   const summary=d.summary();ok(summary.population===after.life.cognition.people.filter(p=>p.alive).length,'POPULATION');
   if(fail==='afterReconcile')throw Error('D12_AUTH_INJECTED_RECONCILE');
   const result={...audit,from:x.revision,to:after.revision,mode:x.mode,rank:a.metrics,changes:structuredClone(changes),lifecycle:{born:rec.born,dead:rec.dead,moved:rec.moved},membershipGeneration:summary.generation};
   const nextRaw=encode({...x,revision:after.revision,parent:hash(prior),native:next,membership:d.save(),schedule,audit:result});
   await checked(nextRaw,allowResearch);
   if(fail==='beforeCommit')throw Error('D12_AUTH_INJECTED_COMMIT');
   ok(committed===prior,'CAS');committed=nextRaw;return structuredClone(result)
  }finally{busy=false}
 }
 async function view(){const {x,d}=await checked(committed,allowResearch);return {worldId:x.worldId,revision:x.revision,mode:x.mode,token:hash(committed),parent:x.parent,membership:d.summary(),audit:structuredClone(x.audit)}}
 return Object.freeze({checkpoint,token:()=>hash(committed),advance:stage,view})
}
// Durable candidate storage: immutable combined native + D12 generation; one atomic HEAD.
function durable(path,raw){const fd=openSync(path,'wx',0o600);try{writeFileSync(fd,raw);fsyncSync(fd)}finally{closeSync(fd)}}
function syncDir(path){const fd=openSync(path,'r');try{fsyncSync(fd)}finally{closeSync(fd)}}
export function store(root,{allowResearch=false}={}){
 mkdirSync(root,{recursive:true,mode:0o700});const blobs=join(root,'generations');mkdirSync(blobs,{recursive:true,mode:0o700});const head=join(root,'HEAD'),lock=join(root,'writer.lock');
 function current(){if(!existsSync(head))return null;ok(statSync(head).size<1024,'HEAD_SIZE');const h=JSON.parse(readFileSync(head,'utf8'));ok(hex(h.current)&&(h.previous===null||hex(h.previous)),'HEAD');return h}
 function blob(id){ok(hex(id),'ID');const p=join(blobs,id);ok(statSync(p).size<LIMIT,'SIZE');const raw=readFileSync(p,'utf8');ok(hash(raw)===id,'BLOB_HASH');return raw}
 async function publish(raw,{expected,fail=false}){
  mkdirSync(lock,{mode:0o700});try{const old=current(),id=hash(raw);ok((old?.current??null)===expected,'STORE_CAS');const {x}=await checked(raw,allowResearch);
   if(old){const p=decode(blob(old.current));ok(x.parent===old.current&&x.revision===p.revision+1&&x.worldId===p.worldId&&x.mode===p.mode,'STORE_CHAIN')}else ok(x.parent===null,'STORE_OPEN');
   const p=join(blobs,id);if(existsSync(p))ok(blob(id)===raw,'BLOB');else {const tmp=join(blobs,'.tmp-'+randomUUID());try{durable(tmp,raw);renameSync(tmp,p);syncDir(blobs)}finally{if(existsSync(tmp))unlinkSync(tmp)}}
   if(fail)throw Error('D12_AUTH_INJECTED_PUBLISH');ok(blob(id)===raw,'READBACK');
   const tmp=join(root,'.head-'+randomUUID());try{durable(tmp,json({current:id,previous:old?.current??null}));renameSync(tmp,head);syncDir(root)}finally{if(existsSync(tmp))unlinkSync(tmp)}
   return id
  }finally{rmdirSync(lock)}
 }
 async function load(id){const raw=blob(id);await checked(raw,allowResearch);return raw}
 async function recover(){const h=current();ok(h,'EMPTY');try{return {raw:await load(h.current),id:h.current,fallback:false}}catch(e){if(!h.previous)throw e;return {raw:await load(h.previous),id:h.previous,fallback:true,reason:String(e.message)}}}
 return Object.freeze({publish,current,load,recover})
}
export function unpack(raw){const x=decode(raw);return {native:x.native,membership:x.membership,schedule:x.schedule,audit:x.audit,revision:x.revision,mode:x.mode,parent:x.parent}}
