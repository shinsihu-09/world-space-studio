import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {runWaterSeries,compareEarthWaterSeries} from '../experiments/r03e2/lts-water-series.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
function fixture(){
 const g=createSimulationGrid({level:1,radius:100_000}),n=g.cellCount,z=()=>new Float64Array(n);
 const input={initial:z(),bed:z(),rainRate:z(),period:new Uint8Array(n).fill(60),soil:{initial:z(),capacity:Float64Array.from(g.areas,a=>a/1024),infiltrationRate:new Float64Array(n).fill(1/1024),evaporationRate:z()}};
 input.period[0]=30;return {g,input,z};
}
test('wet then dry: carry saturation, remove stored water, conserve separate cumulative pools',()=>{
 const {g,input,z}=fixture(),wet={rainRate:z().fill(1/1024),evaporationRate:z()},dry={rainRate:z(),evaporationRate:z().fill(1/1024)};
 const before=input.initial.slice(),soilBefore=input.soil.initial.slice();
 const r=runWaterSeries(g,input,[wet,wet,dry,dry,dry]);
 assert.equal(r.summary.seconds,300);assert.ok(r.intervals[1].soilStartM3>0&&r.summary.soilEvapM3>0&&r.summary.surfaceEvapM3>0);
 assert.ok(r.water.every(x=>x===0)&&r.soil.every(x=>x===0));assert.ok(r.summary.maxLocalToleranceRatio<=1);
 assert.deepEqual(input.initial,before);assert.deepEqual(input.soil.initial,soilBefore);
 for(let k=1;k<r.intervals.length;k++){assert.equal(r.intervals[k].surfaceStartM3,r.intervals[k-1].surfaceEndM3);assert.equal(r.intervals[k].soilStartM3,r.intervals[k-1].soilEndM3);}
 assert.throws(()=>runWaterSeries(g,input,[]),/INTERVALS/);
 assert.throws(()=>runWaterSeries(g,input,[wet,{rainRate:z()}]),/FORCING/);
});
test('actual Earth: ten consecutive minutes and nonzero prescribed evaporation sensitivity',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s);
 const base=compareEarthWaterSeries(s),sensitivity=compareEarthWaterSeries(s,{intervalCount:10,evaporationMmPerHour:1});
 for(const r of [base,sensitivity]){
  assert.equal(r.mixed.cells,49152);assert.equal(r.mixed.seconds,600);assert.equal(r.mixed.intervalCount,10);
  assert.ok(r.mixed.maxLocalToleranceRatio<=1&&r.uniform75.maxLocalToleranceRatio<=1);
  assert.ok(r.mixed.edgeEvents<r.uniform75.edgeEvents&&Number.isFinite(r.surfaceError.maxDepthM)&&Number.isFinite(r.soilError.maxDepthM));
  assert.equal(r.productionApproved,false);
 }
 assert.equal(base.mixed.surfaceEvapM3+base.mixed.soilEvapM3,0);
 assert.ok(sensitivity.mixed.surfaceEvapM3+sensitivity.mixed.soilEvapM3>0);
 assert.equal(sensitivity.evaporationMode,'prescribed-sensitivity-not-observed');
 assert.equal(base.mixed.rainM3,sensitivity.mixed.rainM3);
 assert.ok(sensitivity.mixed.surfaceEndM3+sensitivity.mixed.soilEndM3<base.mixed.surfaceEndM3+base.mixed.soilEndM3);
 assert.equal(await encodeEarth(s),before);console.log('R03E2C2_ACTUAL',JSON.stringify({base,sensitivity}));
});
