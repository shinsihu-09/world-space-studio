import assert from 'node:assert/strict';
import fs from 'node:fs';
import {adapter} from './adapter.mjs';
import {weather} from './weather.mjs';
import {model as m} from './model.mjs';
import {adapter as oldAdapter} from '../e-f08-hydro/adapter.mjs';
import {model as old} from '../e-f08-hydro/model.mjs';
import {nativeTrial} from '../e-f08-hydro/native-audit.mjs';
import {weatherTrial} from './native-weather.mjs';
const tests=[],test=(n,f)=>{f();tests.push(n)},copy=x=>JSON.parse(JSON.stringify(x)),norm=s=>({...s,version:old.V});
const hydro=nativeTrial(true,8),trials=[weatherTrial("temperate",24),weatherTrial("humid",24)],cold=weatherTrial("cold",3);
test("native 24h water and weather records",()=>{assert.equal(hydro.windows.length,8);assert.equal(hydro.windows.flatMap(w=>w.intervals).length,1440);for(const t of trials){assert.equal(t.windows.length,8);assert.equal(t.windows.flatMap(w=>w.hours.flatMap(h=>h.radiation)).length,1440);assert.equal(t.final.seconds,86400)}});
test("null forcing exact 038 regression",()=>{for(const c of old.C)for(const r of old.R)for(const b of [false,true]){let a=m.init(c,r,b),z=old.init(c,r,b);for(let i=0;i<2;i++){a=m.step(a);z=old.step(z);assert.deepEqual(norm(a),z)}}});
test("real daylight and night coverage",()=>{for(const t of trials){const r=t.windows.map((w,i)=>weather.derive(w,t.ids,i*10800,t.preset));assert.ok(r.some(x=>x.light.some(v=>v>0)));assert.ok(r.some(x=>x.light.every(v=>v===0)))}});
test("native radiation independent sum",()=>{for(const t of trials)for(const [i,w] of t.windows.entries()){const r=weather.derive(w,t.ids,i*10800,t.preset);for(let j=0;j<2;j++){const n=w.hours.flatMap(h=>h.radiation).reduce((a,q)=>a+q.cells[j].incomingJm2,0);assert.equal(n,r.incomingJm2[j]);assert.equal(n/(10800*1361*.7),r.light[j])}}});
test("cold out of model range rejected",()=>assert.throws(()=>weather.derive(cold.windows[0],cold.ids,0,cold.preset),/WEATHER_TEMPERATURE/));
test("missing radiation and wrong units rejected",()=>{let w=copy(trials[0].windows[0]);w.hours[0].radiation.pop();assert.throws(()=>weather.derive(w,w.ids,0,w.preset));w=copy(trials[0].windows[0]);w.hours[0].radiation[0].cells[0].incomingJm2=1e12;assert.throws(()=>weather.derive(w,w.ids,0,w.preset))});
test("wrong source, cell and time rejected",()=>{for(const k of ["source","cell","time"]){const w=copy(trials[0].windows[0]);if(k==="source")w.source="bad";if(k==="cell")w.hours[0].radiation[0].cells[0].id="bad";if(k==="time")w.hours[0].radiation[0].seconds++;assert.throws(()=>weather.derive(w,trials[0].ids,0,"temperate"))}});
test("hourly temperature continuity rejected",()=>{const w=copy(trials[0].windows[0]);w.hours[1].before[0].airK+=.1;assert.throws(()=>weather.derive(w,w.ids,0,w.preset),/WEATHER_CONTINUITY/)});
test("window temperature continuity rejected",()=>{const t=trials[0],s=adapter.step(adapter.init(hydro.map,hydro.initialRevision,"baseline","refuge",t.ids,t.preset),hydro.windows[0],t.windows[0]),w=copy(t.windows[1]);w.hours[0].before[0].airK+=.1;assert.throws(()=>adapter.step(s,hydro.windows[1],w),/WEATHER_WINDOW_CONTINUITY/)});
test("temperature changes actual maintenance",()=>{const a=m.init(),force=(tempC)=>Array.from({length:6},()=>({tempC,light:0})),x=m.step(a,[0,0],force(15)),y=m.step(a,[0,0],force(25));assert.ok(y.patches[0].maintenance.demand[0]>x.patches[0].maintenance.demand[0])});
test("light changes actual fixation, dark overrides",()=>{const force=light=>Array.from({length:6},()=>({tempC:20,light})),a=m.init(),x=m.step(a,[0,0],force(0)),y=m.step(a,[0,0],force(1));assert.ok(x.patches.every(p=>p.flows.fixation[0]===0));assert.ok(y.patches.some(p=>p.flows.fixation[0]>0));assert.ok(m.step(m.init("dark"),[0,0],force(1)).patches.every(p=>p.flows.fixation[0]===0))});
test("direct out-of-range forcing rejected",()=>assert.throws(()=>m.step(m.init(),[0,0],Array.from({length:6},()=>({tempC:5,light:0})))));
const cases=[];for(const t of trials)for(const c of ["baseline","dark"])for(const r of m.R){
 let s=adapter.init(hydro.map,hydro.initialRevision,c,r,t.ids,t.preset),b=oldAdapter.init(hydro.map,hydro.initialRevision,c,r),mid,series=[];
 const snapshot=(hour,forcing)=>({hour,forcing,actual:m.metrics(s.network),fixed:old.metrics(b.network),fixationKg:s.network.patches.reduce((a,p)=>a+p.flows.fixation[0],0)/1e9,fixedFixationKg:b.network.patches.reduce((a,p)=>a+p.flows.fixation[0],0)/1e9,maintenanceMg:s.network.patches.reduce((a,p)=>a+p.maintenance.demand[0]+p.maintenance.demand[1],0)/1000,fixedMaintenanceMg:b.network.patches.reduce((a,p)=>a+p.maintenance.demand[0]+p.maintenance.demand[1],0)/1000});
 series.push(snapshot(0,null));
 for(let i=0;i<8;i++){const input=s,w=hydro.windows[i],ww=t.windows[i],before=JSON.stringify([input,w,ww]);s=adapter.step(input,w,ww);assert.equal(JSON.stringify([input,w,ww]),before);b=oldAdapter.step(b,w);assert.deepEqual(s.windows.at(-1).result,b.windows.at(-1).result);series.push(snapshot((i+1)*3,s.windows.at(-1).weatherResult));if(i===3)mid=JSON.stringify(s)}
 let z=JSON.parse(mid);adapter.validate(z);for(let i=4;i<8;i++)z=adapter.step(z,hydro.windows[i],t.windows[i]);assert.deepEqual(z,s);if(c==="dark")assert.equal(series.at(-1).fixationKg,0);cases.push({preset:t.preset,c,r,series})
}
test("all exact joint restart and dark constraint",()=>assert.equal(cases.length,8));
test("stored weather derivation corruption rejected",()=>{const t=trials[0],s=adapter.step(adapter.init(hydro.map,hydro.initialRevision,"baseline","refuge",t.ids,t.preset),hydro.windows[0],t.windows[0]);s.windows[0].weatherResult.light[0]+=.1;assert.throws(()=>adapter.validate(s))});
const report={version:adapter.V,tests,summary:{nativeHydroIntervals:1440,nativeWeatherIntervals:3060,cases:cases.length,coupledSteps:64,replaySteps:32,hydroOnlyComparatorSteps:64,nullRegressionSteps:64,restarts:8},hydro,trials,cold,cases};
fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(report));console.log(JSON.stringify({version:report.version,tests,summary:report.summary,weather:trials.map(t=>({preset:t.preset,ids:t.ids,windows:t.windows.map((w,i)=>weather.derive(w,t.ids,i*10800,t.preset)),maxHourlyWaterResidualKg:t.maxHourlyWaterResidualKg,maxHourlyEnergyResidualJ:t.maxHourlyEnergyResidualJ})),selected:cases.map(c=>({preset:c.preset,c:c.c,r:c.r,series:c.series.map(d=>({hour:d.hour,fixationKg:d.fixationKg,fixedFixationKg:d.fixedFixationKg,maintenanceMg:d.maintenanceMg,fixedMaintenanceMg:d.fixedMaintenanceMg,herb:d.actual.herb,pred:d.actual.pred}))}))}));
