// Safe split-profile UI: the native engine remains available through earth.html
// and the canonical manager's native integration tests. This worker owns only
// synthetic state; no native database, public raster loads or native import.
let api=null,manager=null,busy=false;
try{api=await import('./mvp/world-manager.js');}catch(e){self.postMessage({kind:'boot-error',error:String(e.message??e)});}
self.onmessage=async({data:m})=>{
 if(!api){self.postMessage({id:m.id,error:'관리자 로딩 실패'});return;}
 const {createWorldManager,advanceWorldManager,observeWorld,encodeWorldManager,restoreWorldManager}=api;
 if(busy){self.postMessage({id:m.id,error:'계산 중'});return;}
 busy=true;
 try{
   let candidate=manager,checkpoint=null;
   if(m.kind==='start'){
     if(m.mode!=='synthetic-closed-loop')throw Error('MVP_SYNTHETIC_ONLY: 실제 지구는 별도 3D 관측실에서 실행하세요.');
     candidate=createWorldManager({humanCount:m.humanCount??0,village:m.village??false});
   }else if(m.kind==='step'){if(!manager)throw Error('초기화 필요');candidate=advanceWorldManager(manager,{event:m.event});}
   else if(m.kind==='restore'){
     candidate=await restoreWorldManager(m.text);
     if(candidate.mode!=='synthetic-closed-loop')throw Error('MVP_SYNTHETIC_ONLY: 실제 지구 통합 체크포인트는 이 화면에서 복원할 수 없습니다.');
   }else if(m.kind==='export'){if(!manager)throw Error('초기화 필요');checkpoint=await encodeWorldManager(manager);}
   else throw Error('지원하지 않는 요청');
   const o=observeWorld(candidate);
   if(o.mode!=='synthetic-closed-loop')throw Error('MVP_SYNTHETIC_ONLY');
   manager=candidate;self.postMessage({id:m.id,observation:o,checkpoint});
 }catch(e){self.postMessage({id:m.id,error:String(e.message??e)});}finally{busy=false;}
};
if(api)self.postMessage({kind:'ready'});
