import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {createWorld,stepWorld,totals,neighbors,CONTRACT,CLIMATES} from './e-f09-spatial-fire.mjs';
const OUT=process.argv[2]??'e-f09-spatial-evidence';mkdirSync(OUT,{recursive:true});
const sum=a=>a.reduce((s,x)=>s+x,0),j=JSON.stringify;
const dry={rain:0,evap:80,ignite:true},dryNo={...dry,ignite:false};
const unit=createWorld({width:9,height:7,seed:1}),snapshot=j(unit);let x=stepWorld(unit,dry).state;
assert.equal(j(unit),snapshot);assert.equal(x.cells.filter(c=>c.active).length,1);assert.equal(x.ledger.combustion,0);
const origin=x.cells.findIndex(c=>c.active);let y=stepWorld(x,dryNo).state;
assert(y.ledger.combustion>0);assert(y.cells.every((c,i)=>!c.active||neighbors(origin,x.width,x.height).includes(i)));
const wet=stepWorld(unit,{rain:100,evap:0,ignite:true}).state;assert.equal(wet.ledger.ignitions,0);
const extinguish=stepWorld(x,{rain:100,evap:0,ignite:false}).state;assert.equal(extinguish.ledger.combustion,0);assert(extinguish.cells.every(c=>!c.active));
assert.throws(()=>createWorld({width:0}));assert.throws(()=>createWorld({seed:-1}));assert.throws(()=>stepWorld(unit,{rain:-1,evap:0,ignite:false}));
let b=createWorld({width:9,height:7,seed:1,barrier:true});b=stepWorld(b,dry).state;for(let i=0;i<60;i++)b=stepWorld(b,dryNo).state;
assert(b.ledger.combustion>0);assert(b.cells.every((c,i)=>i%b.width<Math.floor(b.width/2)||!c.everBurned));assert(b.cells.every(c=>!c.active));
// Recovery under explicitly synthetic favorable moisture: burned cells regain live biomass.
let recovery=y;const damaged=recovery.cells.map((c,i)=>c.everBurned?i:-1).filter(i=>i>=0);
const recoveryBefore=sum(damaged.map(i=>recovery.cells[i].living));
for(let i=0;i<60;i++)recovery=stepWorld(recovery,{rain:8,evap:2,ignite:false}).state;
const recoveryAfter=sum(damaged.map(i=>recovery.cells[i].living));assert(recoveryAfter>recoveryBefore);assert(recovery.cells.every(c=>!c.active));
// Same seed and inputs, paired disturbance/control; parameters not fitted.
function run(climate,seed,ignition,restore=false){let s=createWorld({climate,seed,ignition});let series=[],max={water:0,C:0,N:0,P:0,energyMJ:0};const record=()=>{const t=totals(s);series.push({day:s.day,livingKgC:t.living,soilMmPerCell:t.water/s.cells.length,burnedCells:s.cells.filter(c=>c.everBurned).length,activeCells:s.cells.filter(c=>c.active).length,combustionKgC:s.ledger.combustion,productionKgC:s.ledger.production});};record();let lastActiveDay=null;const snapshots={};const capture=()=>{snapshots[s.day]={burned:s.cells.map(c=>Number(c.everBurned)),active:s.cells.map(c=>Number(c.active)),living:s.cells.map(c=>c.living),soil:s.cells.map(c=>c.soil)};};capture();
 for(let day=1;day<=365;day++){
  const z=stepWorld(s);s=z.state;for(const k of Object.keys(max))max[k]=Math.max(max[k],Math.abs(z.residual[k]));
  if(s.cells.some(c=>c.active))lastActiveDay=day;
  record();if([30,90,150,160,180,225,365].includes(day))capture();
  if(restore&&[30,90,160].includes(day))s=JSON.parse(j(s));
 }
 assert(s.cells.every(c=>!c.active));if(!ignition)assert.equal(s.ledger.combustion,0);
 return {climate,seed,ignition,series,max,lastActiveDay,snapshots,ledger:s.ledger,initial:s.initial,final:totals(s),burnedCells:s.cells.filter(c=>c.everBurned).length};}
const begin=performance.now(),rows=[];
for(const climate of Object.keys(CLIMATES))for(const seed of [1,2,3,4,5,6,7,8])for(const ignition of [false,true])rows.push(run(climate,seed,ignition));
for(const climate of Object.keys(CLIMATES)){const a=rows.find(r=>r.climate===climate&&r.seed===1&&r.ignition);assert.deepEqual(a,run(climate,1,true,true));}
assert(rows.some(r=>r.ignition&&r.burnedCells>1));assert(rows.filter(r=>r.climate==='wet').every(r=>r.burnedCells===0));
const summary=Object.keys(CLIMATES).map(climate=>{const a=rows.filter(x=>x.climate===climate&&x.ignition),b=rows.filter(x=>x.climate===climate&&!x.ignition),avg=(arr,f)=>sum(arr.map(f))/arr.length;return {climate,seedCount:a.length,burnedCellsMean:avg(a,x=>x.burnedCells),burnedCellsRange:[Math.min(...a.map(x=>x.burnedCells)),Math.max(...a.map(x=>x.burnedCells))],combustionKgCMean:avg(a,x=>x.ledger.combustion),yearEndLivingKgCMean:avg(a,x=>x.final.living),controlYearEndLivingKgCMean:avg(b,x=>x.final.living),yearEndLivingDifferenceKgC:avg(a,x=>x.final.living)-avg(b,x=>x.final.living),lastActiveDayMax:Math.max(...a.map(x=>x.lastActiveDay??0))};});
const report={contract:CONTRACT,scope:'3 synthetic climates; 20x20 100m² cells; one ignition opportunity, fire spread not real-world perimeter; independent 365-day experiment; no disease, animal food web, observation or native UI acceptance',cases:rows.length,days:365,gridCells:400,simulationCellDays:rows.length*365*400,replayCellDays:3*365*400,checkpointDays:[30,90,160],unitTests:['input immutability','single ignition','one-edge per day','wet ignition rejected','rain extinguishes','invalid inputs','barrier prevents crossing','event terminates','wet-period regrowth','paired no ignition','three restart replays'],recoveryUnit:{days:60,damagedCells:damaged.length,beforeLivingKgC:recoveryBefore,afterLivingKgC:recoveryAfter},max:Object.fromEntries(Object.keys(rows[0].max).map(k=>[k,Math.max(...rows.map(x=>x.max[k]))])),summary,runtimeMs:performance.now()-begin,rows};
writeFileSync(OUT+'/report.json',j(report,null,2)+'\n');
const csv=['climate,seed,ignition,day,livingKgC,soilMmPerCell,burnedCells,activeCells,combustionKgC,productionKgC'];for(const r of rows)for(const d of r.series)csv.push([r.climate,r.seed,r.ignition,...Object.values(d)].join(','));writeFileSync(OUT+'/daily.csv',csv.join('\n')+'\n');
// Read-only research view from actual outputs, interactive day/seed selection (no native UI).
const maps=rows.filter(r=>r.ignition).map(r=>({climate:r.climate,seed:r.seed,snapshots:r.snapshots}));
const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>F09 공간 교란 진단</title><style>body{font:16px system-ui;margin:16px;max-width:960px}canvas{width:min(100%,400px);height:auto;image-rendering:pixelated;display:block}label{display:inline-block;margin:4px}section{overflow-x:auto}table{border-collapse:collapse}th,td{padding:8px;border-bottom:1px solid #ccc}select{font:inherit}</style><h1>F09 산불·식생 회복 연구</h1><p>합성 격자, 실제 산불 예측이나 운영 UI 아님. 주황: 발화 중, 갈색: 피해 이력, 녹색: 식생. 400구획.</p><label>기후 <select id="climate"><option>dry</option><option>temperate</option><option>wet</option></select></label><label>시드 <select id="seed">${[1,2,3,4,5,6,7,8].map(x=>'<option>'+x+'</option>').join('')}</select></label><label>일 <select id="day">${[0,30,90,150,160,180,225,365].map(x=>'<option>'+x+'</option>').join('')}</select></label><canvas id="map" width="400" height="400"></canvas><p id="status"></p><section><table><tr><th>기후</th><th>평균 피해 구획</th><th>평균 연말 생물량 kgC</th><th>대조군 kgC</th></tr>${summary.map(x=>'<tr><td>'+x.climate+'</td><td>'+x.burnedCellsMean.toFixed(1)+'</td><td>'+x.yearEndLivingKgCMean.toFixed(2)+'</td><td>'+x.controlYearEndLivingKgCMean.toFixed(2)+'</td></tr>').join('')}</table></section><script>const data=${JSON.stringify(maps)};const el=x=>document.getElementById(x);function draw(){const r=data.find(x=>x.climate===el('climate').value&&x.seed===+el('seed').value);const s=r.snapshots[el('day').value],c=el('map').getContext('2d');for(let i=0;i<400;i++){c.fillStyle=s.active[i]?'#ee7824':s.burned[i]?'#795744':'hsl(120,40%,'+(20+Math.min(50,s.living[i]))+'%)';c.fillRect(i%20*20,Math.floor(i/20)*20,20,20)}el('status').textContent='피해 '+s.burned.reduce((a,b)=>a+b,0)+' / 400 구획 · 발화 '+s.active.reduce((a,b)=>a+b,0)}for(const k of ['climate','seed','day'])el(k).addEventListener('change',draw);draw();</script>`;
writeFileSync(OUT+'/report.html',html);console.log(JSON.stringify({...report,rows:undefined},null,2));
