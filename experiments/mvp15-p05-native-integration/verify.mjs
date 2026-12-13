import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import os from 'node:os';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import {openGateway} from '../mvp15-p07-parallel/gateway.mjs';
import {nativeKey,decodeKey} from './population-index.mjs';
const out='p05-native-evidence';mkdirSync(out,{recursive:true});
const mode=process.argv[2],sha=x=>createHash('sha256').update(x).digest('hex'),start=performance.now();
const num=p=>{try{let x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);
let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30));assert(performance.now()-start<115000)}
const key=(w,kind,id)=>nativeKey(w.life.cognition.worldId,kind,id);
const agent=(w,id)=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id});
function ledger(w){const m=B.metrics(w);for(const v of Object.values(m.balance))assert(Math.abs(v)<1e-6);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0)}
function audit(g,w,full=false){
 const s=g.population(),minds=new Map(w.life.cognition.people.map(m=>[m.id,m])),live=w.life.people.filter(p=>minds.get(p.id).alive);
 assert.equal(s.revision,w.revision);assert.equal(s.population,live.length);assert.equal(s.exactActive,live.length);assert.equal(s.aggregateAgents,0);assert.equal(g.cohorts().reduce((a,b)=>a+b.count,0),live.length);
 const group=new Map();for(const p of live){if(!group.has(p.household))group.set(p.household,[]);group.get(p.household).push(p)}
 for(const [id,ps] of group){const row=g.household(key(w,'household',id));assert.deepEqual(row.members,ps.map(p=>key(w,'person',p.id)));assert.deepEqual(row.regions,[...new Set(ps.map(p=>p.cellId))].sort());assert.equal(row.walletSumView,ps.reduce((a,p)=>a+w.economy.wallets[p.id],0))}
 for(const id of Object.keys(w.cells)){const row=g.region(key(w,'region',id));assert.deepEqual(row.members,live.filter(p=>p.cellId===id).map(p=>key(w,'person',p.id)))}
 assert.equal(s.liveWalletSum,live.reduce((a,p)=>a+w.economy.wallets[p.id],0));assert.equal(s.relations,w.society.edges.length);
 let checked=0;
 for(const p of (full?live:live.slice(0,16))){const k=key(w,'person',p.id),row=g.person(k);assert.deepEqual(decodeKey(k),{world:w.life.cognition.worldId,kind:'person',id:p.id});assert.deepEqual(row.person,p);assert.deepEqual(row.cognition,minds.get(p.id));assert.equal(row.wallet,w.economy.wallets[p.id]);assert.deepEqual(row.relations,w.society.edges.filter(e=>e.a===p.id||e.b===p.id));for(const [q,v] of [['water',p.waterM3],['food',p.foodKgC]]){let b=Buffer.alloc(8);b.writeDoubleBE(v);assert.equal(row.quantities[q].binary64BE,b.toString('hex'));assert(Object.is(row.quantities[q].value,v))}assert(Object.isFrozen(row.person));checked++}
 ledger(w);return checked;
}
function locate(d,n){for(const e of readdirSync(d,{withFileTypes:true})){let p=join(d,e.name);if(e.isDirectory()){let f=locate(p,n);if(f)return f}else if(e.name===n)return p}}
const results=[];
if(mode==='archive'){
 for(const day of [1,7,45,90]){
  let path=locate('archived','human-'+day+'.json');assert(path);const raw=readFileSync(path,'utf8'),w=await B.restore(raw),g=await openGateway(raw),s=g.population();let checked=audit(g,w,true);
  const sample=w.life.people[0],handle=g.open(agent(w,sample.id));assert.equal(handle.read().revision,s.revision);assert.equal(await g.save(),raw);
  const next=B.advance(w);g.advanceOne(w.revision);assert.equal(await g.save(),await B.save(next));audit(g,next);assert.equal(handle.read().revision,next.revision);
  results.push({day,summary:s,checked,sha:sha(raw),rawPath:path});guard();
 }
}else if(mode==='live'){
 for(const [n,scenario,seed,ticks] of [[100,'normal',1,12],[100,'shortage',2,24],[1000,'shortage',3,8]]){
  let w=B.createVillage(n,scenario,'normal','normal','infrastructure','adaptive','normal',seed),g=await openGateway(await B.save(w),{maxObservers:8}),id=w.life.people[0].id,h=g.open(agent(w,id)),checks=0;
  assert.throws(()=>g.person(nativeKey('foreign','person',id)));assert.throws(()=>g.household(key(w,'person',id)));assert.deepEqual(Object.keys(h),['read']);
  for(let i=0;i<ticks;i++){let old=w.revision;w=B.advance(w);g.advanceOne(old);assert.equal(await g.save(),await B.save(w));checks+=audit(g,w);assert.equal(h.read().revision,w.revision);guard()}
  let raw=await g.save(),restored=await openGateway(raw);assert.deepEqual(restored.population(),g.population());assert.deepEqual(restored.cohorts(),g.cohorts());assert.equal(await restored.save(),raw);assert.throws(()=>g.advanceOne(-1));assert.equal(await g.save(),raw);
  results.push({n,scenario,seed,ticks,checks,summary:g.population()});
 }
}else if(mode==='lifecycle'){
 let w=B.createVillage(100,'normal','normal','normal','infrastructure','adaptive','normal',2);
 for(let i=0;i<1439;i++){w=B.advance(w);if(i%60===0)guard()}
 const mother=w.life.people.find(p=>p.sex==='F'&&w.life.cognition.people.find(m=>m.id===p.id)?.alive);
 const victim=w.life.cognition.people.find(m=>m.alive&&m.id!==mother.id);mother.pregnancyDays=279;victim.health=1e-9;victim.thirst=1;victim.h07.water.initial+=100;victim.h07.water.deficit+=100;
 let raw=await B.save(w);w=await B.restore(raw);const g=await openGateway(raw),h=g.open(agent(w,victim.id)),next=B.advance(w);g.advanceOne(w.revision);assert.equal(await g.save(),await B.save(next));audit(g,next,true);
 const born=next.life.people.find(p=>!w.life.people.some(x=>x.id===p.id));assert(born);assert.equal(next.life.counts.deaths,w.life.counts.deaths+1);assert.equal(next.life.counts.births,w.life.counts.births+1);assert.throws(()=>h.read());assert.equal(g.person(key(next,'person',victim.id)).alive,false);assert.equal(g.person(key(next,'person',victim.id)).wallet,null);assert.equal(g.open(agent(next,born.id)).read().identity.agentId,born.id);assert.equal(g.person(key(next,'person',born.id)).householdKey,key(next,'household',mother.household));assert.equal(g.population().population,100);results.push({syntheticIntervention:true,birth:born.id,death:victim.id,revision:next.revision,summary:g.population()});
}else throw Error('MODE');
const result={status:'P05_NATIVE_PASS',mode,results,peakRSS:peak,capBytes:cap,node:process.version,wallMs:performance.now()-start};writeFileSync(out+'/'+mode+'.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
