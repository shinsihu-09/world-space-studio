import test from 'node:test';
import assert from 'node:assert/strict';
import {STEP,END,describeTimeWindow} from '../preview/unified-core.js';
import {GLOBAL_CLIMATE_END_TICKS} from '../preview/engine/global-climate-contract.js';
test('F01 source clock starts at epoch and reports historical mode',()=>{
 const t=describeTimeWindow(0n);assert.equal(END,GLOBAL_CLIMATE_END_TICKS);assert.equal(t.currentUtc,'2020-07-01T00:00:00.000Z');assert.equal(t.remainingSteps,7200);assert.equal(t.remainingSeconds,432000);assert.equal(t.ended,false);assert.deepEqual(t.supportedModes,['historical-reanalysis']);assert.equal(t.extensionPolicy,'reject-unrepresented-time');
});
test('F01 clock at one minute, day boundary, and last accepted interval',()=>{
 assert.equal(describeTimeWindow(STEP).currentUtc,'2020-07-01T00:01:00.000Z');assert.equal(describeTimeWindow(86400000000n).currentUtc,'2020-07-02T00:00:00.000Z');assert.equal(describeTimeWindow(END-STEP).remainingSteps,1);const end=describeTimeWindow(END);assert.equal(end.currentUtc,'2020-07-06T00:00:00.000Z');assert.equal(end.remainingSeconds,0);assert.equal(end.ended,true);
});
test('F01 rejects invalid clocks instead of inventing forcing',()=>{for(const t of [-STEP,END+STEP,1n,0,'0',null])assert.throws(()=>describeTimeWindow(t));});
