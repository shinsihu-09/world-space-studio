import assert from 'node:assert/strict';
import {createJournalManager,restoreCheckpoint,inspectCheckpoint} from '../../preview/unified-checkpoint.js';
import {mkdir,writeFile} from 'node:fs/promises';
const m=createJournalManager();let id=0,w=null,rev=0;
const accept=async(kind,extra={})=>{const r=await m.dispatch({kind,requestId:++id,worldId:w,expectedRevision:rev,...extra});if(r.snapshot){w=r.snapshot.worldId;rev=r.snapshot.revision;}return r;};
await accept('initialize',{source:'public'});const r=await accept('step');const cellId=r.frame.ids.find((x,i)=>x.split('/')[1]==='7'&&r.frame.terrain[i]>0&&r.frame.depth[i]*1e6>0);assert.ok(cellId);
const saved=await m.exportCheckpoint(),before=await inspectCheckpoint(saved),status=m.status();
const reports=[];
for(const scenario of ['native-water','synthetic-wet']){
 const t=performance.now(),x=(await accept('eGroundTrial',{cellId,scenario})).eGroundTrial;
 assert.equal(x.rows.length,3);assert.equal(x.activeWorldChanged,false);
 if(scenario==='native-water'){assert.equal(x.externalSyntheticWaterM3,0);assert.ok(x.seedTransferM3>0);assert.ok(x.rows.some(r=>r.percolationM3>0));}
 else {assert.ok(x.externalSyntheticWaterM3>0);assert.ok(x.rows.some(r=>r.returnToSurfaceM3>0));}
 reports.push({x,ms:performance.now()-t});
}
assert.deepEqual(m.status(),status);assert.equal((await inspectCheckpoint(await m.exportCheckpoint())).fingerprint,before.fingerprint);
const rest=await restoreCheckpoint(saved),s=rest.manager.status(),again=await rest.manager.dispatch({kind:'eGroundTrial',cellId,scenario:'native-water',requestId:rest.nextRequestId,worldId:s.worldId,expectedRevision:s.revision});assert.deepEqual(again.eGroundTrial,reports[0].x);
await assert.rejects(accept('eGroundTrial',{cellId:'bad',scenario:'native-water'}),/PROFILE/);assert.deepEqual(m.status(),status);
await mkdir('e-f05-evidence',{recursive:true});await writeFile('e-f05-evidence/groundwater.json',JSON.stringify({reports,restartEqual:true,activeUnchanged:true,sampledRssBytes:process.memoryUsage().rss},null,2));
console.log('E_F05_GROUND_PASS',JSON.stringify({reports,restartEqual:true,activeUnchanged:true,sampledRssBytes:process.memoryUsage().rss}));
