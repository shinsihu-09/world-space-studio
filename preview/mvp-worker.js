import {createWorldManager,advanceWorldManager,observeWorld,encodeWorldManager,restoreWorldManager} from './mvp/world-manager.js';
import {publicEarthInputs} from './earth-public-inputs.js';
import {createEarth} from './earth-model.js';
let manager=null,busy=false;
self.onmessage=async({data:m})=>{
 if(busy){self.postMessage({id:m.id,error:'계산 중'});return;}
 busy=true;
 try{
   let candidate=manager,checkpoint=null;
   if(m.kind==='start'){
     if(m.mode==='native-external-forcing'){const files=await publicEarthInputs();candidate=createWorldManager({mode:m.mode,earth:await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)])))});}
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
