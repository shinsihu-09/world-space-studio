import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyHistory,appendHistory,metricSeries,historyCSV,numericBytes,METRICS} from '../preview/unified-history.js';
import {createJournalManager,inspectCheckpoint,restoreCheckpoint} from '../preview/unified-checkpoint.js';
test('U08 bounded 7200 samples, missing values, hourly aggregation and export',()=>{
 let h=emptyHistory();for(let n=1;n<=7200;n++){const values=METRICS.map((_,i)=>i===0?n:i===1&&n%2===0?n:null);h=appendHistory(h,{t:n*60,revision:n+1,values});}
 assert.equal(h.raw.length,1440);assert.equal(h.archive.length,96);assert.equal(h.accepted,7200);assert.equal(h.dropped,0);assert.equal(h.archive[0].samples,60);
 assert.deepEqual(h.archive[0].stats[0],{min:1,max:60,mean:30.5,count:60});assert.equal(h.archive[0].stats[1].count,30);assert.equal(h.archive[0].stats[2],null);
 assert.equal(metricSeries(h,'water','1h').raw.length,60);assert.equal(metricSeries(h,'water','24h').raw.length,1440);assert.equal(metricSeries(h,'water','full').archive.length,96);
 assert.ok(numericBytes(h)<4*1024*1024);assert.ok(historyCSV(h,'soil','full').includes('"hourly-summary"'));assert.throws(()=>appendHistory(h,{t:7200*60,revision:9999,values:METRICS.map(()=>0)}),/ORDER/);
 console.log('U08_BOUNDED',JSON.stringify({accepted:h.accepted,raw:h.raw.length,archive:h.archive.length,numericBytes:numericBytes(h),series:METRICS.length}));
});
test('U08 actual accepted steps only, missing before activation and deterministic history replay',async()=>{
 const m=createJournalManager();let id=0,worldId=null,revision=0;
 const send=(kind,extra={})=>m.dispatch({kind,requestId:++id,worldId,expectedRevision:revision,...extra});
 const accept=async(kind,extra={})=>{const r=await send(kind,extra);worldId=r.snapshot.worldId;revision=r.snapshot.revision;return r;};
 await accept('initialize',{source:'public'});const first=await accept('step');
 assert.equal(first.snapshot.history.raw.length,1);assert.equal(metricSeries(first.snapshot.history,'plant').raw[0].value,null);
 await accept('defineRegions',{regions:[{id:'r',cellIds:['PX/7/0/21','PX/7/0/6']}]});await accept('enableEcology');await accept('enableVillage',{regionId:'r',foodCellId:'PX/7/0/21',waterCellId:'PX/7/0/6'});
 const r=await accept('step'),h=r.snapshot.history;assert.equal(h.raw.length,2);assert.equal(metricSeries(h,'trades').raw[1].value,5);assert.equal(metricSeries(h,'alive').raw[1].value,10);assert.equal(metricSeries(h,'water').raw[1].value,r.snapshot.coupling.totalWaterM3);
 await assert.rejects(send('transferWater',{requests:[{id:'bad',regionId:'r',cellId:'PX/7/0/6',kind:'withdraw',amountM3:1}]}),/VILLAGE_OWNS_WATER/);
 assert.deepEqual((await send('observe')).snapshot.history,h);
 const text=await m.exportCheckpoint(),p=await inspectCheckpoint(text),restored=await restoreCheckpoint(text);assert.equal(p.schema,'ws-unified-replay-v2');assert.deepEqual(restored.result.snapshot.history,h);
 // Explicit U06 schema migration: original physical fingerprint is unchanged.
 const legacy=JSON.parse(text);legacy.payload.schema='ws-unified-replay-v1';delete legacy.payload.historyDigest;
 const hash=async payload=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)))),v=>v.toString(16).padStart(2,'0')).join('');
 legacy.integrity=await hash(legacy.payload);assert.deepEqual((await restoreCheckpoint(JSON.stringify(legacy))).result.snapshot.history,h);
 const bad=JSON.parse(text);bad.payload.historyDigest='0'.repeat(64);bad.integrity=await hash(bad.payload);await assert.rejects(restoreCheckpoint(JSON.stringify(bad)),/REPLAY_MISMATCH/);
 console.log('U08_REPLAY',JSON.stringify({samples:h.accepted,historyDigest:p.historyDigest,missingBeforeActivation:true,trades:5,legacyMigration:true}));
});
