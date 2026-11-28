import {start,step,snapshot,exportState} from './model.js';
import {restoreText,inspectText,encodeState,recoverRecord,readRecord,commitRecord} from './persistence.js';
let state=null,busy=false,token=null,previous=null,writable=false,booted=false;
async function persist(){
  if(!writable)return '기기 저장이 비활성화되었습니다. CP36 파일을 내보내세요.';
  try{const text=await encodeState(state);token=await commitRecord(token,text,previous);previous=text;return '기기에 자동 저장됨';}
  catch(e){writable=false;return `기기 저장 실패: ${e.message||e}. 파일을 내보내거나 새로고침하세요.`;}
}
self.onmessage=async ({data})=>{
 if(busy){self.postMessage({error:'계산 중입니다.'});return;}busy=true;
 try{
   let storage='';
   if(data.type==='boot'){
     if(booted)throw Error('이미 초기화되었습니다.');booted=true;
     try{const r=await recoverRecord(await readRecord());state=r.state??start(3);token=r.token;previous=r.previous;writable=true;storage=r.recovered?'이전 정상 저장본 복원됨':r.state?'기기 저장본 복원됨':'새 세계 · 계산 후 자동 저장';}
     catch(e){state=start(3);writable=false;storage=`기기 저장소 복원 실패: ${e.message||e}. 기존 저장본은 변경하지 않습니다. 파일을 내보내세요.`;}
   }else if(!booted||!state)throw Error('초기화 필요');
   else if(data.type==='reset'){state=start(data.level);storage=await persist();}
   else if(data.type==='step'){state=step(state,data.rain);storage=await persist();}
   else if(data.type==='restore'){const candidate=await restoreText(data.text);state=candidate;storage=await persist();}
   else if(data.type==='inspect'){self.postMessage({inspection:await inspectText(data.text)});return;}
   else if(data.type==='export'){self.postMessage({checkpoint:await exportState(state)});return;}
   else throw Error('잘못된 요청');
   self.postMessage({state:snapshot(state),storage});
 }catch(e){self.postMessage({error:String(e.message||e)});}finally{busy=false;}
};
