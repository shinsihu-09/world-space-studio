import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldManager,advanceWorldManager,observeWorld,encodeWorldManager,restoreWorldManager,createMemoryMvpSlot} from '../preview/mvp/world-manager.js';
test('MVP12 release round trip and storage conflict does not change accepted checkpoint',async()=>{
 let m=createWorldManager({humanCount:10,village:true});
 for(let i=0;i<3;i++)m=advanceWorldManager(m);
 const checkpoint=await encodeWorldManager(m),slot=createMemoryMvpSlot();
 const token=await slot.commit(null,checkpoint);
 const next=await encodeWorldManager(advanceWorldManager(m));
 await assert.rejects(slot.commit(null,next),/SAVE_CONFLICT/);
 assert.equal(slot.read().current,checkpoint);
 await assert.rejects(slot.commit(token,'invalid'));
 assert.equal(slot.read().current,checkpoint);
 const restored=await restoreWorldManager(slot.read().current);
 assert.equal(observeWorld(restored).humans.people.length,10);
 assert.ok(restored.economy.cumulative.trades>0);
 assert.deepEqual(advanceWorldManager(restored),advanceWorldManager(m));
});
test('MVP12 synthetic time limit prevents unreadable checkpoint and leaves state intact',async()=>{
 const m=createWorldManager(),t=9999999999999n/60000000n*60000000n;
 m.ticks=t;m.state.ticks=t;m.state.food.ticks=t;m.state.food.bgc.ticks=t;m.state.food.bgc.heat.ticks=t;m.state.food.bgc.heat.planet.ticks=t;
 const before=await encodeWorldManager(m);
 assert.equal((await restoreWorldManager(before)).ticks,t);
 assert.throws(()=>advanceWorldManager(m),/CHECKPOINT_TIME_LIMIT/);
 assert.equal(await encodeWorldManager(m),before);
});
