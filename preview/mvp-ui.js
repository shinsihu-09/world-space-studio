const $=id=>document.getElementById(id),event=$('mvpEvent'),panel=$('mvpPanel');
const worker=new Worker(new URL('./mvp-worker.js',import.meta.url),{type:'module'});
let observation=null,busy=false,remaining=0,request=0,pending=null,view='world',dirty=false,ready=false,failed=false,localToken=null,storageAvailable=false,storageError=null;
const bootTimer=setTimeout(()=>failWorker('Worker 준비 응답 시간 초과'),30000);
const fmt=x=>x===null||x===undefined?'미구현':typeof x==='number'?Number(x.toPrecision(7)).toLocaleString('ko-KR',{maximumSignificantDigits:7}):String(x);
const names={atmosphere:'대기',surface:'지표수',soil:'토양',river:'하천',ocean:'해양',ice:'얼음',land:'지표',air:'대기',plant:'식생',litter:'고사체',available:'가용 영양분',herbivore:'초식동물',predator:'포식동물',aquaticProducer:'수중 생산자',aquaticConsumer:'수중 소비자',aquaticDetritus:'수중 고사체',dissolved:'용존 탄소'};
function section(title,rows){
 const h=document.createElement('h2');h.textContent=title;panel.append(h);
 const table=document.createElement('table');table.className='nature-table';
 for(const [k,v] of rows){const tr=document.createElement('tr'),th=document.createElement('th'),td=document.createElement('td');th.scope='row';th.textContent=k;td.textContent=fmt(v);tr.append(th,td);table.append(tr);}panel.append(table);
}
function render(){
 const o=observation;panel.replaceChildren();
 $('mvpStart').disabled=!ready||failed||busy||remaining>0;$('mvpImport').disabled=!ready||failed||busy||remaining>0;
 for(const k of ['mvpStep','mvpRun','mvpExport'])$(k).disabled=!ready||failed||!o||busy||remaining>0;
 $('mvpStop').disabled=remaining===0&&!busy;
 $('mvpHumans').disabled=!ready||failed||busy||remaining>0;
 $('mvpRunLimit').disabled=!ready||failed||busy||remaining>0;
 $('mvpLocalSave').disabled=!ready||failed||busy||remaining>0||!o||!storageAvailable;
 for(const k of ['mvpLocalLoad','mvpLocalPrevious'])$(k).disabled=!ready||failed||busy||remaining>0||!storageAvailable;
 $('mvpStorage').textContent=storageAvailable?(localToken?'기기 저장 토큰 '+localToken.slice(0,12):'기기 저장 가능 · 저장본 없음'):'기기 저장 '+(ready?'사용 불가 · 파일 백업 사용':'확인 중')+(storageError?' · '+storageError:'');
 event.disabled=!o||o.mode!=='synthetic-closed-loop'||busy||remaining>0;
 $('mvpState').textContent=failed?'오류':!ready?'준비 중':busy?'계산 중':remaining?'실행 중':o?'준비':'대기';
 if(!o){section('세계 초기화',[['상태','실험 시작 버튼을 누르세요']]);return;}
 const native=o.mode==='native-external-forcing';
 $('mvpTime').textContent=String(Number(BigInt(o.ticks)/1000000n))+'초';
 $('mvpWater').textContent=fmt(o.economy?.systemTotals.water??Object.values(o.water).reduce((a,b)=>a+(b??0),0));
 $('mvpScope').textContent='합성 자율 생태계 · 단일 집계 지역 · 관측 실측값 아님 · 실제 지구는 별도 3D 관측실';
 if(view==='world')section('세계 개요',[['모드',native?'실제 지구 외생 구동':'합성 자율 순환'],['계산 셀',o.cells??'집계 지역'],['인간',(o.humans?.people.filter(p=>p.alive).length??0)+'명'],['마을 경제',o.economy?'물물교환':'비활성'],['자료',o.source],['저장 상태',dirty?'변경됨 · 저장 필요':'저장 기준 유지']]);
 if(view==='environment'){section('물 저장소 (m³)',Object.entries(o.water).map(([k,v])=>[names[k]??k,v]));section('온도 (K)',o.temperatureK?Object.entries(o.temperatureK).map(([k,v])=>[names[k]??k,v]):[['온도','미구현']]);}
 if(view==='ecology'){if(o.elements)for(const [e,p] of Object.entries(o.elements))section(e+' 저장량 (kg_'+e+')',Object.entries(p).map(([k,v])=>[names[k]??k,v]));else section('합성 탄소 (kg_C)',Object.entries(o.carbonKg).map(([k,v])=>[names[k]??k,v]));}
 if(view==='agents'){const h=o.humans;section('인간 에이전트',[['활성 인구',h?.people.filter(p=>p.alive).length??0],['총 인원',h?.people.length??0],['범위','합성 지역 · 규칙형 · 생리 수치 미보정']]);if(h){section('위치 및 욕구 (누적 분)',h.people.map(p=>[p.id,(p.alive?'생존':'사망')+' / '+(p.location==='river'?'하천':'육지')+' / 갈증 '+p.thirst+' / 배고픔 '+p.hunger]));section('최근 행동',h.outcomes.map(x=>[x.agentId+' · '+x.kind,(x.accepted?'승인':'거절')+' · '+x.reason+' · '+x.amount+' '+(x.unit??'')]));}}
 if(view==='economy'){const e=o.economy;section('마을 경제',[['상태',e?'활성 · 화폐 없음':'새 실험에서 마을 경제 인원 선택'],['범위','합성 자원 · 두 거점 · 고정 교환량']]);if(e){const c=e.cumulative;section('누적 경제활동',[['노동 (인·분)',c.laborMinutes],['생산 건수',c.production],['교환 건수',c.trades],['소비 건수',c.consumption],['거절 교환',c.rejectedTrades],['부족/제한',c.shortages]]);section('재고',[['물 (m³)',e.inventoryTotals.water],['식량 탄소 (kg_C)',e.inventoryTotals.C],['식량 질소 (kg_N)',e.inventoryTotals.N],['식량 인 (kg_P)',e.inventoryTotals.P]]);section('개인별 재고',Object.entries(e.inventory).map(([id,s])=>[id,fmt(s.water)+' m³ / '+fmt(s.C)+' kg_C']));if(e.last)section('최근 거래 및 물질 수지',[['물 잔차 (m³)',e.last.residual.water],['C 잔차 (kg_C)',e.last.residual.C],['N 잔차 (kg_N)',e.last.residual.N],['P 잔차 (kg_P)',e.last.residual.P],...e.last.postings.filter(p=>p.kind==='trade').map(p=>[p.from+' → '+p.to,fmt(p.amount)+' '+p.unit])]);}}
 if(view==='run'){section('실행 및 저장',[['계산 간격','60초'],['자동 계산','최대 60구간 · 화면 숨김 시 정지'],['기기 저장',storageAvailable?'IndexedDB · 별도 슬롯':'사용 불가'],['체크포인트 토큰',localToken??'없음'],['변경 상태',dirty?'저장 필요':'저장 기준 유지'],['자료 범위','합성 모형 · 관측자료 아님'],['실제 지구','별도 3D 관측실 · 외생 기상 5일 범위']]);}
 if(view==='ledger'){const l=o.last;section('최근 구간 수지',[['물 잔차 (m³)',l?.waterResidualM3??l?.residualM3??'미계산'],['탄소 잔차 (kg_C)',l?.residualKg?.C??'미표시'],['질소 잔차 (kg_N)',l?.residualKg?.N??'미표시'],['인 잔차 (kg_P)',l?.residualKg?.P??'미표시'],['교란',l?.event??'없음'],['피해 탄소량 (kg_C)',l?.lostKgC??'미표시']]);if(l?.postings)section('원소 이동',l.postings.filter(p=>p.amount>0).map(p=>[p.element+' · '+(names[p.from]??p.from)+' → '+(names[p.to]??p.to),p.amount]));}
}
function send(kind,data={}){if(!ready||failed||busy)return;busy=true;pending=kind;$('mvpStatus').textContent=kind==='start'?'초기화 요청 · '+data.mode:kind==='restore'?'복원 검증 중':kind==='export'?'파일 생성 중':'계산 요청';worker.postMessage({id:++request,kind,...data});render();}
function stop(){remaining=0;render();}
worker.onmessage=({data:m})=>{
 if(m.kind==='boot-error'){failWorker(m.error);return;}
 if(m.kind==='ready'){clearTimeout(bootTimer);if(failed)return;ready=true;localToken=m.localToken??null;storageAvailable=m.storageAvailable===true;storageError=m.storageError??null;$('mvpStatus').textContent='실험 시작 가능';render();return;}
 if(m.id!==request)return;
 if(m.kind==='progress'){$('mvpStatus').textContent=m.message;return;}
 const kind=pending;busy=false;pending=null;
 if(Object.hasOwn(m,'localToken'))localToken=m.localToken;
 if(Object.hasOwn(m,'storageAvailable'))storageAvailable=m.storageAvailable;
 if(m.error){stop();$('mvpStatus').textContent='거절: '+kind+' · '+m.error;return;}
 if(m.observation?.mode!=='synthetic-closed-loop'){failWorker('실행 모드 불일치');return;}
 observation=m.observation;
 if(kind==='start'||kind==='step')dirty=true;
 if(kind==='restore'||kind==='local-save'||kind==='local-load')dirty=false;
 if(kind==='local-previous')dirty=true;
 if(m.checkpoint){const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([m.checkpoint],{type:'application/json'}));link.download='world-mvp-'+observation.ticks+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);dirty=false;}
 $('mvpStatus').textContent=m.localMessage??(kind==='export'?'파일 내보내기 완료':kind==='restore'?'복원 완료':'계산 완료 · '+(dirty?'파일 저장 필요':'저장 기준 유지'));
 render();if(kind==='step'&&remaining>0){remaining--;if(remaining>0&&!document.hidden)setTimeout(()=>{if(remaining>0&&!document.hidden)send('step',{event:observation.mode==='synthetic-closed-loop'?event.value:'none'});},100);else stop();}
};
function failWorker(reason){clearTimeout(bootTimer);failed=true;ready=false;busy=false;stop();$('mvpStatus').textContent='Worker 오류: '+reason+' · 페이지를 다시 열고 마지막 파일을 복원하세요.';worker.terminate();}
worker.onerror=e=>failWorker(e.message||'모듈 로딩 또는 실행 실패');
worker.onmessageerror=()=>failWorker('응답 데이터 해석 실패');
$('mvpStart').onclick=()=>{if(dirty&&!confirm('저장되지 않은 실험 상태가 사라집니다. 계속할까요?')){$('mvpStatus').textContent='초기화 취소 · 현재 실험 유지';return;}const selection=$('mvpHumans').value;send('start',{mode:'synthetic-closed-loop',humanCount:Number(selection.replace('v','')),village:selection.startsWith('v')});};
$('mvpStep').onclick=()=>send('step',{event:observation.mode==='synthetic-closed-loop'?event.value:'none'});
$('mvpRun').onclick=()=>{remaining=Number($('mvpRunLimit').value);send('step',{event:observation.mode==='synthetic-closed-loop'?event.value:'none'});};
$('mvpStop').onclick=stop;$('mvpExport').onclick=()=>send('export');
 $('mvpLocalSave').onclick=()=>{if(localToken&&!confirm('기기 저장본을 갱신합니다. 이전 버전은 1개 보관됩니다. 계속할까요?'))return;send('local-save');};
 $('mvpLocalLoad').onclick=()=>{if(dirty&&!confirm('저장되지 않은 상태를 교체할까요?'))return;send('local-load');};
 $('mvpLocalPrevious').onclick=()=>{if(dirty&&!confirm('저장되지 않은 상태를 이전 저장본으로 교체할까요?'))return;send('local-previous');};
$('mvpImport').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f||busy||!ready||failed)return;if(f.size>48*1024*1024){$('mvpStatus').textContent='파일 용량 초과';return;}if(dirty&&!confirm('저장되지 않은 상태를 교체할까요?'))return;busy=true;render();try{const text=await f.text();busy=false;send('restore',{text});}catch(e){busy=false;render();$('mvpStatus').textContent='파일 읽기 실패: '+String(e.message??e);}};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{view=b.dataset.view;document.querySelectorAll('[data-view]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));render();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});window.addEventListener('pagehide',stop);window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
render();
