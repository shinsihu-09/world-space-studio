import test from 'node:test';
import assert from 'node:assert/strict';
import {observeEnvironment,transferStock,createLandFeedback,advanceLandFeedback} from '../experiments/mvp/environment.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
test('native environment snapshot is read-only, tagged, and changes with the actual Earth clock',async()=>{
 const files=await publicEarthInputs(),earth=await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)])));
 const before=await encodeEarth(earth),id=earth.grid.cellIds[0],a=observeEnvironment(earth,id),b=observeEnvironment(stepEarth(earth),id);
 assert.equal(a.cellId,id);assert.equal(a.ticks,'0');assert.equal(b.ticks,'60000000');
 assert.equal(a.areaM2,earth.grid.areas[0]);assert.equal(a.soilWaterM3,earth.fields.soilWater[0]);
 assert.equal(a.source,'synthetic-uniform-diurnal-proxy-v1');assert.equal(a.coupling,'read-only');
 assert.ok(Object.isFrozen(a)&&Number.isFinite(a.elevationM));assert.throws(()=>observeEnvironment(earth,'missing'),/CELL/);
 assert.equal(await encodeEarth(earth),before);
});
test('water limitation and plant feedback are two-way, deterministic and conserved in synthetic land',()=>{
 const wet=createLandFeedback({soilWaterM3:1}),dry=createLandFeedback({soilWaterM3:0});
 const before=structuredClone(wet),a=advanceLandFeedback(wet,{rainFraction:0}),d=advanceLandFeedback(dry,{rainFraction:0});
 assert.ok(a.last.growthKg>d.last.growthKg&&a.last.transpirationM3>0);
 assert.equal(d.last.growthKg,0);assert.equal(d.last.transpirationM3,0);
 assert.ok(a.water.soil<wet.water.soil&&a.water.atmosphere>wet.water.atmosphere&&a.carbon.plant>wet.carbon.plant);
 const b=advanceLandFeedback(a,{rainFraction:.5}),repeat=advanceLandFeedback(a,{rainFraction:.5});
 assert.deepEqual(b,repeat);assert.deepEqual(wet,before);
 assert.ok(b.last.rainM3>0&&b.last.cover>a.last.cover&&b.last.growthKg>0);
 for(const r of [a,d,b]){assert.ok(Math.abs(r.last.waterResidualM3)<1e-8);assert.ok(Math.abs(r.last.carbonResidualKg)<1e-8);assert.ok(r.last.transpirationM3<=r.last.demandM3);assert.equal(r.productionApproved,false);}
 console.log('MVP02_FEEDBACK',JSON.stringify({wet:a.last,dry:d.last,returnRain:b.last,ticks:String(b.ticks)}));
});
test('transfer rejects overdraw, invalid units, unknown pools and negative quantities without mutation',()=>{
 const stocks={soil:1,atmosphere:0},r=transferStock(stocks,{from:'soil',to:'atmosphere',amount:1,unit:'m3'},'m3');
 assert.deepEqual(r,{soil:0,atmosphere:1});assert.deepEqual(stocks,{soil:1,atmosphere:0});
 for(const [request,code] of [[{amount:2},/AVAILABILITY/],[{amount:-1},/AVAILABILITY/],[{unit:'kg_C'},/UNIT/],[{to:'missing'},/POOL/]])assert.throws(()=>transferStock(stocks,{from:'soil',to:'atmosphere',amount:1,unit:'m3',...request},'m3'),code);
});
