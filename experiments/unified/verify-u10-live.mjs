import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const manifest=JSON.parse(await readFile(new URL('../../standalone/assets-manifest.json',import.meta.url),'utf8'));
const base='https://shinsihu-09.github.io/world-space-studio/';
const hash=b=>createHash('sha256').update(b).digest('hex');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function verify(path,expected){
 let last;
 for(let attempt=1;attempt<=3;attempt++){
  try{
   const r=await fetch(new URL(path,base),{signal:AbortSignal.timeout(30000),redirect:'error',headers:{'Cache-Control':'no-cache'}});
   assert.equal(r.status,200,path);assert.match(r.headers.get('content-type')??'',path.endsWith('.js')?/javascript/:path.endsWith('.css')?/css/:/html/);
   const b=Buffer.from(await r.arrayBuffer());assert.equal(hash(b),expected,path+' SHA256');return b.length;
  }catch(e){last=e;if(attempt<3)await delay(3000);}
 }
 throw last;
}
const entries=Object.entries(manifest);let bytes=0;
for(let i=0;i<entries.length;i+=6){const results=await Promise.all(entries.slice(i,i+6).map(([path,digest])=>verify(path,digest)));bytes+=results.reduce((a,b)=>a+b,0);}
await verify('',manifest['index.html']);
for(const p of ['unified.html','earth.html','mvp.html','index.html'])assert.ok(manifest[p]);
for(const p of ['experiments/unified/U09-IMPORT-BASELINE.json','experiments/unified/ua-pilot-20261129/knowledge-graph.json','.git/config']){
 const r=await fetch(new URL(p,base),{signal:AbortSignal.timeout(30000),redirect:'error'});assert.equal(r.status,404,p);
}
console.log('U10_LIVE_PASS',JSON.stringify({base,assets:entries.length,bytes,entry:true,excluded:3,sha:'93879dd083030a2719315f4155a929e10349d2d3',scope:'actual public Pages HTTP bytes; not actual iPad or browser execution'}));
