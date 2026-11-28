// R03F1-A: maximum bounded one-hour trial and restart-by-stock continuity.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {DEFAULT_SURFACE_OPTIMIZED,solveSurfaceTrial} from '../experiments/r03e2/lts-surface.js';
import {runWaterSeries,compareEarthWaterSeries} from '../experiments/r03e2/lts-water-series.js';
import {assertExactWaterSeries} from '../experiments/r03e2/lts-opt-benchmark.mjs';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
const close=(a,b)=>assert.ok(Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b)),`${a} != ${b}`);

test('reference default restored; one-hour variable forcing and six restart segments preserve stocks',()=>{
 const g=createSimulationGrid({level:1,radius:100_000}),n=g.cellCount,z=()=>new Float64Array(n);
 const input={initial:Float64Array.from(g.areas,(a,i)=>i%3===0?a*.02:0),bed:Float64Array.from(g.areas,(_,i)=>i%5),rainRate:z(),period:Uint8Array.from(g.areas,(_,i)=>i%2?30:60),soil:{initial:Float64Array.from(g.areas,a=>a/2048),capacity:Float64Array.from(g.areas,a=>a/1024),infiltrationRate:z().fill(1e-6),evaporationRate:z()}};
 // Begin with evaporation while some cells have no surface water but have
 // stored soil water; later rain replenishes both pools. This exercises all
 // three source pathways rather than allowing rainfall to mask soil loss.
 const forcing=Array.from({length:60},(_,k)=>({rainRate:Float64Array.from(g.areas,(_,i)=>k%20>=10&&i%3!==0?1e-5:0),evaporationRate:z().fill(k%20<10?5e-6:0)}));
 assert.equal(DEFAULT_SURFACE_OPTIMIZED,false);
 const a=runWaterSeries(g,input,forcing),reference=runWaterSeries(g,input,forcing,{optimized:false});
 assertExactWaterSeries(a,reference);
 assert.deepEqual(solveSurfaceTrial(g,input),solveSurfaceTrial(g,input,{optimized:false}));
 assert.equal(a.summary.seconds,3600);assert.equal(a.intervals.length,60);
 assert.ok(a.intervals[0].surfaceEvapM3>0,'first dry interval must remove surface water');
 assert.ok(a.intervals[0].soilEvapM3>0,'first dry interval must remove stored soil water');
 assert.ok(a.intervals.slice(10,20).some(x=>x.infiltrationM3>0),'wet phase must replenish soil');
 assert.ok(a.summary.surfaceEvapM3>0&&a.summary.soilEvapM3>0&&a.summary.infiltrationM3>0);
 const stocks=input.initial.slice(),soilStocks=input.soil.initial.slice();
 let water=stocks,soil=soilStocks;const chunks=[];
 for(let k=0;k<60;k+=10){
   const r=runWaterSeries(g,{...input,initial:water,soil:{...input.soil,initial:soil}},forcing.slice(k,k+10));
   water=r.water;soil=r.soil;chunks.push(r);
 }
 assert.deepEqual(water,a.water);assert.deepEqual(soil,a.soil);
 for(const key of Object.keys(a.postings))for(let i=0;i<a.postings[key].length;i++)close(a.postings[key][i],chunks.reduce((v,c)=>v+c.postings[key][i],0));
 for(const x of [a,...chunks])assert.ok(x.summary.maxLocalToleranceRatio<=1);
 assert.throws(()=>runWaterSeries(g,input,[...forcing,forcing[0]]),/INTERVALS/);
 assert.deepEqual(input.initial,stocks);assert.deepEqual(input.soil.initial,soilStocks);
});
test('actual Earth maximum one-hour mixed vs uniform 7.5s trial, accuracy and cumulative conservation',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),r=compareEarthWaterSeries(s,{intervalCount:60});
 assert.equal(r.mixed.cells,49152);assert.equal(r.mixed.edges,99406);assert.equal(r.mixed.seconds,3600);assert.equal(r.mixed.intervalCount,60);
 assert.equal(r.mixed.edgeEvents,10028760);assert.equal(r.uniform75.edgeEvents,47714880);
 for(const q of [r.mixed,r.uniform75])assert.ok(q.maxLocalToleranceRatio<=1);
 close(r.mixed.rainM3,r.uniform75.rainM3);
 const thresholds={maxDepthM:1e-4,relativeVolumeL1:1e-4};
 const screeningPassed=[r.surfaceError,r.soilError].every(x=>x.maxDepthM<=thresholds.maxDepthM&&x.relativeVolumeL1!==null&&x.relativeVolumeL1<=thresholds.relativeVolumeL1);
 console.log('R03F1A_ACTUAL',JSON.stringify({...r,thresholds,screeningPassed}));
 assert.equal(screeningPassed,true);assert.equal(r.productionApproved,false);assert.equal(await encodeEarth(s),before);
});
