import {createJournalManager,restoreCheckpoint} from './unified-checkpoint.js';
import {readUnifiedRecord,commitUnifiedRecord,recoverUnifiedRecord} from './unified-store.js';
let manager=createJournalManager(),inner=0,lastExternal=0,busy=false,restoreId=null,cancelled=false,token=null,previous=null;
const check=(v,c)=>{if(!v)throw Error('U06_'+c);};
function post(id,result){const transfers=result.frame?['terrain','depth','rain','soil','change'].map(k=>result.frame[k].buffer):[];self.postMessage({requestId:id,...result},transfers);}
self.onmessage=async({data:q})=>{
 if(q?.kind==='cancelRestore'){if(restoreId!==null&&q.requestId===restoreId)cancelled=true;return;}
 const id=q?.requestId;
 try{
  check(Number.isSafeInteger(id)&&id>lastExternal,'REQUEST_ORDER');lastExternal=id;
  const s=manager.status();check(q.worldId===s.worldId&&q.expectedRevision===s.revision,'STALE');check(!busy,'BUSY');busy=true;
  try{
   let result;
   if(q.kind==='saveLocal'){
    const text=await manager.exportCheckpoint();
    const next=await commitUnifiedRecord(token,text,previous);
    token=next;previous=text;result={storageMessage:'기기 저장 완료',saved:true};
   }else if(q.kind==='exportFile'){
    result={checkpoint:await manager.exportCheckpoint(),storageMessage:'파일 내보내기 완료'};
   }else if(['restoreLocal','restorePrevious','importFile'].includes(q.kind)){
    restoreId=id;cancelled=false;
    const options={cancelled:()=>cancelled,onProgress:p=>self.postMessage({requestId:id,kind:'restoreProgress',progress:p})};
    const restored=q.kind==='importFile'?await restoreCheckpoint(q.text,options):await recoverUnifiedRecord(await readUnifiedRecord(),{...options,previousOnly:q.kind==='restorePrevious'});
    check(restored&&!cancelled,'NO_SAVE_OR_CANCELLED');
    manager=restored.manager;inner=restored.nextRequestId-1;
    if(q.kind!=='importFile'){token=restored.token;previous=restored.acceptedText;}
    result={...restored.result,storageMessage:restored.recovered?'이전 저장본 복원 완료':'복원 완료',restored:true};
   }else{
    result=await manager.dispatch({...q,requestId:++inner});
   }
   post(id,result);
  }finally{busy=false;restoreId=null;cancelled=false;}
 }catch(e){post(id,{error:String(e.message??e),status:manager.status()});}
};
self.postMessage({kind:'ready'});