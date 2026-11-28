import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {solveMidpointTrial,compareMidpointRefinement} from '../experiments/r03e2/lts-midpoint.js';
import {assessMidpointReport} from '../experiments/r03e2/lts-midpoint-screen.js';
import {earthSoilInput} from '../experiments/r03e2/lts-soil.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
function fixture(){
 const g=createSimulationGrid({level:2,radius:100_000}),n=g.cellCount,z=()=>new Float64Array(n);
 return {g,input:{initial:Float64Array.from(g.areas,a=>2*a),bed:z(),rainRate:z(),soil:{initial:z(),capacity:Float64Array.from(g.areas,a=>a/1024),infiltrationRate:z(),evaporationRate:z()}}};
}
test('midpoint preserves stationary lake exactly and rejects budget before work',()=>{
 const {g,input}=fixture(),r=solveMidpointTrial(g,input);
 assert.equal(r.accepted,true);assert.deepEqual(r.result.water,input.initial);assert.ok(r.result.forward.every(v=>v===0)&&r.result.reverse.every(v=>v===0));
 assert.equal(r.edgeEvaluations,2*g.edgeCount*4);assert.equal(r.productionApproved,false);
 const denied=solveMidpointTrial(g,input,{maxEdgeEvaluations:1});assert.equal(denied.result,null);assert.equal(denied.edgeEvaluations,0);
});
test('midpoint fails closed on unstable extreme gradient without mutating inputs',()=>{
 const {g,input}=fixture();input.manningN=.005;input.initial=Float64Array.from(g.areas,(a,i)=>a*(i%2?512:2048));
 const before=input.initial.slice(),r=solveMidpointTrial(g,input);
 assert.equal(r.accepted,false);assert.equal(r.result,null);assert.match(r.reason,/STABILITY/);assert.deepEqual(input.initial,before);
});
test('actual Earth original midpoint rejection and SSPRK2 vs Euler at equal edge-work, unchanged CP36',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),input=earthSoilInput(s),original=compareMidpointRefinement(s.grid,input);
 console.log('R03F3B3_MIDPOINT_REJECTION',JSON.stringify(original));
 assert.equal(original.accepted,false);assert.equal(original.reason,'CORRECTOR_STABILITY');assert.equal(original.productionApproved,false);
 assert.ok(original.stability.donorExceeded||original.stability.conductanceExceeded);
 const r=compareMidpointRefinement(s.grid,input,{scheme:'ssprk2'});
 console.log('R03F3B3_SSPRK2',JSON.stringify(r));
 const screen=assessMidpointReport(r);console.log('R03F3B4_SCREEN',JSON.stringify(screen));
 assert.equal(screen.productionApproved,false);
 assert.equal(r.accepted,true);assert.equal(r.productionApproved,false);assert.equal(r.rows.length,3);
 assert.equal(r.referenceQuantum,1.875);
 for(const row of r.rows){
   assert.equal(row.edgeEvaluations,row.euler.events);assert.ok(row.midpoint.maxLocalToleranceRatio<=1);
   for(const k of ['forward','reverse'])assert.ok(Number.isFinite(row.midpointError[k].relativeL1)&&Number.isFinite(row.eulerError[k].relativeL1));
 }
 assert.equal(await encodeEarth(s),before);
});

test('SSPRK2 can transport across a wet/dry front without spending unreceived water',()=>{
 const {g,input}=fixture();input.initial.fill(0);input.initial[0]=g.areas[0]*2;
 const before=input.initial.slice(),r=solveMidpointTrial(g,input,{scheme:'ssprk2'});
 assert.equal(r.accepted,true);assert.equal(r.scheme,'ssprk2');assert.ok(r.result.water.every(v=>v>=0));assert.ok(r.result.water.some((v,i)=>i!==0&&v>0));assert.ok(r.result.summary.maxLocalToleranceRatio<=1);
 assert.deepEqual(input.initial,before);assert.equal(r.productionApproved,false);
});
