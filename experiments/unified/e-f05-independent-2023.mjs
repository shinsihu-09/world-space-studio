// NOAA USCRN independent station test; fixed illustrative layer geometry, no fitting.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {allocateStressET} from './e-f05-et-stress.js';
import {capillaryStep as retentionStep,CAPILLARY_CONTRACT} from './e-f05-capillary.js';
const OUT='e-f05-independent-2023';await mkdir(OUT,{recursive:true});
const path='pinned-observation/',sha=b=>createHash('sha256').update(b).digest('hex');
const meta=JSON.parse(await readFile(path+'source-metadata.json','utf8'));
for(const name of ['crn-hourly.txt','crn-readme.txt']){
 const b=await readFile(path+name);assert.equal(sha(b),meta[name].sha256);assert.equal(b.length,meta[name].bytes);
}
const dataPath='e-f05-retention-data/',sourceMeta=JSON.parse(await readFile(dataPath+'sources.json','utf8')),profileDoc=JSON.parse(await readFile(dataPath+'profile.json','utf8')),profile=profileDoc.profile;
const fresh=await readFile(dataPath+'crn-hourly-2023.txt');assert.equal(sha(fresh),sourceMeta['crn-hourly-2023.txt'].sha256);
const raw=fresh.toString('utf8').trim().split(/\r?\n/);
const readme=await readFile(path+'crn-readme.txt','utf8');
for(const key of ['P_CALC','SOLARAD','SOIL_MOISTURE_5','SOIL_MOISTURE_20','SOIL_MOISTURE_50'])assert.ok(readme.includes(key),key);
const H=3600000,D=24*H,start=Date.UTC(2023,7,1),end=Date.UTC(2023,9,1),N=(end-start)/H;
assert.equal(N,1464);
const selected=new Map(),depths=[5,10,20,50,100];
for(const line of raw){
 const a=line.trim().split(/\s+/);assert.equal(a.length,38);
 const s=a[1],t=a[2],ms=Date.UTC(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8),+t.slice(0,2),+t.slice(2,4));
 if(ms<start||ms>end)continue;
 assert.ok(!selected.has(ms),'duplicate time');
 selected.set(ms,{ms,station:a[0],version:a[5],lon:+a[6],lat:+a[7],temp:+a[9],max:+a[10],min:+a[11],rain:+a[12],solar:+a[13],solarFlag:a[14],rh:+a[26],rhFlag:a[27],vwc:a.slice(28,33).map(Number),soilTemp:a.slice(33,38).map(Number)});
}
const valid=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
const obs=[],bad=[];
for(let i=0;i<=N;i++){
 const x=selected.get(start+i*H);
 if(!x){bad.push({ms:start+i*H,error:'missing timestamp'});continue;}
 const errors=[];
 if(!x.vwc.every(v=>valid(v,0,1)))errors.push('VWC');
 if(!x.soilTemp.every(v=>valid(v,0,70)))errors.push('soil temperature or freeze');
 if(i&&(!valid(x.rain,0,1000)||!valid(x.solar,0,1500)||x.solarFlag!=='0'||!valid(x.rh,0,100)||x.rhFlag!=='0'||!valid(x.min,-50,60)||!valid(x.max,-50,65)||x.max<x.min||!valid(x.temp,-50,65)))errors.push('forcing or flags');
 if(errors.length)bad.push({date:new Date(x.ms).toISOString(),errors});
 obs.push(x);
}
const qc={station:'NC Durham 11 W',start:new Date(start).toISOString(),end:new Date(end).toISOString(),expectedHours:N,actualRecords:obs.length,invalid:bad,rawSHA256:sourceMeta['crn-hourly-2023.txt'].sha256,readmeSHA256:meta['crn-readme.txt'].sha256,depthsCm:depths,source:sourceMeta['crn-hourly-2023.txt'].url,scope:'hour ending UTC; measured point VWC and temperature, hourly weather forcing'};
await writeFile(OUT+'/quality.json',JSON.stringify(qc,null,2));
assert.equal(obs.length,N+1,'all timestamps required for segmentation');
assert.equal(new Set(obs.map(x=>[x.station,x.lon,x.lat].join(','))).size,1);
assert.equal(obs[0].lon,-79.09);assert.equal(obs[0].lat,35.97);
const sum=a=>a.reduce((s,x)=>s+x,0),close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const badMs=new Set(bad.map(x=>x.ms??Date.parse(x.date)));
const segments=[];let seg=null;const excludedDays=[];
for(let t=start;t<end;t+=D){
 const rows=Array.from({length:25},(_,i)=>selected.get(t+i*H));
 const ok=rows.every((x,i)=>x&&!badMs.has(t+i*H));
 if(!ok){excludedDays.push(new Date(t).toISOString().slice(0,10));seg=null;continue;}
 if(!seg){seg={start:t,end:t+D};segments.push(seg);}else seg.end=t+D;
}
assert.ok(segments.length>0);
const continuousQualityPass=bad.length===0;
const allQc={...qc,continuousQualityPass,excludedDays,segments:segments.map(x=>({start:new Date(x.start).toISOString(),end:new Date(x.end).toISOString(),hours:(x.end-x.start)/H})),scope:'strict continuous gate preserved; separate complete-day segments only, no imputation'};
await writeFile(OUT+'/quality.json',JSON.stringify(allQc,null,2));
async function runSegment({start,end}){
 const N=(end-start)/H,obs=Array.from({length:N+1},(_,i)=>selected.get(start+i*H));
 assert.ok(obs.every(x=>x&&!badMs.has(x.ms)));

const thickness=[125,225,300],cap=thickness.map(d=>d*.5),idx=[0,2,3],root=[.6,.3,.1],cover=.65;
const initial=idx.map((j,i)=>obs[0].vwc[j]*thickness[i]);
assert.ok(initial.every((v,i)=>v<=cap[i]));
const et=[];
const rad=Math.PI/180,phi=obs[0].lat*rad;
for(let d=0;d<N/24;d++){
 const rows=obs.slice(1+24*d,1+24*(d+1)),date=new Date(start+d*D);
 const j=1+(date.getTime()-Date.UTC(date.getUTCFullYear(),0,1))/D;
 const dr=1+.033*Math.cos(2*Math.PI*j/365),delta=.409*Math.sin(2*Math.PI*j/365-1.39);
 const ws=Math.acos(Math.max(-1,Math.min(1,-Math.tan(phi)*Math.tan(delta))));
 const ra=24*60/Math.PI*.0820*dr*(ws*Math.sin(phi)*Math.sin(delta)+Math.cos(phi)*Math.cos(delta)*Math.sin(ws));
 const lo=Math.min(...rows.map(x=>x.min)),hi=Math.max(...rows.map(x=>x.max));
 const pet=Math.max(0,.0023*((lo+hi)/2+17.8)*Math.sqrt(hi-lo)*.408*ra),solar=sum(rows.map(x=>x.solar));
 assert.ok(solar>0||pet===0,'no solar distribution');
 for(const x of rows)et.push(solar>0?pet*x.solar/solar:0);
 assert.ok(close(sum(et.slice(-24)),pet));
}
function simulate(stress){
 let w=initial.slice(),surface=0,ground=0,maxResidual=0,totals={rain:0,et:0,runoff:0,baseflow:0,demand:0},out=[];
 const stock=()=>surface+sum(w)+ground;
 for(let h=0;h<N;h++){
  let av=[0,0,0];const p=obs[h+1].rain/60,d=et[h]/60;
  for(let k=0;k<60;k++){
   const before=stock();surface+=p;
   const inf=Math.min(surface,Math.max(0,cap[0]-w[0]),4*(1+.8*cover)*(1-.8*w[0]/cap[0])/60);surface-=inf;w[0]+=inf;
   for(let i=0;i<2;i++){const flow=Math.min(w[i],Math.max(0,cap[i+1]-w[i+1]),[2,1][i]*w[i]/cap[i]/60);w[i]-=flow;w[i+1]+=flow;}
   const drain=Math.min(w[2],.4*w[2]/cap[2]/60);w[2]-=drain;ground+=drain;
   let e,tr;
   if(stress){const z=allocateStressET({surface,layers:w,caps:cap,demand:d,cover,roots:root});surface=z.surface;w=z.layers;e=z.evap;tr=z.tr;}
   else{const target=d*(1-cover),se=Math.min(surface,target);surface-=se;const soil=Math.min(w[0],target-se);w[0]-=soil;e=se+soil;tr=0;for(let i=0;i<3;i++){const z=Math.min(w[i],d*cover*root[i]);w[i]-=z;tr+=z;}}
   const runoff=Math.max(0,surface-1);surface-=runoff;const base=ground*(-Math.expm1(-.05/60));ground-=base;
   const expected=before+p-e-tr-runoff-base,res=stock()-expected;
   assert.ok(close(stock(),expected)&&w.every((x,i)=>valid(x,0,cap[i]+1e-10))&&surface>=0&&ground>=0&&e+tr<=d+1e-10);
   maxResidual=Math.max(maxResidual,Math.abs(res));
   totals.rain+=p;totals.et+=e+tr;totals.runoff+=runoff;totals.baseflow+=base;totals.demand+=d;
   for(let i=0;i<3;i++)av[i]+=w[i]/thickness[i]/60;
  }
  out.push(av);
 }
 const residual=stock()-(sum(initial)+totals.rain-totals.et-totals.runoff-totals.baseflow);
 assert.ok(close(stock(),sum(initial)+totals.rain-totals.et-totals.runoff-totals.baseflow));
 return {out,totals,residual,maxResidual,finalStorageMm:stock()};
}
const fixed=simulate(false),stress=simulate(true);
let state={surface:0,ground:0,layers:initial.slice()},newOut=[],newTotals={rain:0,et:0,runoff:0,baseflow:0,upwardMm:0,downwardMm:0},maxResidual=0;
assert.ok(initial.every((v,i)=>v<=profile[i].sat*profile[i].thicknessMm),'measured initial VWC exceeds mapped saturation, not clipped');
for(let h=0;h<N;h++){const av=[0,0,0];for(let k=0;k<60;k++){
 const a=retentionStep(state,profile,{rainMm:obs[h+1].rain/60,demandMm:et[h]/60,cover,dtHours:1/60});
 state=a;for(const q of a.vertical.slice(0,-1)){newTotals.upwardMm+=Math.max(0,-q);newTotals.downwardMm+=Math.max(0,q);}newTotals.rain+=obs[h+1].rain/60;newTotals.et+=a.evap+a.transp;newTotals.runoff+=a.runoff;newTotals.baseflow+=a.baseflow;maxResidual=Math.max(maxResidual,Math.abs(a.residual));
 for(let i=0;i<3;i++)av[i]+=a.layers[i]/thickness[i]/60;
 }newOut.push(av);}
const final=state.surface+state.ground+sum(state.layers),retResidual=final-(sum(initial)+newTotals.rain-newTotals.et-newTotals.runoff-newTotals.baseflow);assert.ok(close(final,sum(initial)+newTotals.rain-newTotals.et-newTotals.runoff-newTotals.baseflow));
const metric=(a,b)=>{const n=a.length,mean=x=>sum(x)/n,am=mean(a),bm=mean(b),da=a.map(x=>x-am),db=b.map(x=>x-bm),den=sum(da.map(x=>x*x)),dv=sum(db.map(x=>x*x)),ss=sum(a.map((x,i)=>(x-b[i])**2));return {n,rmseVwc:Math.sqrt(ss/n),biasVwc:bm-am,correlation:den&&dv?sum(da.map((x,i)=>x*db[i]))/Math.sqrt(den*dv):null,nse:den?1-ss/den:null};};
const results=idx.map((j,i)=>{const a=obs.slice(1).map(x=>x.vwc[j]),f=fixed.out.map(x=>x[i]),s=stress.out.map(x=>x[i]);return {sensorDepthCm:depths[j],assumedLayerBoundsCm:[0,12.5,35,65].slice(i,i+2),fixed:metric(a,f),stress:metric(a,s),persistence:metric(a,a.map(()=>obs[0].vwc[j])),observedRange:[Math.min(...a),Math.max(...a)]};});
return {start:new Date(start).toISOString(),end:new Date(end).toISOString(),hours:N,results,retention:{totals:newTotals,residualMm:retResidual,maxIntervalResidualMm:maxResidual},fixed:{totals:fixed.totals,residualMm:fixed.residual,maxIntervalResidualMm:fixed.maxResidual},stress:{totals:stress.totals,residualMm:stress.residual,maxIntervalResidualMm:stress.maxResidual},rows:obs.slice(1).map((x,i)=>({date:new Date(x.ms).toISOString(),rain:x.rain,solar:x.solar,rh:x.rh,pet:et[i],obs:x.vwc,fixed:fixed.out[i],stress:stress.out[i],retention:newOut[i],persistence:idx.map(j=>obs[0].vwc[j])}))};
}
const idx=[0,2,3],screen=segments.map(seg=>{const init=selected.get(seg.start).vwc;return {start:new Date(seg.start).toISOString(),end:new Date(seg.end).toISOString(),hours:(seg.end-seg.start)/H,initial:idx.map(j=>init[j]),compatible:idx.every((j,i)=>init[j]<=profile[i].sat&&init[j]<=.5)};});
const pointScreen=idx.map((j,i)=>{const all=segments.flatMap(seg=>Array.from({length:(seg.end-seg.start)/H},(_,k)=>selected.get(seg.start+(k+1)*H).vwc[j])),excess=all.map(v=>Math.max(0,v-profile[i].sat));return {sensorDepthCm:depths[j],mappedSat:profile[i].sat,n:all.length,maxObserved:Math.max(...all),aboveMappedSat:excess.filter(v=>v>1e-12).length,pointVsLayerLowerBoundRMSE:Math.sqrt(sum(excess.map(x=>x*x))/all.length)};});
await writeFile(OUT+'/applicability.json',JSON.stringify({screen,pointScreen,scope:'mapped layer vs point observation; no clipping, no fitting; incompatible initial segments excluded from simulation only, retained in QC'},null,2));
const runs=[];for(let i=0;i<segments.length;i++)if(screen[i].compatible)runs.push(await runSegment(segments[i]));
assert.ok(runs.length>0,'all complete segments incompatible with mapped initial capacity');
const rows=runs.flatMap(x=>x.rows);
assert.equal(rows.length,screen.filter(x=>x.compatible).reduce((a,x)=>a+x.hours,0));
const stats=(a,b)=>{const n=a.length,avg=x=>sum(x)/n,am=avg(a),bm=avg(b),da=a.map(x=>x-am),db=b.map(x=>x-bm),den=sum(da.map(x=>x*x)),dv=sum(db.map(x=>x*x)),ss=sum(a.map((x,i)=>(x-b[i])**2));return {n,rmseVwc:Math.sqrt(ss/n),biasVwc:bm-am,correlation:den&&dv?sum(da.map((x,i)=>x*db[i]))/Math.sqrt(den*dv):null,nse:den?1-ss/den:null};};
const results=[0,2,3].map((j,i)=>{const a=rows.map(x=>x.obs[j]);return {sensorDepthCm:depths[j],assumedLayerBoundsCm:[0,12.5,35,65].slice(i,i+2),fixed:stats(a,rows.map(x=>x.fixed[i])),stress:stats(a,rows.map(x=>x.stress[i])),retention:stats(a,rows.map(x=>x.retention[i])),persistence:stats(a,rows.map(x=>x.persistence[i]))};});
const scientificScreen=results.map(r=>({depth:r.sensorDepthCm,pass:r.retention.rmseVwc<r.persistence.rmseVwc&&r.retention.nse!==null&&r.retention.nse>0}));
const report={...allQc,scientificScreen,allDepthsPass:scientificScreen.every(x=>x.pass),capillaryContract:CAPILLARY_CONTRACT,diagnosticOnly:false,independentPeriod:true,profileSelection:'dominant Enon map component fixed before opening 2023, no fit',lat:obs[0].lat,lon:obs[0].lon,stationId:obs[0].station,versions:[...new Set(obs.map(x=>x.version))],validHours:rows.length,applicability:screen,pointScreen,allCompleteDayHours:(N/24-excludedDays.length)*24,depthGeometry:'illustrative control volumes, not measured profile; point VWC vs modeled layer mean',mappedProfile:profileDoc,oldPorosityAssumed:.5,coverAssumed:.65,initialization:'initial observed VWC at each segment start only, no later assimilation or fitting',unmodeledSensorDepthsCm:[10,100],results,segmentReports:runs.map(({rows,...x})=>x),scope:'segmented diagnostic only; continuous 61-day source gate remains failed if missing; independent temporal test of frozen mapped-only candidate; point soil and discharge gates separate; no native state mutation'};
await writeFile(OUT+'/report.json',JSON.stringify(report,null,2));
const csv=['endUtc,rainMm,solarWm2,RH,petMm,obs5,obs10,obs20,obs50,obs100,fixed5,fixed20,fixed50,stress5,stress20,stress50,retention5,retention20,retention50,persistence5,persistence20,persistence50'];
for(const x of rows)csv.push([x.date,x.rain,x.solar,x.rh,x.pet,...x.obs,...x.fixed,...x.stress,...x.retention,...x.persistence].join(','));
await writeFile(OUT+'/hourly.csv',csv.join('\n')+'\n');
console.log('E_F05_RETENTION_COMPARISON',JSON.stringify({...report,segmentReports:runs.map(({rows,results,...x})=>x)}));
