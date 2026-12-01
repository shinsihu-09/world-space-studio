import assert from 'node:assert/strict';
import {runColumnExperiment,solar,saturationPa} from '../../preview/engine/f04-column.js';
import {createJournalManager,inspectCheckpoint} from '../../preview/unified-checkpoint.js';
assert.equal(solar(0,0,0,172),0);assert.ok(solar(43200,60,0,172)>solar(43200,60,0,355));assert.ok(saturationPa(300)>saturationPa(270));
const rows=[];
for(const preset of ['temperate','cold','humid','dry']){const r=runColumnExperiment({latitudeDeg:35,day:172,preset});assert.equal(r.series.length,25);assert.equal(r.steps,1440);assert.deepEqual(r,runColumnExperiment({latitudeDeg:35,day:172,preset}));assert.ok(Math.abs(r.waterResidualKgM2)<1e-7&&Math.abs(r.energyResidualJm2)<1);if(preset==='humid')assert.ok(r.total.rainKgM2>0);if(preset==='dry')assert.equal(r.end.waterKgM2,0);rows.push({preset,total:r.total,end:r.end,waterResidual:r.waterResidualKgM2,energyResidual:r.energyResidualJm2});}
assert.throws(()=>runColumnExperiment({latitudeDeg:91}),/INPUT/);
assert.ok(runColumnExperiment({latitudeDeg:60,day:172}).total.incomingJm2>runColumnExperiment({latitudeDeg:60,day:355}).total.incomingJm2);
const m=createJournalManager(),r=await m.dispatch({kind:'initialize',source:'public',requestId:1,worldId:null,expectedRevision:0}),status=m.status(),before=await inspectCheckpoint(await m.exportCheckpoint());const x=await m.dispatch({kind:'heatTrial',requestId:2,worldId:status.worldId,expectedRevision:status.revision,latitudeDeg:35,day:172,preset:'temperate'});assert.deepEqual(x.heatTrial,runColumnExperiment());assert.deepEqual(m.status(),status);assert.equal((await inspectCheckpoint(await m.exportCheckpoint())).fingerprint,before.fingerprint);console.log('F04_COLUMN_PASS',JSON.stringify({rows,activeUnchanged:true,seasonal:true}));
