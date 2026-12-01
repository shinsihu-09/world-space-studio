import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {loadPublicEarth} from '../../public-build/unified-core.js';
import {createExactLand,exactInterval,exactView as chainView} from '../../public-build/engine/e-f06-exact-land.js';
import {phase} from '../../public-build/engine/e-f06-ocean.js';
import {directionToLatLon} from '../../public-build/engine/world-core.js';
const x=JSON.parse(await readFile('e-f06-reference-input/input.json','utf8')),l=JSON.parse(await readFile('e-f06-30day-input/land.json','utf8'));
assert.deepEqual(x.dates,l.dates);assert.equal(x.dates.length,31);
const base=await loadPublicEarth();
const fingerprint=()=>{const h=createHash('sha256').update(String(base.clock.ticks));for(const [k,v] of Object.entries(base.fields)){if(ArrayBuffer.isView(v))h.update(k).update(Buffer.from(v.buffer,v.byteOffset,v.byteLength));}return h.digest('hex');};
const before=fingerprint(),CP=3990,LV=2.45e6,DT=60;
function run(){
 const land=createExactLand(base);assert.equal(land.terminal,x.sites[0].id);
 assert.deepEqual(land.cells.map(c=>c.id),l.sites.map(c=>c.id));
 for(const c of l.sites){const i=base.grid.cellIndex.get(c.id),p=directionToLatLon(Array.from(base.grid.centers.subarray(i*3,i*3+3)));assert.ok(Math.abs(c.lat-p.lat)<1e-9&&Math.abs(c.lon-p.lon)<1e-9);}
 const sea=x.sites.map(c=>{const i=base.grid.cellIndex.get(c.id);assert.equal(base.grid.areas[i],c.areaM2);const mass=c.areaM2*20*1025;return {site:c,water:mass*.965,salt:mass*.035,H:CP*mass*c.oisst[0].sstC};});
 assert.ok(Array.from({length:base.grid.edgeCount},(_,e)=>[base.grid.edgeCells[2*e],base.grid.edgeCells[2*e+1]]).some(e=>e.includes(base.grid.cellIndex.get(sea[0].site.id))&&e.includes(base.grid.cellIndex.get(sea[1].site.id))));
 const seaSum=()=>({water:sea.reduce((n,c)=>n+c.water,0),salt:sea.reduce((n,c)=>n+c.salt,0),H:sea.reduce((n,c)=>n+c.H,0)});
 const first=seaSum(),W=first.water+1000*chainView(land).totals.waterM3,M=chainView(land).totals.mineralKg;
 const ledger={riverKg:0,sedimentKg:0,precipKg:0,evapKg:0,condensationKg:0,heatJ:0,sensibleJ:0,riverHeatJ:0,maxWaterResidualKg:0,maxSaltResidualKg:0,maxMineralResidualKg:0,maxSeaHeatResidualJ:0};
 const close=(a,b,s)=>Math.abs(a-b)<=1e-8+1e-9*Math.max(1,s);
 const residual=()=>{const v=chainView(land),o=seaSum();return {waterKg:1000*v.totals.waterM3+o.water-(W+1000*(chainView(land).ledger.rainM3-chainView(land).ledger.evapM3-chainView(land).ledger.transpirationM3)+ledger.precipKg-ledger.evapKg+ledger.condensationKg),saltKg:o.salt-first.salt,mineralKg:v.totals.mineralKg+ledger.sedimentKg-M,seaHeatJ:o.H-(first.H+ledger.heatJ+ledger.sensibleJ+ledger.riverHeatJ)};};
 const sample=day=>({date:x.dates[day],seconds:land.seconds,riverKg:ledger.riverKg,sedimentKg:ledger.sedimentKg,landWaterM3:chainView(land).totals.waterM3,sea:sea.map(c=>({id:c.site.id,sstC:phase(c.water,c.salt,c.H).T,observedAnalysisC:c.site.oisst[day].sstC,salinity:phase(c.water,c.salt,c.H).salinityGKg}))});
 const series=[sample(0)];
 for(let day=0;day<30;day++){
  for(let k=0;k<1440;k++){
   const d=k<720?day:day+1;
   const receipt=exactInterval(land,l.sites.map(c=>({rain:c.daily[d].rainKgM2S*DT,demand:Math.max(0,c.daily[d].upLatentWm2)*DT/LV})));
   const river=1000*receipt.waterM3,mineral=receipt.sedimentKg;assert.ok(river>=0&&mineral>=0);
   // 2C is a declared external river enthalpy assumption; land heat not prognostic.
   const rh=CP*river*2;sea[0].water+=river;sea[0].H+=rh;ledger.riverKg+=river;ledger.sedimentKg+=mineral;ledger.riverHeatJ+=rh;
   for(const c of sea){const f=c.site.daily[d],p=phase(c.water,c.salt,c.H),A=c.site.areaM2,r=f.precipKgM2S*A*DT,e=Math.max(0,f.upLatentWm2)/LV*A*DT,b=Math.max(0,-f.upLatentWm2)/LV*A*DT,Q=f.netDownWm2*A*DT,h=CP*(r-e+b)*p.T;assert.ok(e<c.water-p.ice);c.water+=r-e+b;c.H+=Q+h;ledger.precipKg+=r;ledger.evapKg+=e;ledger.condensationKg+=b;ledger.heatJ+=Q;ledger.sensibleJ+=h;}
   const [a,b]=sea,p=phase(a.water,a.salt,a.H),q=phase(b.water,b.salt,b.H),la=a.water-p.ice,lb=b.water-q.ice,m=Math.min(la,lb)*(-Math.expm1(-DT/(10*86400))),sa=m*a.salt/la,sb=m*b.salt/lb,ha=CP*(m+sa)*p.T,hb=CP*(m+sb)*q.T;a.salt+=sb-sa;b.salt+=sa-sb;a.H+=hb-ha;b.H+=ha-hb;
   for(const c of sea)phase(c.water,c.salt,c.H);
   const z=residual();assert.ok(close(z.waterKg,0,W)&&close(z.saltKg,0,first.salt)&&close(z.mineralKg,0,M)&&close(z.seaHeatJ,0,Math.abs(first.H)+Math.abs(ledger.heatJ)+Math.abs(ledger.sensibleJ)+Math.abs(ledger.riverHeatJ)));
   for(const [key,v] of Object.entries({maxWaterResidualKg:z.waterKg,maxSaltResidualKg:z.saltKg,maxMineralResidualKg:z.mineralKg,maxSeaHeatResidualJ:z.seaHeatJ}))ledger[key]=Math.max(ledger[key],Math.abs(v));
  }
  series.push(sample(day+1));
 }
 assert.equal(land.seconds,2592000);assert.ok(close(ledger.riverKg,1000*chainView(land).ledger.outletM3,ledger.riverKg)&&close(ledger.sedimentKg,chainView(land).ledger.outletKg,M));
 const metrics=sea.map((c,i)=>{const rows=series.slice(1).map(r=>r.sea[i]);return {id:c.site.id,maeC:rows.reduce((n,r)=>n+Math.abs(r.sstC-r.observedAnalysisC),0)/30,persistenceMaeC:rows.reduce((n,r)=>n+Math.abs(series[0].sea[i].observedAnalysisC-r.observedAnalysisC),0)/30};});
 return {schema:'e-f06-30day-linked-reference-v1',steps:43200,humanCount:0,series,metrics,ledger,residuals:residual(),landLedger:chainView(land).ledger,exactLandResiduals:{water:chainView(land).exactWaterResidual,mineral:chainView(land).exactMineralResidual},scope:'4 actual land cells and 2 actual adjacent ocean cells, 31-day nearest R2 input, OISST analyzed SST initialization/reference, 30 noon-to-noon days. Land native initial soil and assumed river 2C, 20m ocean layer and 35g/kg initial salt, no observed groundwater/river temperature or land heat stock, no snow/ice observation, no interactive atmosphere or complete watershed, open boundaries. Research only.'};
}
const t=performance.now(),r=run();assert.deepEqual(run(),r);assert.equal(fingerprint(),before);
await mkdir('e-f06-30day-evidence',{recursive:true});await writeFile('e-f06-30day-evidence/report.json',JSON.stringify({...r,deterministic:true,nativeFieldsUnchanged:true,elapsedMs:performance.now()-t},null,2));
const f=v=>Number(v).toPrecision(6);
await writeFile('e-f06-30day-evidence/report.html','<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>F06 30일 연결 시험</title><style>body{font:16px system-ui;max-width:1000px;margin:20px}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}</style><h1>F06 30일 연결 연구 보고서</h1><p>독립 시험 결과 · 실제 실행판 UI 아님</p><p>'+r.scope+'</p><p>해양 담수 유입 kg: '+f(r.ledger.riverKg)+' / 토사 kg: '+f(r.ledger.sedimentKg)+'</p><pre>'+JSON.stringify(r.residuals,null,2)+'</pre><table><thead><tr><th>일자</th><th>누적 하천수 kg</th><th>셀1 모형/분석 °C</th><th>셀2 모형/분석 °C</th></tr></thead><tbody>'+r.series.map(a=>'<tr><td>'+a.date+'</td><td>'+f(a.riverKg)+'</td>'+a.sea.map(c=>'<td>'+f(c.sstC)+' / '+f(c.observedAnalysisC)+'</td>').join('')+'</tr>').join('')+'</tbody></table></html>');
console.log('E_F06_30DAY_LINK_PASS',JSON.stringify({steps:r.steps,metrics:r.metrics,ledger:r.ledger,residuals:r.residuals,deterministic:true,nativeFieldsUnchanged:true}));
