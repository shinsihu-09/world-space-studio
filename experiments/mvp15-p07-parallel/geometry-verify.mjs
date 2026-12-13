import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import {openGateway} from './gateway.mjs';
const out='p07-spatial-evidence';mkdirSync(out,{recursive:true});
let w=B.createVillage(100,'shortage','normal','normal','infrastructure','adaptive','normal',2);
const initial=await B.save(w);
let invalid=false,omit=false,descriptor;
function provider(d){
 descriptor=d;assert(Object.isFrozen(d)&&Object.isFrozen(d.people));assert.deepEqual(Object.keys(d.people[0]).sort(),['cellId','id']);
 if(omit)return null;
 const cells=['A','B'].map(id=>({id,bounds:[0,0,20,20],walls:[[[4,0],[4,10]]],targets:[{id:'near',kind:'resource',position:[2,1],public:true,reliability:1},{id:'hidden',kind:'hazard',position:[6,1],public:true,reliability:1},{id:'private',kind:'person',position:[1,2],public:false,reliability:1},{id:'far',kind:'resource',position:[19,19],public:true,reliability:1}]}));
 return {schema:'ws-p07-geometry-v1',source:'synthetic-model',modelId:'declared-test-compartments-v1',worldId:d.worldId,revision:d.revision+(invalid?1:0),cells,positions:d.people.filter(p=>p.id!=='H2').map(p=>({id:p.id,cellId:p.cellId,position:[1,1],range:10}))};
}
const key=id=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id});
const none=await openGateway(initial),h0=none.open(key('H1'));assert.equal(h0.read().lineOfSight,'unknown');assert.equal(h0.read().metricPosition,null);
const g=await openGateway(initial,{geometryProvider:provider,maxObservers:100}),caps=new Map(w.life.people.map(p=>[p.id,g.open(key(p.id))]));
let observations=0,visible=0,moves=0,unknown=0;let example;
function audit(){
 for(const [id,h] of caps){const v=h.read();assert.equal(v.revision,w.revision);assert.equal(v.region.id,w.life.people.find(x=>x.id===id).cellId);
  if(id==='H2'||omit){assert.equal(v.metricPosition,null);assert.equal(v.lineOfSight,'unknown');unknown++}
  else{assert.deepEqual(v.metricPosition,[1,1]);assert.equal(v.lineOfSight,'modeled');assert.deepEqual(v.geometry.visible.map(x=>[x.id,x.distanceM]),[['near',1]]);assert.deepEqual(v.observation.facts.filter(f=>f.key.startsWith('visible:')).map(f=>f.key),['visible:near']);assert(!JSON.stringify(v.geometry).includes('private'));assert(Object.isFrozen(v.geometry.visible));visible++;example??=v}
  observations++;
 }
}
audit();
for(let i=0;i<12;i++){
 const raw=await g.save(),old=g.summary(),cap=caps.get('H1').read();
 if(i===2){invalid=true;assert.throws(()=>g.advanceOne(w.revision),/P07_GEOMETRY_BINDING/);assert.equal(await g.save(),raw);assert.deepEqual(g.summary(),old);assert.equal(caps.get('H1').read(),cap);invalid=false}
 if(i===5)omit=true;
 if(i===6)omit=false;
 w=B.advance(w);g.advanceOne(w.revision-1);assert.equal(await g.save(),await B.save(w));moves+=w.life.last.filter(r=>r.accepted&&r.kind==='move').length;
 const m=B.metrics(w);assert.equal(m.economy.currencyResidual,0);for(const x of Object.values(m.balance))assert(Math.abs(x)<1e-6);audit();
}
assert(moves>0&&visible>0&&unknown>0);
const saved=await g.save(),resumed=await openGateway(saved,{geometryProvider:provider});assert.deepEqual(resumed.open(key('H1')).read().geometry,caps.get('H1').read().geometry);assert.equal(await resumed.save(),saved);
const report={status:'P07_SPATIAL_CONTRACT_PASS',observations,visible,unknown,moves,example,scope:'declared synthetic model, not native coordinates; no geometry control of behavior; source contract still required',restoreExact:true,rollback:true};
writeFileSync(out+'/result.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
