import test from 'node:test';
import assert from 'node:assert/strict';
import {compareNativeAblation} from '../experiments/r03e2/lts-native-ablation.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
test('native coupling and cadence effects measured independently on pinned Earth',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),r=compareNativeAblation(s);
 console.log('R03F3B1_ABLATION',JSON.stringify(r));
 assert.equal(r.cells,49152);assert.equal(r.edges,99406);assert.equal(r.startTicks,'60000000');assert.equal(r.endTicks,'120000000');
 assert.equal(r.productionApproved,false);assert.equal(r.rows.length,3);
 assert.ok(r.coupled.processIds.includes('erosion.water-coupled'));
 assert.ok(!r.uncoupled.processIds.includes('erosion.water-coupled'));
 for(const q of [r.coupled,r.uncoupled,...r.rows.map(x=>x.native)])assert.ok(q.localToleranceRatio<=1);
 for(const row of r.rows){
   assert.ok(row.native.minSubstepSeconds<=row.quantum);
   assert.equal(row.trial.events,99406*60/row.quantum);
   assert.ok(row.trial.maxLocalToleranceRatio<=1);
   assert.ok(Math.abs(row.trial.rainM3-row.native.rainInput)<=1e-5);
   for(const k of ['forward','reverse','rain','evaporation'])assert.ok(Number.isFinite(row.trialVsNative[k].absoluteL1M3));
 }
 assert.equal(await encodeEarth(s),before);
});
