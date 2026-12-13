// D05 independent oracle, read-only candidate checkout. No performance claim.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import os from 'node:os';
const root=path.resolve(process.env.D_B_ROOT??'candidate');
const PIN='58da0ef47f7764601047cf5c4b14d54504d376e5';
assert.equal(execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),PIN);
const dir=path.join(root,'experiments/mvp15-p05-parallel');
const A=await import(pathToFileURL(path.join(dir,'authority.mjs')));
const {SocialPopulation}=await import(pathToFileURL(path.join(dir,'social.mjs')));
const fields=['wallet','deposit','foodMgC','waterMl'], rows=[], findings=[];
const start=performance.now();let peak=0;
function guard(){peak=Math.max(peak,process.memoryUsage.rss());assert(peak<Math.min(1.5*2**30,.7*os.freemem()),'D05_MEMORY');assert(performance.now()-start<100000,'D05_TIME')}
function oracle(s,expectedIds,openingAssets){
 const ids=new Set(),tot=Object.fromEntries(fields.map(f=>[f,BigInt(s.freeEstate[f])]));
 for(const o of s.owners)for(const f of fields)tot[f]+=BigInt(o.assets[f]);
 for(const r of s.base.groups){for(let i=r.start;i<r.end;i++){assert(!ids.has(i),'duplicate');ids.add(i)}for(const f of fields){assert(Number.isSafeInteger(r[f])&&r[f]>=0);tot[f]+=BigInt(r[f])}}
 assert.deepEqual([...ids].sort((a,b)=>a-b),[...expectedIds].sort((a,b)=>a-b));
 for(const f of fields)assert.equal(tot[f],BigInt(openingAssets[f]),f);
 for(const a of s.archive)assert(!ids.has(a.person.start));
 for(const m of s.members)assert(ids.has(m.person));
 for(const e of s.base.relations)assert(ids.has(e[0])&&ids.has(e[1]));
 assert.equal(ids.size,s.base.initialPopulation+s.base.births-s.base.deaths);
}
for(const seed of [7,19,41]){
 let ref=A.opening(257,16,seed);const q=new SocialPopulation(ref), ids=new Set(Array.from({length:257},(_,i)=>i)), assets={...ref.base.initialAssets};
 let good=0,bad=0,replays=0;
 const step=(kind,p,change=()=>{})=>{
  const c=q.command(kind,p);const r=q.apply(c);ref=A.transact(ref,c).state;change();
  assert.deepEqual(q.audit(),ref);oracle(q.snapshot(),ids,assets);assert.equal(r.replay,false);good++;
  const before=q.snapshot();assert.equal(q.apply(c).replay,true);assert.deepEqual(q.snapshot(),before);replays++;guard();
 };
 const reject=(kind,p)=>{const before=q.snapshot();assert.throws(()=>q.apply(q.command(kind,p)));assert.deepEqual(q.snapshot(),before);bad++;guard()};
 step('createOwner',{id:'H',type:'household',region:0});step('join',{person:0,owner:'H'});
 step('createOwner',{id:'I',type:'institution',region:1});step('join',{person:0,owner:'I'});
 for(let i=0;i<12;i++){
  const before=q.lookup(1);const n=1+(i+seed)%15;step('split',{id:1,n});
  const left=q.lookup(1),right=q.lookup(1+n);
  for(const f of fields){assert.equal(BigInt(left[f]),BigInt(before[f])*BigInt(n)/BigInt(before.end-before.start));assert.equal(left[f]+right[f],before[f])}
  step('merge',{id:1});assert.deepEqual(q.lookup(1),before);
  const child=ref.base.nextId;step('exactBirth',{parent:0},()=>ids.add(child));step('link',{from:0,to:child,type:'friend'});
  step('trade',{id:1,to:child,field:'wallet',amount:2});step('join',{person:child,owner:'I'});
  step('fund',{person:child,owner:'I',field:'wallet',amount:1});
  reject('withdraw',{person:child,owner:'H',field:'wallet',amount:1});
  const snapshot=q.lookup(child);step('exactDeath',{person:child,beneficiary:'I'},()=>ids.delete(child));
  assert.deepEqual(q.archive(child).person,snapshot);assert.equal(q.lookup(child),null);
  reject('exactBirth',{parent:child});
  const born=ref.base.nextId;step('birth',{region:i},()=>ids.add(born));step('death',{id:born},()=>ids.delete(born));
 }
 const before=q.snapshot();const forged=structuredClone(before);forged.archive[0].person.history.push('unverified-history');
 // Documented boundary: receipt digest does not authenticate historical content.
 let accepted=false;try{new SocialPopulation(forged);accepted=true}catch{}
 findings.push({seed,kind:'archive-history-provenance',accepted,scope:'known limitation, not a new authority contract'});
 const copy=q.snapshot();copy.base.groups[0].wallet=999999;assert.deepEqual(q.snapshot(),before);
 rows.push({seed,commands:good,replays,rejected:bad,population:ids.size,archive:before.archive.length,revision:q.revision});
}
mkdirSync('d05-evidence',{recursive:true});
const result={status:'PASS_BOUNDED_ORACLE',candidate:PIN,rows,findings,peakRSS:peak,node:process.version,scope:'257 logical IDs, synthetic fixture only; no benchmark or shared integration'};
writeFileSync('d05-evidence/oracle.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
