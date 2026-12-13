import * as B from '../w09-recovery/generated/world-p03.mjs';
import {restore} from '../mvp15-p02-soa/out-p03/kernel.mjs';
const query=new URLSearchParams(location.search),resident=query.has('resident');
const $=id=>document.getElementById(id),key=resident?'ws.p04.r04.private.1':'ws.p04.soa.private.1';
let k,running=false,timer,history=[];
function controls(busy=false){
 $('run').disabled=busy||running||!k;$('stop').disabled=!running;
 $('load').disabled=$('save').disabled=busy||running||!k;
}
function status(msg,err=false){$('status').className=err?'error':'';$('status').textContent=msg}
function draw(){
 const s=summary;
 $('revision').textContent=s.revision;
 $('cells').innerHTML=s.cells.map(z=>'<div class="tile"><strong>지역 '+z.id+'</strong>식량<b>'+z.food.toFixed(4)+' kg C</b>물<b>'+z.water.toFixed(4)+' m³</b>위험도 '+z.risk.toFixed(3)+'</div>').join('');
 const rows=[['계산 모드',s.mode],['전체 / 생존',s.logical+' / '+s.active+'명'],['수치 열 용량',s.typedBytes.toLocaleString()+' B'],['변경값 / 전체',(s.dirty??'–')+' / '+s.total],['열 쓰기',s.writes??'–'],['누적 행동 판정',s.transactions.toLocaleString()]];
 $('metrics').innerHTML=rows.map(([l,v])=>'<div><dt>'+l+'</dt><dd>'+v+'</dd></div>').join('');
 const max=Math.ceil(Math.max(1,...history));
 $('time').textContent=history.length?history.at(-1).toFixed(1)+' ms':'';
 $('stream').innerHTML=history.map(v=>'<i style="height:'+v/max*100+'%" title="'+v.toFixed(2)+' ms"></i>').join('');
 $('scale').textContent='12틱 블록 · 최근 32회 · 세로축 0–'+max+' ms';
}
let requests,refresh,diagnostics,resetBackend=true;
let serial=query.has('serial')||!globalThis.Worker,worker,revision=0,raw,summary,epoch=0,timeout,fallback='',blockMs=0;
function route(){
 if(resident){
  const d=diagnostics;
  const states=(d?.workerStatus??[]).map(state=>({idle:'대기',working:'실행',exited:'종료'})[state]).join(', ');
  $('route').textContent=(d?.route==='serial fallback'?'장애 복구 · P03 순차 전환':d?.route==='serial'?'자동 선택 · P03 순차':'R04 연구 경로 · 데이터 상주형 워커')+
   ' | 워커 '+(states||'준비 중')+' | 작업 '+(d?.queue??0)+' / 실행 '+(d?.active??0)+
   ' | 전송 '+(d?.stagingBytes??0).toLocaleString()+' B | '+(d?.elapsedMs||blockMs).toFixed(1)+
   ' ms | 마지막 커밋 입력 세대 '+(d?.committedEpoch??'–')+(d?.lastFallback?' | '+d.lastFallback:'');
  return;
 }
 $('route').textContent=(serial?'주 스레드 비교 모드':'전용 워커 1개 · P03 순차 커널')+' · 대기 0 · 실행 '+Number(running)+' · '+(blockMs/12).toFixed(2)+' ms/틱 '+fallback;
}
function stop(message='정지됨',error=false){
 running=false;epoch++;clearTimeout(timer);clearTimeout(timeout);worker?.terminate();worker=null;
 clearInterval(refresh);requests?.abort();requests=null;resetBackend=true;
 controls();route();status(message,error);
}
function fail(e){
 if(!serial){serial=true;fallback='워커 실패 · 순차 전환'}
 stop(fallback+' 계산 취소 · '+e.message,true);
}
async function accept(data){
 if(!running||data.token!==epoch)return;
 clearTimeout(timeout);
 try{
  if(data.error)throw Error(data.error);
  if(resident)diagnostics=data.diagnostics;
  const next=await restore(data.raw);
  if(data.token!==epoch)return;
  if(next.summary().revision!==revision+12||await next.save()!==data.raw)throw Error('저장본 검증 실패');
  if(data.token!==epoch)return;
  k=next;raw=data.raw;summary=data.summary;revision=summary.revision;
  blockMs=data.ms;history=[...history,blockMs].slice(-32);draw();route();
  if(query.has('once'))stop();else timer=setTimeout(loop,0);
 }catch(e){if(data.token===epoch)fail(e)}
}
async function loop(){
 if(!running)return;
 const token=++epoch;
 try{
  if(resident){
   const request=requests=new AbortController();
   refresh=setInterval(async()=>{
    try{
     const response=await fetch('./r04-state',{signal:request.signal});
     if(running&&token===epoch&&response.ok){diagnostics=await response.json();route();}
    }catch{}
   },80);
   const response=await fetch('./r04-run',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({raw:resetBackend?raw:null,fault:query.has('r04-fault'),auto:query.has('auto')}),signal:request.signal});
   const data=await response.json();
   if(token!==epoch)return;
   clearInterval(refresh);
   resetBackend=false;
   await accept({...data,token});
  }else if(serial){
   const t=performance.now();k.run(12);const ms=performance.now()-t;
   await accept({token,ms,raw:await k.save(),summary:k.summary()});
  }else{
   const fresh=!worker;
   if(fresh){
    worker=new Worker('./ui-worker.mjs',{type:'module'});
    worker.onmessage=e=>accept(e.data);
    worker.onerror=e=>{e.preventDefault();fail(Error(e.message))};
   }
   timeout=setTimeout(()=>fail(Error('응답 시간 초과')),10000);
   worker.postMessage({token,raw:fresh?raw:null});
  }
 }catch(e){if(token===epoch)fail(e)}
}
$('run').onclick=async()=>{
 controls(true);
 try{k=await restore(raw);running=true;controls();route();status('계산 중');document.dispatchEvent(new Event('p04-start'));loop()}catch(e){fail(e)}
};
$('stop').onclick=()=>stop();
$('save').onclick=()=>{
 try{localStorage.setItem(key,raw);status('저장 완료 · '+revision+'틱')}catch(e){status(e.message,true)}
};
async function load(value,message){
 controls(true);
 try{
  const next=await restore(value);if(await next.save()!==value)throw Error('저장본 손상');
  raw=value;resetBackend=true;diagnostics=null;k=next;summary=k.summary();revision=summary.revision;blockMs=0;history=[];draw();route();status(message);
 }catch(e){status('복원 실패 · '+e.message,true)}finally{controls()}
}
$('load').onclick=()=>load(localStorage.getItem(key),'복원 완료');
await load(await B.save(B.createVillage(100)),'준비됨');
