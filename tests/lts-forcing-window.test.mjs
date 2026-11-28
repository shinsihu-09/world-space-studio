import test from 'node:test';
import assert from 'node:assert/strict';
import {planForcingWindow,compareEarthForcingWindow} from '../experiments/r03e2/lts-forcing-window.js';
import {GLOBAL_CLIMATE_DAY_TICKS as DAY,GLOBAL_CLIMATE_END_TICKS as END} from '../preview/engine/global-climate-contract.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
const MIN=60000000n;
test('minute-aligned forcing windows split at exact day and dataset boundaries',()=>{
 const p=planForcingWindow(DAY-30n*MIN,120);
 assert.deepEqual(p.segments.map(s=>[s.dayIndex,s.minutes]),[[0,30],[1,90]]);
 assert.equal(p.segments[0].endTicks,p.segments[1].startTicks);
 assert.deepEqual(planForcingWindow(END-MIN,1).segments.map(s=>[s.dayIndex,s.minutes]),[[4,1]]);
 assert.throws(()=>planForcingWindow(END-MIN,2),/HORIZON/);
 assert.throws(()=>planForcingWindow(DAY-1n,1),/ALIGNMENT/);
 assert.throws(()=>planForcingWindow(0n,121),/LENGTH/);
 assert.throws(()=>planForcingWindow(-MIN,1),/ALIGNMENT/);
});
test('actual Earth initial stocks, two-hour shifted rainfall replay across day boundary',async()=>{
 const files=await publicEarthInputs(),s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
 const before=await encodeEarth(s),r=compareEarthForcingWindow(s,{forcingStartTicks:DAY-30n*MIN,minutes:120});
 assert.equal(r.timeShifted,true);assert.equal(r.initialStateTicks,String(s.clock.ticks));
 for(const q of [r.mixed,r.uniform75]){
   assert.equal(q.cells,49152);assert.equal(q.edges,99406);assert.equal(q.seconds,7200);
   assert.equal(q.blocks.length,2);assert.equal(q.blocks[0].surfaceEndM3,q.blocks[1].surfaceStartM3);assert.equal(q.blocks[0].soilEndM3,q.blocks[1].soilStartM3);
   assert.deepEqual(q.dailyLedger.map(d=>[d.dayIndex,d.minutes]),[[0,30],[1,90]]);
   assert.ok(q.maxLocalToleranceRatio<=1);
   assert.notEqual(q.dailyLedger[0].expectedRainM3/30,q.dailyLedger[1].expectedRainM3/90);
 }
 console.log('R03F1B_ACTUAL',JSON.stringify(r));
 assert.equal(r.screeningPassed,true);assert.equal(r.productionApproved,false);
 assert.equal(await encodeEarth(s),before);
});
