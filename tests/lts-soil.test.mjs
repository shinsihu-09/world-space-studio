import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {solveSurfaceTrial} from '../experiments/r03e2/lts-surface.js';
import {compareEarthSoilTrial} from '../experiments/r03e2/lts-soil.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';

function fixture(){
 const g=createSimulationGrid({level:1,radius:100_000}),n=g.cellCount;
 const input={initial:new Float64Array(n),bed:new Float64Array(n),rainRate:new Float64Array(n),period:new Uint8Array(n).fill(60),soil:{initial:new Float64Array(n),capacity:Float64Array.from(g.areas,a=>a/1024),evaporationRate:new Float64Array(n),infiltrationRate:new Float64Array(n)}};
 input.period[0]=30;return {g,input};
}
const near=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
test('two pools: saturation bounds infiltration and retains excess rain',()=>{
 const {g,input}=fixture();input.rainRate.fill(1/1024);input.soil.infiltrationRate.fill(1/1024);
 const a=input.soil.initial.slice(),r=solveSurfaceTrial(g,input);
 for(let i=0;i<g.cellCount;i++){near(r.soilWater[i]/g.areas[i],1/1024);near(r.water[i]/g.areas[i],59/1024);}
 assert.deepEqual(input.soil.initial,a);assert.ok(r.summary.infiltrationM3>0&&r.summary.maxLocalToleranceRatio<=1);
});
test('evaporation draws surface first, then soil; excess demand creates no negative stock',()=>{
 const {g,input}=fixture();for(let i=0;i<g.cellCount;i++){input.initial[i]=g.areas[i]/1024;input.soil.initial[i]=g.areas[i]/1024;}
 input.soil.evaporationRate.fill(1/1024);
 const r=solveSurfaceTrial(g,input);assert.ok(r.water.every(x=>x===0)&&r.soilWater.every(x=>x===0));
 near(r.summary.surfaceEvapM3,r.summary.surfaceStartM3,1e-6);near(r.summary.soilEvapM3,r.summary.soilStartM3,1e-6);
 input.soil.initial[0]=input.soil.capacity[0]*2;assert.throws(()=>solveSurfaceTrial(g,input),/SOIL_CAPACITY/);
});
test('actual Earth two-pool candidate: infiltration, separate ledgers, CP36 unchanged',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),r=compareEarthSoilTrial(s);
 assert.equal(r.mixed.cells,49152);assert.equal(r.mixed.edges,99406);assert.ok(r.mixed.infiltrationM3>0&&r.mixed.soilEndM3>=r.mixed.soilStartM3);
 for(const x of [r.mixed,r.uniform1875]){assert.ok(x.maxLocalToleranceRatio<=1);assert.equal(x.surfaceEvapM3,0);assert.equal(x.soilEvapM3,0);}
 assert.ok(Math.abs(r.mixed.rainM3-r.uniform1875.rainM3)<=1e-5);
 assert.ok(Number.isFinite(r.surfaceError.maxDepthM)&&Number.isFinite(r.soilError.maxDepthM)&&r.productionApproved===false);
 assert.equal(await encodeEarth(s),before);console.log('R03E2C1_ACTUAL',JSON.stringify(r));
});
