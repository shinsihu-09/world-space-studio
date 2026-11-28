import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {solveSurfaceTrial,earthSurfaceInput} from '../experiments/r03e2/lts-surface.js';
import {assessSurfaceConvergence,depthError} from '../experiments/r03e2/lts-convergence.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';

function fixture(){
 const g=createSimulationGrid({level:1,radius:100_000}),n=g.cellCount;
 return {g,input:{initial:new Float64Array(n),bed:new Float64Array(n),rainRate:new Float64Array(n),period:new Uint8Array(n).fill(60)}};
}
test('fractional scheduling covers each edge and exactly integrates spatially uniform rain',()=>{
 const {g,input}=fixture();input.rainRate.fill(1e-5);input.period[0]=30;
 const r=assessSurfaceConvergence(g,input);
 assert.deepEqual(r.uniform.map(x=>x.events),[4,8,16,32].map(k=>k*g.edgeCount));
 assert.ok(r.screeningPassed&&r.contracting&&r.productionApproved===false);
 for(const dt of [15,7.5,3.75,1.875]){
  const x=solveSurfaceTrial(g,{...input,quantum:dt,period:new Float64Array(g.cellCount).fill(dt)});
  for(let i=0;i<g.cellCount;i++)assert.ok(Math.abs(x.water[i]/g.areas[i]-.0006)<1e-12);
 }
 assert.throws(()=>solveSurfaceTrial(g,{...input,quantum:10}),/QUANTUM/);
 assert.throws(()=>solveSurfaceTrial(g,{...input,quantum:7.5,period:new Float64Array(g.cellCount).fill(22.5)}),/PERIOD/);
});
test('nonuniform wet/dry refinement reports errors and rejects a zero error budget',()=>{
 const {g,input}=fixture(),a=g.edgeCells[0];input.initial[a]=g.areas[a]*5;input.period[a]=30;
 const r=assessSurfaceConvergence(g,input,{maxDepthM:0,relativeVolumeL1:0,refinementSlackM:0});
 assert.equal(r.screeningPassed,false);assert.ok(r.reasons.includes('CANDIDATE_ERROR'));
 assert.ok(r.candidate.absoluteVolumeM3>0&&r.pairwise.length===3);
 for(const s of [r.mixed,...r.uniform])assert.ok(s.maxLocalToleranceRatio<=1);
 assert.equal(depthError(g,input.initial,new Float64Array(g.cellCount)).relativeVolumeL1,null);
});
test('actual Earth four-level self-convergence screening, same starting CP36',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),r=assessSurfaceConvergence(s.grid,earthSurfaceInput(s));
 assert.deepEqual(r.uniform.map(x=>x.quantum),[15,7.5,3.75,1.875]);
 assert.equal(r.mixed.cells,49152);assert.equal(r.mixed.edges,99406);
 assert.ok(r.uniform.every(x=>x.maxLocalToleranceRatio<=1&&Math.abs(x.rainM3-r.mixed.rainM3)<=1e-5));
 assert.ok(r.candidate.maxDepthM<=r.thresholds.maxDepthM&&r.candidate.relativeVolumeL1<=r.thresholds.relativeVolumeL1);
 assert.equal(r.screeningPassed,r.reasons.length===0);assert.equal(r.productionApproved,false);
 assert.equal(await encodeEarth(s),before);console.log('R03E2B_ACTUAL',JSON.stringify(r));
});
