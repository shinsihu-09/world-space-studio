// One lossless generation representation, independent of the native/scale transition engine.
// Canonical input bytes are authoritative; chunk hashes protect incremental and complete recovery.
// No floating point rounding, row identity replacement or approximate reconstruction.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
const hash=b=>createHash('sha256').update(b).digest('hex'),SIZE=65536,LIMIT=96*1024*1024;
export class Pages{
 #pages=new Map();#head=null;
 stage(parts,{expected=this.#head?.id??null}={}){
  assert.equal(expected,this.#head?.id??null,'PAGES_STALE');assert(parts&&Object.keys(parts).length>0);
  const added=new Map(),entries=[];let bytes=0,newBytes=0,reused=0;
  for(const [name,value] of Object.entries(parts)){
   assert(typeof value==='string'&&name.length>0);const raw=Buffer.from(value);bytes+=raw.length;assert(bytes<=LIMIT);
   const refs=[];for(let i=0;i<raw.length;i+=SIZE){const page=raw.subarray(i,i+SIZE),id=hash(page);refs.push(id);
    if(this.#pages.has(id)||added.has(id))reused++;else {const data=deflateRawSync(page,{level:1});added.set(id,data);newBytes+=data.length}}
   entries.push({name,bytes:raw.length,sha:hash(raw),refs})
  }
  const manifest={schema:'ws-r1-lossless-pages-v1',parent:expected,entries},id=hash(JSON.stringify(manifest));
  const candidate={id,manifest};const restore=()=>this.#decode(candidate,added);
  const commit=()=>{assert.equal(this.#head?.id??null,expected,'PAGES_STALE');restore();for(const [k,v] of added)this.#pages.set(k,v);this.#head=structuredClone(candidate);return id};
  return Object.freeze({id,manifest:structuredClone(manifest),restore,commit,stats:{bytes,newBytes,reused,pages:entries.reduce((a,e)=>a+e.refs.length,0)}})
 }
 #decode(g,extra=new Map()){
  assert.equal(hash(JSON.stringify(g.manifest)),g.id,'PAGES_MANIFEST');assert.equal(g.manifest.schema,'ws-r1-lossless-pages-v1');
  const out=Object.create(null);let total=0;
  for(const e of g.manifest.entries){assert(!Object.hasOwn(out,e.name));total+=e.bytes;assert(total<=LIMIT);
   const raw=Buffer.concat(e.refs.map(id=>{const z=extra.get(id)??this.#pages.get(id);assert(z,'PAGES_MISSING');const page=inflateRawSync(z,{maxOutputLength:SIZE});assert.equal(hash(page),id,'PAGES_CORRUPT');return page}));
   assert.equal(raw.length,e.bytes);assert.equal(hash(raw),e.sha);out[e.name]=raw.toString('utf8')
  }return {...out}
 }
 head(){return structuredClone(this.#head)}
 restore(g=this.#head){assert(g);return this.#decode(g)}
 export(){assert(this.#head);return JSON.stringify({head:this.#head,pages:[...this.#pages].map(([id,b])=>[id,b.toString('base64')])})}
 static import(raw){const a=new Pages(),x=JSON.parse(raw);assert(Array.isArray(x.pages));for(const [id,b] of x.pages){assert(!a.#pages.has(id));const z=Buffer.from(b,'base64'),p=inflateRawSync(z,{maxOutputLength:SIZE});assert.equal(hash(p),id);a.#pages.set(id,z)}a.#decode(x.head);a.#head=x.head;return a}
}
