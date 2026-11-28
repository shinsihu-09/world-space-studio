import test from 'node:test';
import assert from 'node:assert/strict';
import {assessMidpointReport} from '../experiments/r03e2/lts-midpoint-screen.js';
function fixture(mid=.00005,euler=.01,ref=1.875){
 const metrics=x=>({surface:{maxDepthM:0,meanAbsoluteDepthM:0,relativeVolumeL1:0},soil:{maxDepthM:0,meanAbsoluteDepthM:0,relativeVolumeL1:0},forward:{absoluteL1M3:x,relativeL1:x},reverse:{absoluteL1M3:x,relativeL1:x}});
 return {accepted:true,schema:'r03f3b3-midpoint-v1',referenceQuantum:ref,rows:[15,7.5,3.75].map(quantum=>({quantum,edgeEvaluations:100,midpoint:{edgeEvaluations:100,maxLocalToleranceRatio:0},euler:{events:100,limited:0,maxLocalToleranceRatio:0},midpointError:metrics(mid),eulerError:metrics(euler)}))};
}
test('midpoint screen distinguishes improvement from a sufficiently resolved reference',()=>{
 const unresolved=assessMidpointReport(fixture(.001,.01));
 assert.equal(unresolved.screeningPassed,false);assert.equal(unresolved.referenceResolved,false);assert.ok(unresolved.rows.every(r=>r.directionImproved));
 const r=assessMidpointReport(fixture());assert.equal(r.screeningPassed,true);assert.equal(r.referenceResolved,true);assert.equal(r.productionApproved,false);
 const nonadjacent=assessMidpointReport(fixture(.00005,.01,.9375));assert.ok(nonadjacent.reasons.includes('REFERENCE_PAIR_NOT_ADJACENT'));assert.equal(nonadjacent.screeningPassed,false);
});
test('midpoint screen refuses unavailable trials, unresolved zero-reference ratios, and mismatched work',()=>{
 assert.deepEqual(assessMidpointReport({accepted:false}).reasons,['TRIAL_UNAVAILABLE']);
 const r=fixture();r.rows.at(-1).midpointError.forward.relativeL1=null;assert.equal(assessMidpointReport(r).screeningPassed,false);
 const w=fixture();w.rows[0].euler.events=99;assert.throws(()=>assessMidpointReport(w),/WORK/);
 const lim=fixture();lim.rows[0].euler.limited=1;assert.throws(()=>assessMidpointReport(lim),/CONSERVATION/);
});
