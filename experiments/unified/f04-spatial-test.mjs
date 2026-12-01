import assert from 'node:assert/strict';
import {createJournalManager,restoreCheckpoint,inspectCheckpoint} from '../../preview/unified-checkpoint.js';
const m=createJournalManager();let id=0,w=null,rev=0;
const accept=async(kind,extra={})=>{const r=await m.dispatch({kind,requestId:++id,worldId:w,expectedRevision:rev,...extra});w=r.snapshot.worldId;rev=r.snapshot.revision;return r;};
let r=await accept('initialize',{source:'public'});const frame=r.frame,cellId=frame.ids.find(x=>x.startsWith('PX/6/')),stock=r.snapshot.stocks;
const start=await accept('weatherStart',{cellId,preset:'humid',day:172});assert.equal(start.snapshot.weather.cells.length,2);assert.equal(start.snapshot.weather.cells[0].id,cellId);assert.notEqual(start.snapshot.weather.cells[1].id,cellId);
for(let i=0;i<24;i++){r=await accept('weatherAdvance');assert.deepEqual(r.snapshot.stocks,stock);assert.equal(r.snapshot.tick,'0');assert.equal(r.snapshot.weather.seconds,(i+1)*3600);}
assert.ok(r.snapshot.weather.vapourExchangeKg>0);assert.ok(Math.abs(r.snapshot.weather.last.waterResidualKg)<=1e-10*r.snapshot.weather.initialWaterKg);
assert.deepEqual(m.currentFrame(),frame);
const saved=await m.exportCheckpoint(),p=await inspectCheckpoint(saved),rest=await restoreCheckpoint(saved);assert.deepEqual(rest.result.snapshot.weather,r.snapshot.weather);assert.deepEqual(rest.result.frame,frame);assert.equal((await inspectCheckpoint(await rest.manager.exportCheckpoint())).fingerprint,p.fingerprint);
const next=await accept('weatherAdvance'),s=rest.manager.status(),rr=await rest.manager.dispatch({kind:'weatherAdvance',requestId:rest.nextRequestId,worldId:s.worldId,expectedRevision:s.revision});assert.deepEqual(next.snapshot.weather,rr.snapshot.weather);
r=await accept('weatherClear');assert.equal(r.snapshot.weather,null);r=await accept('step');assert.equal(r.snapshot.tick,'60000000');assert.ok(r.snapshot.conserved);
console.log('F04_SPATIAL_PASS',JSON.stringify({cellId,weather:next.snapshot.weather,replayEqual:true,physicalUnchanged:true,historicalContinuation:true}));
