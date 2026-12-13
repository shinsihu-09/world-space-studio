import {parentPort as port} from 'node:worker_threads';
import {advanceWorldManager} from '../../preview/w02-natural/world-manager.js';
import {digest} from './wire.mjs';
import {restore} from '../mvp15-p02-soa/out-p03/kernel.mjs';
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.freeze(x);for(const y of Object.values(x))freeze(y)}return x};
port.on('message',async ({job,input,fault})=>{
 const {id,token,revision,version,kind}=job;
 if(fault==='crash')process.exit(2);
 if(fault==='missing')return;
 if(fault==='delay')await new Promise(r=>setTimeout(r,80));
 const t=performance.now();let result;
 if(kind==='region')result=advanceWorldManager(freeze(input.cell),{event:input.event});
 else{
  const k=await restore(input.raw),blocks=[];
  if(k.summary().revision!==revision)throw Error('STALE');
  for(let i=0;i<input.count;i+=12){let b=performance.now();k.run(Math.min(12,input.count-i));blocks.push(performance.now()-b)}
  result={raw:await k.save(),blocks};
 }
 const hash=digest(result),active=performance.now()-t;
 const reply={id,token,revision,version,result,hash,active};
 if(fault==='stale')reply.revision--;
 if(fault==='owner')reply.token='foreign';
 if(fault==='invalid')reply.hash='bad';
 if(fault==='malformed')reply.result=null;
 port.postMessage(reply);
 if(fault==='duplicate')port.postMessage(reply);
 // FIFO completion fence prevents a second result being treated as a new job.
 port.postMessage({done:token});
});
