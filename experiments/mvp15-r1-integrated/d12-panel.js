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
