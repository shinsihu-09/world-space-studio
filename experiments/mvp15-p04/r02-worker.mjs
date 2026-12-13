import {parentPort} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {propose} from '../mvp15-p02-soa/out-p03/policy-c02.mjs';
const digest=x=>createHash('sha256').update(x).digest('hex');
parentPort.on('message',m=>{
 const {generation,token,offset,length,buffer,fault}=m;
 try{
  if(fault==='exit')process.exit(7);
  const t=performance.now(),bytes=Buffer.from(buffer,offset,length);
  if(digest(bytes)!==m.inputHash)throw Error('R02_INPUT_HASH');
  const {s,o}=JSON.parse(bytes.toString('utf8'));
  if(o.revision!==generation)throw Error('R02_GENERATION');
  const result=propose(s,o);
  const active=performance.now()-t;
  if(fault==='mutate')bytes[0]^=1;
  const r={generation:fault==='stale'?generation-1:generation,token,result,hash:digest(JSON.stringify(result)),active};
  if(fault==='badHash')r.hash='bad';
  parentPort.postMessage(r);
  if(fault==='duplicate')parentPort.postMessage(r);
  parentPort.postMessage({done:token});
 }catch(e){parentPort.postMessage({token,error:String(e.message)});}
});
