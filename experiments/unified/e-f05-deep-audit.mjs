// Frozen before retrieval. Exact prior capillary solver; no fit or clipping.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {capillaryStep,CAPILLARY_CONTRACT} from './e-f05-capillary.js';
const out='e-f05-deep-evidence/',read=n=>readFileSync(out+n),save=(n,x)=>writeFileSync(out+n,JSON.stringify(x,null,2));
const source=JSON.parse(read('sources.json')),sha=x=>createHash('sha256').update(x).digest('hex');
for(const n of ['hourly.txt','readme.txt'])assert.equal(sha(read(n)),source[n].sha256);
const doc=read('readme.txt').toString();for(const k of ['P_CALC','SOLARAD','SOIL_MOISTURE_5','SOIL_MOISTURE_10','SOIL_MOISTURE_20','SOIL_MOISTURE_50','SOIL_MOISTURE_100'])assert(doc.includes(k),k);
const depths=[5,10,20,50,100],H=3600000,D=24*H,start=Date.UTC(2025,7,1),end=Date.UTC(2025,9,1),N=(end-start)/H;
assert.equal(N,1464);
const profile=[ [75,.36,100.8,5.4333333333,21.1333333333,1.5733333333],[75,.24,100.8,5.4666666667,21.8333333333,1.6333333333],[200,.3,9.930430552177086,8.7666666667,23.1666666667,1.6466666667],[400,.1,3.6,18,30.6666666667,1.5866666667],[500,0,3.6,18.9333333333,34.4333333333,1.3233333333]].map(([thicknessMm,root,ksatMmH,wp,fc,bd])=>({thicknessMm,root,ksatMmH,wp:wp/100,fc:fc/100,sat:1-bd/2.65}));
const baseline=[[125,.6,100.8,.05446666666666667,.21413333333333331,.3972327044025157],[225,.3,9.930430552177086,.084,.23018518518518516,.3791754018169113],[300,.1,3.6,.18,.3066666666666667,.40125786163522015]].map(([thicknessMm,root,ksatMmH,wp,fc,sat])=>({thicknessMm,root,ksatMmH,wp,fc,sat}));
const profiles={five:{p:profile,idx:[0,1,2,3,4]},three:{p:baseline,idx:[0,2,3]}};
save('frozen-profiles.json',{profiles,scope:'measured Wilson 2016 WP FC BD rounded pit means; SAT estimated from particle density 2.65; Ksat inherited mapping, root allocation assumed, bottom zero root; no groundwater return; 5-layer 0–125cm; prior 3-layer 0–65cm'});
const selected=new Map();for(const line of read('hourly.txt').toString().trim().split(/\r?\n/)){
 const a=line.trim().split(/\s+/);assert.equal(a.length,38);
 const s=a[1],t=a[2],ms=Date.UTC(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8),+t.slice(0,2),+t.slice(2,4));
 if(ms<start||ms>end)continue;assert(!selected.has(ms));
 selected.set(ms,{ms,station:a[0],version:a[5],lon:+a[6],lat:+a[7],temp:+a[9],max:+a[10],min:+a[11],rain:+a[12],solar:+a[13],solarFlag:a[14],rh:+a[26],rhFlag:a[27],vwc:a.slice(28,33).map(Number),soilTemp:a.slice(33,38).map(Number)});
}
const valid=(v,l,h)=>Number.isFinite(v)&&v>=l&&v<=h,bad=[];
for(let i=0;i<=N;i++){
 const ms=start+i*H,x=selected.get(ms),errors=[];
 if(!x)errors.push('missing timestamp');else{
 assert.equal(x.station,'03758');assert.equal(x.lon,-79.09);assert.equal(x.lat,35.97);
 if(!x.vwc.every(v=>valid(v,0,1)))errors.push('VWC');
 if(!x.soilTemp.every(v=>valid(v,0,70)))errors.push('soil temperature or freeze');
 if(i&&(!valid(x.rain,0,1000)||!valid(x.solar,0,1500)||x.solarFlag!=='0'||!valid(x.rh,0,100)||x.rhFlag!=='0'||!valid(x.min,-50,60)||!valid(x.max,-50,65)||x.max<x.min||!valid(x.temp,-50,65)))errors.push('forcing or flags');
 }if(errors.length)bad.push({date:new Date(ms).toISOString(),errors,ms});
}
const badMs=new Set(bad.map(x=>x.ms)),segments=[],excludedDays=[];let seg=null;
for(let t=start;t<end;t+=D){if(Array.from({length:25},(_,i)=>t+i*H).some(ms=>!selected.has(ms)||badMs.has(ms))){excludedDays.push(new Date(t).toISOString());seg=null;continue;}if(!seg){seg={start:t,end:t+D};segments.push(seg);}else seg.end=t+D;}
const screen=segments.map(s=>({...s,hours:(s.end-s.start)/H,initial:selected.get(s.start).vwc,compatible:Object.fromEntries(Object.entries(profiles).map(([name,{p,idx}])=>[name,idx.every((j,i)=>selected.get(s.start).vwc[j]*p[i].thicknessMm<=p[i].sat*p[i].thicknessMm)]))}));
save('quality.json',{source,expectedHours:N,records:selected.size,bad,excludedDays,screen,continuousQualityPass:bad.length===0});
const sum=a=>a.reduce((s,x)=>s+x,0),close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
function run(seg,{p,idx},restart=false){
 const n=(seg.end-seg.start)/H,obs=Array.from({length:n+1},(_,i)=>selected.get(seg.start+i*H)),initial=idx.map((j,i)=>obs[0].vwc[j]*p[i].thicknessMm),et=[];
 const phi=obs[0].lat*Math.PI/180;
 for(let d=0;d<n/24;d++){
  const rows=obs.slice(1+24*d,1+24*(d+1)),date=new Date(seg.start+d*D),j=1+(date.getTime()-Date.UTC(date.getUTCFullYear(),0,1))/D;
  const dr=1+.033*Math.cos(2*Math.PI*j/365),delta=.409*Math.sin(2*Math.PI*j/365-1.39),ws=Math.acos(Math.max(-1,Math.min(1,-Math.tan(phi)*Math.tan(delta))));
  const ra=24*60/Math.PI*.0820*dr*(ws*Math.sin(phi)*Math.sin(delta)+Math.cos(phi)*Math.cos(delta)*Math.sin(ws));
  const lo=Math.min(...rows.map(x=>x.min)),hi=Math.max(...rows.map(x=>x.max)),pet=Math.max(0,.0023*((lo+hi)/2+17.8)*Math.sqrt(hi-lo)*.408*ra),solar=sum(rows.map(x=>x.solar));
  assert(solar>0||pet===0);for(const x of rows)et.push(solar>0?pet*x.solar/solar:0);assert(close(sum(et.slice(-24)),pet));
 }
 let state={surface:0,ground:0,layers:initial.slice()},rows=[],totals={rain:0,et:0,runoff:0,baseflow:0,upwardMm:0,downwardMm:0},maxResidual=0;
 for(let h=0;h<n;h++){
  if(restart&&h===Math.floor(n/2))({state,rows,totals,maxResidual}=JSON.parse(JSON.stringify({state,rows,totals,maxResidual})));
  const av=idx.map(()=>0);
  for(let k=0;k<60;k++){const a=capillaryStep(state,p,{rainMm:obs[h+1].rain/60,demandMm:et[h]/60,cover:.65,dtHours:1/60});state=a;
   for(const q of a.vertical.slice(0,-1)){totals.upwardMm+=Math.max(0,-q);totals.downwardMm+=Math.max(0,q);}
   totals.rain+=obs[h+1].rain/60;totals.et+=a.evap+a.transp;totals.runoff+=a.runoff;totals.baseflow+=a.baseflow;maxResidual=Math.max(maxResidual,Math.abs(a.residual));for(let i=0;i<idx.length;i++)av[i]+=a.layers[i]/p[i].thicknessMm/60;}
  rows.push({date:new Date(obs[h+1].ms).toISOString(),rain:obs[h+1].rain,pet:et[h],obs:idx.map(j=>obs[h+1].vwc[j]),pred:av,persistence:idx.map(j=>obs[0].vwc[j])});
 }
 const final=state.surface+state.ground+sum(state.layers),expected=sum(initial)+totals.rain-totals.et-totals.runoff-totals.baseflow;assert(close(final,expected));
 return {rows,totals,steps:n*60,residualMm:final-expected,maxIntervalResidualMm:maxResidual};
}
const common=screen.filter(s=>Object.values(s.compatible).every(Boolean)),runs={five:[],three:[]};let restoreExact=false;
for(const s of common)for(const [name,p] of Object.entries(profiles))runs[name].push(run(s,p));
if(common.length){assert.deepEqual(runs.five[0],run(common[0],profiles.five,true));restoreExact=true;}
const a=runs.five.flatMap(x=>x.rows),b=runs.three.flatMap(x=>x.rows);
assert.equal(a.length,b.length);assert(a.every((x,i)=>x.date===b[i].date&&x.rain===b[i].rain&&x.pet===b[i].pet));
const metric=(a,b)=>{const n=a.length,am=sum(a)/n,bm=sum(b)/n,ss=sum(a.map((x,i)=>(x-b[i])**2)),den=sum(a.map(x=>(x-am)**2));return {n,rmseVwc:Math.sqrt(ss/n),biasVwc:bm-am,nse:den>0?1-ss/den:null};};
const results=a.length?depths.map((depth,i)=>{const obs=a.map(x=>x.obs[i]),five=metric(obs,a.map(x=>x.pred[i])),persistence=metric(obs,a.map(x=>x.persistence[i])),j=profiles.three.idx.indexOf(i),three=j<0?null:metric(obs,b.map(x=>x.pred[j]));return {depth,five,three,persistence,pass:five.rmseVwc<persistence.rmseVwc&&five.nse!==null&&five.nse>0};}):[];
const report={schema:'e-f05-deep-independent-v1',source,contract:CAPILLARY_CONTRACT,period:{start:new Date(start).toISOString(),end:new Date(end).toISOString()},expectedHours:N,records:selected.size,bad,excludedDays,screen,validHours:a.length,continuousQualityPass:bad.length===0,completeApplicability:screen.every(s=>Object.values(s.compatible).every(Boolean)),results,allDepthsPass:results.length===5&&results.every(x=>x.pass),fullPeriodSoilScreen:results.length===5&&results.every(x=>x.pass)&&bad.length===0&&a.length===N,restoreExact,profiles,segmentReports:Object.fromEntries(Object.entries(runs).map(([n,r])=>[n,r.map(({rows,...x})=>x)])),scope:'new 2025 period not found in prior E ledger; point VWC initialized per complete compatible segment; not fully measured Ksat or groundwater; no calibration, no native integration or discharge acceptance'};
save('report.json',report);
const csv=['endUtc,rainMm,petMm,obs5,obs10,obs20,obs50,obs100,five5,five10,five20,five50,five100,three5,three20,three50,persistence5,persistence10,persistence20,persistence50,persistence100'];for(let i=0;i<a.length;i++)csv.push([a[i].date,a[i].rain,a[i].pet,...a[i].obs,...a[i].pred,...b[i].pred,...a[i].persistence].join(','));writeFileSync(out+'hourly.csv',csv.join('\n')+'\n');
writeFileSync(out+'report.html','<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>F05 심층 토양 진단</title><style>body{font:16px system-ui;margin:16px}section{overflow:auto}table{border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #ccc}</style><h1>F05 심층 토양 관측 대조</h1><p>2025 NOAA USCRN · 유효 '+a.length+'시간 / '+N+'시간. 관측 검증 '+(report.fullPeriodSoilScreen?'통과':'미충족')+'</p><section><table><tr><th>수심 cm</th><th>5층 RMSE</th><th>3층 RMSE</th><th>지속 RMSE</th><th>NSE</th></tr>'+results.map(x=>'<tr><td>'+x.depth+'</td><td>'+x.five.rmseVwc.toFixed(5)+'</td><td>'+(x.three?x.three.rmseVwc.toFixed(5):'—')+'</td><td>'+x.persistence.rmseVwc.toFixed(5)+'</td><td>'+String(x.five.nse)+'</td></tr>').join('')+'</table></section><p>투수계수·포화수분·뿌리 배분 가정. 운영 UI 아님.</p>');
console.log('F05_DEEP_RESULT',JSON.stringify(report));
