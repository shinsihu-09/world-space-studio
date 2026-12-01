import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createJournalManager,inspectCheckpoint} from '../../preview/unified-checkpoint.js';
const m=createJournalManager();let id=0;
const r=await m.dispatch({kind:'initialize',source:'public',requestId:++id,worldId:null,expectedRevision:0}),s=m.status(),before=await inspectCheckpoint(await m.exportCheckpoint());
const cellId=r.frame.ids.find(x=>x.startsWith('PX/6/')),land=r.frame.ids.find((x,i)=>x.split('/')[1]==='7'&&r.frame.terrain[i]>0);
assert.ok(cellId&&land);
const run=async(cell,preset)=>(await m.dispatch({kind:'weatherCompare',requestId:++id,worldId:s.worldId,expectedRevision:s.revision,cellId:cell,preset})).weatherCompare;
const reports=[];
for(const [cell,preset] of [[cellId,'humid'],[land,'temperate']]){
 const x=await run(cell,preset);assert.equal(x.rows.length,14);assert.equal(x.pairedRainCount,14);assert.equal(x.state.seconds,604800);assert.equal(x.limitRejected,true);assert.equal(x.forecastValidated,false);assert.ok(Math.abs(x.state.last.waterResidualKg)<=1e-10*x.state.initialWaterKg);assert.deepEqual(await run(cell,preset),x);reports.push(x);
}
assert.deepEqual(m.status(),s);assert.deepEqual(m.currentFrame(),r.frame);assert.equal((await inspectCheckpoint(await m.exportCheckpoint())).fingerprint,before.fingerprint);
await mkdir('f04-evidence',{recursive:true});await writeFile('f04-evidence/reference-comparison.json',JSON.stringify(reports,null,2));
console.log('F04_REFERENCE_PASS',JSON.stringify(reports.map(x=>({cell:x.cellId,preset:x.preset,paired:x.pairedRainCount,mae:x.rainMaeMm,bias:x.rainBiasMm,zeroRainMae:x.zeroRainMaeMm,seconds:x.state.seconds,last:x.state.last,limitRejected:x.limitRejected,forecastValidated:x.forecastValidated}))));
