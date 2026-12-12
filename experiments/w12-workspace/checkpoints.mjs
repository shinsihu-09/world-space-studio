// W12 acceptance adapter: a single checkpoint admission path for file and device restore.
// No modification to legacy Earth saves or physical engine rules.
import * as H from '../w09-recovery/generated/world.mjs';
import * as N from '../w11-integrated/control.mjs';
export const CONTRACT=Object.freeze({id:'ws-w12-admission-v1',world:'ws-w09-energy-world-v1',pair:'ws-w11-comparison-v1',stepMicroseconds:'60000000',maxOpeningPopulation:100,units:Object.freeze({water:'m3',C:'kg_C',N:'kg_N',P:'kg_P',energy:'J',temperature:'K',currency:'integer synthetic unit'})});
const check=(ok,reason)=>{if(!ok)throw Error(reason);};
export async function admit(raw){
 check(typeof raw==='string'&&raw.length<50000000,'저장 파일 크기 또는 형식 오류');
 const p=JSON.parse(raw);
 check(p&&typeof p==='object','저장 형식 오류');
 let human,control=null,source;
 if(p.schema===CONTRACT.world){human=raw;source='W09/W11 단일 세계';}
 else if(p.schema===CONTRACT.pair){check(typeof p.human==='string'&&(p.control===null||typeof p.control==='string'),'비교 저장 형식 오류');human=p.human;control=p.control;source='W11 비교 세계';}
 else throw Error('지원하지 않는 저장 형식입니다. 기존 지구 및 이전 연구 저장은 해당 원본 작업 공간에서 복원하세요.');
 const h=await H.restore(human),n=control===null?null:await N.restore(control);
 check(h.life.initial.population<=CONTRACT.maxOpeningPopulation,'1000명 저장은 규모 재검증 후 지원');
 if(n){
  check(h.revision===n.revision&&h.regions.seed===n.regions.seed&&h.regions.scenario===n.regions.scenario,'대조군 시간·시드·시나리오 불일치');
  const initial=H.createVillage(h.life.initial.population,h.mode,h.economy.scenario,h.city.scenario,h.society.mode,h.technology.mode,h.regions.scenario,h.regions.seed);
  const expected=N.opening(initial);
  // At opening, also verify the exact distribution, not just conserved totals.
  if(n.revision===0)check(await N.save(n)===await N.save(expected),'대조군 초기 분포 불일치');
  for(const id of ['A','B'])for(const key of ['water','C','N','P'])check(n.initial[id][key]===expected.initial[id][key],'대조군 초기 자연 자원 불일치');
 }
 return {human:h,control:n,source};
}
export async function encode(h,n){return JSON.stringify({schema:CONTRACT.pair,human:await H.save(h),control:n?await N.save(n):null});}
