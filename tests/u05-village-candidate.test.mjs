import test from 'node:test';
import assert from 'node:assert/strict';
import {loadPublicEarth} from '../preview/unified-core.js';
import {stepEarth} from '../preview/earth-model.js';
import {createBridge,observeRegions} from '../preview/unified-region.js';
import {createRegionalEcology,advanceRegionalEcology} from '../experiments/unified/u05-ecology-adapter.mjs';
import {createVillage,planVillage,advanceNativeVillage,observeVillage} from '../experiments/unified/u05-village.mjs';
test('U05 isolated village actual native extraction, food transfer, barter, consumption, replay and shortage',async()=>{
 const initial=await loadPublicEarth(),earth=stepEarth(initial),foodCellId='PX/7/0/21',waterCellId='PX/7/0/6';
 const bridge=createBridge(earth,[{id:'r',cellIds:[foodCellId,waterCellId]}]),region=observeRegions(earth,bridge)[0],eco=createRegionalEcology([region],String(earth.clock.ticks)),v=createVillage(eco,region,{foodCellId,waterCellId});
 const native=stepEarth(earth),next=advanceRegionalEcology(eco,observeRegions(native,bridge),String(native.clock.ticks));
 const before=native.fields.surfaceWater[native.grid.cellIndex.get(waterCellId)];assert.ok(before>=1);
 const a=advanceNativeVillage(native,bridge,eco,next,v),b=advanceNativeVillage(native,bridge,eco,next,v);
 assert.equal(a.village.tick,String(native.clock.ticks));assert.equal(a.bridge.inventory.r,1);assert.equal(a.earth.fields.surfaceWater[native.grid.cellIndex.get(waterCellId)],before-1);
 assert.equal(a.waterLedger.residualM3,0);assert.equal(a.village.last.counts.trades,5);assert.equal(a.village.last.counts.consumption,20);assert.deepEqual(a.village,b.village);assert.deepEqual(a.ecology,b.ecology);assert.equal(bridge.inventory.r,0);assert.equal(v.cumulative.trades,0);
 const dry=planVillage(eco,next,v,0,0);assert.equal(dry.withdrawM3,0);assert.equal(dry.village.last.counts.trades,0);assert.equal(dry.village.last.counts.rejectedTrades,5);assert.ok(dry.village.last.counts.shortages>0);
 assert.throws(()=>planVillage(eco,next,v,1,0),/WATER_OWNERSHIP/);
 console.log('U05_NATIVE_CANDIDATE',JSON.stringify({waterBefore:before,withdrawM3:1,inventoryM3:a.bridge.inventory.r,counts:a.village.last.counts,residual:a.village.last.residual,foodStocks:observeVillage(a.village,a.ecology,a.bridge.inventory.r).foodTotalsKg}));
 // Fixed sampled environmental driver and finite native-water budget. Not a
 // full day of Earth hydrology; independent stress of candidate economy.
 let e=eco,h=v,stock=0,available=before,max={water:0,C:0,N:0,P:0};
 for(let j=1;j<=1440;j++){
  const tick=String(BigInt(eco.tick)+BigInt(j)*60000000n),n=advanceRegionalEcology(e,[{...region,tick}],tick),z=planVillage(e,n,h,stock,available);
  available+=z.returnM3-z.withdrawM3;assert.ok(available>=0);e=z.ecology;h=z.village;stock=z.regionalWaterM3;
  for(const k of Object.keys(max))max[k]=Math.max(max[k],Math.abs(h.last.residual[k]));
 }
 assert.equal(h.people.filter(p=>p.alive).length,10);assert.ok(h.cumulative.trades>0&&h.cumulative.consumption>0);assert.ok(Math.abs(available+stock-before)<1e-8);
 console.log('U05_FIXED_DRIVER_DAY',JSON.stringify({intervals:1440,alive:h.people.filter(p=>p.alive).length,cumulative:h.cumulative,maxResidual:max,waterM3:stock,scope:'fixed driver and finite water budget, not full native day'}));
});
