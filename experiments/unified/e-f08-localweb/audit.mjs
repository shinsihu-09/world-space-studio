import {model} from './model.mjs';
import {models as previous} from '../e-f08-consumer/model.mjs';
import fs from 'node:fs';
function auditWeb(m,old,quick=false){
 const A=(x,s)=>{if(!x)throw Error(s)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),tests=[],records=[],test=(n,f)=>{f();tests.push(n)},reject=f=>{let e=false;try{f()}catch{e=true}A(e,"expected reject")},run=(h,c,n)=>{let s=m.init(h,c);for(let t=0;t<n;t++)s=m.step(s);return s};
 test("migration exact CNP and animal counts",()=>{for(const h of m.H)for(const c of m.C){const s=m.init(h,c),o=old.init(h,c);A(eq(s.s,o.s.map(v=>v.map(x=>x*1000)))&&eq(s.animals.map(v=>v.length),o.count)&&s.oxygen===(o.oxygen===null?null:o.oxygen*1000),"migration")}});
 test("no-food no seed or fixation",()=>{for(const h of m.H){const s=run(h,"no-food",16);A(!s.s[0][0]&&!s.s[8][0]&&!s.flows.fixation[0]&&!s.flows.herbGrowth[0]&&!s.events.birth[0],"nofood")}});
 test("dark zero fixation",()=>A(run("land","dark",16).flows.fixation[0]===0,"dark"));
 test("dormant regeneration",()=>A(run("land","dormant",3).flows.germination[0]>0,"germ"));
 test("no predator no kills or credit",()=>{const s=run("land","no-predator",16);A(!s.animals[1].length&&!s.events.predated&&!s.encounter.accrued,"absent")});
 test("whole prey transaction",()=>{const s=run("land","baseline",16);A(s.events.predated>0&&s.flows.predBody[0]+s.flows.predBodyWaste[0]>=s.events.predated*20000,"whole")});
 test("subunit encounter accrual",()=>{const s=run("land","pair",1);A(s.encounter.accrued>0&&s.events.predated===0,"subunit")});
 test("closed coastal oxygen no external input",()=>{const s=run("coast","contrast",16);A(!s.oxygenLedger.airIn&&!s.oxygenLedger.airOut&&s.oxygen>=0,"sealed")});
 test("reject stock and credit tamper",()=>{let s=run("land","pair",1);s.s[0][0]++;reject(()=>m.validate(s));s=run("land","pair",1);s.encounter.accrued++;reject(()=>m.validate(s))});
 test("reject fabricated balanced stock",()=>{const s=run("land","baseline",1);s.s[0][0]--;s.s[2][0]++;reject(()=>m.validate(s))});
 test("reject duplicated identity",()=>{const s=m.init();s.animals[0][1].id=s.animals[0][0].id;reject(()=>m.validate(s))});
 test("reject energy and oxygen corruption",()=>{let s=run("coast","baseline",1);s.heat++;reject(()=>m.validate(s));s=run("coast","baseline",1);s.oxygen++;reject(()=>m.validate(s))});
 test("immutable input",()=>{const s=m.init("land","pair"),b=JSON.stringify(s);m.step(s);A(JSON.stringify(s)===b,"immutable")});
 let primary=0,replay=0,baselineSteps=0;
 for(const h of m.H)for(const c of (quick?["pair"]:m.C)){
  let s=m.init(h,c),b=old.init(h,c),mid,series=[m.metrics(s)],prior=[old.metrics(b)],initial=series[0],ext=[null,null],peak=[initial.herb,initial.pred],maxDO=initial.oxygenMgL,peakReserve=initial.maxReserveRatio;
  for(let i=1;i<=720;i++){
   s=m.step(s);b=old.step(b);primary++;baselineSteps++;if(i===360)mid=JSON.stringify(s);const counts=s.animals.map(x=>x.length);for(let g=0;g<2;g++){if([initial.herb,initial.pred][g]>0&&!counts[g]&&ext[g]===null)ext[g]=i/8;peak[g]=Math.max(peak[g],counts[g])}
   if(s.oxygen!==null)maxDO=Math.max(maxDO,s.oxygen/300000000);
   if(i%8===0){const d=m.metrics(s);series.push(d);prior.push(old.metrics(b));peakReserve=Math.max(peakReserve,d.maxReserveRatio);A(eq(d.totalCNP,initial.totalCNP)&&Math.abs(d.energyJ+d.heatJ-initial.energyJ-d.photoJ)<1e-4,"daily closure")}
  }
  let r=JSON.parse(mid);for(let i=361;i<=720;i++){r=m.step(r);replay++}A(eq(r,s),"replay");reject(()=>m.step(s));
  records.push({h,c,initial:[initial.herb,initial.pred],ext,peak,maxDO,peakReserve,final:m.metrics(s),priorFinal:old.metrics(b),series,prior})
 }
 const summary={cases:records.length,primary,replay,baselineSteps,snapshots:records.reduce((a,r)=>a+r.series.length,0),herbSurvive:records.filter(r=>r.final.herb>0).length,predSurvive:records.filter(r=>r.initial[1]&&r.final.pred>0).length,bothSurvive:records.filter(r=>r.initial[1]&&r.final.herb>0&&r.final.pred>0).length,oldHerbSurvive:records.filter(r=>r.priorFinal.herb>0).length,oldPredSurvive:records.filter(r=>r.initial[1]&&r.priorFinal.pred>0).length,births:[0,1].map(g=>records.reduce((a,r)=>a+r.final.events.birth[g],0)),predated:records.reduce((a,r)=>a+r.final.events.predated,0),peakCount:[0,1].map(g=>Math.max(...records.map(r=>r.peak[g]))),peakDO:Math.max(...records.filter(r=>r.h==="coast").map(r=>r.maxDO)),peakReserve:Math.max(...records.map(r=>r.peakReserve))};
 return {version:m.V,scope:"synthetic local food web, no spatial integration or empirical calibration",tests,summary,records}
}
const r=auditWeb(model,previous[3]);fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(r));console.log(JSON.stringify({version:r.version,tests:r.tests,summary:r.summary,selected:r.records.map(({h,c,initial,ext,peak,maxDO,final,priorFinal})=>({h,c,initial,ext,peak,maxDO,herb:final.herb,pred:final.pred,births:final.events.birth,oldHerb:priorFinal.herb,oldPred:priorFinal.pred}))}));
