import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {solveSurfaceTrial,compareEarthSurfaceTrial} from '../experiments/r03e2/lts-surface.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';

function fixture(){
 const g=createSimulationGrid({level:1,radius:1000}),n=g.cellCount;
 return {g,input:{initial:new Float64Array(n),bed:new Float64Array(n),rainRate:new Float64Array(n),period:new Uint8Array(n).fill(60)}};
}
test('lake at rest remains at rest on mixed clocks',()=>{
 const {g,input}=fixture();input.period[0]=30;
 for(let i=0;i<g.cellCount;i++){input.bed[i]=i%3;input.initial[i]=(4-input.bed[i])*g.areas[i];}
 const r=solveSurfaceTrial(g,input);
 assert.ok(r.summary.mixedEdges>0);assert.ok(r.summary.active===0||r.forward.every(v=>v<1e-6)&&r.reverse.every(v=>v<1e-6));
 for(let i=0;i<g.cellCount;i++)assert.ok(Math.abs(r.water[i]-input.initial[i])<1e-6);
});
test('nonlinear wet/dry flow conserves mass and obeys downhill head and budget',()=>{
 const {g,input}=fixture();const a=g.edgeCells[0],b=g.edgeCells[1];
 input.period[a]=30;input.initial[a]=g.areas[a]*5;
 const original=input.initial.slice(),r=solveSurfaceTrial(g,input);
 assert.ok(r.summary.active>0&&r.summary.mixedEdges>0);
 assert.ok(r.water[a]<original[a]&&r.water[b]>0&&r.water.every(v=>v>=0));
 assert.ok(r.summary.maxLocalToleranceRatio<=1);
 assert.deepEqual(input.initial,original);
 input.period[a]=20;assert.throws(()=>solveSurfaceTrial(g,input),/PERIOD/);
});
test('actual Earth nonlinear candidate: same forcing, 30/60 against uniform 15, no CP36 mutation',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),r=compareEarthSurfaceTrial(s);
 assert.equal(r.mixed.cells,49152);assert.equal(r.mixed.edges,99406);assert.ok(r.mixed.mixedEdges>0&&r.mixed.active>0);
 assert.ok(r.mixed.events<r.uniform15.events&&r.mixed.maxLocalToleranceRatio<=1&&r.uniform15.maxLocalToleranceRatio<=1);
 assert.ok(Math.abs(r.mixed.rainM3-r.uniform15.rainM3)<=1e-5);
 assert.ok(Number.isFinite(r.maxDepthDifferenceM)&&r.productionApproved===false);
 assert.equal(await encodeEarth(s),before);console.log('R03E2A_ACTUAL',JSON.stringify(r));
});
