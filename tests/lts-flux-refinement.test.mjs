import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {grossFluxError,refineWaterInterval,refineWaterIntervalWithFlux} from '../experiments/r03e2/lts-refinement-guard.js';
import {earthSoilInput} from '../experiments/r03e2/lts-soil.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
test('gross directional error detects hidden exchange and zero reference without inventing ratios',()=>{
 const f=v=>Float64Array.from(v);
 assert.deepEqual(grossFluxError(f([5,0]),f([0,5])),{absoluteL1M3:10,referenceM3:5,maxAbsoluteM3:5,relativeL1:2});
 assert.equal(grossFluxError(f([1]),f([0])).relativeL1,null);
 assert.equal(grossFluxError(f([0]),f([0])).relativeL1,0);
 assert.throws(()=>grossFluxError(f([-1]),f([0])),/FLUX_VALUE/);
 assert.throws(()=>grossFluxError(f([0,1]),f([0])),/FLUX_SHAPE/);
});
test('still lake passes strict flux guard; disabling the new gate is rejected',()=>{
 const g=createSimulationGrid({level:2,radius:100_000}),n=g.cellCount,z=()=>new Float64Array(n);
 const input={initial:Float64Array.from(g.areas,a=>2*a),bed:z(),rainRate:z(),period:new Uint8Array(n).fill(60),soil:{initial:z(),capacity:Float64Array.from(g.areas,a=>a/1024),infiltrationRate:z(),evaporationRate:z()}};
 const r=refineWaterIntervalWithFlux(g,input);
 assert.equal(r.accepted,true);assert.equal(r.selected.mode,'mixed');assert.equal(r.comparison.fluxPassed,true);assert.equal(r.comparison.forward.relativeL1,0);assert.equal(r.comparison.reverse.relativeL1,0);
 assert.equal(r.productionApproved,false);
 assert.throws(()=>refineWaterIntervalWithFlux(g,input,{relativeEdgeL1:null}),/EDGE_THRESHOLD/);
});
test('actual Earth: stock-only false positive rejected by directional flux screen within work budget',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),input=earthSoilInput(s);
 const old=refineWaterInterval(s.grid,input,{maxEdgeEvaluations:564770});
 assert.equal(old.accepted,true);assert.equal(old.comparison.stocksPassed,true);assert.equal(old.comparison.fluxPassed,null);
 const strict=refineWaterIntervalWithFlux(s.grid,input,{maxEdgeEvaluations:4000000});
 const pair=strict.attempts[1].comparison;
 assert.equal(pair.stocksPassed,true);assert.equal(pair.limiterPassed,true);assert.equal(pair.fluxPassed,false);assert.equal(pair.eligible,false);
 assert.ok(strict.attempts.length>2&&strict.edgeEvaluations<=4000000);
 assert.equal(strict.edgeEvaluations,strict.attempts.reduce((v,x)=>v+x.events,0));
 if(strict.accepted){assert.equal(strict.comparison.fluxPassed,true);assert.notEqual(strict.selected.mode,'mixed');}
 else{assert.equal(strict.result,null);assert.ok(['WORK_BUDGET_EXHAUSTED','REFINEMENT_FLOOR_REACHED'].includes(strict.reason));}
 assert.equal(strict.productionApproved,false);assert.equal(await encodeEarth(s),before);
 console.log('R03F3B2_FLUX',JSON.stringify({...strict,result:strict.result?.summary??null}));
});
