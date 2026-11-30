import assert from 'node:assert/strict';
import {createJournalManager,restoreCheckpoint,inspectCheckpoint} from '../../preview/unified-checkpoint.js';
const steps=Number(process.argv[2]??60);assert.ok([60,1440].includes(steps),'Only 1h or 24h within pinned source');
const started=performance.now(),m=createJournalManager();
let requestId=0,worldId=null,revision=0;
async function dispatch(kind,extra={}){const r=await m.dispatch({kind,requestId:++requestId,worldId,expectedRevision:revision,...extra});worldId=r.snapshot.worldId;revision=r.snapshot.revision;return r;}
let r=await dispatch('initialize',{source:'public'}),initMs=performance.now()-started;
const ms=[];let peakRss=process.memoryUsage().rss,maxResidual=0;
for(let i=0;i<steps;i++){const t=performance.now();r=await dispatch('step');ms.push(performance.now()-t);assert.equal(r.snapshot.timeSeconds,(i+1)*60);assert.ok(r.snapshot.conserved);maxResidual=Math.max(maxResidual,Math.abs(r.snapshot.coupling.residualM3));peakRss=Math.max(peakRss,process.memoryUsage().rss);if((i+1)%120===0)console.log('F01_NATIVE_PROGRESS',i+1,steps);}
assert.equal(r.snapshot.timeWindow.remainingSteps,7200-steps);const t0=performance.now(),text=await m.exportCheckpoint(),saveMs=performance.now()-t0;const p=await inspectCheckpoint(text);
const t1=performance.now(),restored=await restoreCheckpoint(text),restoreMs=performance.now()-t1;const again=await inspectCheckpoint(await restored.manager.exportCheckpoint());assert.equal(again.fingerprint,p.fingerprint);assert.equal(again.historyDigest,p.historyDigest);assert.deepEqual(restored.result.frame,r.frame);
const next=await dispatch('step'),rest=await restored.manager.dispatch({kind:'step',requestId:restored.nextRequestId,worldId:restored.result.snapshot.worldId,expectedRevision:restored.result.snapshot.revision});
assert.equal(next.snapshot.tick,rest.snapshot.tick);const a=await inspectCheckpoint(await m.exportCheckpoint()),b=await inspectCheckpoint(await restored.manager.exportCheckpoint());assert.equal(a.fingerprint,b.fingerprint);assert.equal(a.historyDigest,b.historyDigest);
const sorted=ms.slice().sort((a,b)=>a-b),pct=p=>sorted[Math.ceil(p*sorted.length)-1];
console.log(steps===60?'F01_NATIVE_HOUR_PASS':'F01_NATIVE_DAY_PASS',JSON.stringify({cells:r.snapshot.cells,steps,modelSeconds:steps*60,initMs,stepP50Ms:pct(.5),stepP95Ms:pct(.95),peakSampledRssBytes:peakRss,checkpointBytes:Buffer.byteLength(text),saveMs,restoreMs,maxResidualM3:maxResidual,continuationTick:a.tick,scope:'actual 49152-cell historical forcing, Node host; not iPad or 7d'}));
