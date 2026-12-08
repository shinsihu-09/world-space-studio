import {models,makeModel} from './model.mjs';
import {model as baseline} from '../e-f08-trophic/model.mjs';
import fs from 'node:fs';
const assert=(v,m)=>{if(!v)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),norm=s=>{const {version,mask,...rest}=s;return rest},tests=[],records=[];
function test(n,f){f();tests.push(n)}
function reject(f){let fail=false;try{f()}catch{fail=true}assert(fail,'expected reject')}
const all=(m,h,c,n)=>{let s=m.init(h,c);for(let t=0;t<n;t++)s=m.step(s);return s};
test("invalid factor masks",()=>{for(const x of [-1,8,1.1,"0"])reject(()=>makeModel(x))});
test("mask mismatch rejects restart",()=>reject(()=>models[1].step(models[0].init())));
test("old schema rejects restart",()=>reject(()=>models[0].step(baseline.init())));
test("predation response reduces first tick kills",()=>{for(const h of baseline.H){const a=all(models[0],h,'baseline',1),b=all(models[1],h,'baseline',1);assert(b.events.predated<a.events.predated,'predation')}}); 
test("protected reserve birth gate first day",()=>{for(const h of baseline.H){const a=all(models[0],h,'no-food',8),b=all(models[2],h,'no-food',8);assert(b.events.birth[0]<=a.events.birth[0]&&b.events.birth[1]<=a.events.birth[1],'birth')}});
test("gas factor land invariant",()=>{for(const c of baseline.C)assert(eq(norm(all(models[0],'land',c,16)),norm(all(models[4],'land',c,16))),'land')});
test("gas factor sealed contrast invariant",()=>assert(eq(norm(all(models[0],'coast','contrast',16)),norm(all(models[4],'coast','contrast',16))),'sealed'));
test("gas in and out postings",()=>{const a=all(models[4],'coast','baseline',24);assert(a.oxygenLedger.airIn>0&&a.oxygenLedger.airOut>0,'gas')});
test("zero resources no fixation or herb food",()=>{for(const m of models)for(const h of m.H){const s=all(m,h,'no-food',16);assert(s.flows.fixation[0]===0&&s.flows.herbIntake[0]===0,'resource')}});
test("absent predator never created",()=>{for(const m of models)for(const h of m.H){const s=all(m,h,'no-predator',16);assert(s.count[1]===0&&s.events.predated===0,'absent')}});
test("dark fixation zero",()=>{for(const m of models)for(const h of m.H)assert(all(m,h,'dark',16).flows.fixation[0]===0,'dark')});
test("tampered reaction ledger rejected",()=>{const s=all(models[7],'coast','baseline',1);s.flows.predIntake[0]++;reject(()=>models[7].validate(s))});
let primary=0,replay=0,baselineSteps=0;
for(const [mask,m] of models.entries())for(const h of m.H)for(const c of m.C){
 let s=m.init(h,c),orig=mask===0?baseline.init(h,c):null,mid,series=[m.metrics(s)],initial=s.count.slice(),ext=initial.map(n=>n===0?null:undefined),peak=initial.slice(),maxDO=series[0].oxygenMgL,above=0,firstProducerZero=s.s[0][0]===0?0:null;
 for(let t=1;t<=720;t++){
  s=m.step(s);primary++;
  if(orig){orig=baseline.step(orig);baselineSteps++;assert(eq(norm(s),norm(orig)),'baseline state tick '+t);}
  if(t===360)mid=JSON.stringify(s);
  for(let g=0;g<2;g++){if(initial[g]&&ext[g]===undefined&&s.count[g]===0)ext[g]=t/8;peak[g]=Math.max(peak[g],s.count[g]);}
  if(firstProducerZero===null&&s.s[0][0]===0)firstProducerZero=t/8;
  if(s.oxygen!==null){const d=s.oxygen/300000;maxDO=Math.max(maxDO,d);if(d>14)above++;}
  if(t%8===0){const d=m.metrics(s);series.push(d);if(orig)assert(eq(d,baseline.metrics(orig)),'baseline metrics');}
 }
 let r=JSON.parse(mid);for(let t=361;t<=720;t++){r=m.step(r);replay++}assert(eq(s,r),'replay');reject(()=>m.step(s));
 const d=series.at(-1);for(const x of series){assert(eq(x.totalCNP,series[0].totalCNP),'daily CNP');assert(x.herb===initial[0]+x.events.birth[0]-x.events.death[0]-x.events.predated&&x.pred===initial[1]+x.events.birth[1]-x.events.death[1],'daily count')}
 records.push({mask,h,c,initial,firstExtinction:ext.map(x=>x===undefined?null:x),peak,maxDO,above14Ticks:above,firstProducerZero,final:d,series});
}
const summaries=models.map((_,mask)=>{const r=records.filter(x=>x.mask===mask),coast=r.filter(x=>x.h==='coast');return {mask,herbSurvive:r.filter(x=>x.final.herb>0).length,predSurvive:r.filter(x=>x.initial[1]>0&&x.final.pred>0).length,bothSurvive:r.filter(x=>x.initial[1]>0&&x.final.herb>0&&x.final.pred>0).length,producerExhausted:r.filter(x=>x.firstProducerZero!==null&&x.firstProducerZero>0).length,peakDO:Math.max(...coast.map(x=>x.maxDO)),above14Ticks:coast.reduce((a,x)=>a+x.above14Ticks,0)}});
const contrasts=[1,2,4].map(bit=>{let pairs=0,herbGain=0,herbLoss=0,predGain=0,predLoss=0,doLower=0,doHigher=0;for(const x of records.filter(x=>!(x.mask&bit))){const y=records.find(z=>z.mask===(x.mask|bit)&&z.h===x.h&&z.c===x.c);pairs++;if(x.final.herb===0&&y.final.herb>0)herbGain++;if(x.final.herb>0&&y.final.herb===0)herbLoss++;if(x.initial[1]&&x.final.pred===0&&y.final.pred>0)predGain++;if(x.final.pred>0&&y.final.pred===0)predLoss++;if(x.maxDO!==null){if(y.maxDO<x.maxDO)doLower++;if(y.maxDO>x.maxDO)doHigher++;}}return {bit,pairs,herbGain,herbLoss,predGain,predLoss,doLower,doHigher}});
const report={version:'F08-factor-029',scope:'synthetic sensitivity, not empirical validation',tests,primary,replay,baselineSteps,caseCount:records.length,snapshots:records.reduce((a,r)=>a+r.series.length,0),summaries,contrasts,records};
fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(report));console.log(JSON.stringify({...report,records:undefined}));
