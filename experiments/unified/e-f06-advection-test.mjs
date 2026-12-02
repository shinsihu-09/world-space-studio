import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {loadPublicEarth} from '../../public-build/unified-core.js';
import {getCellState} from '../../public-build/engine/simulation-state.js';
import {directionToLatLon} from '../../public-build/engine/world-core.js';
import {phase} from '../../public-build/engine/e-f06-ocean.js';
import {advectLiquid,totals,ADVECTION_CONTRACT} from '../../public-build/engine/e-f06-advection.js';
const CP=3990,CI=2100,L=334000,DT=60,DAY=86400,OUT='e-f06-advection-evidence';
const close=(a,b,scale=Math.max(Math.abs(a),Math.abs(b)))=>Math.abs(a-b)<=1e-8+1e-9*Math.max(1,scale);
const cell=(id,m,s,T)=>({id,water:m*(1-s),salt:m*s,H:CP*m*T});
const sample=[cell('a',1000,.03,20),cell('b',1000,.04,10),cell('c',1000,.02,5)];
const snapshot=JSON.stringify(sample),q=advectLiquid(sample,[{from:'a',to:'b',massKg:100}]);
assert.equal(JSON.stringify(sample),snapshot);assert.equal(q.receipts[0].saltKg,3);assert.equal(q.receipts[0].waterKg,97);assert.equal(q.receipts[0].enthalpyJ,7980000);
assert.ok(close(q.cells[1].water,1057)&&close(q.cells[1].salt,43)&&close(phase(q.cells[1].water,q.cells[1].salt,q.cells[1].H).T,120/11));
assert.deepEqual(advectLiquid(sample,[]).cells,sample);
for(const e of [[{from:'a',to:'a',massKg:1}],[{from:'x',to:'b',massKg:1}],[{from:'a',to:'b',massKg:-1}],[{from:'a',to:'b',massKg:NaN}],[{from:'a',to:'b',massKg:1},{from:'a',to:'b',massKg:1}],[{from:'a',to:'b',massKg:300},{from:'a',to:'c',massKg:201}]])assert.throws(()=>advectLiquid(sample,e),/E_F06_ADV_/);
const cold={id:'ice',water:970,salt:30,H:0},ice=200,T=-.054*1000*cold.salt/(cold.water-ice+cold.salt);cold.H=CP*(cold.water-ice+cold.salt)*T+ice*(CI*T-L);
const cq=advectLiquid([cold,sample[1]],[{from:'ice',to:'b',massKg:100}]);assert.ok(close(phase(cold.water,cold.salt,cold.H).ice,200)&&close(phase(cq.cells[0].water,cq.cells[0].salt,cq.cells[0].H).ice,200,1000));assert.ok(cq.receipts[0].enthalpyJ<0);
let seed=20261203;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const maxUnit={waterKg:0,saltKg:0,enthalpyJ:0};
for(let i=0;i<10000;i++){
 const c=Array.from({length:4},(_,j)=>cell(String(j),1000+rand()*100000,.02+rand()*.03,1+rand()*30)),e=c.flatMap((x,j)=>[{from:x.id,to:c[(j+1)%4].id,massKg:(x.water+x.salt)*rand()*.2},{from:x.id,to:c[(j+2)%4].id,massKg:(x.water+x.salt)*rand()*.2}]);
 const a=advectLiquid(c,e);assert.deepEqual(a,advectLiquid(c,e.slice().reverse()));
 for(const k of Object.keys(maxUnit))maxUnit[k]=Math.max(maxUnit[k],Math.abs(a.residual[k]));
 for(const x of a.cells){const p=phase(x.water,x.salt,x.H);assert.ok(p.T>=1-1e-9&&p.T<=31+1e-9&&p.salinityGKg>=20-1e-9&&p.salinityGKg<=50+1e-9);}
}
const base=await loadPublicEarth(),g=base.grid,anchor=g.cellIndex.get('NZ/6/23/55');
assert.equal(g.cellCount,49152);assert.ok(Number.isInteger(anchor));
const adj=Array.from({length:g.cellCount},()=>[]);for(let e=0;e<g.edgeCount;e++){const a=g.edgeCells[e*2],b=g.edgeCells[e*2+1];adj[a].push(b);adj[b].push(a);}
const wet=i=>getCellState(base,i).elevation<0;
assert.ok(wet(anchor));let ring=null;
for(const start of adj[anchor].filter(wet).sort((a,b)=>a-b)){
 const queue=[[start]],seen=new Set([anchor,start]);while(queue.length){const path=queue.shift(),last=path.at(-1);if(path.length>=3&&adj[last].includes(anchor)){ring=[anchor,...path];break;}if(path.length>=7)continue;for(const n of adj[last].filter(wet).sort((a,b)=>a-b)){if(!seen.has(n)){seen.add(n);queue.push([...path,n]);}}}if(ring)break;
}
assert.ok(ring&&ring.length>=4&&ring.length<=8,'actual ocean closed edge cycle not found');
assert.equal(new Set(ring).size,ring.length);assert.ok(ring.every((v,i)=>wet(v)&&adj[v].includes(ring[(i+1)%ring.length])));
const geometry=ring.map(i=>{const {lat,lon}=directionToLatLon(Array.from(g.centers.subarray(i*3,i*3+3)));return {id:g.cellIds[i],areaM2:g.areas[i],lat,lon,elevation:getCellState(base,i).elevation};});
const fingerprint=()=>{const h=createHash('sha256').update(String(base.clock.ticks));for(const [k,v] of Object.entries(base.fields))if(ArrayBuffer.isView(v))h.update(k).update(Buffer.from(v.buffer,v.byteOffset,v.byteLength));return h.digest('hex');};
const before=fingerprint(),initial=geometry.map((c,i)=>cell(c.id,c.areaM2*20*1025,i===0?.04:.03,i===0?24:10)),stock0=totals(initial),mass=Math.min(...initial.map(c=>c.water+c.salt))*DT/(10*DAY);
const view=c=>{const p=phase(c.water,c.salt,c.H);return {id:c.id,waterKg:c.water,saltKg:c.salt,enthalpyJ:c.H,temperatureC:p.T,salinityGKg:p.salinityGKg,iceKg:p.ice};};
function run(direction){let cells=initial.map(c=>({...c})),series=[{day:0,cells:cells.map(view)}],ledger={seawaterKg:0,saltKg:0,absoluteEnthalpyJ:0},maxResidual={waterKg:0,saltKg:0,enthalpyJ:0};
 const edges=direction===0?[]:geometry.map((c,i)=>({from:c.id,to:geometry[(i+direction+geometry.length)%geometry.length].id,massKg:mass}));
 for(let k=1;k<=43200;k++){const x=advectLiquid(cells,edges);cells=x.cells;for(const r of x.receipts){ledger.seawaterKg+=r.massKg;ledger.saltKg+=r.saltKg;ledger.absoluteEnthalpyJ+=Math.abs(r.enthalpyJ);}const b=totals(cells);for(const [key,p] of [['waterKg','water'],['saltKg','salt'],['enthalpyJ','H']]){const residual=b[p]-stock0[p];assert.ok(close(b[p],stock0[p]));maxResidual[key]=Math.max(maxResidual[key],Math.abs(residual));}assert.ok(cells.every((c,i)=>close(c.water+c.salt,initial[i].water+initial[i].salt)));if(k===1&&direction!==0){const downstream=(direction+geometry.length)%geometry.length;assert.ok(view(cells[downstream]).temperatureC>10&&view(cells[downstream]).salinityGKg>30);}if(k%1440===0)series.push({day:k/1440,cells:cells.map(view)});}
 return {direction,steps:43200,series,ledger,maxResidual,final:totals(cells)};
}
const runs=[run(0),run(1),run(-1)];assert.deepEqual(runs[1],run(1));assert.equal(fingerprint(),before);assert.deepEqual(runs[0].series[0].cells,runs[0].series.at(-1).cells);assert.notDeepEqual(runs[1].series[1],runs[2].series[1]);
await mkdir(OUT,{recursive:true});
const report={contract:ADVECTION_CONTRACT,geometry,unitCases:10000,maxUnit,dtSeconds:DT,days:30,edgeMassKg:mass,runs,deterministic:true,nativeFieldsUnchanged:true,scope:'synthetic prescribed directional mass flux on actual ocean cell cycle; closed water/salt/enthalpy budget; no actual velocity, momentum, wind, pressure or observed SST skill'};
await writeFile(OUT+'/report.json',JSON.stringify(report,null,2));
const csv=['direction,day,id,temperatureC,salinityGKg,waterKg,saltKg,enthalpyJ,iceKg'];for(const r of runs)for(const d of r.series)for(const c of d.cells)csv.push([r.direction,d.day,c.id,c.temperatureC,c.salinityGKg,c.waterKg,c.saltKg,c.enthalpyJ,c.iceKg].join(','));
await writeFile(OUT+'/daily.csv',csv.join('\n')+'\n');
const fmt=x=>Number(x).toPrecision(6);
await writeFile(OUT+'/report.html','<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>해수 이동 연구 시험</title><style>body{font:16px system-ui;max-width:900px;margin:16px}table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:7px;border-bottom:1px solid #ddd;text-align:left}section{overflow-x:auto}</style><h1>F06 방향성 해수 이동 연구</h1><p>합성 해류 강제력 · 실제 해류 예측 또는 운영 UI 아님</p><p>물·염분 kg / 엔탈피 J. 30일, 60초 간격, 실제 인접 해양 셀 순환 경로.</p><section><table><thead><tr><th>방향</th><th>셀</th><th>초기 수온 °C</th><th>최종 수온 °C</th><th>최종 염분 g/kg</th></tr></thead><tbody>'+runs.flatMap(r=>r.series.at(-1).cells.map((c,i)=>'<tr><td>'+r.direction+'</td><td>'+c.id+'</td><td>'+fmt(r.series[0].cells[i].temperatureC)+'</td><td>'+fmt(c.temperatureC)+'</td><td>'+fmt(c.salinityGKg)+'</td></tr>')).join('')+'</tbody></table></section></html>');
console.log('E_F06_ADVECTION_PASS',JSON.stringify({...report,runs:runs.map(r=>({...r,series:[r.series[0],r.series[1],r.series.at(-1)]}))}));
