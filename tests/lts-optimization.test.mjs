import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {solveSurfaceTrial} from '../experiments/r03e2/lts-surface.js';
import {runWaterSeries} from '../experiments/r03e2/lts-water-series.js';
import {assertExactWaterSeries,benchmarkOptimization} from '../experiments/r03e2/lts-opt-benchmark.mjs';
import {earthSoilInput} from '../experiments/r03e2/lts-soil.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
test('optimized exact equality across schedules, wet/dry sources, both pools and surface only',()=>{
 const g=createSimulationGrid({level:1,radius:100_000}),n=g.cellCount,z=()=>new Float64Array(n);
 const bed=Float64Array.from(g.areas,(_,i)=>i%4),initial=Float64Array.from(g.areas,(a,i)=>i%3===0?a*.2:0);
 const capacity=Float64Array.from(g.areas,a=>a/1024),soil={initial:z(),capacity,infiltrationRate:z().fill(1e-6),evaporationRate:z()};
 const forcing=[{rainRate:z().fill(1e-5),evaporationRate:z()},{rainRate:z(),evaporationRate:z().fill(1e-6)}];
 for(const quantum of [15,7.5,3.75,1.875]){
  const input={initial,bed,rainRate:forcing[0].rainRate,period:Float64Array.from(g.areas,(_,i)=>[quantum,30,60][i%3]),quantum,soil};
  const a=runWaterSeries(g,input,forcing,{optimized:false}),b=runWaterSeries(g,input,forcing,{optimized:true});
  assertExactWaterSeries(a,b);assert.ok(b.summary.maxLocalToleranceRatio<=1);
  assert.deepEqual(solveSurfaceTrial(g,{...input,soil:null},{optimized:true}),solveSurfaceTrial(g,{...input,soil:null},{optimized:false}));
 }
 assert.throws(()=>runWaterSeries(g,{soil},forcing,{optimized:1}),/OPTIMIZATION_MODE/);
});
test('actual Earth same-cadence optimization is exact and measured, not a timing gate',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),input=earthSoilInput(s);
 const forcing=Array.from({length:3},()=>({rainRate:input.rainRate,evaporationRate:input.soil.evaporationRate}));
 const r=benchmarkOptimization(s.grid,input,forcing);
 assert.equal(r.reference.count,5);assert.equal(r.optimized.count,5);assert.equal(r.metrics.cells,49152);
 assert.equal(r.metrics.seconds,180);assert.equal(r.metrics.edgeEvents,501438);assert.equal(r.exact,true);
 assert.ok(r.metrics.maxLocalToleranceRatio<=1&&Number.isFinite(r.medianSpeedup)&&r.medianSpeedup>0);
 assert.equal(r.productionApproved,false);assert.equal(await encodeEarth(s),before);
 console.log('R03E3B_ACTUAL',JSON.stringify(r));
});
