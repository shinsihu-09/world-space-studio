import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {startServer} from './local-server.mjs';
const manifest=JSON.parse(await readFile(new URL('./assets-manifest.json',import.meta.url),'utf8'));
const {url,close}=await startServer();let count=0;
try{
 for(const [path,hash] of Object.entries(manifest)){
   const r=await fetch(url+'/'+path);assert.equal(r.status,200,path);assert.match(r.headers.get('content-type'),path.endsWith('.js')?/javascript/:path.endsWith('.css')?/text\/css/:path.endsWith('.webmanifest')?/manifest\+json/:path.endsWith('.svg')?/image\/svg\+xml/:/text\/html/);assert.equal(createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex'),hash,path);count++;
 }
 for(const [path,status] of [['/',200],['/api/account-world',503],['/signin-with-chatgpt',503],['/.git/config',404],['/docs/a',404],['/experiments/a',404],['/data/planet-recovery.json',404],['/missing.js',404],['/engine/missing.js',404],['/%61pi/test',400]]){const r=await fetch(url+path,{headers:{'oai-authenticated-user-id':'fake'}});assert.equal(r.status,status,path);count++;}
 const h=await fetch(url+'/ui.js',{method:'HEAD'});assert.equal(h.status,200);assert.equal((await h.arrayBuffer()).byteLength,0);count++;
 const p=await fetch(url+'/ui.js',{method:'POST'});assert.equal(p.status,405);count++;
 console.log(`PASS: ${count} HTTP assertions; ${Object.keys(manifest).length} asset byte digests. Local ASSETS adapter only.`);
}finally{await close();}
