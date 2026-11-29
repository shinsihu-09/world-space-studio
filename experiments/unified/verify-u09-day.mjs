import assert from 'node:assert/strict';
import {createJournalManager,inspectCheckpoint} from '../../preview/unified-checkpoint.js';
import {numericBytes,metricSeries} from '../../preview/unified-history.js';
const m=createJournalManager();let requestId=0,worldId=null,revision=0;
const accept=async(kind,extra={})=>{const t=performance.now(),r=await m.dispatch({kind,requestId:++requestId,worldId,expectedRevision:revision,...extra});worldId=r.snapshot.worldId;revision=r.snapshot.revision;return {r,ms:performance.now()-t};};
const mem=()=>process.memoryUsage();
const before=mem();await accept('initialize',{source:'public'});const initialized=mem();
await accept('step');const foodCellId='PX/7/0/21',waterCellId='PX/7/0/6';await accept('defineRegions',{regions:[{id:'r',cellIds:[foodCellId,waterCellId]}]});await accept('enableEcology');await accept('enableVillage',{regionId:'r',foodCellId,waterCellId});
const times=[],core=[],max={water:0,C:0,N:0,P:0},peak={...initialized};let r;
for(let j=1;j<=1440;j++){
 const result=await accept('step');r=result.r;const s=r.snapshot,e=s.economy,h=s.history;
 times.push(result.ms);core.push(s.computeMs);
 assert.equal(s.timeSeconds,(j+1)*60);assert.equal(s.tick,e.tick);assert.equal(s.tick,s.ecology.tick);assert.equal(s.tick,s.ledger.endTicks);assert.ok(s.conserved);
 assert.equal(h.accepted,j+1);assert.equal(h.raw.at(-1).t,s.timeSeconds);assert.equal(metricSeries(h,'alive','1h').raw.at(-1).value,10);
 assert.ok(Math.abs(e.waterClaimsM3-s.coupling.inventoryM3)<1e-8);
 for(const k of Object.keys(max)){max[k]=Math.max(max[k],Math.abs(e.last.residual[k]));assert.ok(Math.abs(e.last.residual[k])<1e-8);}
 const mm=mem();for(const k of Object.keys(peak))peak[k]=Math.max(peak[k],mm[k]);
 if(j%120===0)console.log('U09_DAY_PROGRESS',JSON.stringify({j,tick:s.tick,mem:mm,historyBytes:numericBytes(h),max}));
}
const s=r.snapshot,h=s.history;assert.equal(h.raw.length,1440);assert.equal(h.archive[0].samples,1);assert.equal(h.accepted,1441);assert.ok(numericBytes(h)<4*1024*1024);assert.equal(s.economy.cumulative.trades,7200);assert.equal(s.economy.cumulative.consumption,28800);
const stats=x=>{const a=[...x].sort((a,b)=>a-b);return {min:a[0],median:a[Math.floor(a.length/2)],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
const text=await m.exportCheckpoint(),p=await inspectCheckpoint(text);assert.equal(p.tick,s.tick);assert.ok(p.historyDigest);
console.log('U09_FULL_DAY_PASS',JSON.stringify({intervals:1440,alive:10,tick:s.tick,counters:s.economy.cumulative,residual:max,coreMs:stats(core),dispatchMs:stats(times),before,initialized,peakSampled:peak,final:mem(),historyNumericBytes:numericBytes(h),checkpointBytes:Buffer.byteLength(text),historyDigest:p.historyDigest,scope:'Node CI sampled memory; excludes Chromium/GPU and unsampled peaks'}));
