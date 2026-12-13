'use strict';
function showD12(data){
 const out=document.getElementById('out'),status=document.getElementById('status');
 if(data.goal!==10000||data.cases.length!==2)throw Error();
 const classes=['B','M','S'].flatMap(g=>['L','LE','I','VI'].map(k=>g+'-'+k));
 const fmt=(n,p=0)=>{if(!Number.isFinite(n)||n<0)throw Error();return n.toLocaleString('ko-KR',{minimumFractionDigits:p,maximumFractionDigits:p})};
 for(const [i,x] of data.cases.entries()){
  if(x.scenario!==['normal','shortage'][i]||x.seed!==[37,29][i]||x.verifiedPairs!==3||
   x.cpu>4||!Number.isInteger(x.cpu)||x.cpu<1||x.host!==data.cases[0].host||
   ![x.final,x.initial,x.next].every(h=>/^[a-f0-9]{64}$/.test(h))||
   classes.reduce((s,c)=>s+x.classes[c].active,0)!==1000000||
   x.stats.personActions!==x.counts.accepted+x.counts.denied)throw Error();
  for(const k of ['compute','total'])if(x.gain[k]!==x.results.individual[k].median/x.results.layers[k].median)throw Error();
 }
 const el=(parent,name,txt,cls='')=>{
  const obj=document.createElement(name);obj.textContent=txt;obj.className=cls;parent.append(obj);return obj;
 };
 const tabs=el(out,'nav','','d12tabs'),area=el(out,'div','','d12panel');
 function render(x,i){
  area.replaceChildren();
  [...tabs.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
  const s=x.stats,r=x.results.layers;
  const sec=title=>{const block=el(area,'section','');el(block,'h2',title);return block};
  const line=(b,label,value)=>{const row=el(b,'div','','metric');el(row,'span',label);el(row,'strong',value)};
  const time=(a,k)=>fmt(a[k].median,2)+' ms';
  const a=sec('100만 명의 하루');
  el(a,'div',fmt(x.gain.compute,2)+'배','gain');
  el(a,'p','개인별 계산 대비 가속 · 저장 포함 '+fmt(x.gain.total,2)+'배');
  el(a,'p','10,000배 목표 '+(x.gain.compute>=10000&&x.gain.total>=10000?'도달':'미달')+' · '+x.node+' · CPU '+x.cpu+'개','notice');
  for(const [key,title] of [['individual','개인별'],['factor','기존 판단 분해'],['layers','계층 연산']]){
   const mode=x.results[key];line(a,title,time(mode,'compute'));
   const bar=el(a,'div','','track');el(bar,'div','','fill').style.width=(100*mode.compute.median/x.results.individual.compute.median)+'%';
  }
  const b=sec('실행과 저장');
  line(b,'초기화',time(r,'init'));line(b,'표준 저장',time(r,'save'));line(b,'전체 시간',time(r,'total'));line(b,'표준 복원',time(r,'restore'));
  line(b,'압축 저장',time(r,'pack'));line(b,'압축 복원',time(r,'unpack'));
  line(b,'저장 크기',fmt(r.canonicalBytes.median/1e6,2)+' → '+fmt(r.compactBytes.median/1e6,2)+' MB');
  line(b,'최대 RSS 중앙값',fmt(r.peak.median/1048576,1)+' MiB');
  el(b,'p','각 방식 3회 중앙값입니다. 전체 시간은 초기화부터 표준 저장까지이며, 복원과 압축 저장은 별도 측정했습니다.');
  const c=sec('12등급 활동 인구');
  const table=el(c,'table',''),head=el(table,'tr','');
  for(const v of ['규모','LOW','LESS','I','VI'])el(head,'th',v);
  for(const [j,name] of ['대','중','소'].entries()){
   const tr=el(table,'tr','');el(tr,'th',name);
   for(const k of classes.slice(j*4,j*4+4))el(tr,'td',fmt(x.classes[k].active));
  }
  el(c,'p','I는 중요, VI는 매우 중요 등급입니다. LOW는 공동 행동을 하며 나머지 등급은 개인마다 선택합니다.');
  line(c,'논리 행동',fmt(s.personActions)+'회');line(c,'집단 전이',fmt(s.groupTransitions)+'회');line(c,'개별 전이',fmt(s.individualTransitions)+'회');
  line(c,'개별 상세 판단',fmt(s.decisions)+'회');
  const d=sec('공유와 사건 경계');
  line(d,'관측 재사용',fmt(s.observationHits)+'회');line(d,'학습 계산 재사용',fmt(s.learningHits)+'회');
  line(d,'공유 학습 전이',fmt(s.learningNodes)+'개');line(d,'최장 개별 전진',fmt(s.maxInterval)+'분');
  line(d,'건너뛴 전체 분',fmt(s.skippedEmpty)+'분');line(d,'승격 / 강등',fmt(s.boundaries.focus)+' / '+fmt(s.boundaries.release));
  line(d,'환경 신호 / 충격',fmt(s.boundaries.nativeSignal)+' / '+fmt(s.boundaries.shock));line(d,'원본 경로 복귀',fmt(s.fallback)+'회');
  el(d,'p','같은 실행 환경에서 최종 상태와 복원 후 60분 상태를 대조했습니다. 과거 CI 해시 '+(x.historicalMatch?'일치':'불일치')+' · 원본 전체 AI 100만 명은 미검증입니다.');
 }
 for(const [i,name] of ['정상 · 시드 37','자원 부족 · 시드 29'].entries()){
  const button=el(tabs,'button',name);button.type='button';button.onclick=()=>render(data.cases[i],i);
 }
 render(data.cases[0],0);status.textContent='12D 실측 보고서 · 동일 호스트 6쌍';
}

function showV2(data){
 const fourth=data.format==='W-D12-04',third=data.format==='W-D12-03'||fourth,mode=fourth?'fourth':third?'third':'second'
 const out=document.getElementById('out'),status=document.getElementById('status')
 if(data.goal!==100000||data.cases.length!==4||data.checkpoints.length!==3)throw Error()
 const fmt=(n,p=0)=>{if(!Number.isFinite(n)||n<0)throw Error();return n.toLocaleString('ko-KR',{minimumFractionDigits:p,maximumFractionDigits:p})}
 for(const [i,x] of data.cases.entries()){
  if(x.profile!==(i<2?'approved':'legacy')||x.seed!==(i%2?29:37)||x.summary.active!==1000000||x.stats.personActions!==x.summary.counts.accepted+x.summary.counts.denied)throw Error()
  for(const k of ['compute','total','durable','withInput']){
   if(third&&(x.v2[k]!==x.results.second[k].median/x.results[mode][k].median||
     x.gain.full!==x.results.individual.full.median/x.results[mode].full.median||
     x.stats.layeredCalls+x.stats.privateSteps!==x.stats.groupTransitions+x.stats.individualTransitions))throw Error()
   if(x.gain[k]!==x.results.individual[k].median/x.results[mode][k].median||
    x.algorithm[k]!==x.results[fourth?'third':'first'][k].median/x.results[mode][k].median)throw Error()
  }
 }
 function el(p,k,t='',c=''){const v=document.createElement(k);v.textContent=t;v.className=c;p.append(v);return v}
 const tabs=el(out,'nav','','d12tabs'),area=el(out,'div','','d12panel')
 tabs.style.flexWrap='wrap'
 function render(i){
  const x=data.cases[i],s=x.stats,r=x.results[mode]
  area.replaceChildren()
  Array.from(tabs.children).forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
  const sec=t=>{const a=el(area,'section');el(a,'h2',t);return a}
  function line(a,k,v){const row=el(a,'div','','metric');el(row,'span',k);el(row,'strong',v)}
  const a=sec('100만 명 · 24시간')
  el(a,'div',fmt(x.gain.compute,2)+'배','gain')
  el(a,'p','개인별 계산 대비 · 표준 저장 포함 '+fmt(x.gain.total,2)+'배')
  line(a,fourth?'같은 분포의 3차 대비':'같은 분포의 1차 대비',fmt(x.algorithm.compute,3)+'배')
  for(const [k,t] of [['individual','개인별'],...(fourth?[]:[['first','1차 계층']]),['second','2차 연산'],...(third?[['third','3차 수학 전이']]:[]),...(fourth?[['fourth','4차 동치 열']]:[])]){
   const ms=x.results[k].compute.median
   line(a,t,fmt(ms,2)+' ms')
   el(el(a,'div','','track'),'div','','fill').style.width=100*ms/x.results.individual.compute.median+'%'
  }
  el(a,'p','3회 중앙값 · 목표 계산 시간 '+fmt(x.target.compute,4)+' ms · 원본 전체 AI 100만 명 미검증','notice')
  const b=sec('실제 전이와 시간 경계')
  line(b,'논리 행동',fmt(s.personActions))
  line(b,'집단 / 개별 전이',fmt(s.groupTransitions)+' / '+fmt(s.individualTransitions))
  line(b,'개인 시간축에서 처리',fmt(s.privateSteps))
  line(b,'상세 판단',fmt(s.decisions))
  line(b,'공통 관측 재사용',fmt(100*s.observationHits/s.decisions,2)+'%')
  line(b,'최장 전진',s.maxInterval+'분')
  line(b,'승격 / 강등',s.splits+' / '+s.boundaries.release)
  line(b,'초기화 / 표준 저장',fmt(r.init.median,1)+' / '+fmt(r.save.median,1)+' ms')
  line(b,'디스크 확정 / 복원',fmt(r.disk.median,1)+' / '+fmt(r.restore.median,1)+' ms')
  line(b,'최대 RSS 중앙값',fmt(r.rss.median/1048576,1)+' MiB')
  if(third){
   const m=data.modules[x.scenario],w=m.W02
   line(a,'동일 분포 2차 대비',fmt(x.results.second.compute.median/r.compute.median,3)+'배')
   line(a,'입력부터 복원까지',fmt(x.gain.full,2)+'배')
   const ir=sec('수학 전이와 경계')
   line(ir,'전체 실행',fmt(r.full.median,1)+' ms')
   line(ir,fourth?'3차 대비':'1차 대비',fmt(x.algorithm.compute,3)+'배')
   line(ir,'기존 전이 호출',fmt(s.layeredCalls))
   line(ir,'구간식으로 줄인 반복',fmt(s.powers))
   line(ir,'전용 처리 / 조건 검사',fmt(s.privateSteps)+' / '+fmt(s.guards))
   line(ir,'거래 / 거절 인원 누계',fmt(s.transactions)+' / '+fmt(s.denied))
   line(ir,'사건 시각 / 원본 복귀',fmt(s.eventInstants)+' / '+fmt(s.fallback))
   line(ir,'위험 / 목표 / 불확실성', [s.risk,s.goals,s.uncertain].map(n=>fmt(n)).join(' / '))
   el(ir,'p','처리 경로 선택 시점의 신호 누계입니다. 개인 등급과 역할은 보존합니다.')
   const md=sec('독립 모듈 실측')
   if(fourth){
    line(ir,'일괄 처리 행 / 묶음',fmt(s.vectorRows)+' / '+fmt(s.vectorBatches))
    line(ir,'최대 폭',fmt(s.maxWidth))
    line(ir,'공통 값 / 조회',fmt(s.compiledValues)+' / '+fmt(s.featureLookups))
    line(ir,'계산 CPU 시간',fmt(r.cpuMs.median,2)+' ms')
    el(ir,'p','한 번의 전진에서만 동치 열을 사용합니다. 행동 후 개인별 시간 차이를 다시 씁니다. 조회 횟수는 생략된 행동 수와 다릅니다.')
    for(const k of ['water','bio'])line(md,k==='water'?'물순환':'물질 장부',fmt(m[k].base,1)+' → '+fmt(m[k].compiled,1)+' ms')
    line(md,'지역 연산 1·2·4',[1,2,4].map(k=>fmt(m.workers[k],0)).join(' / ')+' ms')
    line(md,'독립 구간',fmt(m.blocks))
    el(md,'p','별도 신규 분포 연구 실행입니다. 작업자 시작과 전송을 포함하며 전체 배율에 합산하지 않습니다.')
   }else{
   for(const k of ['P09','P10'])line(md,k+' 기존 / 후보',fmt(m[k].base,2)+' / '+fmt(m[k].candidate,2)+' ms')
   line(md,'W02 실행 스레드 1·2·4',[1,2,4].map(k=>fmt(w[k],1)).join(' / ')+' ms')
   el(md,'p','W02는 24개 시간 구간의 생태계 계산입니다. 작업자 시작과 전달을 포함하며 인구 전체 배율에 합산하지 않습니다.')
   }
  }
  const c=sec('등급별 활동 인구')
  const table=el(c,'table'),h=el(table,'tr')
  for(const col of ['규모','LOW','LESS','I','VI'])el(h,'th',col)
  for(const g of ['B','M','S']){
   const tr=el(table,'tr');el(tr,'th',g)
   for(const k of ['L','LE','I','VI'])el(tr,'td',fmt(x.summary.classes[g+'-'+k].active))
  }
  el(c,'p','LOW는 집단으로 행동합니다. LESS 이상은 개인별로 판단합니다. 분포가 다른 실행의 배율은 합산하지 않습니다.')
  const d=sec('별도 디스크 시험 · 신규 분포')
  const ck=data.checkpoints[i%2]
  if(third)line(d,'418분 조회 / 복원',fmt(ck.log[2].lazy,2)+' / '+fmt(ck.log[2].restore,2)+' ms')
  if(ck.seed!==x.seed||!ck.rollback)throw Error()
  for(const v of ck.log)line(d,v.time+'분 · 기록 '+fmt(v.changed)+'개',fmt(v.bytes)+' B · '+fmt(v.ms,1)+' ms')
  el(d,'p','손상 세대 복구 확인 · 53번 복합 충격에서 42번 개인의 전환 원인은 관계, 위험, 해제, 영향력 순입니다. 정상 생태계 인과 검증은 실패했습니다.')
 }
 for(const [i,title] of ['신규 정상','신규 부족','기존 정상','기존 부족'].entries()){
  const b=el(tabs,'button',title);b.onclick=()=>render(i)
 }
 render(0);status.textContent=fourth?'4차 연구판 · 동일 호스트 48회 대조':third?'3차 실측 · 동일 호스트 48회 대조':'2차 실측 · 동일 호스트 36회 대조'
}
