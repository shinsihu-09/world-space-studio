// U06 candidate: bounded, deterministic replay from SHA-verified Earth source.
// A checksum detects corruption; replay proves reproducibility, not identity
// or authorship. A new runtime worldId is generated on restoration.
import {createUnifiedManager,STEP,END} from './unified-core.js';
export const CHECKPOINT_SCHEMA='ws-unified-replay-v2',LEGACY_SCHEMA='ws-unified-replay-v1',MODEL='u05-native-ecology-village-v1',MAX_BYTES=4*1024*1024,MAX_COMMANDS=8192,MAX_STEPS=Number(END/STEP);
const check=(v,c)=>{if(!v)throw Error('U06_'+c);},nn=x=>Number.isFinite(x)&&x>=0,hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s);
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(s);
const cell=s=>typeof s==='string'&&/^[PN][XYZ]\/\d{1,2}\/\d{1,4}\/\d{1,4}$/.test(s);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===keys.slice().sort().join('|');
const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,'0')).join('');
const bounded=text=>{
 check(typeof text==='string'&&text.length<=MAX_BYTES&&new TextEncoder().encode(text).byteLength<=MAX_BYTES,'SIZE');
 let depth=0,quoted=false,escape=false;
 for(const c of text){if(quoted){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')quoted=false;}else if(c==='"')quoted=true;else if(c==='{'||c==='['){check(++depth<=24,'DEPTH');}else if(c==='}'||c===']')depth--;}
};
function command(q){
 switch(q?.kind){
  case 'step':case 'enableEcology':return {kind:q.kind};
  case 'defineRegions':
   check(Array.isArray(q.regions)&&q.regions.length>0&&q.regions.length<=16,'REGIONS');
   return {kind:q.kind,regions:q.regions.map(r=>{check(id(r.id)&&Array.isArray(r.cellIds)&&r.cellIds.length>0&&r.cellIds.length<=256&&r.cellIds.every(cell),'REGION');return {id:r.id,cellIds:[...r.cellIds]};})};
  case 'enableVillage':
   check(id(q.regionId)&&cell(q.foodCellId)&&cell(q.waterCellId),'VILLAGE');
   return {kind:q.kind,regionId:q.regionId,foodCellId:q.foodCellId,waterCellId:q.waterCellId};
  case 'transferWater':
   check(Array.isArray(q.requests)&&q.requests.length>0&&q.requests.length<=64,'REQUESTS');
   return {kind:q.kind,requests:q.requests.map(r=>{check(id(r.id)&&id(r.regionId)&&cell(r.cellId)&&['withdraw','return'].includes(r.kind)&&nn(r.amountM3)&&r.amountM3>0,'TRANSFER');return {id:r.id,regionId:r.regionId,cellId:r.cellId,kind:r.kind,amountM3:r.amountM3};})};
  default:throw Error('U06_COMMAND');
 }
}
function validatePayload(p){
 const legacy=p?.schema===LEGACY_SCHEMA;
 check(exact(p,['schema','model','originWorldId','revision','tick','commands','fingerprint',...(legacy?[]:['historyDigest'])])&&(legacy||p.schema===CHECKPOINT_SCHEMA)&&p.model===MODEL&&uuid(p.originWorldId)&&hex(p.fingerprint)&&(legacy||hex(p.historyDigest)),'SCHEMA');
 check(Array.isArray(p.commands)&&p.commands.length<=MAX_COMMANDS&&p.revision===p.commands.length+1,'REVISION');
 let steps=0;
 for(const q of p.commands){check(JSON.stringify(command(q))===JSON.stringify(q),'CANONICAL_COMMAND');if(q.kind==='step')steps++;}
 check(steps<=MAX_STEPS&&p.tick===String(BigInt(steps)*STEP),'CLOCK');
 return p;
}
export async function inspectCheckpoint(text){
 bounded(text);const outer=JSON.parse(text);
 check(exact(outer,['payload','integrity'])&&hex(outer.integrity),'ENVELOPE');
 const p=validatePayload(outer.payload);check(await digest(JSON.stringify(p))===outer.integrity,'DIGEST');return p;
}
export function createJournalManager(options={}){
 const manager=createUnifiedManager(options),commands=[];let locked=false;
 async function dispatch(q,{renderFrame=true}={}){
  check(!locked,'JOURNAL_BUSY');
  if(q.kind==='pause')return manager.dispatch(q);
  locked=true;
  try{
   const mutating=['step','defineRegions','enableEcology','enableVillage','transferWater'].includes(q.kind);
   const c=mutating?command(q):null;
   if(c)check(commands.length<MAX_COMMANDS,'COMMAND_LIMIT');
   const r=await manager.dispatch(c?{...q,...c}:q,{renderFrame});
   if(c)commands.push(c);return r;
  }finally{locked=false;}
 }
 async function exportCheckpoint(){
  check(!locked&&manager.status().worldId,'JOURNAL_BUSY_OR_EMPTY');locked=true;
  try{const s=manager.status(),payload=validatePayload({schema:CHECKPOINT_SCHEMA,model:MODEL,originWorldId:s.worldId,revision:s.revision,tick:s.tick,commands:structuredClone(commands),fingerprint:await manager.fingerprint(),historyDigest:await digest(JSON.stringify(manager.history()))}),text=JSON.stringify({payload,integrity:await digest(JSON.stringify(payload))});bounded(text);return text;}finally{locked=false;}
 }
 return Object.freeze({dispatch,status:manager.status,exportCheckpoint,currentFrame:manager.currentFrame});
}
// Replay into a NEW manager, never modify the active one on failure. Caller
// may cancel between intervals and receives progress without a state commit.
export async function restoreCheckpoint(text,{publicLoader,cancelled=()=>false,onProgress=()=>{}}={}){
 const p=await inspectCheckpoint(text),m=createJournalManager({...(publicLoader?{publicLoader}:{})});
 let requestId=0,worldId=null,revision=0;
 const accept=async(kind,extra={})=>{check(!cancelled(),'CANCELLED');const r=await m.dispatch({kind,requestId:++requestId,worldId,expectedRevision:revision,...extra},{renderFrame:false});worldId=r.snapshot.worldId;revision=r.snapshot.revision;return r;};
 let r=await accept('initialize',{source:'public'});
 for(let i=0;i<p.commands.length;i++){const q=p.commands[i];r=await accept(q.kind,q);onProgress({phase:'replay',done:i+1,total:p.commands.length,tick:r.snapshot.tick});await new Promise(resolve=>setTimeout(resolve,0));}
 onProgress({phase:'verify',done:p.commands.length,total:p.commands.length,tick:r.snapshot.tick});
 check(!cancelled(),'CANCELLED');const verified=await inspectCheckpoint(await m.exportCheckpoint());
 check(!cancelled()&&verified.fingerprint===p.fingerprint&&verified.tick===p.tick&&verified.revision===p.revision&&(p.schema===LEGACY_SCHEMA||verified.historyDigest===p.historyDigest),'REPLAY_MISMATCH');
 return {manager:m,result:{...r,frame:m.currentFrame()},originWorldId:p.originWorldId,nextRequestId:requestId+1};
}
