import assert from 'node:assert/strict';
import {createJournalManager,inspectCheckpoint,restoreCheckpoint} from '../../preview/unified-checkpoint.js';
import {mkdir,writeFile} from 'node:fs/promises';
const m=createJournalManager();let id=0,w=null,rev=0;
async function send(kind,extra={}){const r=await m.dispatch({kind,requestId:++id,worldId:w,expectedRevision:rev,...extra});w=r.snapshot.worldId;rev=r.snapshot.revision;return r;}
const initial=await send('initialize',{source:'public'}),stock=initial.snapshot.stocks,cellId='NZ/7/51/111';
const report=[];
for(const preset of ['storm','storm-retention']){
 let r=await send('eChainStart',{cellId,preset});
 assert.equal(r.snapshot.eChain.cells.length,4);
 for(let h=0;h<24;h++){r=await send('eChainAdvance');assert.equal(r.snapshot.tick,'0');assert.deepEqual(r.snapshot.stocks,stock);assert.equal(r.snapshot.eChain.seconds,(h+1)*3600);}
 const x=r.snapshot.eChain,l=x.ledger;assert.ok(Math.abs(x.waterResidualM3)<=1e-8+1e-12*Math.max(x.initial.waterM3,x.totals.waterM3,l.rainM3));assert.ok(Math.abs(x.mineralResidualKg)<=1e-8+1e-12*x.initial.mineralKg);
 if(preset==='storm-retention'){assert.equal(x.retentionContract.id,'e-f05-native-retention-assumed-v1');assert.equal(x.retentionProfiles.length,4);assert.ok(l.etDemandM3>0&&l.etUnmetM3>=0&&l.vertical12M3>=0&&l.vertical23M3>=0);assert.ok(x.retentionProfiles.every(p=>p.layers.every(l=>l.vwc>=0&&l.vwc<=l.sat+1e-10)));assert.ok(Math.abs(l.etDemandM3-l.evapM3-l.transpirationM3-l.etUnmetM3)<=1e-8+1e-12*l.etDemandM3);}
 else assert.equal('etDemandM3' in l,false);
 const saved=await m.exportCheckpoint(),p=await inspectCheckpoint(saved),re=await restoreCheckpoint(saved);assert.deepEqual(re.result.snapshot.eChain,x);assert.deepEqual(re.result.frame,initial.frame);assert.equal((await inspectCheckpoint(await re.manager.exportCheckpoint())).fingerprint,p.fingerprint);
 report.push(x);await send('eChainClear');
}
assert.equal(report[0].ledger.rainM3,report[1].ledger.rainM3);assert.notEqual(report[0].ledger.outletM3,report[1].ledger.outletM3);assert.deepEqual(m.currentFrame(),initial.frame);
const step=await send('step');assert.equal(step.snapshot.tick,'60000000');assert.ok(step.snapshot.conserved);
await mkdir('e-f05-native-retention-evidence',{recursive:true});await writeFile('e-f05-native-retention-evidence/report.json',JSON.stringify(report,null,2));console.log('E_F05_NATIVE_RETENTION_PASS',JSON.stringify(report.map(x=>({preset:x.preset,seconds:x.seconds,cells:x.cells.length,waterResidualM3:x.waterResidualM3,mineralResidualKg:x.mineralResidualKg,ledger:x.ledger}))));
