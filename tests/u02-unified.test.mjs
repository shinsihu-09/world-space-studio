import test from 'node:test';
import assert from 'node:assert/strict';
import {createUnifiedManager,inputMap,STEP} from '../preview/unified-core.js';
test('U02 actual pinned Earth, three accepted steps, one clock, observation and rejection',async()=>{
 const m=createUnifiedManager();let id=0,worldId=null,revision=0;
 const send=(kind,extra={})=>m.dispatch({requestId:++id,worldId,expectedRevision:revision,kind,...extra});
 let r=await send('initialize',{source:'public'});worldId=r.snapshot.worldId;revision=r.snapshot.revision;
 assert.equal(r.snapshot.cells,49152);assert.equal(r.snapshot.tick,'0');assert.equal(r.snapshot.ecology,null);assert.equal(r.frame.ids.length,49152);
 const ms=[];
 for(let i=1;i<=3;i++){r=await send('step');revision=r.snapshot.revision;assert.equal(r.snapshot.tick,String(STEP*BigInt(i)));assert.ok(r.snapshot.conserved);assert.equal(r.snapshot.ledger.endTicks,r.snapshot.tick);ms.push(r.snapshot.computeMs);}
 const before=m.status();await assert.rejects(m.dispatch({requestId:++id,worldId,expectedRevision:revision-1,kind:'step'}),/STALE/);assert.deepEqual(m.status(),before);
 const o=await send('observe',{cellId:r.frame.ids[0]});assert.equal(o.observation.id,r.frame.ids[0]);assert.deepEqual(m.status(),before);
 await assert.rejects(m.dispatch({requestId:id,worldId,expectedRevision:revision,kind:'step'}),/DUPLICATE/);
 await assert.rejects(send('save'),/UNSUPPORTED/);assert.deepEqual(m.status(),before);
 console.log('U02_NATIVE',JSON.stringify({cells:r.snapshot.cells,tick:r.snapshot.tick,remainingSeconds:r.snapshot.remainingSeconds,stepMs:ms,frameTypedBytes:5*49152*8,conserved:r.snapshot.conserved}));
});
test('U02 invalid bundle and cancelled loading do not initialize state',async()=>{
 assert.throws(()=>inputMap([]),/INPUT_COUNT/);
 let release;const manager=createUnifiedManager({publicLoader:()=>new Promise(r=>{release=r;})});
 const p=manager.dispatch({requestId:1,worldId:null,expectedRevision:0,kind:'initialize',source:'public'});
 const pause=await manager.dispatch({requestId:2,worldId:null,expectedRevision:0,kind:'pause'});assert.ok(pause.paused);
 release(null);await assert.rejects(p,/CANCELLED/);assert.equal(manager.status().tick,null);assert.equal(manager.status().busy,false);
});
