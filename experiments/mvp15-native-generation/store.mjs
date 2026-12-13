// Lossless storage partition only. P03 + P07..12 retain every authority and tick.
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,openSync,closeSync,fsyncSync,renameSync,unlinkSync,existsSync,rmdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
const hash=s=>createHash('sha256').update(s).digest('hex'),ok=(x,k)=>{if(!x)throw Error('NATIVE_GENERATION_'+k)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),size=x=>Buffer.byteLength(x);
const PAGE=64,LIMIT=64*1024*1024,PARTS=['sidecar','spatial','psychology','planning','learning','cooperation','invention'];
const spec=k=>k==='sidecar'?['entries']:k==='spatial'?['space','positions']:['state','people'];
function slot(p,path){let x=p;for(const k of path.slice(0,-1))x=x[k];return [x,path.at(-1)]}
function checked(s,h){ok(typeof s==='string'&&size(s)<=LIMIT&&hash(s)===h,'CHECKSUM');return s}
function canonical(raw){const e=JSON.parse(raw);ok(typeof e.payload==='string'&&hash(e.payload)===e.sha256,'ENVELOPE');ok(JSON.stringify(e)===raw,'NONCANONICAL');return e}
function writeDurable(file,s){const fd=openSync(file,'wx',0o600);try{writeFileSync(fd,s);fsyncSync(fd)}finally{closeSync(fd)}}
function syncDir(path){const fd=openSync(path,'r');try{fsyncSync(fd)}finally{closeSync(fd)}}
export function openStore(root){
 mkdirSync(root,{recursive:true,mode:0o700});const blobs=join(root,'blobs');mkdirSync(blobs,{recursive:true,mode:0o700});
 const head=join(root,'HEAD'),lock=join(root,'writer.lock');
 function readBlob(h){ok(hex(h),'HASH');const p=join(blobs,h);ok(statSync(p).size<=LIMIT,'SIZE');return checked(readFileSync(p,'utf8'),h)}
 function put(s){ok(typeof s==='string'&&size(s)<=LIMIT,'SIZE');const h=hash(s),p=join(blobs,h);if(existsSync(p)){readBlob(h);return h}
  const tmp=join(blobs,'.tmp-'+randomUUID());try{writeDurable(tmp,s);renameSync(tmp,p);syncDir(blobs)}finally{if(existsSync(tmp))unlinkSync(tmp)}return h}
 function current(){if(!existsSync(head))return null;ok(statSync(head).size<1024,'HEAD_SIZE');const x=JSON.parse(readFileSync(head,'utf8'));ok(hex(x.current)&&(x.previous===null||hex(x.previous)),'HEAD');return x}
 function restore(id){
  const m=JSON.parse(readBlob(id));ok(m.schema==='ws-native-partition-v1'&&typeof m.worldId==='string'&&Number.isSafeInteger(m.revision)&&m.revision>=0&&hex(m.world)&&m.parts&&Array.isArray(m.keys)&&m.keys[0]==='world'&&new Set(m.keys).size===m.keys.length&&m.keys.every(k=>k==='world'||PARTS.includes(k)),'MANIFEST');
  const result={world:readBlob(m.world)};let total=size(result.world);
  for(const k of m.keys.slice(1)){
   const a=m.parts[k];ok(a&&hex(a.base)&&hex(a.raw)&&Array.isArray(a.pages)&&a.pages.length<=16384&&Number.isSafeInteger(a.count)&&a.count>=0,'PART');
   const p=JSON.parse(readBlob(a.base)),[obj,key]=slot(p,spec(k));ok(Array.isArray(obj[key])&&obj[key].length===0,'BASE');const ids=new Set();let count=0;
   for(const d of a.pages){const rows=JSON.parse(readBlob(d.hash));ok(Array.isArray(rows)&&rows.length===d.count&&rows.length>0&&rows.length<=PAGE,'PAGE');for(const row of rows){ok(typeof row.id==='string'&&row.id.length>0&&!ids.has(row.id),'IDENTITY');ids.add(row.id);obj[key].push(row);count++}}
   ok(count===a.count,'COUNT');const payload=JSON.stringify(p),raw=JSON.stringify({payload,sha256:hash(payload)});checked(raw,a.raw);total+=size(raw);ok(total<=LIMIT,'TOTAL_SIZE');result[k]=raw;
  }
  ok(hash(JSON.stringify(result))===m.sessionHash,'SESSION_HASH');return {manifest:m,save:result}
 }
 async function publish(save,{expected,worldId,revision,validate}){
  ok(typeof validate==='function'&&typeof worldId==='string'&&worldId.length>0&&Number.isSafeInteger(revision)&&revision>=0,'ARGS');
  mkdirSync(lock,{mode:0o700});try{
   const old=current();ok((old?.current??null)===expected,'CAS');if(old){const prior=restore(old.current).manifest;ok(prior.worldId===worldId&&revision>prior.revision,'GENERATION')}
   const keys=Object.keys(save);ok(keys[0]==='world'&&keys.every(k=>k==='world'||PARTS.includes(k))&&keys.every(k=>typeof save[k]==='string')&&keys.reduce((n,k)=>n+size(save[k]),0)<=LIMIT,'SAVE');
   // Validate by the native session/authority supplied by the trusted coordinator, not by the storage codec.
   await validate(save,worldId,revision);
   const m={schema:'ws-native-partition-v1',worldId,revision,keys,world:put(save.world),parts:{},sessionHash:hash(JSON.stringify(save))};
   for(const k of keys.slice(1)){
    const raw=save[k],e=canonical(raw),p=JSON.parse(e.payload);ok(p.worldSha===m.world,'WORLD_PAIR');
    const [obj,key]=slot(p,spec(k)),rows=obj[key];ok(Array.isArray(rows),'ROWS');const seen=new Set();
    for(const row of rows){ok(typeof row.id==='string'&&row.id.length>0&&!seen.has(row.id),'IDENTITY');seen.add(row.id)}
    obj[key]=[];const a={base:put(JSON.stringify(p)),raw:hash(raw),count:rows.length,pages:[]};
    for(let i=0;i<rows.length;i+=PAGE){const page=rows.slice(i,i+PAGE);a.pages.push({hash:put(JSON.stringify(page)),count:page.length})}m.parts[k]=a;
   }
   const id=put(JSON.stringify(m));ok(JSON.stringify(restore(id).save)===JSON.stringify(save),'ROUNDTRIP');
   const tmp=join(root,'.head-'+randomUUID());try{writeDurable(tmp,JSON.stringify({current:id,previous:old?.current??null}));renameSync(tmp,head);syncDir(root)}finally{if(existsSync(tmp))unlinkSync(tmp)}
   return {id,manifest:m}
  }finally{rmdirSync(lock)}
 }
 // Fail closed; fallback is explicit and only to the prior manifest named by HEAD.
 function recover(){const h=current();ok(h,'EMPTY');try{return {...restore(h.current),id:h.current,fallback:false}}catch(e){if(h.previous===null)throw e;return {...restore(h.previous),id:h.previous,fallback:true,reason:String(e.message)}}}
 function readRecord(id,k,person){ok(PARTS.includes(k)&&typeof person==='string','QUERY');const m=JSON.parse(readBlob(id));ok(m.parts?.[k],'PART');for(const d of m.parts[k].pages){const rows=JSON.parse(readBlob(d.hash));const row=rows.find(x=>x.id===person);if(row)return row}return null}
 return Object.freeze({publish,restore,recover,current,readRecord})
}
