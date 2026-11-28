import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldCycle,advanceWorldCycle} from '../experiments/mvp/world-cycle.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
test('MVP native Earth and illustrative carbon cycle advance together without changing original CP36',async()=>{
 const files=await publicEarthInputs(),earth=await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)])));
 const before=await encodeEarth(earth),base=createWorldCycle(earth),a=advanceWorldCycle(base),b=advanceWorldCycle(a);
 assert.equal(b.ticks,120000000n);assert.equal(b.earth.grid.cellCount,49152);
 assert.equal(base.ticks,0n);assert.equal(await encodeEarth(earth),before);
 for(const x of [a,b]){
   assert.ok(Math.abs(x.last.residualKg)<=1e-8+1e-12*x.initialCarbonKg);
   assert.ok(Object.values(x.carbon).every(v=>v.every(z=>Number.isFinite(z)&&z>=0)));
   assert.ok(Object.values(x.last.flowsKg).every(v=>v>=0));
   assert.ok(x.last.flowsKg.mortality>0&&x.last.flowsKg.decomposition>0&&x.last.flowsKg.respiration>0);
   assert.equal(x.productionApproved,false);
 }
 assert.ok(b.last.flowsKg.fixation>0);
 assert.throws(()=>advanceWorldCycle({...base,ticks:1n}),/CLOCK/);
 console.log('MVP1_CYCLE',JSON.stringify({ticks:String(b.ticks),cells:b.earth.grid.cellCount,first:a.last,second:b.last,productionApproved:false}));
});
