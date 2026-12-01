import assert from 'node:assert/strict';
import {createJournalManager,inspectCheckpoint} from '../../preview/unified-checkpoint.js';
import {encodeTransport,decodeTransport,wireBytes} from '../../preview/unified-transport.js';
import {emptyHistory,appendHistory,METRICS} from '../../preview/unified-history.js';
import {writeFile,mkdir} from 'node:fs/promises';
const check=(n)=>assert.ok(Number.isFinite(n));
let hist=emptyHistory(),base=null,prev=null;
for(let i=1;i<=1502;i++){hist=appendHistory(hist,{t:i*60,revision:i+1,values:METRICS.map((_,j)=>j===2?null:i+j)});const s={worldId:'test',history:hist},e=encodeTransport({snapshot:s},base,true);const d=decodeTransport(e.packet,prev,null);assert.deepEqual(d.snapshot,s);base=e.next;prev=d.snapshot;}
assert.ok(hist.archive.length>0);console.log('F03_HISTORY_ARCHIVE_PASS',hist.accepted,hist.archive.length);
const m=createJournalManager();let q=0,w=null,rev=0,cache=null,priorSnapshot=null,priorFrame=null,full=0,optimized=0,peak=0;
const samples=[],rawTimes=[],deltaTimes=[];
for(let i=0;i<=60;i++){
 const t=performance.now(),r=await m.dispatch({kind:i?'step':'initialize',requestId:++q,worldId:w,expectedRevision:rev,...(!i?{source:'public'}:{})});if(i)samples.push(performance.now()-t);w=r.snapshot.worldId;rev=r.snapshot.revision;assert.ok(r.snapshot.conserved);
 const a=performance.now(),plain=encodeTransport(r,cache,false);structuredClone(plain.packet);rawTimes.push(performance.now()-a);
 const b=performance.now(),enc=encodeTransport(r,cache,true),d=decodeTransport(structuredClone(enc.packet),priorSnapshot,priorFrame);deltaTimes.push(performance.now()-b);assert.deepEqual(d.snapshot,r.snapshot);assert.deepEqual(d.frame,r.frame);full+=wireBytes(plain.packet);optimized+=wireBytes(enc.packet);cache=enc.next;priorSnapshot=d.snapshot;priorFrame=d.frame;peak=Math.max(peak,process.memoryUsage().rss);
}
const pct=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*p)-1];
const p=await inspectCheckpoint(await m.exportCheckpoint());
const report={steps:60,modelSeconds:3600,stepP50Ms:pct(samples,.5),stepP95Ms:pct(samples,.95),fullTransportP50Ms:pct(rawTimes,.5),fullTransportP95Ms:pct(rawTimes,.95),deltaTransportP50Ms:pct(deltaTimes,.5),deltaTransportP95Ms:pct(deltaTimes,.95),fullEstimatedWireBytes:full,optimizedEstimatedWireBytes:optimized,reduction:1-optimized/full,peakSampledRssBytes:peak,fingerprint:p.fingerprint,historyDigest:p.historyDigest,scope:'same actual trajectory, two lossless message representations; estimated JSON metadata + typed-array bytes, not network bytes'};
assert.ok(report.reduction>=.1,'predeclared 10% estimated wire reduction target');await mkdir('f03-evidence',{recursive:true});await writeFile('f03-evidence/transport-report.json',JSON.stringify(report,null,2));console.log('F03_TRANSPORT_PASS',JSON.stringify(report));
