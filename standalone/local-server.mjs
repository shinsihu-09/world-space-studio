import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import worker from './worker.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(await readFile(join(root,'standalone/assets-manifest.json'),'utf8'));
const mime={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',webmanifest:'application/manifest+json',svg:'image/svg+xml'};
// A local test adapter, not a replacement for Cloudflare's actual ASSETS service.
export async function startServer(port=0){
 const assets=new Map();for(const [p,digest] of Object.entries(manifest)){const b=await readFile(join(root,'public-build',p));if(createHash('sha256').update(b).digest('hex')!==digest)throw Error('Unexpected build bytes: '+p);assets.set('/'+p,b);}
 const ASSETS={async fetch(r){const path=new URL(r.url).pathname;const asset=path==='/'?'/index.html':path;const b=assets.get(asset);if(!b)return new Response('Not found',{status:404});const headers={'content-type':mime[asset.split('.').at(-1)],'content-length':String(b.length),'x-content-type-options':'nosniff'};return new Response(r.method==='HEAD'?null:b,{headers});}};
 const server=createServer(async (req,res)=>{try{const r=await worker.fetch(new Request('http://127.0.0.1'+req.url,{method:req.method,headers:req.headers}),{ASSETS});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(r.body?Buffer.from(await r.arrayBuffer()):undefined);}catch(e){res.writeHead(500);res.end('Preview error');}});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
 return {server,url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){const instance=await startServer(Number(process.env.PORT??8000));console.log(instance.url);}
