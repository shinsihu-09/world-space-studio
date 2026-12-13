import {mkdirSync,readFileSync,writeFileSync,renameSync,openSync,closeSync,fsyncSync,unlinkSync,existsSync,statSync} from 'node:fs';
import {join} from 'node:path';import {createHash,randomUUID} from 'node:crypto';import {gzipSync,gunzipSync} from 'node:zlib';import {Population} from './partition.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex'),ok=(b,m)=>{if(!b)throw Error(m)},hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x),MAX=64*1024*1024;
function syncDir(p){const fd=openSync(p,'r');try{fsyncSync(fd)}finally{closeSync(fd)}}
function atomic(p,name,bytes){const tmp=join(p,'.tmp-'+randomUUID());const fd=openSync(tmp,'wx',0o600);try{writeFileSync(fd,bytes);fsyncSync(fd)}finally{closeSync(fd)}renameSync(tmp,join(p,name));syncDir(p)}
function bounded(p,max=MAX){ok(statSync(p).size<=max,'FILE_LIMIT');return readFileSync(p)}
export class Generations{
 #root;#cache=new WeakMap();#enc=new Map();
 constructor(root){this.#root=root;for(const p of [root,join(root,'chunks'),join(root,'manifests')])mkdirSync(p,{recursive:true});}
 head(){const p=join(this.#root,'HEAD');if(!existsSync(p))return null;const h=JSON.parse(bounded(p,4096));ok(hex(h.current)&&(h.previous===null||hex(h.previous)),'HEAD');return h}
 #get(dir,id){ok(hex(id),'HASH_ID');const bytes=bounded(join(this.#root,dir,id));ok(hash(bytes)===id,'CHECKSUM');return bytes}
 #put(dir,bytes){const id=hash(bytes),p=join(this.#root,dir);if(existsSync(join(p,id)))this.#get(dir,id);else atomic(p,id,bytes);return id}
 commit(pop,expected){const lock=join(this.#root,'LOCK');const fd=openSync(lock,'wx',0o600);try{const old=this.head();ok((old?.current??null)===expected,'CAS');if(old){const manifest=JSON.parse(this.#get('manifests',old.current));ok(pop.revision>manifest.revision,'REVISION');ok(pop.worldId===manifest.worldId,'WORLD')}
 // Validate complete snapshot at durable boundary; no weakened restore criteria.
 pop.audit();const parts=pop.encodeParts(this.#cache);let total=0,written=0;const put=raw=>{total+=Buffer.byteLength(raw);ok(total<=MAX,'SNAPSHOT_LIMIT');let bytes=this.#enc.get(raw);if(!bytes){bytes=gzipSync(raw,{level:1});if(this.#enc.size>=512)this.#enc.clear();this.#enc.set(raw,bytes)}const id=hash(bytes);if(!existsSync(join(this.#root,'chunks',id)))written++;return this.#put('chunks',bytes)};
 const meta=put(parts.meta),pages=parts.pages.map(put);const worldId=JSON.parse(parts.meta).base.worldId;const man=Buffer.from(JSON.stringify({schema:'p05-pages-v1',revision:pop.revision,worldId,meta,pages,parent:old?.current??null}));const current=this.#put('manifests',man);atomic(this.#root,'HEAD',JSON.stringify({current,previous:old?.current??null}));return {current,previous:old?.current??null,newChunks:written,totalChunks:pages.length+1,logicalBytes:total}
 }finally{closeSync(fd);unlinkSync(lock);syncDir(this.#root)}}
 load(id){const man=JSON.parse(this.#get('manifests',id));ok(man.schema==='p05-pages-v1'&&Array.isArray(man.pages)&&man.pages.length<=470,'MANIFEST');let total=0;const read=id=>{const bytes=gunzipSync(this.#get('chunks',id),{maxOutputLength:MAX-total});total+=bytes.length;ok(total<=MAX,'SNAPSHOT_LIMIT');return JSON.parse(bytes)};const m=read(man.meta),groups=[];for(const id of man.pages){const page=read(id);ok(Array.isArray(page)&&page.length>0&&page.length<=256,'PAGE');groups.push(...page)}const s={...m,base:{...m.base,groups}};ok(s.base.revision===man.revision&&s.base.worldId===man.worldId,'MANIFEST_STATE');return new Population(s)}
 recover(){const h=this.head();ok(h,'NO_HEAD');try{return {population:this.load(h.current),id:h.current,previous:false}}catch(e){if(!h.previous)throw e;return {population:this.load(h.previous),id:h.previous,previous:true,error:String(e)}}}
}
