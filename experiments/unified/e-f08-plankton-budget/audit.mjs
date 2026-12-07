import {api} from './model.mjs';
import fs from 'node:fs';
function audit(api){
 const check=(x,m)=>{if(!x)throw Error(m)},js=JSON.stringify;let steps=0,restart=0;const cases=[],max={};
 function run(density,scenario,sub,restore){let s=api.init(density,scenario,sub),series=[api.metrics(s)],replay;let firstBelow={herb:null,pred:null},minDO=series[0].do,maxDO=minDO;
  for(let i=1;i<=90*sub;i++){const old=s,encoded=js(s);s=api.step(s);check(js(old)===encoded,"mutation");steps++;const v=api.metrics(s);minDO=Math.min(minDO,v.do);maxDO=Math.max(maxDO,v.do);for(const k of ["herb","pred"])if(firstBelow[k]===null&&v[k+"Count"]<1)firstBelow[k]=v.day;if(i%sub===0)series.push(v);if(restore&&i===45*sub){replay=JSON.parse(js(s));for(let j=i;j<90*sub;j++){replay=api.step(replay);restart++}}}
  if(restore)check(js(replay)===js(s),"restart");for(const k of Object.keys(s.maxResidual))max[k]=Math.max(max[k]||0,s.maxResidual[k]);
  return {density,scenario,sub,series,final:api.metrics(s),firstBelow,minDO,maxDO,maxResidual:s.maxResidual,maxPopulationRelative:s.maxPopulationRelative,maxLocalPopulationRelative:s.maxLocalPopulationRelative,firstOldAuditFailure:s.firstOldAuditFailure}}
 for(const d of Object.keys(api.DENS))for(const c of ["normal","shade","hypoxia","starvation"])cases.push(run(d,c,24,true));
 const convergence=Object.keys(api.DENS).map(d=>{const a=cases.find(x=>x.density===d&&x.scenario==="normal"),b=run(d,"normal",96,false);return {density:d,doRMSE:Math.sqrt(a.series.reduce((v,x,i)=>v+(x.do-b.series[i].do)**2,0)/a.series.length),hourlyFinal:a.final,fineFinal:b.final,fineFirstBelow:b.firstBelow,firstOldAuditFailure:b.firstOldAuditFailure,maxPopulationRelative:b.maxPopulationRelative,maxLocalPopulationRelative:b.maxLocalPopulationRelative}});
 const tests=[];function pass(n,f){f();tests.push(n)}function reject(f){let bad=false;try{f()}catch{bad=true}check(bad,"not rejected")}
 pass("bad density",()=>reject(()=>api.init("bad")));pass("bad substep",()=>reject(()=>api.init("low","normal",12)));
 pass("negative stock",()=>{const s=api.init();s.oxygen=-1;reject(()=>api.step(s))});
 pass("corrupt positive stock",()=>{const s=api.init();s.mineral.C+=1;reject(()=>api.step(s))});
 pass("invalid wind",()=>reject(()=>api.gas(20,-1)));
 pass("zero producer no spontaneous GPP",()=>{let s=api.init("median","starvation");for(let i=0;i<24;i++)s=api.step(s);check(s.producer===0&&s.L.gpp===0,"zero producer")});
 pass("zero predator no spontaneous births",()=>{let s=api.init();s.detritus+=s.pred.n*api.T.pred.body+s.pred.reserve;s.pred.n=0;s.pred.reserve=0;s.initial=api.totals(s);for(let i=0;i<48;i++)s=api.step(s);check(s.pred.n===0&&s.L.birth.pred===0,"zero predator")});
 pass("zero prey no predation",()=>{let s=api.init();s.detritus+=s.herb.n*api.T.herb.body+s.herb.reserve;s.herb.n=0;s.herb.reserve=0;s.initial=api.totals(s);s=api.step(s);check(s.L.predation===0&&s.herb.n===0,"zero prey")});
 pass("saturation positive",()=>check(api.gas().sat>.008&&api.gas().sat<.010,"sat"));
 pass("stock conversion exact",()=>check(Math.abs(api.metrics(api.init("median")).herb-api.DENS.median)<1e-18,"density"));
 pass("all ledger residuals finite",()=>check(Object.values(max).every(Number.isFinite),"residual"));
 pass("population corruption rejected",()=>{const s=api.init("legacy");s.herb.n+=10;reject(()=>api.step(s))});
 return {scope:"synthetic single freshwater column, not species calibrated or real autonomous coexistence",steps,restart,tests,max,cases,convergence}
}
const r=audit(api);fs.writeFileSync('f08-plankton-result.json',JSON.stringify(r));console.log(JSON.stringify({steps:r.steps,restart:r.restart,tests:r.tests,max:r.max,normal:r.cases.filter(x=>x.scenario==='normal').map(x=>({density:x.density,final:x.final,firstBelow:x.firstBelow,minDO:x.minDO,maxDO:x.maxDO})),convergence:r.convergence.map(x=>({density:x.density,doRMSE:x.doRMSE,finePred:x.fineFinal.predCount})),oldFailures:r.cases.filter(x=>x.firstOldAuditFailure).map(x=>({density:x.density,scenario:x.scenario,first:x.firstOldAuditFailure}))}));
