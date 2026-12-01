import assert from 'node:assert/strict';
import {createJournalManager,inspectCheckpoint,restoreCheckpoint} from '../../preview/unified-checkpoint.js';
import {mkdir,writeFile} from 'node:fs/promises';
const m=createJournalManager();let id=0,w=null,rev=0;
const send=(kind,extra={})=>m.dispatch({kind,requestId:++id,worldId:w,expectedRevision:rev,...extra});
async function accept(kind,extra={}){const r=await send(kind,extra);w=r.snapshot.worldId;rev=r.snapshot.revision;return r;}
async function reject(kind,extra,re){const before=m.status();await assert.rejects(send(kind,extra),re);assert.deepEqual(m.status(),before);}
const close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const initial=await accept('initialize',{source:'public'}),stock=initial.snapshot.stocks,cellId='NZ/7/51/111',preset='storm-retention-wet';
await reject('eChainAdvance',{},/NOT_ACTIVE/);
await reject('eChainStart',{cellId,preset:'unknown'},/E_CHAIN_INPUT/);
let r=await accept('eChainStart',{cellId,preset});
const start=r.snapshot.eChain,si=start.syntheticInitialization;
assert.equal(si.id,'wet-midpoint-fc-sat-v1');assert.equal(start.cells.length,4);assert.equal(start.seconds,0);assert.ok(si.adjustmentM3>0);
assert.ok(close(start.initial.waterM3,si.nativeInitialWaterM3+si.adjustmentM3));assert.equal(start.ledger.rainM3,0);
for(const c of start.retentionProfiles)for(const p of c.layers)assert.ok(close(p.vwc,(p.fc+p.sat)/2));
for(const c of si.layers){assert.equal(c.originalM3.length,3);assert.equal(c.targetM3.length,3);assert.ok(close(c.targetM3.reduce((a,b)=>a+b,0)-c.originalM3.reduce((a,b)=>a+b,0),c.adjustmentM3));}
await reject('eChainStart',{cellId,preset},/NATURAL_ONLY/);
await reject('step',{},/CLEAR_CHAIN_FIRST/);
const hourly=[];
for(let h=0;h<24;h++){r=await accept('eChainAdvance');const x=r.snapshot.eChain;
 assert.equal(r.snapshot.tick,'0');assert.deepEqual(r.snapshot.stocks,stock);assert.equal(x.seconds,(h+1)*3600);assert.deepEqual(x.syntheticInitialization,si);
 assert.ok(close(x.totals.waterM3,x.initial.waterM3+x.ledger.rainM3-x.ledger.evapM3-x.ledger.transpirationM3-x.ledger.outletM3));assert.ok(close(x.totals.mineralKg,x.initial.mineralKg-x.ledger.outletKg));
 hourly.push({seconds:x.seconds,ledger:x.ledger,totals:x.totals,waterResidualM3:x.waterResidualM3,mineralResidualKg:x.mineralResidualKg});
 if(h===11){const cp=await m.exportCheckpoint(),re=await restoreCheckpoint(cp);assert.deepEqual(re.result.snapshot.eChain,x);assert.deepEqual(re.result.frame,initial.frame);assert.equal((await inspectCheckpoint(await re.manager.exportCheckpoint())).fingerprint,(await inspectCheckpoint(cp)).fingerprint);}
}
const x=r.snapshot.eChain,l=x.ledger;
for(const k of ['rainM3','transpirationM3','percolationM3','baseflowM3','vertical12M3','vertical23M3','routedM3','outletM3'])assert.ok(l[k]>0,k);
assert.ok(close(l.etDemandM3,l.evapM3+l.transpirationM3+l.etUnmetM3));
assert.ok(x.retentionProfiles.every(c=>c.layers.every(p=>p.vwc>=0&&p.vwc<=p.sat+1e-10)));
await reject('eChainAdvance',{},/LIMIT/);
const saved=await m.exportCheckpoint(),p=await inspectCheckpoint(saved),re=await restoreCheckpoint(saved);
assert.deepEqual(re.result.snapshot.eChain,x);assert.deepEqual(re.result.frame,initial.frame);assert.equal((await inspectCheckpoint(await re.manager.exportCheckpoint())).fingerprint,p.fingerprint);
await accept('eChainClear');await reject('eChainClear',{},/NOT_ACTIVE/);assert.deepEqual(m.currentFrame(),initial.frame);
const repeat=await accept('eChainStart',{cellId,preset});assert.deepEqual(repeat.snapshot.eChain,start);await accept('eChainClear');
const step=await accept('step');assert.equal(step.snapshot.tick,'60000000');assert.ok(step.snapshot.conserved);
await mkdir('e-f05-wet-evidence',{recursive:true});await writeFile('e-f05-wet-evidence/report.json',JSON.stringify({start,final:x,hourly},null,2));console.log('E_F05_WET_PASS',JSON.stringify({initial:start.initial,adjustmentM3:si.adjustmentM3,ledger:l,waterResidualM3:x.waterResidualM3,mineralResidualKg:x.mineralResidualKg}));
