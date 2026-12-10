import assert from 'node:assert/strict';
import fs from 'node:fs';
import {performance} from 'node:perf_hooks';
import {adapter as legacySession, thermalAdapter} from './adapter.mjs';
import {weather} from '../e-f08-weather/weather.mjs';
import {adapter as old} from '../e-f08-rainspace/adapter.mjs';
import {model as m} from '../e-f08-soil/model.mjs';
import {trial} from './native.mjs';
const tests=[],test=(n,f)=>{f();tests.push(n)},copy=x=>JSON.parse(JSON.stringify(x)),sum=a=>a.reduce((x,y)=>x+y,0),ww=(h,i)=>h.weather.map(t=>t.windows[i]),bytes=x=>Buffer.byteLength(JSON.stringify(x)),mem=()=>({rss:process.memoryUsage().rss,heapUsed:process.memoryUsage().heapUsed}),elapsed=f=>{const t=performance.now(),value=f();return {value,ms:performance.now()-t}};
const thermal=process.argv.includes('--thermal');
const reuseNative=process.argv.includes('--reuse-native');
const adapter=thermal?thermalAdapter:legacySession;
const trialFile=preset=>new URL('./native-'+preset+'.json',import.meta.url);
const trials=["temperate","humid"].map(preset=>{
 if(reuseNative)return {...JSON.parse(fs.readFileSync(trialFile(preset),'utf8')),nativeMs:null};
 const r=elapsed(()=>trial(preset,168));
 console.log("NATIVE",preset,r.ms,mem());
 return {...r.value,nativeMs:r.ms};
});
function rejection(windows){
 const violations=[];
 for(const [pair,window] of windows.entries())for(const [cell,cellId] of window.ids.entries()){
  const variable=pair===0?"airK":"surfaceK";
  const samples=window.hours.flatMap(h=>[h.before[cell][variable]-273.15,h.after[cell][variable]-273.15]);
  if(samples.some(t=>t<10||t>30))violations.push({cellId,channel:pair===0?"air":"surface-proxy",minC:Math.min(...samples),maxC:Math.max(...samples),meanC:sum(samples)/samples.length});
 }
 return violations;
}
const plans=trials.map(h=>{const valid=[];let rejected=null;for(let i=0;i<56;i++){try{valid.push(adapter.derive(h.windows[i],ww(h,i),h.map,i,h.initialRevision,h.preset))}catch(e){if(!["WEATHER_TEMPERATURE","WEATHER_RANGE","SOIL_TEMPERATURE"].includes(e.message))throw e;rejected={window:i+1,hour:i*3,error:e.message,temperatures:ww(h,i).map(v=>v.hours.map(q=>({before:q.before,after:q.after}))),violations:rejection(ww(h,i))};break}}return {preset:h.preset,accepted:valid.length,rejected,valid}});
test("native full seven-day coverage",()=>{for(const h of trials){assert.equal(h.windows.length,56);assert.equal(h.windows.flatMap(w=>w.intervals).length,10080);assert.equal(h.weather.flatMap(t=>t.windows.flatMap(w=>w.hours.flatMap(q=>q.radiation))).length,30240);assert.equal(h.windows.at(-1).intervals.at(-1).end,604800000000)}});
test("native seven-day cap cannot be bypassed",()=>assert.throws(()=>trial("temperate",171),/F04_LIMIT/));
test("same six native cells and independent weather",()=>{assert.deepEqual(trials[0].map,trials[1].map);for(const h of trials)assert.deepEqual(h.weather.flatMap(t=>t.ids),h.map.ids)});
test("no duplicate precipitation at any native interval",()=>{for(const h of trials)for(const w of h.windows)for(const q of w.intervals){assert.equal(q.nativeRainM3,0);assert.equal(q.inputAfter,q.inputBefore+q.totalRainM3)}});
test("valid contiguous prefix, no extrapolation",()=>{for(const p of plans){assert.ok(p.accepted>=8&&p.accepted<=56);if(p.rejected)assert.equal(p.rejected.hour,p.accepted*3);else assert.equal(p.accepted,56)}});
if(thermal){
 test("fixed traces retain actual out-of-range forcing",()=>{
  assert.deepEqual(plans.map(p=>[p.preset,p.accepted]),[["temperate",21],["humid",32]]);
  assert.ok(plans[0].rejected.violations.some(v=>v.channel==="surface-proxy"&&v.meanC<10));
  assert.ok(plans[1].rejected.violations.some(v=>v.channel==="surface-proxy"&&v.maxC>30));
 });
 test("diagnostic temperature stays intact and only consumed temperature is range checked",()=>{
  const h=trials[1],i=23,original=ww(h,i),land=original[0],aquatic=original[1];
  assert.throws(()=>old.derive(h.windows[i],original,h.map,i,h.initialRevision,h.preset),/WEATHER_TEMPERATURE/);
  const d=adapter.derive(h.windows[i],original,h.map,i,h.initialRevision,h.preset);
  const surfaceSamples=land.hours.flatMap(h=>[h.before[0].surfaceK,h.after[0].surfaceK]);
  assert.ok(Math.max(...surfaceSamples)>303.15);
  assert.ok(Math.abs(d.weatherResults[0].surfaceC[0]-(sum(surfaceSamples)/6-273.15))<1e-12);
  const outOfRange=copy(land);outOfRange.hours[0].before[0].airK=280;
  assert.throws(()=>weather.derive(outOfRange,land.ids,i*10800,h.preset,"land"),/WEATHER_TEMPERATURE/);
  const malformed=copy(land);malformed.hours[0].before[0].surfaceK=null;
  assert.throws(()=>weather.derive(malformed,land.ids,i*10800,h.preset,"land"),/WEATHER_TEMPERATURE/);
  const badSoil=copy(original);badSoil[0].hours[0].before[0].soilK=280;
  assert.throws(()=>adapter.derive(h.windows[i],badSoil,h.map,i,h.initialRevision,h.preset),/SOIL_TEMPERATURE/);
  const ignoredAir=copy(aquatic);ignoredAir.hours[0].before[0].airK=310;
  assert.doesNotThrow(()=>weather.derive(ignoredAir,aquatic.ids,i*10800,h.preset,"aquatic"));
 });
 test("legacy and candidate checkpoint versions stay separate",()=>{
  const h=trials[0];
  assert.throws(()=>adapter.open(legacySession.init(h.map,h.initialRevision)),/SESSION/);
  assert.throws(()=>legacySession.open(adapter.init(h.map,h.initialRevision)),/SESSION/);
 });
}
const cases=[],profiles=[];
for(let k=0;k<trials.length;k++){
 const h=trials[k],plan=plans[k],n=plan.accepted,limit=Math.min(8,n),seed=old.init(h.map,h.initialRevision,"baseline","refuge",h.preset);
 // Same input and canonical checkpoint. Timing includes serialization inside both implementations.
 const legacy=elapsed(()=>{let s=seed;for(let i=0;i<limit;i++)s=old.step(s,h.windows[i],ww(h,i));return s});
 const fast=elapsed(()=>{const f=adapter.open(adapter.init(h.map,h.initialRevision,"baseline","refuge",h.preset));for(let i=0;i<limit;i++)f.append(h.windows[i],ww(h,i));return f.checkpoint()});
 assert.deepEqual({...fast.value,version:legacy.value.version},legacy.value);
 profiles.push({preset:h.preset,prefix:limit,legacyMs:legacy.ms,incrementalMs:fast.ms,legacyNetworkSteps:limit*(limit+1)+limit,incrementalNetworkSteps:limit,checkpointBytes:bytes(fast.value)});
 for(const c of ["baseline","dark"])for(const r of m.R){
  let f=adapter.open(adapter.init(h.map,h.initialRevision,c,r,h.preset)),mid=null,series=[],runMs=0,restoredMs=0,checkpointSizes=[],peakRSS=0,peakHeap=0;
  let fixation=0;const start=f.metrics();series.push({hour:0,herb:start.herb,pred:start.pred,producerC:start.producerC,totalCNP:start.totalCNP,fixationKg:0,rainMm:Array(6).fill(0),boundaryCNP:start.boundaryCNP,maxDO:Math.max(...start.patches.map(p=>p.oxygenMgL??0))});
  const rain=Array(6).fill(0),half=Math.floor(n/2);
  for(let i=0;i<n;i++){
   const t=performance.now(),d=f.append(h.windows[i],ww(h,i));runMs+=performance.now()-t;
   assert.deepEqual(d,plan.valid[i]);for(let j=0;j<6;j++)rain[j]+=d.rainKgM2[j];const q=f.metrics();
   const ss=mem();peakRSS=Math.max(peakRSS,ss.rss);peakHeap=Math.max(peakHeap,ss.heapUsed);
   if((i+1)%8===0||i+1===half||i+1===n){const z=f.checkpoint();fixation=sum(z.network.patches.map(p=>p.flows.fixation[0]))/1e9;series.push({hour:(i+1)*3,herb:q.herb,pred:q.pred,producerC:q.producerC,totalCNP:q.totalCNP,fixationKg:fixation,rainMm:rain.slice(),boundaryCNP:q.boundaryCNP,maxDO:Math.max(...q.patches.map(p=>p.oxygenMgL??0)),soilEnd:d.soilResult.end});checkpointSizes.push({hour:(i+1)*3,bytes:bytes(z)});if(i+1===half)mid=z}
  }
  const end=f.checkpoint(),verified=elapsed(()=>thermal?adapter.validate(end):old.validate(end));assert.equal(verified.value,true);assert.equal(end.network.tick,n);assert.equal(f.stats().networkSteps,n);
  const restored=elapsed(()=>{const z=adapter.open(mid);for(let i=half;i<n;i++)z.append(h.windows[i],ww(h,i));return z.checkpoint()});restoredMs=restored.ms;assert.deepEqual(restored.value,end);
  if(c==="dark")assert.equal(fixation,0);
  if(thermal&&c==="baseline"&&r==="refuge"){
   const legacy=legacySession.open(old.init(h.map,h.initialRevision,c,r,h.preset));
   const candidate=adapter.open(adapter.init(h.map,h.initialRevision,c,r,h.preset));
   for(let i=0;i<Math.min(n,h.preset==="temperate"?21:23);i++){
    assert.deepEqual(candidate.append(h.windows[i],ww(h,i)),legacy.append(h.windows[i],ww(h,i)));
   }
   assert.deepEqual(candidate.checkpoint().network,legacy.checkpoint().network);
  }
  if(plan.rejected){const saved=f.checkpoint();assert.throws(()=>f.append(h.windows[n],ww(h,n)));assert.deepEqual(f.checkpoint(),saved)}
  else assert.throws(()=>f.append(h.windows.at(-1),ww(h,55)),/F04_LIMIT/);
  cases.push({preset:h.preset,c,r,accepted:n,rejected:plan.rejected,series,runMs,restoreMs:restoredMs,fullValidationMs:verified.ms,checkpointSizes,peakRSS,peakHeap,stats:f.stats()});
  console.log("CASE",h.preset,c,r,n,runMs,restoredMs)
 }
}
test("all eight exact independent validation and restart",()=>assert.equal(cases.length,8));
test("private session copies incoming and outgoing objects",()=>{const h=trials[0],seed=adapter.init(h.map,h.initialRevision),f=adapter.open(seed),w=copy(h.windows[0]),v=copy(ww(h,0));f.append(w,v);const snap=f.checkpoint(),saved=copy(snap);w.intervals[0].cells[0].rain+=1;v[0].hours[0].radiation[0].cells[0].rainKgM2+=1;seed.map.ids[0]="bad";snap.network.tick=99;assert.deepEqual(f.checkpoint(),saved)});
test("append atomic on malformed, repeated or discontinuous input",()=>{const h=trials[0],f=adapter.open(adapter.init(h.map,h.initialRevision));f.append(h.windows[0],ww(h,0));const saved=f.checkpoint(),stats=f.stats(),w=copy(h.windows[1]);w.intervals[0].cells[4].initial+=100;w.intervals[0].cells[4].injectedInitial+=100;w.intervals[0].cells[4].end+=100;assert.throws(()=>f.append(w,ww(h,1)));assert.throws(()=>f.append(h.windows[0],ww(h,0)));assert.deepEqual(f.checkpoint(),saved);assert.deepEqual(f.stats(),stats)});
test("untrusted checkpoint full replay rejects changed source/state",()=>{const h=trials[0],f=adapter.open(adapter.init(h.map,h.initialRevision));f.append(h.windows[0],ww(h,0));let z=f.checkpoint();z.windows[0].result.rainM3[0]++;assert.throws(()=>adapter.open(z));z=f.checkpoint();z.network=m.step(m.init("dark","refuge",true),[0,0]);assert.throws(()=>adapter.open(z))});
test("legacy prefix state byte-equivalent",()=>assert.ok(profiles.every(x=>x.prefix===8)));
const transport=trials.map((h,k)=>{const windows=h.windows.map((w,i)=>{let gross=[0,0],reverse=[0,0],logs=[0,0],subPpm=[0,0];for(const q of w.intervals)for(let j=0;j<2;j++){const b=q.cells[1+j*2],l=q.links[j],s=b.initial+b.rain+b.up+b.in,f=s?Math.min(1,l.gross/s):0;assert.ok(f>=0&&f<=1);gross[j]+=l.gross;reverse[j]+=l.reverse;logs[j]+=Math.log1p(-f);if(f>0&&f<1e-6)subPpm[j]++}return {hour:(i+1)*3,gross,reverse,realPpm:logs.map(x=>-Math.expm1(x)*1e6),oldPpm:i<plans[k].accepted?plans[k].valid[i].rates:null,subPpm}});return {preset:h.preset,windows,gross:windows.reduce((a,w)=>a.map((x,j)=>x+w.gross[j]),[0,0]),reverse:windows.reduce((a,w)=>a.map((x,j)=>x+w.reverse[j]),[0,0]),subPpm:windows.reduce((a,w)=>a.map((x,j)=>x+w.subPpm[j]),[0,0]),positiveLostWindows:windows.filter(w=>w.oldPpm&&w.realPpm.some((v,i)=>v>0&&w.oldPpm[i]===0)).length}});
const report={version:thermal?"F08-thermal-043":"F08-longrun-042",tests,summary:{nativeHydroIntervals:20160,nativeWeatherCellIntervals:120960,nativeWaterTransactions:40320,cases:8,acceptedSteps:sum(cases.map(x=>x.accepted)),restarts:8},plans:plans.map(({preset,accepted,rejected})=>({preset,accepted,rejected})),profiles,cases,transport,native:trials.map(h=>({preset:h.preset,map:h.map,nativeMs:h.nativeMs,initialDigest:h.initialDigest,finalDigest:h.finalDigest,finalNativeWaterM3:h.finalNativeWaterM3,weather:h.weather.map(({ids,maxWaterResidualKg,maxEnergyResidualJ})=>({ids,maxWaterResidualKg,maxEnergyResidualJ}))}))};
fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(report));if(!reuseNative)for(const h of trials)fs.writeFileSync(trialFile(h.preset),JSON.stringify(h));
console.log(JSON.stringify({...report,cases:cases.map(({series,...x})=>({...x,final:series.at(-1)})),transport:transport.map(({windows,...x})=>({...x,last:windows.at(-1),maxRealPpm:Math.max(...windows.flatMap(w=>w.realPpm))}))}));
