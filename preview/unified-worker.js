import {createUnifiedManager} from './unified-core.js';
const manager=createUnifiedManager();
self.onmessage=async({data:q})=>{
 try{
  const result=await manager.dispatch(q),transfers=result.frame?['terrain','depth','rain','soil','change'].map(k=>result.frame[k].buffer):[];
  self.postMessage({requestId:q.requestId,...result},transfers);
 }catch(e){self.postMessage({requestId:q?.requestId,error:String(e.message??e),status:manager.status()});}
};
self.postMessage({kind:'ready'});
