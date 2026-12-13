import {parentPort,threadId} from 'node:worker_threads';
import {executeRegion} from './region-engine.generated.mjs';
parentPort.on('message',({id,task,inject})=>{
 try{if(inject)throw Error('R1_REGION_INJECTED');const start=performance.now(),result=executeRegion(task);parentPort.postMessage({id,threadId,result,ms:performance.now()-start})}
 catch(e){parentPort.postMessage({id,threadId,error:String(e.message)})}
});
