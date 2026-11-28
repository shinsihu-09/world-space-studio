import test from 'node:test';
import assert from 'node:assert/strict';
import {createFoodWeb,advanceFoodWeb} from '../experiments/mvp/food-web.js';
import {createBiogeochemistry} from '../experiments/mvp/biogeochemistry.js';
import {createPlanetHeat} from '../experiments/mvp/planet-heat.js';
import {createPlanetWater} from '../experiments/mvp/planet-water.js';
function audit(s){
 assert.ok(Object.values(s.last.residualKg).every(x=>Math.abs(x)<1e-8));
 assert.ok(Object.values(s.extra).every(p=>Object.values(p).every(x=>Number.isFinite(x)&&x>=0)));
 assert.ok(Math.abs(s.bgc.heat.last.waterResidualM3)<1e-8);assert.equal(s.productionApproved,false);
}
test('land and aquatic cohorts feed, assimilate, die and recycle in the coupled world',()=>{
 const initial=createFoodWeb(),before=structuredClone(initial),a=advanceFoodWeb(initial),b=advanceFoodWeb(a);
 assert.equal(b.ticks,120000000n);assert.deepEqual(initial,before);assert.deepEqual(b,advanceFoodWeb(a));
 for(const s of [a,b]){
   audit(s);assert.ok(s.last.aquaticGrowthKg>0);
   assert.ok(Object.values(s.last.feeding).every(x=>x.eatenKg>0&&x.assimilatedKg>0&&x.assimilatedKg<=x.eatenKg));
   for(const kind of ['animalMortality','respiration','aquaticDecomposition'])for(const element of ['C','N','P'])assert.ok(s.last.postings.some(p=>p.kind===kind&&p.element===element&&p.amount>0));
 }
 console.log('MVP06_WEB',JSON.stringify({first:{feeding:a.last.feeding,growth:a.last.aquaticGrowthKg,residual:a.last.residualKg},second:{feeding:b.last.feeding,growth:b.last.aquaticGrowthKg,residual:b.last.residualKg}}));
});
test('without food consumers cannot assimilate; predator removes prey and matter is returned',()=>{
 const bgc=createBiogeochemistry({heat:createPlanetHeat({planet:createPlanetWater({plantCarbonKg:0}),longitudeDeg:180})});
 const empty=createFoodWeb({bgc,aquaticProducer:0,predator:0}),r=advanceFoodWeb(empty);
 assert.equal(r.last.feeding.herbivore.eatenKg,0);assert.equal(r.last.feeding.aquatic.eatenKg,0);
 assert.ok(r.extra.C.herbivore<empty.extra.C.herbivore&&r.extra.C.aquaticConsumer<empty.extra.C.aquaticConsumer);audit(r);
 const withPred=advanceFoodWeb(createFoodWeb()),without=advanceFoodWeb(createFoodWeb({predator:0}));
 assert.ok(withPred.extra.C.herbivore<without.extra.C.herbivore&&withPred.last.feeding.predator.eatenKg>0);audit(withPred);audit(without);
});
test('dry ocean disables aquatic feeding/growth; invalid cohort state is rejected',()=>{
 const bgc=createBiogeochemistry({heat:createPlanetHeat({planet:createPlanetWater({atmosphere:0,surface:0,soil:0,river:0,ocean:0}),longitudeDeg:180})});
 const s=createFoodWeb({bgc}),r=advanceFoodWeb(s);assert.equal(r.last.aquaticGrowthKg,0);assert.equal(r.last.feeding.aquatic.eatenKg,0);audit(r);
 const before=structuredClone(s);assert.throws(()=>advanceFoodWeb({...s,extra:{...s.extra,N:{...s.extra.N,herbivore:-1}}}),/STOCK/);assert.deepEqual(s,before);
});
