import assert from 'node:assert/strict';
import {opening,validate,observe,transact,save,restore,command} from './population.mjs';
import {performance} from 'node:perf_hooks';
import {readFileSync} from 'node:fs';
import os from 'node:os';
const apply=(s,k,p)=>transact(s,command(s,k,p));
let passed=0;const test=(name,f)=>{f();passed++;console.log('PASS',name)};
const s=opening(10000),raw=save(s),first=1;
test('population and joint bins',()=>{const a=observe(s);assert.equal(a.population,10000);assert.equal(a.exact,1);assert.equal(Object.values(a.joint).reduce((a,b)=>a+b,0),10000)});
test('duplicate ID',()=>{const d=structuredClone(s);d.groups[1].start=0;assert.throws(()=>validate(d),/ID_OVERLAP/)});
test('duplicate asset',()=>{const d=structuredClone(s);d.groups[1].wallet++;assert.throws(()=>validate(d),/ASSET_CONSERVATION/)});
test('unknown field / duplicate authority',()=>{const d=structuredClone(s);d.groups[1].householdWallet=3;assert.throws(()=>validate(d))});
test('split merge exact aggregate roundtrip',()=>{const a=apply(s,'split',{id:first,n:123}),b=apply(a,'merge',{id:first});assert.deepEqual(b.groups,s.groups);assert.deepEqual(observe(a),observe(s))});
test('boundary invalid split',()=>{for(const n of [0,1000,1001,-1,1.5])assert.throws(()=>apply(s,'split',{id:first,n}));assert.throws(()=>apply(s,'split',{id:0,n:1}))});
test('migration conserves counts',()=>{const a=apply(s,'move',{id:first,region:99});assert.equal(observe(a).population,10000);assert.equal(observe(a).regions[99],1000);assert.deepEqual(observe(a).assets,observe(s).assets)});
test('trade and insufficient funds rollback',()=>{const a=apply(s,'trade',{id:first,to:0,field:'wallet',amount:10});assert.equal(a.groups[0].wallet,s.groups[0].wallet+10);assert.deepEqual(observe(a).assets,observe(s).assets);assert.throws(()=>apply(s,'trade',{id:0,to:first,field:'wallet',amount:999999}));assert.equal(save(s),raw)});
test('birth death estate',()=>{let a=apply(s,'birth',{region:0});assert.equal(observe(a).population,10001);a=apply(a,'death',{id:first});assert.equal(observe(a).population,9001);assert.deepEqual(observe(a).assets,observe(s).assets);assert.throws(()=>apply(a,'death',{id:0}))});
test('replay duplicate and wrong world',()=>{const c=command(s,'move',{id:first,region:8}),a=transact(s,c);assert.throws(()=>transact(a,c));assert.throws(()=>transact(s,{...c,worldId:'wrong'}))});
test('exact history and sparse relation validation',()=>{const a=apply(s,'move',{id:0,region:8});assert.deepEqual(a.groups[0].history,['opening','move:8']);const d=structuredClone(a);d.relations=[[0,999,'friend']];assert.throws(()=>validate(d));assert.equal(save(restore(save(a))),save(a))});
test('save integrity, next exact and read-only observation',()=>{const r=restore(raw);assert.equal(save(r),raw);assert.equal(save(apply(r,'move',{id:first,region:8})),save(apply(s,'move',{id:first,region:8})));const o=observe(s);o.assets.wallet=0;assert.equal(save(s),raw);assert.throws(()=>restore(raw.replace('opening','changed')))});
test('determinism and integer bounds',()=>{assert.equal(save(opening(10000,1000,7)),save(opening(10000,1000,7)));assert.throws(()=>opening(100000001));assert.throws(()=>opening(0));assert.throws(()=>opening(1,0))});
console.log('TESTS',passed);
if(process.argv.includes('--bench')){
 const read=p=>{try{return Number(readFileSync(p,'utf8').trim())}catch{return NaN}};
 const cg=read('/sys/fs/cgroup/memory.max'),used=read('/sys/fs/cgroup/memory.current');const cap=Math.min(2**31,Math.floor(.7*Math.min(os.freemem(),Number.isFinite(cg)&&Number.isFinite(used)?cg-used:os.freemem())));assert(cap>128*2**20);const warning=Math.min(cap,1.5*2**30);const start=performance.now();
 console.log('ENV',JSON.stringify({node:process.version,platform:process.platform,cpu:os.cpus()[0].model,cpus:os.availableParallelism(),cap,warning,cgroupLimit:cg,cgroupUsed:used}));
 for(const n of [10000,100000,1000000,10000000,100000000]){const runs=[];for(let rep=0;rep<3;rep++){
  assert(performance.now()-start<110000);assert(process.memoryUsage.rss()<warning);let t=performance.now();let a=opening(n,1000,rep+1);const init=performance.now()-t,groups=a.groups.length;let peak=process.memoryUsage.rss();t=performance.now();
  a=apply(a,'split',{id:1,n:100});a=apply(a,'move',{id:101,region:99});a=apply(a,'trade',{id:1,to:101,field:'wallet',amount:5});a=apply(a,'birth',{region:1});a=apply(a,'death',{id:1});const event=performance.now()-t;peak=Math.max(peak,process.memoryUsage.rss());
  t=performance.now();const o=observe(a);const snapshot=save(a);const restored=restore(snapshot);assert.equal(save(restored),snapshot);const checkpoint=performance.now()-t;peak=Math.max(peak,process.memoryUsage.rss());assert(peak<warning);assert.equal(o.population,n-99);runs.push({initMs:init,eventMs:event,checkpointMs:checkpoint,groups,exact:o.exact,synthetic:o.synthetic,population:o.population,bytes:Buffer.byteLength(snapshot),sampledRssBytes:peak,peakProcessRssBytes:process.resourceUsage().maxRSS*1024});}
 console.log('BENCH',JSON.stringify({n,runs}));}
}
