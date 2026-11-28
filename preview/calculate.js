import {start,step,snapshot,exportState} from './model.js';
let state=null,busy=false;
self.onmessage=async ({data})=>{
 if(busy){self.postMessage({error:'계산 중입니다.'});return;}busy=true;
 try{if(data.type==='reset')state=start(data.level);else if(!state)throw Error('초기화 필요');else if(data.type==='step')state=step(state,data.rain);else if(data.type==='export'){self.postMessage({checkpoint:await exportState(state)});return;}else throw Error('잘못된 요청');self.postMessage({state:snapshot(state)});}catch(e){self.postMessage({error:String(e.message||e)});}finally{busy=false;}
};
