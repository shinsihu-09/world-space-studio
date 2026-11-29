import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldManager,advanceWorldManager,observeWorld,encodeWorldManager,restoreWorldManager} from '../preview/mvp/world-manager.js';
import {observeHumans,proposeActions,applyAtTick} from '../preview/mvp/humans.js';
import {advanceDisturbanceWorld} from '../preview/mvp/disturbance.js';
test('MVP10 deterministic movement, water and food transfer, no-agent control',async()=>{
 let a=createWorldManager({humanCount:2}),c=createWorldManager(),actions=new Set();
 const initial=await encodeWorldManager(a);
 for(let i=0;i<20;i++){a=advanceWorldManager(a);c=advanceWorldManager(c);
  for(const x of a.humans.outcomes)if(x.accepted)actions.add(x.kind);
  assert.ok(Math.abs(a.last.humanLedger.waterResidualM3)<1e-8);
  for(const v of Object.values(a.last.humanLedger.residualKg))assert.ok(Math.abs(v)<1e-8);
 }
 assert.deepEqual([...actions].sort(),['drink','eat','move']);
 assert.notDeepEqual(observeWorld(a).water,observeWorld(c).water);
 assert.notDeepEqual(observeWorld(a).elements,observeWorld(c).elements);
 assert.equal(c.humans,undefined);
 assert.equal(observeWorld(await restoreWorldManager(initial)).humans.people.length,2);
 const restored=await restoreWorldManager(await encodeWorldManager(a));
 assert.deepEqual(advanceWorldManager(restored),advanceWorldManager(a));
 console.log('MVP10_HUMANS',JSON.stringify({actions:[...actions],count:a.humans.people.length,tick:a.humans.tick,checkpointReplay:true}));
});
test('MVP10 rejects stale, duplicate, location, ownership, unit, negative and shortage',()=>{
 const m=createWorldManager({humanCount:1}),n=advanceDisturbanceWorld(m.state),[q]=proposeActions(observeHumans(m.state,m.humans));
 const run=qs=>applyAtTick(m.state,n,m.humans,qs);
 for(const [patch,reason] of [[{tick:'-1'},'stale_tick'],[{location:'river'},'location'],[{amount:-1},'amount'],[{unit:'kg'},'unit_or_amount'],[{source:'ocean'},'destination'],[{kind:'drink',source:'river',unit:'m3',amount:.0001},'ownership']]){
  const r=run([{...q,...patch}]);assert.equal(r.humans.outcomes[0].reason,reason);assert.deepEqual(r.state.food,n.food);
 }
 const d=run([q,q]);assert.equal(d.humans.outcomes[0].accepted,true);assert.equal(d.humans.outcomes[1].reason,'duplicate');
 const dry=structuredClone(n);dry.food.bgc.heat.planet.water.river=0;
 const h=structuredClone(m.humans);h.people[0].location='river';
 const drink={...q,kind:'drink',location:'river',source:'river',unit:'m3',amount:.0001};
 assert.equal(applyAtTick(m.state,dry,h,[drink]).humans.outcomes[0].reason,'insufficient_water');
 assert.throws(()=>createWorldManager({humanCount:11}),/HUMAN_COUNT/);
 assert.equal(m.humans.people[0].location,'land');
});
