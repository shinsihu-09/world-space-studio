// Local static-host adapter for project-site path tests; not a Pages emulator.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=new URL('../public-build/',import.meta.url);
const manifest=JSON.parse(await readFile(new URL('./assets-manifest.json',import.meta.url),'utf8'));
const prefix='/world-space-studio/';
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',webmanifest:'application/manifest+json',svg:'image/svg+xml',css:'text/css; charset=utf-8'};
const server=createServer(async(req,res)=>{
  try {
    const p=new URL(req.url,'http://127.0.0.1').pathname;
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
    if(!p.startsWith(prefix)){res.writeHead(404).end();return;}
    const rel=p.slice(prefix.length)||'index.html';
    if(!Object.hasOwn(manifest,rel)){res.writeHead(404).end();return;}
    const bytes=await readFile(new URL(rel,root));
    res.writeHead(200,{'Content-Type':types[rel.split('.').pop()],'Content-Length':bytes.length,'X-Content-Type-Options':'nosniff'}).end(req.method==='HEAD'?undefined:bytes);
  }catch{res.writeHead(500).end();}
});
server.listen(Number(process.env.PORT??8001),'127.0.0.1',()=>console.log('Local project-prefix static adapter ready'));
