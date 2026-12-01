import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {capillaryStep} from './e-f05-capillary.js';
import {orderedStep} from './e-f05-capillary-ordered.js';
const out='e-f05-numerics-evidence';await mkdir(out,{recursive:true});
const prior=JSON.parse(await readFile('e-f05-capillary-diagnostic/report.json','utf8')),p=prior.mappedProfile.profile;
const lines=(await readFile('e-f05-capillary-diagnostic/hourly.csv','utf8')).trim().split(/\r?\n/),head=lines.shift().split(',');
const data=lines.map(l=>Object.fromEntries(l.split(',').map((v,i)=>[head[i],i?Number(v):v])));
assert.equal(data.length,1392);
const sum=a=>a.reduce((s,x)=>s+x,0),stock=s=>s.surface+s.ground+sum(s.layers),close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
let seed=20261202;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
let unitResidual=0;
for(let i=0;i<10000;i++){const old={surface:rand()*10,ground:rand()*100,layers:p.map(x=>rand()*x.sat*x.thicknessMm)},f={rainMm:rand()*5,demandMm:rand()*2,cover:rand(),dtHours:[1/60,1/12,1][i%3]};
 assert.deepEqual(orderedStep(old,p,f,'forward'),capillaryStep(old,p,f));
 for(const order of ['reverse','symmetric']){const z=orderedStep(old,p,f,order);assert.deepEqual(z,orderedStep(old,p,f,order));assert.ok(close(stock(z),stock(old)+f.rainMm-z.evap-z.transp-z.runoff-z.baseflow));unitResidual=Math.max(unitResidual,Math.abs(z.residual));}
}
assert.throws(()=>orderedStep({surface:0,ground:0,layers:[0,0,0]},p,{rainMm:0,demandMm:0,cover:0,dtHours:1},'bad'),/ORDER_INPUT/);
const runs=[];
for(const order of ['forward','reverse','symmetric'])for(const seconds of [60,30,15,5]){
 const n=3600/seconds,dt=seconds/3600,t0=performance.now(),series=[],right=[],tot={rain:0,et:0,runoff:0,baseflow:0},segments=[];let maxResidual=0,offset=0;
 for(const seg of prior.applicability.filter(s=>s.compatible)){let s={surface:0,ground:0,layers:seg.initial.map((v,i)=>v*p[i].thicknessMm)},initial=stock(s),acc={rain:0,et:0,runoff:0,baseflow:0};
 for(let h=0;h<seg.hours;h++){const row=data[offset++],av=[0,0,0],rv=[0,0,0];assert.equal(Date.parse(row.endUtc),Date.parse(seg.start)+(h+1)*3600000);
 for(let j=0;j<n;j++){const old=s;s=orderedStep(s,p,{rainMm:row.rainMm/n,demandMm:row.petMm/n,cover:.65,dtHours:dt},order);
 for(let i=0;i<3;i++){av[i]+=(old.layers[i]+s.layers[i])/2/p[i].thicknessMm/n;rv[i]+=s.layers[i]/p[i].thicknessMm/n;}
 acc.rain+=row.rainMm/n;acc.et+=s.evap+s.transp;acc.runoff+=s.runoff;acc.baseflow+=s.baseflow;maxResidual=Math.max(maxResidual,Math.abs(s.residual));}
 series.push(av);right.push(rv);}
 const expected=initial+acc.rain-acc.et-acc.runoff-acc.baseflow;assert.ok(close(stock(s),expected));segments.push({start:seg.start,residual:stock(s)-expected});for(const key of Object.keys(tot))tot[key]+=acc[key];}
 assert.equal(offset,data.length);
 runs.push({order,seconds,steps:offset*n,elapsedMs:performance.now()-t0,maxResidual,segments,tot,series,right});
}
const metric=(x,y)=>[0,1,2].map(i=>Math.sqrt(sum(x.map((r,j)=>(r[i]-y[j][i])**2))/x.length));
const lookup=(order,seconds)=>runs.find(r=>r.order===order&&r.seconds===seconds);
const reference=lookup('forward',5),old=data.map(r=>[r.retention5,r.retention20,r.retention50]),observed=data.map(r=>[r.obs5,r.obs20,r.obs50]);
const reproduced=metric(lookup('forward',60).right,old);assert.ok(reproduced.every(x=>x<1e-12),'baseline replay');
const results=runs.map(r=>({order:r.order,seconds:r.seconds,steps:r.steps,elapsedMs:r.elapsedMs,maxResidual:r.maxResidual,segments:r.segments,tot:r.tot,rmseVsReference:metric(r.series,reference.series),rmseVsObserved:metric(r.series,observed)}));
const orderGap=[60,30,15,5].map(seconds=>({seconds,forwardReverse:metric(lookup('forward',seconds).series,lookup('reverse',seconds).series),forwardSymmetric:metric(lookup('forward',seconds).series,lookup('symmetric',seconds).series)}));
const gates={reference15s:Math.max(...results.find(r=>r.order==='forward'&&r.seconds===15).rmseVsReference)<=.0005,forward60s:Math.max(...results.find(r=>r.order==='forward'&&r.seconds===60).rmseVsReference)<=.001,order60s:Math.max(...orderGap[0].forwardReverse)<=.001};
const report={unitCases:10000,unitResidual,hours:data.length,reproduced,reference:'5 second forward, numerical reference only',sampling:'trapezoidal hourly average',results,orderGap,gates,scope:'exposed 2022; not scientific acceptance; no holdout use'};
await writeFile(out+'/report.json',JSON.stringify(report,null,2));console.log('E_F05_NUMERICS',JSON.stringify(report));
