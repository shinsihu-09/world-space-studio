import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldManager,advanceWorldManager,observeWorld,encodeWorldManager,restoreWorldManager} from '../preview/mvp/world-manager.js';
import {barterCandidate} from '../preview/mvp/economy.js';
test('MVP11 village one day, repeated production/barter/consumption, conservation, replay',async()=>{
 let m=createWorldManager({humanCount:10,village:true});
 const initial=observeWorld(m).economy.systemTotals;
 assert.ok(Object.values(m.economy.inventory).every(s=>Object.values(s).every(v=>v===0)));
 let cycles=0,maxResidual=0;
 for(let i=0;i<1440;i++){m=advanceWorldManager(m);const e=m.economy;
  if(e.last.counts.production>0&&e.last.counts.trades>0&&e.last.counts.consumption>0)cycles++;
  for(const v of Object.values(e.last.residual))maxResidual=Math.max(maxResidual,Math.abs(v));
  assert.ok(Object.values(e.inventory).every(s=>Object.values(s).every(v=>Number.isFinite(v)&&v>=0)));
 }
 const o=observeWorld(m),c=o.economy.cumulative;
 assert.equal(m.ticks,86400000000n);assert.ok(cycles>=2);
 assert.ok(c.production>0&&c.trades>0&&c.consumption>0&&c.laborMinutes>0);
 for(const k of Object.keys(initial))assert.ok(Math.abs(initial[k]-o.economy.systemTotals[k])<=1e-8);
 const restored=await restoreWorldManager(await encodeWorldManager(m));assert.deepEqual(advanceWorldManager(restored),advanceWorldManager(m));
 assert.equal(observeWorld(createWorldManager({humanCount:10})).economy,undefined);
 console.log('MVP11_VILLAGE',JSON.stringify({intervals:1440,cycles,count:m.humans.people.length,alive:m.humans.people.filter(p=>p.alive).length,counters:c,inventory:o.economy.inventoryTotals,maxResidual,initial,final:o.economy.systemTotals,checkpointReplay:true}));
});
test('MVP11 atomic shortage rejection, bounds, depletion and isolation',()=>{
 const v={water:{'stock:H1':0,'stock:H2':.00001},C:{'stock:H1':0,'stock:H2':0},N:{'stock:H1':0,'stock:H2':0},P:{'stock:H1':0,'stock:H2':0}},before=structuredClone(v);
 assert.equal(barterCandidate(v,'H1','H2',()=>assert.fail('shortage mutated stock')),false);assert.deepEqual(v,before);
 assert.throws(()=>createWorldManager({humanCount:9,village:true}),/HUMAN_COUNT/);assert.throws(()=>createWorldManager({humanCount:30}),/HUMAN_COUNT/);
 assert.equal(advanceWorldManager(createWorldManager({humanCount:30,village:true})).humans.people.length,30);
 let m=createWorldManager({humanCount:10,village:true}),dry=structuredClone(m.state),b=dry.food.bgc;
 for(const k of Object.keys(b.heat.planet.water))b.heat.planet.water[k]=0;
 b.heat.planet.carbon.plant=0;b.nitrogen.plant=0;b.phosphorus.plant=0;
 m=createWorldManager({humanCount:10,village:true,synthetic:dry});
 const next=advanceWorldManager(m);
 assert.equal(next.economy.last.counts.trades,0);assert.ok(next.economy.last.counts.rejectedTrades>0&&next.economy.last.counts.shortages>0);
 assert.ok(next.humans.people.every(p=>p.thirst>=4&&p.hunger>=4));assert.equal(m.economy.cumulative.laborMinutes,0);
});
