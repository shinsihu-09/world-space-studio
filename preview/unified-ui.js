import {createEarthGlobe,layerColor} from './earth-globe.js';
import {decodeEarthBundle,BUNDLE_BYTES} from './earth-input-bundle.js';
const $=id=>document.getElementById(id);
let worker=null,generation=0,ready=false,busy=false,snapshot=null,requestId=0,pending=null,runLeft=0,selected=null,frame=null,timer=null,fallback=false;
const positions={PX:[2,1],NX:[0,1],PY:[1,0],NY:[1,2],PZ:[1,1],NZ:[3,1]};
function status(s){$('uStatus').textContent=s;}
const tabs=Array.from({length:5},(_,i)=>$('tab-'+i));
function activateTab(i,focus=false){tabs.forEach((t,j)=>{t.setAttribute('aria-selected',String(i===j));t.tabIndex=i===j?0:-1;$('panel-'+j).hidden=i!==j;});if(focus)tabs[i].focus();}
tabs.forEach((t,i)=>{t.onclick=()=>activateTab(i);t.onkeydown=e=>{const n=e.key==='ArrowRight'?(i+1)%5:e.key==='ArrowLeft'?(i+4)%5:e.key==='Home'?0:e.key==='End'?4:null;if(n!==null){e.preventDefault();activateTab(n,true);}};});
const legends={terrain:'지형 · 고도(m)',water:'지표수 수심(m)','rainfall-interval':'최근 강수(m)','soil-moisture':'토양수분(비율)','surface-change':'침식·퇴적(m)','grid-size':'격자 해상도'};
function rows(id,values,empty){const el=$(id);el.replaceChildren();if(!values.length){el.textContent=empty;return;}for(const [a,b] of values){const r=document.createElement('div');r.className='data-row';for(const v of [a,b]){const s=document.createElement('span');s.textContent=String(v);r.append(s);}el.append(r);}}

function render(){
 const disabled=!ready||busy||runLeft>0;
 $('uEmptyMap').hidden=!!frame;$('uLayer').disabled=!frame;$('uFallback').disabled=!frame;$('uGlobeReset').disabled=!frame||fallback;$('uPlus').disabled=!frame||fallback;$('uMinus').disabled=!frame||fallback;
 const restoring=['restoreLocal','restorePrevious','importFile'].includes(pending);
 $('uSave').disabled=disabled||!snapshot;$('uExport').disabled=disabled||!snapshot;$('uRestore').disabled=disabled;$('uPrevious').disabled=disabled;$('uImport').disabled=disabled;$('uCancelRestore').disabled=!restoring;
 $('uStart').disabled=disabled||!!snapshot;$('uBundle').disabled=disabled||!!snapshot;
 $('uStep').disabled=disabled||!snapshot||snapshot.remainingSeconds<60;$('uRun').disabled=$('uStep').disabled;
 $('uPause').disabled=!busy&&!runLeft;$('uReset').disabled=busy||runLeft>0||!ready;$('uObserve').disabled=disabled||!snapshot||!selected;
 const region=snapshot?.regions?.[0],inRegion=region?.cellIds.includes(selected);
 $('uRegionCreate').disabled=disabled||!snapshot||!selected||!!region;
 const village=snapshot?.economy;
 $('uWithdraw').disabled=disabled||!inRegion||!!village;
 $('uReturn').disabled=disabled||!inRegion||!!village||!(region.inventoryWaterM3>0);
 $('uAmount').disabled=disabled||!inRegion||!!village;
 const eligible=(region?.terrestrialProxy?.areaM2??0)>0,plot=snapshot?.ecology?.plots?.[0];
 $('uEcoStart').disabled=disabled||!eligible||!!plot;
 $('uEcoEligibility').textContent=region?(eligible?'육상 대리조건 충족 · 모형 소구획 가능':'육상 대리조건 미충족 · 활성 불가'):'지역 등록 후 확인';
 $('uEcoStatus').textContent=plot?'활성 · '+plot.plotAreaM2+' m² · '+Number(plot.tick)/1e6+'초':'미활성';
 $('uEcoBiomass').textContent=plot?'생물량(kg C): 식물 '+plot.biomassKgC.plant.toPrecision(6)+' / 초식 '+plot.biomassKgC.herbivore.toPrecision(6)+' / 포식 '+plot.biomassKgC.predator.toPrecision(6):'생물량: —';
 $('uEcoMoisture').textContent=plot?'토양수분(최근 생태 구간): '+(100*plot.driver.soilSaturation).toPrecision(5)+'% · 성장 '+(plot.last?.growthKgC??0).toPrecision(5)+' kg C':'토양수분: —';
 $('uEcoBalance').textContent=plot?.last?'C/N/P 수지(kg): '+['C','N','P'].map(k=>plot.last.residualKg[k].toPrecision(4)).join(' / '):'C/N/P 수지: —';
 $('uVillageStart').disabled=disabled||!plot||!inRegion||!!village;
 $('uVillageStatus').textContent=village?'활성 · 생존 '+village.people.filter(p=>p.alive).length+'/10명 · '+Number(village.tick)/1e6+'초':'미활성';
 $('uVillageCounts').textContent=village?'누적 생산 '+village.cumulative.production+' / 교환 '+village.cumulative.trades+' / 소비 '+village.cumulative.consumption+' / 부족 '+village.cumulative.shortages:'활동: —';
 $('uVillageStocks').textContent=village?'지역 물 소유권 '+village.waterClaimsM3.toPrecision(7)+' m³ · 개인 식량 '+village.foodTotalsKg.C.toPrecision(6)+' kg C':'재고: —';
 $('uVillageBalance').textContent=village?.last?'물·C/N/P 수지: '+['water','C','N','P'].map(k=>village.last.residual[k].toPrecision(4)).join(' / '):'물·C/N/P 수지: —';
 rows('uPeopleList',village?village.people.map(p=>[p.id+' · '+(p.role==='food'?'식량':'물'),(p.alive?'생존':'사망')+' · '+p.cellId]):[],'마을 활성화 후 표시');
 rows('uEconomyDetail',village?Object.entries(village.cumulative).map(([k,v])=>[({laborMinutes:'노동(인·분)',production:'생산(회)',trades:'교환(회)',consumption:'소비(회)',rejectedTrades:'거절(회)',shortages:'부족(회)',withdrawnM3:'인출(m³)',returnedM3:'반환(m³)'})[k]??k,String(v)]):[],'마을 활성화 후 표시');
 rows('uLedgerDetail',snapshot?.ledger?[['시작 시각(µs)',snapshot.ledger.startTicks],['종료 시각(µs)',snapshot.ledger.endTicks],['외부 물 유입(m³)',snapshot.coupling.externalInputM3.toPrecision(7)],['외부 물 유출(m³)',snapshot.coupling.externalOutputM3.toPrecision(7)]]:[],'계산 후 표시');
 if(!snapshot)return;
 $('uRegionStatus').textContent=region?region.id+' · '+region.cellIds.join(', ')+' · '+region.areaM2.toPrecision(7)+' m²':'등록된 지역 없음';
 $('uRegionInventory').textContent=region?'지역 재고: '+region.inventoryWaterM3+' m³':'지역 재고: —';
 $('uRegionWater').textContent=region?'지역 지표수: '+region.surfaceWaterM3.toPrecision(8)+' m³':'지역 지표수: —';
 $('uCombined').textContent='통합 수지: '+snapshot.coupling.residualM3.toPrecision(6)+' m³';
 const transfer=snapshot.coupling.latestTransfer;
 $('uTransferStatus').textContent=transfer?'최근 이동: '+transfer.postings.map(p=>p.kind+' '+p.amountM3+' m³').join(', ')+' · 수지 '+transfer.residualM3+' m³':'이동 기록 없음';
 $('uTime').textContent=snapshot.timeSeconds+'초';$('uCells').textContent=String(snapshot.cells);$('uCompute').textContent=snapshot.computeMs.toFixed(1);$('uRemaining').textContent=String(snapshot.remainingSeconds);
 $('uSource').textContent=snapshot.provenance.native+' · '+snapshot.provenance.scope;$('uWater').textContent='물 저장량: '+snapshot.waterM3.toPrecision(7)+' m³';$('uAudit').textContent='수지: '+(snapshot.conserved?'통과':'실패');
}
function stop(){runLeft=0;if(timer!==null){clearTimeout(timer);timer=null;}render();}
function send(kind,extra={}){
 if(!ready||busy)return;busy=true;pending=kind;status(kind==='initialize'?'실제 지구 원본 확인 및 초기화 중':kind==='step'?'계산 중':'관측 중');render();
 const command={kind,requestId:++requestId,worldId:snapshot?.worldId??null,expectedRevision:snapshot?.revision??0,...extra};
 try{worker.postMessage(command,Array.isArray(extra.files)?extra.files.map(f=>f.bytes):[]);}catch(e){busy=false;pending=null;stop();status('요청 전달 실패: '+String(e.message??e));render();}
}
function select(id){selected=id;$('uSelection').textContent=id;$('uObservation').textContent='';render();}
function drawMap(){
 if(!frame)return;const c=$('uMap'),g=c.getContext('2d'),w=c.width/4;g.clearRect(0,0,c.width,c.height);
 for(let i=0;i<frame.ids.length;i++){
  const [face,l,x,y]=frame.ids[i].split('/'),[a,b]=positions[face],n=2**Number(l),h=frame.terrain[i],shade=h<0?35:Math.min(235,95+Math.max(0,h)/40);
  const mode=$('uLayer').value,col=mode==='terrain'?null:layerColor(frame,i,mode,1);g.fillStyle=col?'rgb('+col.map(v=>Math.round(Math.max(0,Math.min(1,v))*255)).join(',')+')':'rgb('+shade+','+shade+','+shade+')';g.fillRect(a*w+Number(x)*w/n,b*w+(n-1-Number(y))*w/n,w/n+.1,w/n+.1);
 }
}
function setFallback(on){fallback=on;$('uGlobe').hidden=on||!frame;$('uMap').hidden=!on||!frame;if(on)drawMap();render();}
const globe=createEarthGlobe($('uGlobe'),{onStatus:s=>$('uGlobeStatus').textContent=s,onAvailability:v=>{if(!v)setFallback(true);},onSelect:v=>select(v.id)});
if(!globe)setFallback(true);
$('uLayer').onchange=()=>{const mode=$('uLayer').value;$('uLayerLegend').textContent=legends[mode];globe?.setLayer(mode,1);if(fallback)drawMap();};
$('uGlobeReset').onclick=()=>globe?.reset();$('uPlus').onclick=()=>globe?.zoomBy(1.3);$('uMinus').onclick=()=>globe?.zoomBy(1/1.3);$('uFallback').onclick=()=>setFallback(!fallback||!globe);
$('uMap').onclick=e=>{if(!frame)return;const c=$('uMap'),r=c.getBoundingClientRect(),w=c.width/4,x=(e.clientX-r.left)*c.width/r.width,y=(e.clientY-r.top)*c.height/r.height;const face=Object.keys(positions).find(k=>positions[k][0]===Math.floor(x/w)&&positions[k][1]===Math.floor(y/w));if(!face)return;const fx=x%w/w,fy=1-y%w/w;let best=null,bestLevel=-1;for(const id of frame.ids){const [f,l,a,b]=id.split('/'),level=Number(l),n=2**level;if(f===face&&level>bestLevel&&Math.floor(fx*n)===Number(a)&&Math.min(n-1,Math.floor(fy*n))===Number(b)){best=id;bestLevel=level;}}if(best)select(best);};
function boot(){
 stop();worker?.terminate();const gen=++generation;ready=false;busy=false;snapshot=null;frame=null;selected=null;pending=null;requestId=0;
 for(const id of ['uTime','uCells','uCompute','uRemaining'])$(id).textContent='—';$('uObservation').textContent='';$('uSelection').textContent='셀 선택 대기';$('uSource').textContent='자료 없음';$('uWater').textContent='물 저장량: —';$('uAudit').textContent='수지: —';$('uRegionStatus').textContent='등록된 지역 없음';$('uRegionInventory').textContent='지역 재고: —';$('uRegionWater').textContent='지역 지표수: —';$('uCombined').textContent='통합 수지: —';$('uTransferStatus').textContent='이동 기록 없음';
 $('uGlobe').hidden=true;$('uMap').hidden=true;$('uLayer').value='terrain';$('uLayerLegend').textContent=legends.terrain;globe?.setLayer('terrain',1);activateTab(0);status('Worker 준비 중');$('uStorageStatus').textContent='기기 저장은 명시적으로 실행됩니다.';render();
 worker=new Worker(new URL('./unified-worker.js',import.meta.url),{type:'module'});
 worker.onmessage=({data:m})=>{
  if(gen!==generation)return;
  if(m.kind==='ready'){ready=true;status('초기화 가능');render();return;}
  if(m.requestId!==requestId)return;
  if(m.kind==='restoreProgress'){const p=m.progress;$('uStorageStatus').textContent='복원 재계산 '+p.done+'/'+p.total;return;}
  const kind=pending;pending=null;busy=false;
  if(m.error){stop();status('거절: '+m.error);if(['saveLocal','exportFile','restoreLocal','restorePrevious','importFile'].includes(kind))$('uStorageStatus').textContent='저장/복원 거절: '+m.error;render();return;}
  if(m.restored){selected=null;$('uSelection').textContent='셀 선택 대기';$('uObservation').textContent='';}
  if(m.snapshot)snapshot=m.snapshot;
  if(m.storageMessage)$('uStorageStatus').textContent=m.storageMessage;
  if(m.checkpoint){const url=URL.createObjectURL(new Blob([m.checkpoint],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='world-unified-'+snapshot.timeSeconds+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  if(m.frame){frame=m.frame;render();try{setFallback(fallback||!globe);if(globe&&!globe.update(frame))setFallback(true);}catch(e){setFallback(true);$('uGlobeStatus').textContent='3D 표시 오류: '+String(e.message??e);}}
  if(m.observation){$('uObservation').textContent=JSON.stringify(m.observation.surface??m.observation,null,2);activateTab(0);}
  status(m.storageMessage??(kind==='initialize'?'초기화 완료':kind==='step'?'계산 완료':kind==='defineRegions'?'지역 등록 완료':kind==='transferWater'?'자원 이동 완료':kind==='enableEcology'?'생태계 활성화 완료':kind==='enableVillage'?'마을 활성화 완료':'관측 완료'));render();
  if(kind==='step'&&runLeft>0){runLeft--;if(runLeft&&!document.hidden&&snapshot.remainingSeconds>=60)timer=setTimeout(()=>{timer=null;if(runLeft)send('step');},100);else stop();}
 };
 worker.onerror=e=>{if(gen!==generation)return;ready=false;busy=false;stop();status('Worker 오류: '+(e.message||'모듈 로딩 실패'));$('uReset').disabled=false;};
 worker.onmessageerror=()=>{if(gen!==generation)return;ready=false;busy=false;stop();status('Worker 응답 해석 실패');$('uReset').disabled=false;};
}
// Browser-side module loading keeps large compressed public inputs out of the
// compute worker's dynamic module graph. Worker still validates all five hashes.
$('uStart').onclick=async()=>{
 if(!ready||busy||snapshot)return;
 const gen=generation;busy=true;status('공개 원본 모듈 로딩 및 압축 해제 중');render();
 try{
  const {publicEarthInputs}=await import('./earth-public-inputs.js');
  const files=await publicEarthInputs();
  if(gen!==generation)return;
  busy=false;send('initialize',{source:'bundle',files});
 }catch(e){if(gen!==generation)return;busy=false;pending=null;render();status('공개 원본 로딩 실패: '+String(e.message??e)+' · 검증된 입력 묶음을 선택하세요.');}
};
$('uBundle').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file||busy||snapshot)return;if(file.size!==BUNDLE_BYTES){status('입력 묶음 크기 불일치');return;}const gen=generation;busy=true;render();try{const files=decodeEarthBundle(await file.arrayBuffer());if(gen!==generation)return;busy=false;send('initialize',{source:'bundle',files});}catch(err){if(gen===generation){busy=false;render();status('입력 오류: '+err.message);}}};
$('uStep').onclick=()=>send('step');$('uRun').onclick=()=>{runLeft=3;send('step');};
$('uPause').onclick=()=>{if(['restoreLocal','restorePrevious','importFile'].includes(pending)){worker.postMessage({kind:'cancelRestore',requestId});$('uStorageStatus').textContent='복원 취소 요청';return;}if(pending==='initialize'||(busy&&!pending)){boot();return;}stop();status(busy?'현재 구간 완료 후 정지':'정지');};
$('uReset').onclick=()=>{if(snapshot&&!confirm('저장되지 않은 개발 세션을 종료합니까?'))return;boot();};
$('uObserve').onclick=()=>send('observe',{cellId:selected});
$('uRegionCreate').onclick=()=>send('defineRegions',{regions:[{id:'region-1',cellIds:[selected]}]});
function move(kind){const amountM3=Number($('uAmount').value);if(!Number.isFinite(amountM3)||amountM3<=0){status('양의 유한 이동량을 입력하세요.');return;}send('transferWater',{requests:[{id:'move-'+(requestId+1),regionId:'region-1',cellId:selected,kind,amountM3}]});}
$('uWithdraw').onclick=()=>move('withdraw');$('uReturn').onclick=()=>move('return');
$('uEcoStart').onclick=()=>send('enableEcology');
$('uVillageStart').onclick=()=>send('enableVillage',{regionId:snapshot.regions[0].id,foodCellId:selected,waterCellId:selected});
$('uSave').onclick=()=>send('saveLocal');$('uExport').onclick=()=>send('exportFile');
function restore(kind){if(snapshot&&!confirm('현재 메모리 상태를 검증된 저장본으로 교체합니까?'))return;send(kind);$('uStorageStatus').textContent='복원 검증 중';}
$('uRestore').onclick=()=>restore('restoreLocal');$('uPrevious').onclick=()=>restore('restorePrevious');
$('uCancelRestore').onclick=()=>{worker.postMessage({kind:'cancelRestore',requestId});$('uStorageStatus').textContent='복원 취소 요청';};
$('uImport').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file||busy)return;if(file.size>4*1024*1024){$('uStorageStatus').textContent='파일 크기 제한 초과';return;}if(snapshot&&!confirm('현재 메모리 상태를 검증된 파일로 교체합니까?'))return;const gen=generation;busy=true;pending='readFile';render();try{const text=await file.text();if(gen!==generation)return;busy=false;pending=null;send('importFile',{text});$('uStorageStatus').textContent='파일 복원 검증 중';}catch(e){if(gen===generation){busy=false;pending=null;render();$('uStorageStatus').textContent='파일 읽기 실패: '+e.message;}}};
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});window.addEventListener('pagehide',stop);boot();
