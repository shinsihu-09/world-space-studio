// D12 factorized decision kernel. Common observable features are separated from private evidence.
// Specialized only for the existing projected adaptive observations (no native marketQuotes).
// No coalescing distinct persons, no score approximation, no skipped individual choice.
import assert from 'node:assert/strict';
import {rankH07} from '../human-h07/cognition.mjs';
const kinds=['rest','shelter','observe','eat','drink','seekFood','seekWater','work','study','move'];
const ix=Object.fromEntries(kinds.map((k,i)=>[k,i]));
const clamp=x=>Math.max(0,Math.min(1,x));
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const option=(kind,base,amount=0,unit=null,extra={})=>({kind,base,amount,unit,...extra});
export function createFactorRank({check=false}={}){
 const totals=new Uint8Array(10),successes=new Uint8Array(10),recent=new Uint8Array(10);
 const stats={calls:0,privateMemoryRows:0,optionEvaluations:0,oracle:0};
 function rank(p,o){
  assert(!o.mealDemandLimited&&o.marketQuotes===undefined&&o.risk!==null&&o.risk!==undefined&&o.localWaterM3!==null&&o.localFoodKgC!==null&&o.cash!==undefined,'D12_FACTOR_SCOPE');
  const h=p.h07,energy=clamp(h.energy.deficit/(2000*h.scale)),water=clamp(h.water.deficit/(1.5*h.scale)),rest=clamp(h.rest.deficit/480),risk=o.risk;
  totals.fill(0);successes.fill(0);recent.fill(0);let observeRecent=0;
  for(let i=0;i<h.memory.length;i++){
   const m=h.memory[i],j=ix[m.kind];assert(j!==undefined);
   if(m.site===o.cellId){totals[j]++;if(m.accepted)successes[j]++;else if(i>=h.memory.length-5)recent[j]++}
   if(i>=h.memory.length-3&&m.kind==='observe')observeRecent++;
  }
  stats.calls++;stats.privateMemoryRows+=h.memory.length;
  const out=[];
  function push(kind,base,amount=0,unit=null,extra=null){
   const j=ix[kind],b=h.belief[kind],prob=b.success/(b.success+b.failure),localP=(1+successes[j])/(2+totals[j]),reliability=.35*prob+.65*localP;
   const follow=kind==='seekFood'?energy*.45*Math.min(1,amount/.003):kind==='seekWater'?water*.45*Math.min(1,amount/.0003):kind==='work'&&o.cash<20?energy*.25:0;
   const useful=kind==='eat'||kind==='drink',progress=kind==='work'?.3*clamp((120-o.cash)/120):0;
   let expected=base*(useful?1:.55+.45*reliability)+h.trait.patience*follow*reliability+.18*b.value+progress-.04*recent[j];
   if(kind==='observe')expected=base-.05*observeRecent;
   const score=expected-(h.trait.riskAversion*risk*.16*((kind==='work'||kind==='move'||kind==='study')?1:0)+h.stress*.08*((kind==='work'||kind==='study')?1:0));
   const a={kind,base,amount,unit};if(extra)Object.assign(a,extra);a.expected=expected;a.score=score;out.push(a);stats.optionEvaluations++;
  }
  push('rest',1.8*rest+.2*(1-p.health));
  push('shelter',2.4*Math.max(0,risk-.15));
  push('observe',-.15);
  const foodLots=Math.min(15,Math.floor((o.foodKgC??0)/.0002+1e-10));
  if(foodLots>0)push('eat',2.7*energy,foodLots*.0002,'kg_C');
  const drinkLots=Math.min(3,Math.floor((o.waterM3??0)/.0001+1e-10));
  if(drinkLots>0)push('drink',3.4*water,drinkLots*.0001,'m3');
  const localLots=Math.min(15,Math.floor((o.localFoodKgC??0)/.0002+1e-10)),cashLots=Math.floor(Math.max(0,o.cash-(o.fee??1))/Math.max(1,o.foodLotPrice??1)),buyLots=Math.min(localLots,cashLots);
  if(buyLots>0&&foodLots<15)push('seekFood',2.15*energy+.15*(1-foodLots/15)-.12,buyLots*.0002,'kg_C');
  const waterLots=Math.min(3,Math.floor((o.localWaterM3??0)/.0001+1e-10));
  if(waterLots>0&&drinkLots<3)push('seekWater',2.65*water-.08,waterLots*.0001,'m3');
  if(o.ageDays>=6570&&(!o.jobOffer||o.jobOffer.open))push('work',.38+.12*p.skill+.85*clamp((60-o.cash)/60)-.5*risk+(o.jobOffer?(o.jobOffer.wage-2)*.06:0));
  if(o.school&&o.ageDays>=2190&&o.ageDays<6570)push('study',.35+.15*(1-p.skill));
  if(o.neighbor&&risk>o.neighbor.risk+.2)push('move',3*(risk-o.neighbor.risk),1,'edge',{destination:o.neighbor.cellId});
  if(check||stats.calls%4096===1){assert.deepEqual(out,rankH07(p,o,'adaptive'),'D12_FACTOR_RANK_ORACLE');stats.oracle++}
  return out
 }
 return {rank,report:()=>({...stats})}
}
