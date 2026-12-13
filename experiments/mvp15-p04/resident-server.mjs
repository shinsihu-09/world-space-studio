import {createServer} from 'node:http';
import {createReadStream,statSync} from 'node:fs';
import {extname,resolve,sep} from 'node:path';
import {openResidentRoute} from './resident.mjs';
import {residentRoute} from './resident-route.mjs';

const root=resolve(import.meta.dirname,'../..'), port=Number(process.env.R04_PANEL_PORT??0);
const prefix='/experiments/mvp15-p04/';
const assetRoots=['experiments','preview','standalone','src'];
const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript','.js':'text/javascript',
  '.css':'text/css','.json':'application/json'};
const faultFixture=process.env.R04_PANEL_TEST==='1';
let k,controller,diag,startTime=null;
const json=(res,status,data)=>{
  if(res.destroyed)return;
  res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
};
async function body(req){
  let bytes=0;
  const pieces=[];
  for await(const piece of req){
    bytes+=piece.length;
    if(bytes>16_000_000)throw Error('요청 크기 초과');
    pieces.push(piece);
  }
  return JSON.parse(Buffer.concat(pieces).toString('utf8'));
}
const server=createServer(async(req,res)=>{
  // Single local research session. Reject remote hosts and browser cross-origin writes.
  const host='127.0.0.1:'+server.address().port;
  if(req.headers.host!==host||req.headers['sec-fetch-site']==='cross-site'||
    (req.headers.origin&&req.headers.origin!=='http://'+host)){
    json(res,403,{error:'로컬 검증 전용'});return;
  }
  const url=new URL(req.url,'http://'+host);
  if(url.pathname===prefix+'r04-state'&&req.method==='GET'){
    json(res,200,{...(k?.diagnostics()??diag),elapsedMs:startTime===null?0:performance.now()-startTime});return;
  }
  if(url.pathname===prefix+'r04-run'&&req.method==='POST'){
    if(controller){json(res,409,{error:'이전 계산 정리 중'});return;}
    const current=new AbortController();
    controller=current;
    res.on('close',()=>current.abort());
    startTime=performance.now();
    try{
      const request=await body(req);
      if(request.raw){
        await k?.close();
        k=await openResidentRoute(request.raw,'100-normal',12,[],request.auto?0:2);
      }
      if(!k)throw Error('체크포인트 누락');
      const t=performance.now();
      // An explicit research panel can exercise the unaccepted route.
      await k.run(12,{signal:current.signal,retry:true,
        fault:faultFixture&&request.fault?'invalid':undefined,tick:3});
      diag=k.diagnostics();
      const raw=await k.save();
      json(res,200,{raw,summary:k.summary(),ms:performance.now()-t,diagnostics:diag});
    }catch(error){json(res,422,{error:error.message});}
    finally{controller=null;startTime=null;}
    return;
  }
  const path=resolve(root,'.'+(url.pathname===prefix?prefix+'index.html':url.pathname));
  const relative=path.slice(root.length+1);
  if(req.method!=='GET'||!path.startsWith(root+sep)||!assetRoots.includes(relative.split(sep)[0])||
    !types[extname(path)]||!relative.split(sep).every(part=>!part.startsWith('.'))||
    !statSync(path,{throwIfNoEntry:false})?.isFile()){
    json(res,404,{error:'경로 없음'});return;
  }
  res.writeHead(200,{'Content-Type':types[extname(path)]});
  createReadStream(path).pipe(res);
});
server.listen(port,'127.0.0.1',()=>{
  console.log(JSON.stringify({url:'http://127.0.0.1:'+server.address().port+prefix,
    auto:residentRoute('100-normal',12)}));
});
process.once('SIGTERM',()=>{
  controller?.abort();
  server.closeAllConnections();
  server.close(async()=>{await k?.close().catch(()=>{});});
});
