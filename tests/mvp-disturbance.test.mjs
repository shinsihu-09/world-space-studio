import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisturbanceWorld,advanceDisturbanceWorld} from '../experiments/mvp/disturbance.js';
import {createFoodWeb} from '../experiments/mvp/food-web.js';
import {createBiogeochemistry} from '../experiments/mvp/biogeochemistry.js';
import {createPlanetHeat} from '../experiments/mvp/planet-heat.js';
import {createPlanetWater} from '../experiments/mvp/planet-water.js';
function fixture({soil=.3,plantCarbonKg=.1,herbivore=0,predator=0}={}){
 const planet=createPlanetWater({soil,surface:0,plantCarbonKg});
 const bgc=createBiogeochemistry({heat:createPlanetHeat({planet,longitudeDeg:180})});
 return createDisturbanceWorld({food:createFoodWeb({bgc,herbivore,predator}),seed:42});
}
const plant=s=>s.food.bgc.heat.planet.carbon.plant;
function audit(s){
 assert.ok(Object.values(s.last.residualKg).every(v=>Math.abs(v)<1e-8));assert.ok(Math.abs(s.last.waterResidualM3)<1e-8);assert.equal(s.productionApproved,false);
}
test('drought suppresses rain and causes material-accounted damage; normal cycle permits recovery',()=>{
 const start=fixture(),before=structuredClone(start),control=advanceDisturbanceWorld(start),drought=advanceDisturbanceWorld(start,{event:'drought'});
 assert.equal(drought.last.triggered,true);assert.equal(drought.last.rainFraction,0);assert.ok(drought.last.plantLostKgC>0&&plant(drought)<plant(control));
 assert.equal(drought.food.bgc.heat.last.waterPostings.find(p=>p.kind==='landRain').amountM3,0);
 assert.ok(control.food.bgc.heat.last.waterPostings.find(p=>p.kind==='landRain').amountM3>0);
 assert.deepEqual(drought,advanceDisturbanceWorld(start,{event:'drought'}));assert.deepEqual(start,before);
 const recovered=advanceDisturbanceWorld(drought);assert.ok(plant(recovered)>plant(drought));assert.equal(recovered.ticks,120000000n);
 for(const s of [control,drought,recovered])audit(s);
 console.log('MVP07_DROUGHT',JSON.stringify({control:control.last.plantKgC,damaged:drought.last.plantKgC,recovered:recovered.last.plantKgC,lost:drought.last.lostKgC,residual:drought.last.residualKg,waterResidual:drought.last.waterResidualM3}));
});
test('fire requires dry fuel, returns carbon and nutrients, damages animals and permits subsequent regrowth',()=>{
 const start=fixture({herbivore:.002,predator:.0005}),control=advanceDisturbanceWorld(start),fire=advanceDisturbanceWorld(start,{event:'fire'});
 assert.equal(fire.last.triggered,true);assert.ok(fire.last.plantLostKgC>0&&fire.last.plantLostKgC<=fire.last.plantBeforeDamageKgC&&plant(fire)<plant(control));
 assert.ok(fire.last.eventPostings.some(p=>p.from==='plant'&&p.to==='atmosphere'&&p.amount>0));
 assert.ok(fire.last.eventPostings.some(p=>p.from==='plant'&&p.element==='N'&&p.to==='available'&&p.amount>0));
 assert.ok(fire.last.eventPostings.some(p=>p.from==='herbivore'&&p.amount>0));
 const recovery=advanceDisturbanceWorld(fire);assert.ok(plant(recovery)>plant(fire));
 assert.deepEqual(fire,advanceDisturbanceWorld(start,{event:'fire'}));
 for(const s of [control,fire,recovery])audit(s);
 console.log('MVP07_FIRE',JSON.stringify({control:control.last.plantKgC,damaged:fire.last.plantKgC,recovered:recovery.last.plantKgC,loss:fire.last.lostKgC,seed:fire.seed,residual:fire.last.residualKg}));
});
test('wet region and fuel-free region reject fire ignition; invalid event and seed fail closed',()=>{
 const wet=advanceDisturbanceWorld(fixture({soil:2}),{event:'fire'}),empty=advanceDisturbanceWorld(fixture({plantCarbonKg:0}),{event:'fire'});
 for(const s of [wet,empty]){assert.equal(s.last.triggered,false);assert.equal(s.last.eventPostings.length,0);audit(s);}
 assert.throws(()=>advanceDisturbanceWorld(fixture(),{event:'unknown'}),/EVENT/);assert.throws(()=>createDisturbanceWorld({seed:-1}),/SEED/);
});
