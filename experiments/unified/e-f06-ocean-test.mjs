import assert from 'node:assert/strict';
import {phase} from '../../preview/engine/e-f06-ocean.js';
import {createJournalManager,inspectCheckpoint,restoreCheckpoint} from '../../preview/unified-checkpoint.js';
import {mkdir,writeFile} from 'node:fs/promises';
assert.equal(phase(1000,0,0).ice,0);assert.ok(Math.abs(phase(1000,0,-334000*100).ice-100)<1e-8);assert.throws(()=>phase(-1,1,0),/STOCK/);
const m=createJournalManager(),r=await m.dispatch({kind:'initialize',source:'public',requestId:1,worldId:null,expectedRevision:0}),s=m.status(),saved=await m.exportCheckpoint(),before=await inspectCheckpoint(saved);
let id=1;const run=(season,days)=>m.dispatch({kind:'eOceanTrial',season,days,requestId:++id,worldId:s.worldId,expectedRevision:s.revision});
const reports=[];
for(const season of ['winter','summer']){const t=performance.now(),x=(await run(season,30)).eOceanTrial;assert.equal(x.steps,43200);assert.equal(x.series.length,31);assert.equal(x.humanCount,0);assert.ok(x.ledger.exchangeWaterKg>0&&x.ledger.riverKg>0&&x.ledger.snowMeltKg>=0);reports.push({x,ms:performance.now()-t});}
const [cold,warm]=reports.map(z=>z.x);assert.ok(cold.series.at(-1).cells[0].iceKg>warm.series.at(-1).cells[0].iceKg);assert.ok(cold.series.at(-1).cells[0].temperatureC<warm.series.at(-1).cells[0].temperatureC);assert.ok(cold.ledger.snowfallKg>0&&warm.ledger.snowfallKg===0);
await assert.rejects(run('winter',31),/DURATION/);assert.deepEqual(m.status(),s);assert.deepEqual(m.currentFrame(),r.frame);assert.equal((await inspectCheckpoint(await m.exportCheckpoint())).fingerprint,before.fingerprint);
const rest=await restoreCheckpoint(saved),st=rest.manager.status(),rr=await rest.manager.dispatch({kind:'eOceanTrial',season:'winter',days:30,requestId:rest.nextRequestId,worldId:st.worldId,expectedRevision:st.revision});assert.deepEqual(rr.eOceanTrial,cold);
await mkdir('e-f06-evidence',{recursive:true});await writeFile('e-f06-evidence/ocean.json',JSON.stringify({reports,replayEqual:true,nativeUnchanged:true,sampledRssBytes:process.memoryUsage().rss},null,2));
console.log('E_F06_OCEAN_PASS',JSON.stringify(reports.map(({x,ms})=>({season:x.season,steps:x.steps,initial:x.series[0],final:x.series.at(-1),ledger:x.ledger,residuals:x.residuals,ms}))));
