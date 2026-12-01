import assert from 'node:assert/strict';
import {runBGC} from '../../preview/engine/e-f07-bgc.js';
import {loadPublicEarth} from '../../preview/unified-core.js';
import {createJournalManager,inspectCheckpoint,restoreCheckpoint} from '../../preview/unified-checkpoint.js';
import {mkdir,writeFile} from 'node:fs/promises';
const m=createJournalManager(),r=await m.dispatch({kind:'initialize',source:'public',requestId:1,worldId:null,expectedRevision:0}),s=m.status(),saved=await m.exportCheckpoint(),before=await inspectCheckpoint(saved);
let id=1;const cellId='NZ/7/51/111',run=preset=>m.dispatch({kind:'eBgcTrial',cellId,preset,days:30,requestId:++id,worldId:s.worldId,expectedRevision:s.revision});
const reports=[];
for(const preset of ['dry','wet','seasonal']){const t=performance.now(),x=(await run(preset)).eBgcTrial;assert.equal(x.steps,43200);assert.equal(x.series.length,31);assert.equal(x.humanCount,0);assert.ok(x.ledger.gppKgCM2>=0&&x.ledger.mortalityKgCM2>0&&x.ledger.litterDecompositionKgCM2>0&&x.ledger.mineralizationKgCM2>0);reports.push({x,ms:performance.now()-t});}
const [dry,wet,winter]=reports.map(v=>v.x);assert.ok(wet.ledger.gppKgCM2>dry.ledger.gppKgCM2&&wet.ledger.gppKgCM2>winter.ledger.gppKgCM2&&wet.ledger.transpirationKgM2>dry.ledger.transpirationKgM2);
const b=await loadPublicEarth(),poor=runBGC(b,cellId,'wet',30,0);assert.ok(poor.ledger.gppKgCM2<wet.ledger.gppKgCM2);
await assert.rejects(run('invalid'),/INPUT/);assert.throws(()=>runBGC(b,'bad','wet',1),/CELL/);assert.throws(()=>runBGC(b,'PX/7/26/53','wet',1),/NO_SOIL/);assert.deepEqual(m.status(),s);assert.deepEqual(m.currentFrame(),r.frame);assert.equal((await inspectCheckpoint(await m.exportCheckpoint())).fingerprint,before.fingerprint);
const rest=await restoreCheckpoint(saved),st=rest.manager.status(),rr=await rest.manager.dispatch({kind:'eBgcTrial',cellId,preset:'wet',days:30,requestId:rest.nextRequestId,worldId:st.worldId,expectedRevision:st.revision});assert.deepEqual(rr.eBgcTrial,wet);
await mkdir('e-f07-evidence',{recursive:true});await writeFile('e-f07-evidence/report.json',JSON.stringify({reports,poor,replayEqual:true,nativeUnchanged:true,sampledRssBytes:process.memoryUsage().rss},null,2));
console.log('E_F07_BGC_PASS',JSON.stringify(reports.map(({x,ms})=>({preset:x.preset,steps:x.steps,first:x.series[0],last:x.series.at(-1),ledger:x.ledger,maxResiduals:x.maxResiduals,ms}))));
console.log('E_F07_NUTRIENT_LIMIT_PASS',poor.ledger.gppKgCM2);
