import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlanetWater,advancePlanetWater,advanceForcedEarthWater} from '../experiments/mvp/planet-water.js';
import {createWorldCycle} from '../experiments/mvp/world-cycle.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
test('synthetic closed water cycle executes every exchange in two consecutive intervals',()=>{
 const initial=createPlanetWater(),before=structuredClone(initial),a=advancePlanetWater(initial),b=advancePlanetWater(a);
 assert.equal(b.ticks,120000000n);assert.deepEqual(initial,before);assert.deepEqual(b,advancePlanetWater(a));
 for(const s of [a,b]){
   assert.equal(s.last.postings.length,9);assert.equal(new Set(s.last.postings.map(x=>x.kind)).size,9);
   assert.ok(s.last.postings.every(x=>x.amountM3>0));
   assert.ok(Object.values(s.water).every(v=>Number.isFinite(v)&&v>=0));
   assert.ok(Math.abs(s.last.residualM3)<1e-8&&Math.abs(s.last.carbonResidualKg)<1e-8);
   assert.ok(s.water.soil<=s.soilCapacityM3&&s.last.growthKg>0);assert.equal(s.productionApproved,false);
 }
 console.log('MVP03_CLOSED',JSON.stringify({first:a.last,second:b.last,ticks:String(b.ticks),mask:b.mask}));
});
test('dry and saturated boundaries do not create water or overfill soil',()=>{
 const dry=advancePlanetWater(createPlanetWater({atmosphere:0,surface:0,soil:0,river:0,ocean:0}));
 assert.ok(Object.values(dry.water).every(x=>x===0));assert.equal(dry.last.growthKg,0);
 const saturated=advancePlanetWater(createPlanetWater({soil:2,soilCapacityM3:2}));
 assert.equal(saturated.last.postings.find(x=>x.kind==='infiltration').amountM3,0);
 assert.ok(saturated.water.soil<=2&&Math.abs(saturated.last.residualM3)<1e-8);
 assert.throws(()=>createPlanetWater({soil:3,soilCapacityM3:2}),/POOLS/);
 assert.throws(()=>advancePlanetWater(createPlanetWater(),{rainFraction:2}),/FRACTION/);
 assert.throws(()=>advancePlanetWater(createPlanetWater(),{nativeRain:1}),/OPTION/);
});
test('actual Earth external forcing remains separate from the synthetic cycle and original CP36',async()=>{
 const files=await publicEarthInputs(),earth=await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)])));
 const before=await encodeEarth(earth),world=createWorldCycle(earth),r=advanceForcedEarthWater(world);
 assert.equal(r.world.ticks,60000000n);assert.equal(r.mode,'native-external-forcing');
 assert.equal(r.water.atmosphere,null);assert.equal(r.water.ocean,null);assert.equal(r.water.river,null);
 assert.ok(r.last.rainM3>0);assert.equal(r.last.evaporationM3,0);
 assert.ok(Math.abs(r.last.residualM3)<=1e-8+1e-12*r.last.endM3);
 assert.equal(await encodeEarth(earth),before);assert.equal(world.ticks,0n);assert.equal(r.productionApproved,false);
 console.log('MVP03_FORCED',JSON.stringify(r.last));
});
