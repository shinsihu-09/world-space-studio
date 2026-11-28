import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
import {earthSoilInput} from '../experiments/r03e2/lts-soil.js';
import {benchmarkWaterSeries,summarizeTimings} from '../experiments/r03e2/lts-benchmark.mjs';
test('timing statistics, order and invalid inputs',()=>{
 assert.deepEqual(summarizeTimings([7,1,3]),{count:3,minMs:1,medianMs:3,maxMs:7,samplesMs:[7,1,3]});
 assert.equal(summarizeTimings([8,2,4,6]).medianMs,5);
 assert.throws(()=>summarizeTimings([0]),/TIMINGS/);
 const g=createSimulationGrid({level:1,radius:100_000}),n=g.cellCount,z=()=>new Float64Array(n);
 const input={initial:z(),bed:z(),rainRate:z(),period:new Uint8Array(n).fill(60),soil:{initial:z(),capacity:Float64Array.from(g.areas,a=>a/1024),infiltrationRate:z(),evaporationRate:z()}};
 input.period[0]=30;
 const forcing=[{rainRate:z().fill(1/1024),evaporationRate:z()}];
 const r=benchmarkWaterSeries(g,input,forcing,{pairs:3});
 assert.equal(r.deterministic,true);assert.equal(r.screeningPassed,true);assert.equal(r.productionApproved,false);
 assert.equal(new Set(r.orders.map(x=>x.join('|'))).size,3);
 for(const k of Object.keys(r.timings)){assert.equal(r.timings[k].count,3);assert.ok(r.metrics[k].maxLocalToleranceRatio<=1);}
 assert.throws(()=>benchmarkWaterSeries(g,input,forcing,{pairs:2}),/PAIRS/);
});
test('actual Earth paired wall-clock benchmark with repeatability and accuracy screening',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),input=earthSoilInput(s);
 const forcing=Array.from({length:3},()=>({rainRate:input.rainRate,evaporationRate:input.soil.evaporationRate}));
 const r=benchmarkWaterSeries(s.grid,input,forcing,{pairs:5});
 for(const k of Object.keys(r.timings)){assert.equal(r.timings[k].count,5);assert.ok(r.metrics[k].maxLocalToleranceRatio<=1);assert.equal(r.metrics[k].cells,49152);assert.equal(r.metrics[k].seconds,180);}
 assert.ok(r.metrics.mixed.edgeEvents<r.metrics.uniform15.edgeEvents&&r.metrics.uniform15.edgeEvents<r.metrics.uniform75.edgeEvents);
 assert.ok(r.screeningPassed&&r.deterministic);assert.equal(r.productionApproved,false);
 assert.equal(await encodeEarth(s),before);console.log('R03E3A_ACTUAL',JSON.stringify(r));
});
