import assert from 'node:assert/strict';
import {createJournalManager,restoreCheckpoint,inspectCheckpoint} from '../../preview/unified-checkpoint.js';
const m=createJournalManager();let id=0,w=null,revision=0;
const send=(kind,extra={})=>m.dispatch({kind,requestId:++id,worldId:w,expectedRevision:revision,...extra});
const accept=async(kind,extra={})=>{const r=await send(kind,extra);w=r.snapshot.worldId;revision=r.snapshot.revision;return r;};
let r=await accept('initialize',{source:'public'});r=await accept('step');
const i=r.frame.ids.findIndex((id,i)=>id.includes('/6/')&&r.frame.terrain[i]>0&&Number.isFinite(r.frame.soil[i]));assert.ok(i>=0);const cellId=r.frame.ids[i],before=r.snapshot;
const coarse=await m.exportCheckpoint();
r=await accept('refineRegion',{cellId});assert.equal(r.snapshot.cells,49155);assert.equal(r.snapshot.tick,before.tick);assert.equal(r.snapshot.spatial.parent,cellId);assert.equal(r.snapshot.stocks.waterKg,before.stocks.waterKg);assert.ok(r.snapshot.spatial.children.every(c=>r.frame.ids.includes(c.id)));assert.equal(r.snapshot.ledger,null);
const status=m.status();await assert.rejects(send('refineRegion',{cellId}),/ALREADY_REFINED/);await assert.rejects(send('defineRegions',{regions:[{id:'r',cellIds:[r.frame.ids[0]]}]}),/MERGE_BEFORE_REGION/);assert.deepEqual(m.status(),status);
for(let n=0;n<3;n++){r=await accept('step');assert.equal(r.snapshot.cells,49155);assert.ok(r.snapshot.conserved);}
const saved=await m.exportCheckpoint(),p=await inspectCheckpoint(saved),rest=await restoreCheckpoint(saved);assert.equal((await inspectCheckpoint(await rest.manager.exportCheckpoint())).fingerprint,p.fingerprint);assert.deepEqual(rest.result.frame,r.frame);assert.deepEqual(rest.result.snapshot.spatial,r.snapshot.spatial);
const step=await accept('step'),s=rest.manager.status(),next=await rest.manager.dispatch({kind:'step',requestId:rest.nextRequestId,worldId:s.worldId,expectedRevision:s.revision});assert.deepEqual(next.frame,step.frame);
assert.equal((await inspectCheckpoint(await rest.manager.exportCheckpoint())).fingerprint,(await inspectCheckpoint(await m.exportCheckpoint())).fingerprint);
const stocks=step.snapshot.stocks;r=await accept('coarsenRegion');assert.equal(r.snapshot.cells,49152);assert.equal(r.snapshot.spatial,null);assert.equal(r.snapshot.tick,step.snapshot.tick);assert.ok(Math.abs(r.snapshot.stocks.waterKg-stocks.waterKg)<=1e-12*stocks.waterKg);assert.ok(Math.abs(r.snapshot.stocks.mineralKg-stocks.mineralKg)<=1e-12*stocks.mineralKg);
r=await accept('step');assert.ok(r.snapshot.conserved);const final=await m.exportCheckpoint(),re=await restoreCheckpoint(final);assert.deepEqual(re.result.frame,r.frame);assert.equal((await inspectCheckpoint(await re.manager.exportCheckpoint())).fingerprint,(await inspectCheckpoint(final)).fingerprint);
assert.equal((await restoreCheckpoint(coarse)).result.snapshot.cells,49152);
console.log('F02_ACTIVE_PASS',JSON.stringify({cellId,refinedCells:49155,mergedCells:49152,tick:r.snapshot.tick,commands:(await inspectCheckpoint(final)).commands.length,restartRefined:true,restartMerged:true,continuedEqual:true,peakFinalSampleRssBytes:process.memoryUsage().rss}));
