// Load the canonical manager before accepting work. Public raster modules
// are loaded only for the actual Earth profile, never for synthetic startup.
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
     if(m.mode==='native-external-forcing'){const [{publicEarthInputs},{createEarth}]=await Promise.all([import('./earth-public-inputs.js'),import('./earth-model.js')]);const files=await publicEarthInputs();candidate=createWorldManager({mode:m.mode,earth:await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)])))});}
     else if(m.mode==='synthetic-closed-loop')candidate=createWorldManager();
     else throw Error('지원하지 않는 모드');
   }else if(m.kind==='step'){if(!manager)throw Error('초기화 필요');candidate=advanceWorldManager(manager,{event:m.event});}
   else if(m.kind==='restore'){candidate=await restoreWorldManager(m.text);}
   else if(m.kind==='export'){if(!manager)throw Error('초기화 필요');checkpoint=await encodeWorldManager(manager);}
   else throw Error('지원하지 않는 요청');
   const o=observeWorld(candidate);
   manager=candidate;self.postMessage({id:m.id,observation:o,checkpoint});
 }catch(e){self.postMessage({id:m.id,error:String(e.message??e)});}finally{busy=false;}
};

if(api)self.postMessage({kind:'ready'});
