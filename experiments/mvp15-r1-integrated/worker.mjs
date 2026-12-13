import {parentPort,threadId} from 'node:worker_threads';
import {advanceSpace} from '../mvp15-p07-space/space.mjs';
import {advanceMind} from '../mvp15-p08/memory.mjs';
import {advancePlans} from '../mvp15-p09/planner.mjs';
import {advanceLearning} from '../mvp15-p10/learning.mjs';
import {advanceContracts} from '../mvp15-p11/contracts.mjs';
const jobs={space:advanceSpace,mind:advanceMind,plans:advancePlans,learning:advanceLearning,contracts:advanceContracts};
parentPort.on('message',({id,kind,args,revision,inject})=>{
 const start=performance.now();
 try{if(inject)throw Error('R1_WORKER_INJECTED');if(!Object.hasOwn(jobs,kind))throw Error('R1_UNKNOWN_JOB');const value=jobs[kind](...args);if(value.revision!==revision+1)throw Error('R1_WORKER_REVISION');parentPort.postMessage({id,kind,revision,threadId,value,ms:performance.now()-start})}
 catch(e){parentPort.postMessage({id,kind,revision,threadId,error:String(e.message)})}
});
