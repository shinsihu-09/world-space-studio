import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const manifest=JSON.parse(await readFile(new URL('./assets-manifest.json',import.meta.url),'utf8'));
const port=18741;
const proc=spawn(process.execPath,[new URL('./pages-server.mjs',import.meta.url).pathname],{env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','inherit']});
const base=`http://127.0.0.1:${port}/world-space-studio/`;
let count=0;
try{
  await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('Server exited before ready');}),new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('Server startup timeout')),5000);t.unref();})]);
  for(const [path,sha] of Object.entries(manifest)){
    const response=await fetch(new URL(path,base));assert.equal(response.status,200,path);assert.match(response.headers.get('content-type'),path.endsWith('.js')?/javascript/:path.endsWith('.css')?/css/:path.endsWith('.webmanifest')?/manifest\+json/:path.endsWith('.svg')?/image\/svg\+xml/:/html/);
    const b=Buffer.from(await response.arrayBuffer());assert.equal(createHash('sha256').update(b).digest('hex'),sha,path);count++;
    // Resolve source-level static relative imports/exports, HTML script/style and Worker URL under project prefix.
    const s=b.toString('utf8');const refs=path.endsWith('.html')?[...s.matchAll(/(?:src|href)=["']([^"']+)["']/g)]:path.endsWith('.js')?[...s.matchAll(/(?:\bfrom\s*|\bimport\s*|\bnew URL\(\s*)["']([^"']+)["']/g)]:[];
    for(const [,ref] of refs){assert.ok(ref.startsWith('./')||ref.startsWith('../'),`${path}: non-relative ${ref}`);const u=new URL(ref,new URL(path,base));assert.ok(u.href.startsWith(base),`${path}: outside prefix`);assert.ok(Object.hasOwn(manifest,u.href.slice(base.length)),`${path}: missing ${ref}`);}
  }
  const pwa=JSON.parse(await readFile(new URL('../preview/unified.webmanifest',import.meta.url),'utf8'));assert.equal(pwa.display,'standalone');assert.equal(new URL(pwa.start_url,base).href,new URL('unified.html',base).href);assert.equal(new URL(pwa.scope,base).href,base);assert.ok(pwa.icons.every(i=>Object.hasOwn(manifest,new URL(i.src,base).href.slice(base.length))));
  const entry=await fetch(base);assert.equal(entry.status,200);assert.equal(createHash('sha256').update(Buffer.from(await entry.arrayBuffer())).digest('hex'),manifest['index.html']);count++;
  for(const path of ['api/account-world','data/planet-recovery-cp36.json','standalone/worker.mjs','README.md','../ui.js']){assert.equal((await fetch(new URL(path,base))).status,404,path);count++;}
  console.log(`PASS: ${count} project-prefix HTTP cases; ${Object.keys(manifest).length} asset digests; relative import/Worker references checked. Local static adapter only.`);
}finally{proc.kill();await once(proc,'exit').catch(()=>{});}
