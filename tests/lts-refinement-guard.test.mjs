import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulationGrid} from '../preview/engine/simulation-grid.js';
import {refineWaterInterval} from '../experiments/r03e2/lts-refinement-guard.js';
import {earthSoilInput} from '../experiments/r03e2/lts-soil.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
function fixture(){
 const g=createSimulationGrid({level:2,radius:100_000}),n=g.cellCount,z=()=>new Float64Array(n);
 const input={initial:z(),bed:z(),rainRate:z(),period:Uint8Array.from(g.areas,(_,i)=>i%2?30:60),manningN:.005,soil:{initial:z(),capacity:Float64Array.from(g.areas,a=>a/1024),infiltrationRate:z(),evaporationRate:z()}};
 return {g,input};
}
test('still lake accepts the original cadence only after comparison; budget failure returns no state',()=>{
 const {g,input}=fixture();input.initial=Float64Array.from(g.areas,a=>2*a);
 const r=refineWaterInterval(g,input);
 assert.equal(r.accepted,true);assert.equal(r.selected.mode,'mixed');assert.equal(r.attempts.length,2);
 assert.equal(r.comparison.eligible,true);assert.deepEqual(r.result.water,input.initial);
 assert.equal(r.edgeEvaluations,r.attempts.reduce((a,b)=>a+b.events,0));assert.equal(r.productionApproved,false);
 const denied=refineWaterInterval(g,input,{maxEdgeEvaluations:1});
 assert.equal(denied.accepted,false);assert.equal(denied.result,null);assert.equal(denied.reason,'WORK_BUDGET_EXHAUSTED');assert.equal(denied.edgeEvaluations,0);
});
test('strong gradient retries finer than former 1.875 s floor; limited or inaccurate trials cannot be returned',()=>{
 const {g,input}=fixture();input.initial=Float64Array.from(g.areas,(a,i)=>a*(i%2?512:2048));
 const before=input.initial.slice(),r=refineWaterInterval(g,input,{maxEdgeEvaluations:45000});
 assert.ok(r.attempts[0].limited>0);assert.ok(r.attempts.some(x=>x.quantum<1.875));
 assert.ok(r.edgeEvaluations<=45000);assert.equal(r.edgeEvaluations,r.attempts.reduce((a,b)=>a+b.events,0));
 if(r.accepted){const selected=r.attempts[r.selected.index],reference=r.attempts[r.selected.index+1];assert.equal(selected.limited,0);assert.equal(reference.limited,0);assert.equal(r.comparison.eligible,true);}
 else{assert.equal(r.result,null);assert.ok(['WORK_BUDGET_EXHAUSTED','REFINEMENT_FLOOR_REACHED'].includes(r.reason));}
 assert.deepEqual(input.initial,before);assert.equal(r.productionApproved,false);
 console.log('R03F2B_STRESS',JSON.stringify({...r,result:r.result?.summary??null}));
});
test('actual Earth verifies the original mixed interval against the next uniform interval without changing CP36',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),r=refineWaterInterval(s.grid,earthSoilInput(s));
 assert.equal(r.accepted,true);assert.equal(r.selected.mode,'mixed');assert.equal(r.attempts.length,2);
 assert.equal(r.attempts[0].events,167146);assert.equal(r.attempts[1].events,397624);
 assert.equal(r.comparison.eligible,true);assert.equal(r.productionApproved,false);assert.equal(await encodeEarth(s),before);
 console.log('R03F2B_EARTH',JSON.stringify({...r,result:r.result.summary}));
});
