import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldManager,advanceWorldManager,observeWorld,encodeWorldManager,restoreWorldManager,createMemoryMvpSlot} from '../experiments/mvp/world-manager.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
async function rewrite(text,edit){
 const e=JSON.parse(text),p=JSON.parse(e.payload);edit(p);e.payload=JSON.stringify(p);e.sha256=await digest(e.payload);return JSON.stringify(e);
}
test('unified synthetic manager restores and replays exactly, and observations are detached',async()=>{
 const initial=createWorldManager(),a=advanceWorldManager(initial),b=advanceWorldManager(a,{event:'drought'});
 const zeroMelt=a.state.food.bgc.heat.last.postings.find(p=>p.kind==='melting');
 assert.ok(zeroMelt&&Object.is(zeroMelt.amountJ,0),'zero melt posting must use canonical +0');
 const text=await encodeWorldManager(a),restored=await restoreWorldManager(text);
 assert.deepEqual(restored,a);assert.deepEqual(advanceWorldManager(restored,{event:'drought'}),b);
 assert.equal(b.ticks,120000000n);assert.equal(initial.ticks,0n);
 const o=observeWorld(b);o.water.soil=999;o.elements.C.plant=999;assert.notEqual(observeWorld(b).water.soil,999);assert.notEqual(observeWorld(b).elements.C.plant,999);
 assert.equal(o.mode,'synthetic-closed-loop');
 console.log('MVP08_SYNTHETIC',JSON.stringify({ticks:String(b.ticks),checkpointBytes:new TextEncoder().encode(text).length,exactReplay:true,waterResidual:b.last.waterResidualM3,elementResidual:b.last.residualKg}));
});
test('separate checkpoint slot rejects stale writes, corruption, incompatible schema and injected failure',async()=>{
 const a=createWorldManager(),b=advanceWorldManager(a),one=await encodeWorldManager(a),two=await encodeWorldManager(b),slot=createMemoryMvpSlot();
 const token=await slot.commit(null,one),record=slot.read();
 const e=JSON.parse(one);e.payload+=' ';await assert.rejects(()=>slot.commit(token,JSON.stringify(e)),/HASH/);
 await assert.rejects(()=>slot.commit(token,two,{simulateFailure:true}),/SAVE_FAILED/);
 await assert.rejects(()=>slot.commit(null,two),/SAVE_CONFLICT/);assert.deepEqual(slot.read(),record);
 await assert.rejects(async()=>restoreWorldManager(await rewrite(one,p=>p.schema='old')),/STATE/);
 await assert.rejects(async()=>restoreWorldManager(await rewrite(one,p=>p.state.food.bgc.heat.ticks='60000000')),/CLOCK/);
 const newToken=await slot.commit(token,two);assert.notEqual(newToken,token);assert.equal(slot.read().previous,one);assert.equal(slot.read().current,two);
});
test('actual Earth CP36 and carbon sidecar checkpoint roundtrip, physical continuation and isolation',async()=>{
 const files=await publicEarthInputs(),earth=await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)])));
 const before=await encodeEarth(earth),initial=createWorldManager({mode:'native-external-forcing',earth}),a=advanceWorldManager(initial);
 const text=await encodeWorldManager(a),restored=await restoreWorldManager(text);
 assert.equal(await encodeEarth(restored.state.earth),await encodeEarth(a.state.earth));
 assert.deepEqual(restored.state.carbon,a.state.carbon);
 const b=advanceWorldManager(a),c=advanceWorldManager(restored);
 assert.equal(c.ticks,120000000n);assert.deepEqual(c.state.carbon,b.state.carbon);
 for(const k of Object.keys(b.state.earth.fields))assert.deepEqual(c.state.earth.fields[k],b.state.earth.fields[k]);
 assert.deepEqual(observeWorld(c),observeWorld(b));assert.equal(await encodeEarth(earth),before);
 assert.throws(()=>advanceWorldManager(a,{event:'fire'}),/NATIVE_EVENT/);
 console.log('MVP08_NATIVE',JSON.stringify({ticks:String(c.ticks),checkpointBytes:new TextEncoder().encode(text).length,cells:c.state.earth.grid.cellCount,physicalContinuationEqual:true,originalCP36Unchanged:true}));
});
