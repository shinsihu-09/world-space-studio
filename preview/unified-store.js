// U06 isolated IndexedDB slot. Old Earth/MVP stores are never opened.
import {inspectCheckpoint,restoreCheckpoint} from './unified-checkpoint.js';
export const DB='world-space-studio:unified-v2';
const STORE='worlds',KEY='accepted';
const check=(v,c)=>{if(!v)throw Error('U06_'+c);};
const token=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
function metadata(r){check(r===null||(r?.schema===1&&token(r.token)&&typeof r.current==='string'&&(r.previous===null||typeof r.previous==='string')),'STORE_METADATA');return r;}
export function nextRecord(old,expected,checkpoint,previous,newToken){
 metadata(old);check((old?.token??null)===expected,'SAVE_CONFLICT');check(token(newToken)&&typeof checkpoint==='string','SAVE_REQUEST');
 check(old===null?previous===null:typeof previous==='string'&&(previous===old.current||previous===old.previous),'PREVIOUS_GENERATION');
 return {schema:1,token:newToken,current:checkpoint,previous};
}
function open(){return new Promise((resolve,reject)=>{
 if(!globalThis.indexedDB)return reject(Error('U06_STORAGE_UNAVAILABLE'));
 const req=indexedDB.open(DB,1);let done=false;
 req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE);};
 req.onerror=()=>{done=true;reject(req.error??Error('U06_STORAGE_OPEN'));};req.onblocked=()=>{done=true;reject(Error('U06_STORAGE_BLOCKED'));};
 req.onsuccess=()=>{if(done){req.result.close();return;}req.result.onversionchange=()=>req.result.close();resolve(req.result);};
});}
export async function readUnifiedRecord(){const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readonly'),req=tx.objectStore(STORE).get(KEY);let result=null;req.onsuccess=()=>{result=req.result??null;};tx.oncomplete=()=>{try{resolve(metadata(result));}catch(e){reject(e);}};tx.onabort=()=>reject(tx.error??Error('U06_READ'));});}finally{db.close();}}
export async function commitUnifiedRecord(expected,checkpoint,previous){
 await inspectCheckpoint(checkpoint);if(previous!==null)await inspectCheckpoint(previous);
 const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),req=store.get(KEY);let result,error;req.onsuccess=()=>{try{result=nextRecord(req.result??null,expected,checkpoint,previous,crypto.randomUUID());store.put(result,KEY);}catch(e){error=e;tx.abort();}};tx.oncomplete=()=>resolve(result.token);tx.onabort=()=>reject(error??tx.error??Error('U06_WRITE'));});}finally{db.close();}
}
export async function recoverUnifiedRecord(record,{previousOnly=false,...options}={}){
 metadata(record);if(record===null)return null;
 for(const key of previousOnly?['previous']:['current','previous']){
  if(record[key]===null)continue;
  try{const restored=await restoreCheckpoint(record[key],options);return {...restored,token:record.token,acceptedText:record[key],recovered:key==='previous'};}
  catch(e){if(options.cancelled?.()||String(e.message).includes('CANCELLED'))throw e;}
 }
 throw Error('U06_NO_VALID_GENERATION');
}
