import assert from 'node:assert/strict';
import {createJournalManager,inspectCheckpoint,restoreCheckpoint} from '../../preview/unified-checkpoint.js';
import {mkdir,writeFile} from 'node:fs/promises';
const m=createJournalManager(),r=await m.dispatch({kind:'initialize',source:'public',requestId:1,worldId:null,expectedRevision:0}),s=m.status(),saved=await m.exportCheckpoint(),before=await inspectCheckpoint(saved);
let id=1;const run=preset=>m.dispatch({kind:'eCoastTrial',preset,requestId:++id,worldId:s.worldId,expectedRevision:s.revision});
const reports=[];
for(const preset of ['historical','storm']){const t=performance.now(),x=(await run(preset)).eCoastTrial;assert.equal(x.steps,1440);assert.equal(x.humanCount,0);assert.ok(x.deliveredKg>0);assert.equal(x.activeWorldChanged,false);reports.push({x,ms:performance.now()-t});}
assert.ok(reports[1].x.sedimentKg>0&&reports[1].x.deliveredKg>reports[0].x.deliveredKg);
await assert.rejects(run('invalid'),/PRESET/);assert.deepEqual(m.status(),s);assert.deepEqual(m.currentFrame(),r.frame);assert.equal((await inspectCheckpoint(await m.exportCheckpoint())).fingerprint,before.fingerprint);
const rest=await restoreCheckpoint(saved),st=rest.manager.status(),rr=await rest.manager.dispatch({kind:'eCoastTrial',preset:'storm',requestId:rest.nextRequestId,worldId:st.worldId,expectedRevision:st.revision});assert.deepEqual(rr.eCoastTrial,reports[1].x);
await mkdir('e-f06-coast-evidence',{recursive:true});await writeFile('e-f06-coast-evidence/report.json',JSON.stringify(reports,null,2));console.log('E_F06_COAST_PASS',JSON.stringify(reports.map(({x,ms})=>({preset:x.preset,steps:x.steps,deliveredKg:x.deliveredKg,sedimentKg:x.sedimentKg,residuals:x.residuals,ms}))));
