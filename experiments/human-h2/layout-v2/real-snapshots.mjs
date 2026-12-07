import fs from 'node:fs';import assert from 'node:assert/strict';import {performance} from 'node:perf_hooks';import {ColumnSnapshot} from './store.mjs';import {pack,unpack} from './checkpoint-v2.mjs';
const dir=process.argv[2],results=[];
for(const n of [10,100,1000])for(const minutes of [60,1440]){
 const base=fs.readFileSync(`${dir}/${n}-60.json`,'utf8'),raw=fs.readFileSync(`${dir}/${n}-${minutes}.json`,'utf8');
 let t=performance.now();const s=new ColumnSnapshot(raw),encodeMs=performance.now()-t;t=performance.now();assert.equal(s.raw(),raw);const restoreMs=performance.now()-t;
 const original=JSON.parse(raw);for(const p of original.life.people){const q=s.inspect(p.id);assert.deepEqual(q.person,p);assert.deepEqual(q.relations,original.society.edges.filter(e=>e.a===p.id||e.b===p.id));}
 t=performance.now();const c=pack(base,raw),packMs=performance.now()-t;t=performance.now();assert.equal(unpack(base,c.meta,c.data),raw);const unpackMs=performance.now()-t;
 results.push({n,minutes,rawBytes:Buffer.byteLength(raw),packedBytes:c.bytes,mode:c.meta.mode,encodeMs,restoreMs,packMs,unpackMs,...s.stats()});
}
console.log(JSON.stringify(results,null,2));
