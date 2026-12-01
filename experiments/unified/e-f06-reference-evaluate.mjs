// Actual 30-day diagnostic using accepted F06 phase law; no world mutation.
// Initial OISST daily mean is approximate noon initial state. R2 day means are
// integrated half of each adjoining day from noon to noon, not interpolated measurements.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {phase} from '../../preview/engine/e-f06-ocean.js';
const x=JSON.parse(await readFile('e-f06-reference-input/input.json','utf8'));
assert.equal(x.schema,'e-f06-reference-input-v1');assert.equal(x.dates.length,31);assert.equal(x.sites.length,2);
const CP=3990,LV=2.45e6,DT=60;
const cells=x.sites.map(c=>{const m=c.areaM2*20*1025;return {site:c,water:m*.965,salt:m*.035,H:CP*m*c.oisst[0].sstC};});
const total=()=>({water:cells.reduce((n,c)=>n+c.water,0),salt:cells.reduce((n,c)=>n+c.salt,0),H:cells.reduce((n,c)=>n+c.H,0)});
const start=total(),l={precipKg:0,evapKg:0,condensationKg:0,heatJ:0,waterSensibleJ:0,exchangeLiquidKg:0,maxWaterResidualKg:0,maxSaltResidualKg:0,maxHeatResidualJ:0};
const close=(a,b,scale)=>Math.abs(a-b)<=1e-8+1e-9*Math.max(1,scale,Math.abs(a),Math.abs(b));
function view(day){return {date:x.dates[day],cells:cells.map(c=>{const p=phase(c.water,c.salt,c.H);return {id:c.site.id,modelSstC:p.T,referenceSstC:c.site.oisst[day].sstC,referenceErrorC:c.site.oisst[day].estimatedErrorC,referenceIceFraction:c.site.oisst[day].iceFraction,iceEquivalentM:p.ice/(917*c.site.areaM2),salinityGKg:p.salinityGKg,waterKg:c.water,saltKg:c.salt,enthalpyJ:c.H};})};}
const series=[view(0)],t=performance.now();
for(let d=0;d<30;d++){
 for(let k=0;k<1440;k++){
  const day=k<720?d:d+1,old=total();let rain=0,evap=0,cond=0,q=0,sensible=0;
  for(const c of cells){
   const f=c.site.daily[day],p=phase(c.water,c.salt,c.H),A=c.site.areaM2;
   const r=f.precipKgM2S*A*DT,e=Math.max(0,f.upLatentWm2)/LV*A*DT,b=Math.max(0,-f.upLatentWm2)/LV*A*DT;
   assert.ok(e<c.water-p.ice);
   // Net heat already contains latent flux. Only sensible reference enthalpy
   // of imported/exported water added here; precipitation at current SST assumed.
   const Q=f.netDownWm2*A*DT,h=CP*(r-e+b)*p.T;
   c.water+=r-e+b;c.H+=Q+h;rain+=r;evap+=e;cond+=b;q+=Q;sensible+=h;
  }
  const [a,b]=cells,p=phase(a.water,a.salt,a.H),r=phase(b.water,b.salt,b.H),la=a.water-p.ice,lb=b.water-r.ice;
  const m=Math.min(la,lb)*(-Math.expm1(-DT/(10*86400))),sa=m*a.salt/la,sb=m*b.salt/lb,ha=CP*(m+sa)*p.T,hb=CP*(m+sb)*r.T;
  a.salt+=sb-sa;b.salt+=sa-sb;a.H+=hb-ha;b.H+=ha-hb;l.exchangeLiquidKg+=2*m;
  for(const c of cells)phase(c.water,c.salt,c.H);
  const n=total(),ew=old.water+rain-evap+cond,eh=old.H+q+sensible;
  assert.ok(close(n.water,ew,old.water)&&close(n.salt,old.salt,old.salt)&&close(n.H,eh,Math.abs(old.H)+Math.abs(q)+Math.abs(sensible)));
  l.precipKg+=rain;l.evapKg+=evap;l.condensationKg+=cond;l.heatJ+=q;l.waterSensibleJ+=sensible;
  l.maxWaterResidualKg=Math.max(l.maxWaterResidualKg,Math.abs(n.water-ew));l.maxSaltResidualKg=Math.max(l.maxSaltResidualKg,Math.abs(n.salt-old.salt));l.maxHeatResidualJ=Math.max(l.maxHeatResidualJ,Math.abs(n.H-eh));
 }
 series.push(view(d+1));
}
const final=total(),residuals={waterKg:final.water-(start.water+l.precipKg-l.evapKg+l.condensationKg),saltKg:final.salt-start.salt,heatJ:final.H-(start.H+l.heatJ+l.waterSensibleJ)};
assert.ok(close(residuals.waterKg,0,start.water)&&close(residuals.saltKg,0,start.salt)&&close(residuals.heatJ,0,Math.abs(start.H)+Math.abs(l.heatJ)+Math.abs(l.waterSensibleJ)));
const mean=a=>a.reduce((n,v)=>n+v,0)/a.length,metrics=cells.map((c,i)=>{const rows=series.slice(1).map(r=>r.cells[i]),err=rows.map(r=>r.modelSstC-r.referenceSstC);return {id:c.site.id,n:rows.length,maeC:mean(err.map(Math.abs)),biasC:mean(err),persistenceMaeC:mean(rows.map(r=>Math.abs(series[0].cells[i].referenceSstC-r.referenceSstC))),iceReferencePairs:rows.filter(r=>r.referenceIceFraction!==null).length,final:rows.at(-1)};});
const report={schema:'e-f06-reference-evaluation-v1',steps:43200,elapsedMs:performance.now()-t,initial:start,final,ledger:l,residuals,metrics,series,scope:'nearest-grid analysis SST versus 20m mixed layer bulk temperature; open reanalysis heat/freshwater boundary, no river, snow or atmosphere feedback, assumed depth/salinity and vapor mass from latent flux; no tuning, no forecast certification. Ice thickness not compared to concentration.'};
await mkdir('e-f06-reference-evidence',{recursive:true});await writeFile('e-f06-reference-evidence/report.json',JSON.stringify(report,null,2));
// Static evidence panel, distinct from actual runtime UI.
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;');
await writeFile('e-f06-reference-evidence/report.html','<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>E F06 관측 비교</title><style>body{font:16px system-ui;margin:24px;max-width:1000px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ccc;padding:8px;text-align:left}small{color:#666}svg{width:100%;height:auto}</style><h1>F06 30일 해양 관측 비교</h1><p>독립 연구 보고서 · 실제 실행판 UI 아님 · 예보 검증 아님</p>'+metrics.map((m,i)=>{const rows=series.map(r=>r.cells[i]),vals=rows.flatMap(r=>[r.referenceSstC,r.modelSstC]),min=Math.min(...vals)-.2,max=Math.max(...vals)+.2,Y=v=>165-(v-min)/(max-min)*135,poly=key=>rows.map((r,k)=>(25+k*15)+','+Y(r[key])).join(' ');return '<h2>'+esc(m.id)+'</h2><p>MAE '+m.maeC.toFixed(3)+' °C / 초기값 유지 '+m.persistenceMaeC.toFixed(3)+' °C</p><svg viewBox="0 0 500 185"><text x="2" y="12" font-size="10">'+max.toFixed(1)+' °C</text><text x="2" y="180" font-size="10">'+min.toFixed(1)+' °C</text><polyline fill="none" stroke="#2469a0" stroke-width="2" points="'+poly('referenceSstC')+'"/><polyline fill="none" stroke="#bb622b" stroke-width="2" points="'+poly('modelSstC')+'"/></svg><small>파랑 OISST · 주황 모형</small>'}).join('')+'<h2>보존 잔차</h2><pre>'+esc(JSON.stringify(residuals,null,2))+'</pre></html>');
console.log('E_F06_REFERENCE_EVALUATED',JSON.stringify({steps:report.steps,metrics,residuals,elapsedMs:report.elapsedMs}));
