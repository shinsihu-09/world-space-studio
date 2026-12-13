import {parentPort as port} from 'node:worker_threads';
import {rankH07} from './out-resident/cognition.mjs';
import {digest, makeRankInput, maxPeople, packOptions, requireResident, updateRankInput, width} from './resident-wire.mjs';

const data=new Float64Array(maxPeople*width), inputs=[];
let owner,revision,rows=0;
const order=(a,b)=>b.score-a.score||(a.kind<b.kind?-1:a.kind>b.kind?1:0);

port.on('message',({job,input,fault})=>{
  if(fault==='crash')process.exit(2);
  if(fault==='missing')return;
  const start=performance.now();
  const {delta,reset,mode,count}=input;
  requireResident(['rule','learned','adaptive'].includes(mode)&&
    Number.isInteger(count)&&count>=0&&count<=maxPeople&&
    delta instanceof Float64Array&&delta.length%2===0&&digest(delta)===input.hash,'DELTA');
  requireResident(fault!=='partial'&&job.revision===input.revision,'GENERATION');
  if(reset){
    requireResident(delta.length===count*width*2,'RESYNC_SIZE');
    inputs.length=0;
  }else{
    requireResident(input.owner===owner&&job.revision===revision+1&&count>=rows,'GENERATION');
  }
  let last=-1;
  for(let i=0;i<delta.length;i+=2){
    const index=delta[i];
    requireResident(Number.isInteger(index)&&index>last&&index<count*width&&
      (!reset||index===i/2)&&!Number.isNaN(delta[i+1]),'DELTA_INDEX');
    data[index]=delta[i+1];
    last=index;
    if(fault==='mutation')throw Error('R04_PARTIAL_MUTATION');
  }
  const result=new Float64Array(count*71);
  let offset=0;
  for(let i=0;i<count;i++){
    if(!data[i*width]){result[offset++]=0;continue;}
    const rankInput=inputs[i]??(inputs[i]=makeRankInput());
    updateRankInput(rankInput,data,i*width);
    offset=packOptions(result,offset,rankH07(rankInput.p,rankInput.o,mode).sort(order));
  }
  owner=input.owner;revision=job.revision;rows=count;
  const compact=result.slice(0,offset);
  const reply={id:job.id,version:job.version,revision:job.revision,token:job.token,
    active:0,result:compact,hash:digest(compact)};
  reply.active=performance.now()-start;
  if(fault==='stale')reply.revision--;
  if(fault==='owner')reply.token='foreign';
  if(fault==='invalid')reply.hash='invalid';
  if(fault==='malformed')reply.result=null;
  if(fault==='corrupt'){
    compact[2]+=.001;
    reply.hash=digest(compact);
  }
  if(fault==='duplicate')port.postMessage(reply);
  port.postMessage(reply,[compact.buffer]);
  port.postMessage({done:job.token});
});
