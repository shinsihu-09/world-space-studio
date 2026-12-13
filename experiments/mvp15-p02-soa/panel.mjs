import * as B from '../w09-recovery/generated/world-p02.mjs';
import {restore} from './out/kernel.mjs';
const $=id=>document.getElementById(id),key='ws.p02.soa.private.1';
let k,running=false,timer,history=[];
function controls(busy=false){
 $('run').disabled=busy||running||!k;$('stop').disabled=!running;
 $('load').disabled=$('save').disabled=busy||running||!k;
}
function status(msg,err=false){$('status').className=err?'error':'';$('status').textContent=msg}
function draw(){
 const s=k.summary();
 $('revision').textContent=s.revision;
 $('cells').innerHTML=s.cells.map(z=>'<div class="tile"><strong>지역 '+z.id+'</strong>식량<b>'+z.food.toFixed(4)+' kg C</b>물<b>'+z.water.toFixed(4)+' m³</b>위험도 '+z.risk.toFixed(3)+'</div>').join('');
 const rows=[['계산 모드',s.mode],['전체 / 생존',s.logical+' / '+s.active+'명'],['수치 열 용량',s.typedBytes.toLocaleString()+' B'],['변경값 / 전체',(s.dirty??'–')+' / '+s.total],['열 쓰기',s.writes??'–'],['누적 행동 판정',s.transactions.toLocaleString()]];
 $('metrics').innerHTML=rows.map(([l,v])=>'<div><dt>'+l+'</dt><dd>'+v+'</dd></div>').join('');
 const max=Math.ceil(Math.max(1,...history));
 $('time').textContent=history.length?history.at(-1).toFixed(1)+' ms':'';
 $('stream').innerHTML=history.map(v=>'<i style="height:'+v/max*100+'%" title="'+v.toFixed(2)+' ms"></i>').join('');
 $('scale').textContent='1틱 단위 · 최근 32회 · 세로축 0–'+max+' ms';
}
function pause(){running=false;clearTimeout(timer);controls();status('정지됨')}
function error(e){pause();status('오류 · '+e.message,true)}
function loop(){
 if(!running)return;
 try{
  const start=performance.now();k.run();history.push(performance.now()-start);history=history.slice(-32);
  draw();timer=setTimeout(loop,90);
 }catch(e){error(e)}
}
$('run').onclick=()=>{running=true;controls();status('계산 중');loop()};
$('stop').onclick=pause;
$('save').onclick=async()=>{
 controls(true);
 try{localStorage.setItem(key,await k.save());status('저장 완료 · '+k.summary().revision+'틱')}catch(e){error(e)}finally{controls()}
};
$('load').onclick=async()=>{
 controls(true);
 try{
  const raw=localStorage.getItem(key);if(!raw)throw Error('저장본이 없습니다.');
  const fresh=await restore(raw);k=fresh;history=[];draw();status('복원 완료 · '+k.summary().revision+'틱');
 }catch(e){error(e)}finally{controls()}
};
try{k=await restore(await B.save(B.createVillage(100)));draw();controls();status('준비됨')}catch(e){error(e)}
