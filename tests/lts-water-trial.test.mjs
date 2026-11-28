import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {runWaterLtsTrial,trialAcceptedWaterInterval} from '../preview/engine/w3-lts-water-trial.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';

function fixture(){
 const g=createSimulationGrid({level:1}),n=g.cellCount,m=g.edgeCount;
 return {g,input:{initial:new Float64Array(n).fill(5),rainRate:new Float64Array(n),evapRate:new Float64Array(n),forwardRate:new Float64Array(m),reverseRate:new Float64Array(m),period:new Uint8Array(n).fill(60)}};
}
test('mixed cadence posts each interface once per event and conserves both cells',()=>{
 const {g,input}=fixture(),a=g.edgeCells[0],b=g.edgeCells[1];
 input.period[a]=30;input.forwardRate[0]=.01;input.reverseRate[0]=.005;input.rainRate[a]=.02;
 const original=input.initial.slice(),r=runWaterLtsTrial(g,input);
 assert.ok(Math.abs(r.stock[a]-(5+1.2-.6+.3))<1e-10);
 assert.ok(Math.abs(r.stock[b]-(5+.6-.3))<1e-10);
 assert.ok(Math.abs(r.forward[0]-.6)<1e-12&&Math.abs(r.reverse[0]-.3)<1e-12);
 assert.ok(r.summary.mixedEdges>0&&r.summary.edgeEvents<r.summary.uniform30EdgeEvents);
 assert.deepEqual(input.initial,original);
});
test('simultaneous donor limits prevent overdraw without creating water',()=>{
 const {g,input}=fixture();input.initial.fill(0);input.initial[g.edgeCells[0]]=1;
 input.period.fill(30);input.forwardRate.fill(1e5);input.reverseRate.fill(1e5);
 const r=runWaterLtsTrial(g,input);assert.ok(r.stock.every(x=>x>=0));assert.ok(r.summary.limitedEvents>0);
 assert.ok(Math.abs(r.stock.reduce((a,b)=>a+b,0)-1)<1e-12);
 input.evapRate.fill(1e6);assert.throws(()=>runWaterLtsTrial(g,input),/SOURCE_BUDGET/);
 input.evapRate.fill(0);input.period[0]=15;assert.throws(()=>runWaterLtsTrial(g,input),/PERIOD/);
});
test('actual pinned Earth interval: mixed 30/60s frozen-rate candidate stays isolated',async()=>{
 const files=await publicEarthInputs(),before=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const after=stepEarth(before),a=await encodeEarth(before),b=await encodeEarth(after);
 const r=trialAcceptedWaterInterval(before,after);
 assert.equal(r.cells,49152);assert.equal(r.edges,99406);assert.ok(r.fastCells>0&&r.slowCells>0&&r.mixedEdges>0);
 assert.ok(r.edgeEvents<r.uniform30EdgeEvents&&r.maxLocalToleranceRatio<=1);
 assert.equal(r.productionApproved,false);assert.equal(await encodeEarth(before),a);assert.equal(await encodeEarth(after),b);
 console.log('R03E1_ACTUAL',JSON.stringify(r));
});
