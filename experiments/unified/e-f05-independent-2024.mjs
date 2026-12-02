// NOAA USCRN independent station test; fixed illustrative layer geometry, no fitting.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {capillaryStep as retentionStep,CAPILLARY_CONTRACT} from './e-f05-capillary.js';
const OUT='e-f05-independent-2024';await mkdir(OUT,{recursive:true});
const path='pinned-observation/',sha=b=>createHash('sha256').update(b).digest('hex');
const meta=JSON.parse(await readFile(path+'source-metadata.json','utf8'));
for(const name of ['crn-hourly.txt','crn-readme.txt']){
 const b=await readFile(path+name);assert.equal(sha(b),meta[name].sha256);assert.equal(b.length,meta[name].bytes);
}
const dataPath='e-f05-retention-data/',sourceMeta=JSON.parse(await readFile(dataPath+'sources.json','utf8')),profileDoc=JSON.parse(await readFile(dataPath+'profile.json','utf8')),profile=profileDoc.profile;
assert.equal(sha(await readFile(dataPath+'profile.json')),'f7498005bd62db5aea5f5a94a3b8f0e18a3763e40768666ee77abb1a035ec324');
const values=[[.05446666666666667,.21413333333333331,.3972327044025157],[.084,.23018518518518516,.3791754018169113],[.18,.3066666666666667,.40125786163522015]];
const hybrid=profile.map((p,i)=>({thicknessMm:p.thicknessMm,root:p.root,ksatMmH:p.ksatMmH,wp:values[i][0],fc:values[i][1],sat:values[i][2]}));
assert.ok(hybrid.every(p=>p.wp<p.fc&&p.fc<p.sat&&p.sat<1));
const profiles={mapped:profile,hybrid};
await writeFile(OUT+'/frozen-profile.json',JSON.stringify({profiles,source:'E-F05-027 audited 15 cores; frozen in E-F05-028 before data retrieval',auditArchiveSha256:'bbb2ca80d1561ce9493a4fbeafcc8261928df75c4b8b0d72a09882df48b3d94c',scope:'WP/FC measured aggregation, SAT estimated total porosity, Ksat mapped, not a fully measured profile'},null,2));
const fresh=await readFile(dataPath+'crn-hourly-2024.txt');assert.equal(sha(fresh),sourceMeta['crn-hourly-2024.txt'].sha256);
const raw=fresh.toString('utf8').trim().split(/\r?\n/);
const readme=await readFile(path+'crn-readme.txt','utf8');
for(const key of ['P_CALC','SOLARAD','SOIL_MOISTURE_5','SOIL_MOISTURE_20','SOIL_MOISTURE_50'])assert.ok(readme.includes(key),key);
const H=3600000,D=24*H,start=Date.UTC(2024,7,1),end=Date.UTC(2024,9,1),N=(end-start)/H;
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
const qc={station:'NC Durham 11 W',start:new Date(start).toISOString(),end:new Date(end).toISOString(),expectedHours:N,actualRecords:obs.length,invalid:bad,rawSHA256:sourceMeta['crn-hourly-2024.txt'].sha256,readmeSHA256:meta['crn-readme.txt'].sha256,depthsCm:depths,source:sourceMeta['crn-hourly-2024.txt'].url,scope:'hour ending UTC; measured point VWC and temperature, hourly weather forcing'};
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
async function runSegment({start,end},p){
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
let state={surface:0,ground:0,layers:initial.slice()},out=[],totals={rain:0,et:0,runoff:0,baseflow:0,upwardMm:0,downwardMm:0},maxResidual=0;
assert.ok(initial.every((v,i)=>v<=p[i].sat*p[i].thicknessMm));
for(let h=0;h<N;h++){const av=[0,0,0];for(let k=0;k<60;k++){
 const a=retentionStep(state,p,{rainMm:obs[h+1].rain/60,demandMm:et[h]/60,cover,dtHours:1/60});
 state=a;for(const q of a.vertical.slice(0,-1)){totals.upwardMm+=Math.max(0,-q);totals.downwardMm+=Math.max(0,q);}
 totals.rain+=obs[h+1].rain/60;totals.et+=a.evap+a.transp;totals.runoff+=a.runoff;totals.baseflow+=a.baseflow;maxResidual=Math.max(maxResidual,Math.abs(a.residual));
 for(let i=0;i<3;i++)av[i]+=a.layers[i]/thickness[i]/60;
 }out.push(av);}
const final=state.surface+state.ground+sum(state.layers),expected=sum(initial)+totals.rain-totals.et-totals.runoff-totals.baseflow;
assert.ok(close(final,expected));return {totals,residualMm:final-expected,maxIntervalResidualMm:maxResidual,steps:N*60,rows:obs.slice(1).map((x,i)=>({date:new Date(x.ms).toISOString(),rain:x.rain,pet:et[i],obs:idx.map(j=>x.vwc[j]),pred:out[i],persistence:idx.map(j=>obs[0].vwc[j])}))};
}
const idx=[0,2,3],screen=segments.map(seg=>{const initial=idx.map(j=>selected.get(seg.start).vwc[j]);return {start:new Date(seg.start).toISOString(),end:new Date(seg.end).toISOString(),hours:(seg.end-seg.start)/H,initial,compatibility:Object.fromEntries(Object.entries(profiles).map(([name,p])=>[name,initial.every((v,i)=>v>=0&&v<=p[i].sat)]))};});
const common=screen.map(x=>Object.values(x.compatibility).every(Boolean));
const pointScreen=Object.fromEntries(Object.entries(profiles).map(([name,p])=>[name,idx.map((j,i)=>{const all=segments.flatMap(seg=>Array.from({length:(seg.end-seg.start)/H},(_,k)=>selected.get(seg.start+(k+1)*H).vwc[j]));return {depth:depths[j],sat:p[i].sat,maxObserved:Math.max(...all),aboveMappedOrEstimatedSat:all.filter(v=>v>p[i].sat+1e-12).length};})]));
await writeFile(OUT+'/applicability.json',JSON.stringify({screen,common,pointScreen},null,2));
const runs={mapped:[],hybrid:[]};for(let i=0;i<segments.length;i++)if(common[i])for(const [name,p] of Object.entries(profiles))runs[name].push(await runSegment(segments[i],p));
const a=runs.mapped.flatMap(x=>x.rows),b=runs.hybrid.flatMap(x=>x.rows);
assert.equal(a.length,screen.filter((_,i)=>common[i]).reduce((s,x)=>s+x.hours,0));assert.equal(a.length,b.length);
assert.ok(a.every((x,j)=>x.date===b[j].date&&x.rain===b[j].rain&&x.pet===b[j].pet&&x.obs.every((v,i)=>v===b[j].obs[i])));
const metric=(a,b)=>{const n=a.length,am=sum(a)/n,bm=sum(b)/n,da=a.map(x=>x-am),db=b.map(x=>x-bm),den=sum(da.map(x=>x*x)),dv=sum(db.map(x=>x*x)),ss=sum(a.map((x,i)=>(x-b[i])**2));return {n,rmseVwc:Math.sqrt(ss/n),biasVwc:bm-am,correlation:den>0&&dv>0?sum(da.map((x,i)=>x*db[i]))/Math.sqrt(den*dv):null,nse:den>0?1-ss/den:null};};
const results=a.length?idx.map((j,i)=>{const obs=a.map(x=>x.obs[i]);const mapped=metric(obs,a.map(x=>x.pred[i])),hybrid=metric(obs,b.map(x=>x.pred[i])),persistence=metric(obs,a.map(x=>x.persistence[i]));return {depth:depths[j],mapped,hybrid,persistence,pass:hybrid.rmseVwc<persistence.rmseVwc&&hybrid.nse!==null&&hybrid.nse>0};}):[];
const report={...allQc,contract:CAPILLARY_CONTRACT,validHours:a.length,completeApplicability:common.every(Boolean),screen,pointScreen,results,allDepthsPass:results.length===3&&results.every(x=>x.pass),fullPeriodSoilScreen:results.length===3&&results.every(x=>x.pass)&&continuousQualityPass&&a.length===N,profiles,segmentReports:Object.fromEntries(Object.entries(runs).map(([name,rs])=>[name,rs.map(({rows,...x})=>x)])),scope:'independent 2024 fixed profile comparison; same geometry, root, Ksat, forcing and initialization; no tuning; F05 discharge acceptance separate'};
await writeFile(OUT+'/report.json',JSON.stringify(report,null,2));
const csv=['endUtc,rainMm,petMm,obs5,obs20,obs50,mapped5,mapped20,mapped50,hybrid5,hybrid20,hybrid50,persistence5,persistence20,persistence50'];for(let j=0;j<a.length;j++)csv.push([a[j].date,a[j].rain,a[j].pet,...a[j].obs,...a[j].pred,...b[j].pred,...a[j].persistence].join(','));
await writeFile(OUT+'/hourly.csv',csv.join('\n')+'\n');
console.log('E_F05_INDEPENDENT_2024',JSON.stringify(report));
