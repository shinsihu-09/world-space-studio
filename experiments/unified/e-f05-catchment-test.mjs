import assert from 'node:assert/strict';
import {createJournalManager,inspectCheckpoint,restoreCheckpoint} from '../../preview/unified-checkpoint.js';
import {mkdir,writeFile} from 'node:fs/promises';
const m=createJournalManager();let id=0,w=null,rev=0;
const send=(kind,extra={})=>m.dispatch({kind,requestId:++id,worldId:w,expectedRevision:rev,...extra});
const accept=async(kind,extra={})=>{const r=await send(kind,extra);w=r.snapshot.worldId;rev=r.snapshot.revision;return r;};
const initial=await accept('initialize',{source:'public'}),cellId='NZ/7/51/111',stock=initial.snapshot.stocks;
const reports=[];
for(const preset of ['historical','storm']){
 let r=await accept('eChainStart',{cellId,preset});assert.equal(r.snapshot.eChain.cells.length,4);assert.equal(r.snapshot.eChain.terminal,'NZ/6/23/55');
 const status=m.status();await assert.rejects(send('step'),/CLEAR_CHAIN_FIRST/);assert.deepEqual(m.status(),status);
 for(let h=0;h<24;h++){r=await accept('eChainAdvance');assert.equal(r.snapshot.tick,'0');assert.deepEqual(r.snapshot.stocks,stock);assert.equal(r.snapshot.eChain.seconds,(h+1)*3600);}
 const x=r.snapshot.eChain;assert.ok(x.ledger.rainM3>0&&x.ledger.weatheredKg>0);
 if(preset==='storm')assert.ok(x.ledger.routedM3>0&&x.ledger.outletM3>0&&x.ledger.baseflowM3>0&&x.ledger.erodedKg>0&&x.ledger.depositedKg>0&&x.ledger.routedKg>0&&x.ledger.outletKg>0);
 assert.ok(Math.abs(x.waterResidualM3)<=1e-8+1e-12*Math.max(x.initial.waterM3,x.totals.waterM3,x.ledger.rainM3));assert.ok(Math.abs(x.mineralResidualKg)<=1e-8+1e-12*x.initial.mineralKg);
 const before=m.status();await assert.rejects(send('eChainAdvance'),/LIMIT/);assert.deepEqual(m.status(),before);
 const saved=await m.exportCheckpoint(),p=await inspectCheckpoint(saved),re=await restoreCheckpoint(saved);assert.deepEqual(re.result.snapshot.eChain,x);assert.deepEqual(re.result.frame,initial.frame);assert.equal((await inspectCheckpoint(await re.manager.exportCheckpoint())).fingerprint,p.fingerprint);
 reports.push(x);await accept('eChainClear');
}
assert.deepEqual(m.currentFrame(),initial.frame);const r=await accept('step');assert.equal(r.snapshot.tick,'60000000');assert.ok(r.snapshot.conserved);
await mkdir('e-f05-chain-evidence',{recursive:true});await writeFile('e-f05-chain-evidence/chain.json',JSON.stringify(reports,null,2));
console.log('E_F05_CHAIN_PASS',JSON.stringify(reports.map(x=>({preset:x.preset,seconds:x.seconds,cells:x.cells.length,terminal:x.terminal,ledger:x.ledger,waterResidualM3:x.waterResidualM3,mineralResidualKg:x.mineralResidualKg}))));
