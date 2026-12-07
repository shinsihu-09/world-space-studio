import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const LIMIT=60000000,hash=b=>createHash('sha256').update(b).digest('hex');
function canonical(s){assert.equal(typeof s,'string');assert.ok(Buffer.byteLength(s)<LIMIT,'save too large');assert.equal(JSON.stringify(JSON.parse(s)),s,'noncanonical');return Buffer.from(s);}
// Content-derived changed-byte span: never claims engine-level dirty tracking.
// Full raw, gzip-full and gzip-delta compete including manifest byte cost.
export function pack(baseRaw,nextRaw){
 const a=canonical(baseRaw),b=canonical(nextRaw);let start=0,end=0;
 while(start<Math.min(a.length,b.length)&&a[start]===b[start])start++;
 while(end<Math.min(a.length,b.length)-start&&a[a.length-1-end]===b[b.length-1-end])end++;
 const common={schema:'ws-h2-checkpoint-v2',baseHash:hash(a),nextHash:hash(b),nextBytes:b.length};
 const candidates=[{meta:{...common,mode:'raw'},data:b},{meta:{...common,mode:'gzip'},data:gzipSync(b)},{meta:{...common,mode:'delta',start,end},data:gzipSync(b.subarray(start,b.length-end))}];
 for(const c of candidates)c.bytes=Buffer.byteLength(JSON.stringify(c.meta))+c.data.length;
 return candidates.reduce((best,c)=>c.bytes<best.bytes?c:best);
}
export function unpack(baseRaw,meta,data){
 const a=canonical(baseRaw);assert.equal(meta.schema,'ws-h2-checkpoint-v2');assert.equal(meta.baseHash,hash(a),'wrong base');assert.ok(Number.isSafeInteger(meta.nextBytes)&&meta.nextBytes>=0&&meta.nextBytes<LIMIT);assert.ok(Buffer.isBuffer(data)&&data.length<LIMIT);
 let b;if(meta.mode==='raw')b=data;else if(meta.mode==='gzip')b=gunzipSync(data,{maxOutputLength:LIMIT});else{
 assert.equal(meta.mode,'delta');const {start,end}=meta;assert.ok([start,end].every(x=>Number.isSafeInteger(x)&&x>=0)&&start+end<=a.length&&start+end<=meta.nextBytes,'bad span');
 const mid=gunzipSync(data,{maxOutputLength:LIMIT});assert.equal(mid.length,meta.nextBytes-start-end);b=Buffer.concat([a.subarray(0,start),mid,a.subarray(a.length-end)]);}
 assert.equal(b.length,meta.nextBytes);assert.equal(hash(b),meta.nextHash,'damaged checkpoint');const raw=b.toString('utf8');assert.ok(canonical(raw).equals(b));return raw;
}
