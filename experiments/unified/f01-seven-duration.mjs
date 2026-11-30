import assert from 'node:assert/strict';
import {createJournalManager,inspectCheckpoint,restoreCheckpoint} from '../../preview/unified-checkpoint.js';
import {STEP,END} from '../../preview/unified-core.js';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const N=Number(END/STEP),dir='f01-seven-duration-evidence';
assert.equal(N,10080);
const hash=x=>createHash('sha256').update(x).digest('hex');
const frameDigest=f=>hash(JSON.stringify({ids:f.ids,time:f.time,arrays:['terrain','depth','rain','soil','change'].map(k=>hash(Buffer.from(f[k].buffer,f[k].byteOffset,f[k].byteLength)))}));
const metrics=s=>({tick:s.tick,revision:s.revision,remainingSeconds:s.remainingSeconds,conserved:s.conserved,historyAccepted:s.history.accepted});
await mkdir(dir,{recursive:true});
if(process.argv[2]==='run'){
 const m=createJournalManager();let q=0,worldId=null,revision=0,r;
 const dispatch=async(kind,extra={})=>{const x=await m.dispatch({kind,requestId:++q,worldId,expectedRevision:revision,...extra},{renderFrame:false});worldId=x.snapshot.worldId;revision=x.snapshot.revision;return x;};
 const t0=performance.now();r=await dispatch('initialize',{source:'public'});const initMs=performance.now()-t0;
 assert.equal(r.snapshot.cells,49152);let peakRss=process.memoryUsage().rss,maxResidual=0;const ms=[];
 for(let i=1;i<=N;i++){const t=performance.now();r=await dispatch('step');ms.push(performance.now()-t);assert.equal(r.snapshot.tick,String(BigInt(i)*STEP));assert.ok(r.snapshot.conserved);maxResidual=Math.max(maxResidual,Math.abs(r.snapshot.coupling.residualM3));peakRss=Math.max(peakRss,process.memoryUsage().rss);
  if(i%1440===0){const summary={day:i/1440,...metrics(r.snapshot),maxResidualM3:maxResidual};console.log('F01_SEVEN_DAY_PROGRESS',JSON.stringify(summary));await writeFile(dir+'/day-'+i/1440+'.json',JSON.stringify(summary));}
 }
 assert.equal(r.snapshot.timeWindow.ended,true);assert.equal(r.snapshot.history.accepted,N);
 const t=performance.now(),saved=await m.exportCheckpoint(),saveMs=performance.now()-t,p=await inspectCheckpoint(saved),frame=frameDigest(m.currentFrame());
 const status=m.status();await assert.rejects(m.dispatch({kind:'step',requestId:++q,worldId,expectedRevision:revision}),/DATA_END/);assert.deepEqual(m.status(),status);
 const after=await inspectCheckpoint(await m.exportCheckpoint());assert.equal(after.fingerprint,p.fingerprint);assert.equal(after.historyDigest,p.historyDigest);
 const sorted=ms.slice().sort((a,b)=>a-b),pct=x=>sorted[Math.ceil(x*sorted.length)-1];
 const evidence={cells:49152,steps:N,modelSeconds:N*60,initMs,stepP50Ms:pct(.5),stepP95Ms:pct(.95),peakSampledRssBytes:peakRss,saveMs,checkpointBytes:Buffer.byteLength(saved),checkpointSha256:hash(saved),fingerprint:p.fingerprint,historyDigest:p.historyDigest,frameDigest:frame,maxResidualM3:maxResidual,...metrics(r.snapshot),scope:'native historical seven-day profile; no active regional ecology or village; Node, intermediate frame suppressed'};
 await writeFile(dir+'/checkpoint.json',saved);await writeFile(dir+'/run-report.json',JSON.stringify(evidence,null,2));console.log('F01_SEVEN_CONTINUOUS_PASS',JSON.stringify(evidence));
}else if(process.argv[2]==='restore'){
 const saved=await readFile(dir+'/checkpoint.json','utf8'),expected=JSON.parse(await readFile(dir+'/run-report.json','utf8'));assert.equal(hash(saved),expected.checkpointSha256);
 const p=await inspectCheckpoint(saved);assert.equal(p.commands.length,N);let peakRss=process.memoryUsage().rss;
 const t=performance.now(),r=await restoreCheckpoint(saved,{onProgress:x=>{if(x.phase==='replay'&&x.done%1440===0){peakRss=Math.max(peakRss,process.memoryUsage().rss);console.log('F01_SEVEN_RESTORE_PROGRESS',x.done,x.total);}}}),restoreMs=performance.now()-t;
 const actual=await inspectCheckpoint(await r.manager.exportCheckpoint());
 assert.equal(actual.fingerprint,expected.fingerprint);assert.equal(actual.historyDigest,expected.historyDigest);assert.equal(frameDigest(r.result.frame),expected.frameDigest);assert.deepEqual(metrics(r.result.snapshot),{tick:expected.tick,revision:expected.revision,remainingSeconds:expected.remainingSeconds,conserved:expected.conserved,historyAccepted:expected.historyAccepted});
 const status=r.manager.status();await assert.rejects(r.manager.dispatch({kind:'step',requestId:r.nextRequestId,worldId:status.worldId,expectedRevision:status.revision}),/DATA_END/);assert.deepEqual(r.manager.status(),status);
 const report={steps:N,restoreMs,peakSampledRssBytes:peakRss,tick:actual.tick,fingerprint:actual.fingerprint,historyDigest:actual.historyDigest,frameDigest:expected.frameDigest,scope:'full seven-day journal replay; physical state/history/frame match; end boundary reject'};
 await writeFile(dir+'/restore-report.json',JSON.stringify(report,null,2));console.log('F01_SEVEN_RESTORE_PASS',JSON.stringify(report));
}else throw Error('Select run or restore');
