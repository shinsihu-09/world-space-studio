// Release candidate: synthetic state only. The original native globe is
// reached through earth.html; no native database or raster imports here.
let api=null,manager=null,busy=false,localToken=null,storageAvailable=false;
try{api=await import('./mvp/world-manager.js');}catch(e){self.postMessage({kind:'boot-error',error:String(e.message??e)});}
const errorText=e=>String(e.message??e);
function synthetic(candidate){
 if(candidate.mode!=='synthetic-closed-loop')throw Error('MVP_SYNTHETIC_ONLY: 실제 지구 통합 체크포인트는 이 화면에서 지원하지 않습니다.');
 return candidate;
}
self.onmessage=async({data:m})=>{
 if(!api){self.postMessage({id:m.id,error:'관리자 로딩 실패'});return;}
 const {createWorldManager,advanceWorldManager,observeWorld,encodeWorldManager,restoreWorldManager,readMvpBrowserSlot,commitMvpBrowserSlot}=api;
 if(busy){self.postMessage({id:m.id,error:'계산 중'});return;}
 busy=true;
 try{
   let candidate=manager,checkpoint=null,localMessage=null;
   if(m.kind==='start'){
     if(m.mode!=='synthetic-closed-loop')throw Error('MVP_SYNTHETIC_ONLY: 실제 지구는 별도 3D 관측실에서 실행하세요.');
     candidate=createWorldManager({humanCount:m.humanCount??0,village:m.village??false});
   }else if(m.kind==='step'){if(!manager)throw Error('초기화 필요');candidate=advanceWorldManager(manager,{event:m.event});}
   else if(m.kind==='restore'){candidate=synthetic(await restoreWorldManager(m.text));}
   else if(m.kind==='export'){if(!manager)throw Error('초기화 필요');checkpoint=await encodeWorldManager(manager);}
   else if(m.kind==='local-save'){
     if(!manager||!storageAvailable)throw Error('MVP_STORAGE_UNAVAILABLE');
     const record=await readMvpBrowserSlot();
     if((record?.token??null)!==localToken)throw Error('MVP_MANAGER_SAVE_CONFLICT: 다른 탭의 저장본이 변경되었습니다. 파일을 내보낸 후 기기 복원 또는 새로고침하세요.');
     // Never replace an unreadable current generation and lose its previous
     // good generation. File export remains available on failure.
     if(record)synthetic(await restoreWorldManager(record.current));
     localToken=await commitMvpBrowserSlot(localToken,await encodeWorldManager(manager));
     localMessage='기기 저장 완료';
   }else if(m.kind==='local-load'||m.kind==='local-previous'){
     if(!storageAvailable)throw Error('MVP_STORAGE_UNAVAILABLE');
     const record=await readMvpBrowserSlot();
     const text=m.kind==='local-previous'?record?.previous:record?.current;
     if(typeof text!=='string')throw Error('MVP_STORAGE_EMPTY: 저장본이 없습니다.');
     candidate=synthetic(await restoreWorldManager(text));
     // Refresh CAS token only after a validated explicit restore.
     localToken=record.token;
     localMessage=m.kind==='local-previous'?'이전 저장본 복원 완료 · 파일 백업 권장':'기기 복원 완료';
   }else throw Error('지원하지 않는 요청');
   const o=observeWorld(synthetic(candidate));
   manager=candidate;self.postMessage({id:m.id,observation:o,checkpoint,localToken,storageAvailable,localMessage});
 }catch(e){self.postMessage({id:m.id,error:errorText(e),localToken,storageAvailable});}finally{busy=false;}
};
if(api){
 let storageError=null;
 try{const record=await api.readMvpBrowserSlot();localToken=record?.token??null;storageAvailable=true;}catch(e){storageError=errorText(e);}
 self.postMessage({kind:'ready',localToken,storageAvailable,storageError});
}
