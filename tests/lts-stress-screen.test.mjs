import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {screenStrongFlow} from '../experiments/r03e2/lts-stress-screen.js';
import {runWaterSeries} from '../experiments/r03e2/lts-water-series.js';
function fixture(){
 const g=createSimulationGrid({level:2,radius:100_000}),n=g.cellCount,z=()=>new Float64Array(n);
 const input={initial:z(),bed:z(),rainRate:z(),period:Uint8Array.from(g.areas,(_,i)=>i%2?30:60),manningN:.005,soil:{initial:z(),capacity:Float64Array.from(g.areas,a=>a/1024),infiltrationRate:z(),evaporationRate:z()}};
 return {g,input,z,forcing:Array.from({length:3},()=>({rainRate:z(),evaporationRate:z()}))};
}
test('stationary uniform wet lake passes both-pool screening without limiter',()=>{
 const {g,input,forcing}=fixture();
 input.initial=Float64Array.from(g.areas,a=>2*a);
 const r=screenStrongFlow(g,input,forcing);
 assert.equal(r.mixed.active,0);assert.equal(r.mixed.limited,0);
 assert.equal(r.screeningPassed,true);assert.deepEqual(r.reasons,[]);
 assert.equal(r.productionApproved,false);
});
test('artificial high-head gradient triggers limiter and is rejected even if conservative',()=>{
 const {g,input,forcing}=fixture();
 // Deliberately extreme synthetic depths, not observed Earth water levels.
 input.initial=Float64Array.from(g.areas,(a,i)=>a*(i%2?512:2048));
 const before=input.initial.slice(),soilBefore=input.soil.initial.slice();
 const r=screenStrongFlow(g,input,forcing);
 console.log('R03F2A_STRESS',JSON.stringify(r));
 assert.ok(r.mixed.limited>0&&r.mixed.active>=r.mixed.limited);
 assert.equal(r.screeningPassed,false);assert.ok(r.reasons.includes('CANDIDATE_LIMITED'));
 for(const q of [r.mixed,...r.uniform])assert.ok(q.maxLocalToleranceRatio<=1&&q.limitedFraction>=0&&q.limitedFraction<=1);
 assert.equal(r.productionApproved,false);
 assert.deepEqual(input.initial,before);assert.deepEqual(input.soil.initial,soilBefore);
});
test('wet/dry front under extreme artificial head: nonnegative stocks, paired postings and no false approval',()=>{
 const {g,input,forcing}=fixture();
 const donor=g.edgeCells[0],receiver=g.edgeCells[1];
 input.initial[donor]=g.areas[donor]*2048;
 const r=runWaterSeries(g,input,forcing);
 assert.ok(r.water.every(v=>Number.isFinite(v)&&v>=0)&&r.soil.every(v=>Number.isFinite(v)&&v>=0));
 assert.ok(r.intervals.some(x=>x.limited>0));
 assert.ok(r.summary.maxLocalToleranceRatio<=1);
 // This solver may suppress inflow to a dry endpoint with its own outgoing
 // demand. Do not equate conservative posting with validated front speed.
 assert.ok(r.postings.forward.every(v=>v>=0)&&r.postings.reverse.every(v=>v>=0));
 assert.ok(r.water[donor]<input.initial[donor]&&r.water[receiver]>0);
 const s=screenStrongFlow(g,input,forcing);assert.equal(s.screeningPassed,false);assert.ok(s.reasons.includes('CANDIDATE_LIMITED'));
 assert.throws(()=>screenStrongFlow(g,input,[],{}),/HORIZON/);
});
