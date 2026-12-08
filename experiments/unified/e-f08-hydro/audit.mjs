import assert from 'node:assert/strict';
import fs from 'node:fs';
import {adapter} from './adapter.mjs';
import {model as network} from './model.mjs';
import {model as previous} from '../e-f08-network/model.mjs';
import {nativeTrial} from './native-audit.mjs';
const tests=[],test=(n,f)=>{f();tests.push(n)},clone=x=>JSON.parse(JSON.stringify(x)),normalize=s=>({...s,version:previous.V});
const wet=nativeTrial(true,2),dry=nativeTrial(false,1);
test("native pinned wet and dry input intervals",()=>{assert.equal(wet.cells,96);assert.equal(wet.windows.flatMap(w=>w.intervals).length,360);assert.equal(dry.windows[0].intervals.length,180);assert.equal(dry.finalNativeWaterM3,0)});
test("wet actual gross flow positive and dry exactly zero",()=>{const q=wet.windows.map((w,i)=>adapter.derive(w,wet.map,i*180*adapter.DT,wet.initialRevision+i*180));assert.ok(q.some(r=>r.grossM3.some(x=>x>0)));assert.deepEqual(adapter.derive(dry.windows[0],dry.map,0,dry.initialRevision).rates,[0,0])});
test("fixed prior exact regression",()=>{for(const c of previous.C)for(const r of previous.R)for(const connected of [true,false]){let a=network.init(c,r,connected),b=previous.init(c,r,connected);for(let t=0;t<2;t++){a=network.step(a);b=previous.step(b);assert.deepEqual(normalize(a),b)}}});
test("zero driver exactly zero boundary transfer",()=>{const s=adapter.step(adapter.init(dry.map,dry.initialRevision),dry.windows[0]);assert.deepEqual(network.metrics(s.network).boundaryCNP,[0,0,0])});
test("partial window rejected",()=>{const w=clone(wet.windows[0]);w.intervals.pop();assert.throws(()=>adapter.step(adapter.init(wet.map,wet.initialRevision),w))});
test("wrong revision and repeated window rejected",()=>{const s=adapter.init(wet.map,wet.initialRevision),w=clone(wet.windows[0]);w.intervals[0].revision++;assert.throws(()=>adapter.step(s,w));assert.throws(()=>adapter.step(adapter.step(s,wet.windows[0]),wet.windows[0]))});
test("wrong direction and source rejected",()=>{let w=clone(wet.windows[0]);w.intervals[0].links[0].from="bad";assert.throws(()=>adapter.step(adapter.init(wet.map,wet.initialRevision),w));w=clone(wet.windows[0]);w.source="bad";assert.throws(()=>adapter.step(adapter.init(wet.map,wet.initialRevision),w))});
test("water balance and gross tampering rejected",()=>{let w=clone(wet.windows[0]);w.intervals[0].links[0].donor.end+=100;assert.throws(()=>adapter.step(adapter.init(wet.map,wet.initialRevision),w));w=clone(wet.windows[0]);w.intervals[0].links[0].gross+=1e20;assert.throws(()=>adapter.step(adapter.init(wet.map,wet.initialRevision),w))});
test("stored derivation tampering rejected",()=>{const s=adapter.step(adapter.init(wet.map,wet.initialRevision),wet.windows[0]);s.windows[0].result.rates[0]++;assert.throws(()=>adapter.validate(s))});
test("max boundary request limited by donor budget",()=>{const s=network.step(network.init(),[1000000,1000000]);assert.ok(network.validate(s))});
test("invalid rate rejected",()=>assert.throws(()=>network.step(network.init(),[1000001,0])));
const cases=[];for(const trial of [wet,dry])for(const c of ["baseline","nutrient-gradient"])for(const r of network.R){
 let s=adapter.init(trial.map,trial.initialRevision,c,r),b=previous.init(c,r,true),series=[{hour:0,rates:[0,0],grossM3:[0,0],reverseM3:[0,0],maxResidualM3:0,actual:network.metrics(s.network),fixed:previous.metrics(b)}],mid;
 for(let i=0;i<trial.windows.length;i++){const w=trial.windows[i],before=JSON.stringify(s);s=adapter.step(s,w);assert.equal(before,JSON.stringify(JSON.parse(before)));b=previous.step(b);const d=s.windows.at(-1).result;series.push({hour:(i+1)*3,...d,actual:network.metrics(s.network),fixed:previous.metrics(b)});if(i===0)mid=JSON.stringify(s)}
 let z=JSON.parse(mid);adapter.validate(z);for(let i=1;i<trial.windows.length;i++)z=adapter.step(z,trial.windows[i]);assert.deepEqual(z,s);cases.push({wet:trial.wet,c,r,series});
}
test("all sessions exact checkpoint replay",()=>assert.equal(cases.length,8));
const report={version:adapter.V,source:adapter.PIN,tests,summary:{nativeIntervals:540,nativeWindows:3,cases:cases.length,coupledSteps:cases.reduce((a,c)=>a+c.series.length-1,0),fixedRegressionSteps:64,restarts:cases.length},native:[wet,dry],cases};
fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(report));console.log(JSON.stringify({version:report.version,tests,summary:report.summary,windows:[wet,dry].map(t=>({wet:t.wet,map:t.map,cells:t.cells,edges:t.edges,waterM3:t.finalNativeWaterM3,derived:t.windows.map((w,i)=>adapter.derive(w,t.map,i*180*adapter.DT,t.initialRevision+i*180))})),selected:cases.filter(x=>x.c==="baseline"&&x.r==="refuge").map(x=>({wet:x.wet,series:x.series.map(d=>({hour:d.hour,rates:d.rates,grossM3:d.grossM3,actual:d.actual.boundaryCNP,fixed:d.fixed.boundaryCNP}))}))}));
