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
   assert.equal(r.status,200,path);assert.match(r.headers.get('content-type')??'',path.endsWith('.js')?/javascript/:path.endsWith('.css')?/css/:path.endsWith('.webmanifest')?/application\/(?:manifest\+json|json)/:path.endsWith('.svg')?/image\/svg\+xml/:/html/);
   const b=Buffer.from(await r.arrayBuffer());assert.equal(hash(b),expected,path+' SHA256');return b.length;
  }catch(e){last=e;if(attempt<3)await delay(3000);}
 }
 throw last;
}
const entries=Object.entries(manifest);let bytes=0;
for(let i=0;i<entries.length;i+=6){const results=await Promise.all(entries.slice(i,i+6).map(([path,digest])=>verify(path,digest)));bytes+=results.reduce((a,b)=>a+b,0);}
await verify('',manifest['index.html']);
const manifestResponse=await fetch(new URL('unified.webmanifest',base),{signal:AbortSignal.timeout(30000),redirect:'error',headers:{'Cache-Control':'no-cache'}});
assert.equal(manifestResponse.status,200);
const pwaBytes=Buffer.from(await manifestResponse.arrayBuffer());
assert.equal(hash(pwaBytes),manifest['unified.webmanifest']);
const pwa=JSON.parse(pwaBytes.toString('utf8'));
assert.equal(pwa.display,'standalone');
assert.equal(new URL(pwa.start_url,base).href,new URL('unified.html',base).href);
assert.equal(new URL(pwa.scope,base).href,base);
assert.ok(pwa.icons.length>0&&pwa.icons.every(i=>new URL(i.src,base).href.startsWith(base)&&Object.hasOwn(manifest,new URL(i.src,base).href.slice(base.length))));
for(const p of ['unified.html','earth.html','mvp.html','index.html'])assert.ok(manifest[p]);
for(const p of ['experiments/unified/U09-IMPORT-BASELINE.json','experiments/unified/ua-pilot-20261129/knowledge-graph.json','.git/config']){
 const r=await fetch(new URL(p,base),{signal:AbortSignal.timeout(30000),redirect:'error'});assert.equal(r.status,404,p);
}
console.log('V52_LIVE_PASS',JSON.stringify({base,assets:entries.length,bytes,entry:true,pwaManifest:true,excluded:3,sha:'c51399b8b3a3bea56bd936c83bc8a2c7a3bad26d',scope:'actual public Pages HTTP bytes; not actual iPad or browser execution'}));
