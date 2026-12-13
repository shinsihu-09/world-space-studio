import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {create,check,reopen} from '../mvp15-cloud-dispatch/session.mjs';
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs';
import {initial,open} from '../mvp15-a2-native-authority/coordinator.mjs';
import * as O from '../mvp15-a3-hocf/engine.mjs';
import * as L from './layers-runtime.mjs';
import {pack,unpackState} from './layers-store.mjs';
import {Pages} from './generation-pages.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const scenario=process.argv[2],seed=Number(process.argv[3]),extra=seed===53;
const native=await create({n:100,scenario,seed}),a=await native.save();
for(let i=0;i<24;i++)native.advance(i);
const b=await native.save(),bundle=await sourceBundle(a,b);
await check(b,24,100);
const s=O.opening(1e6,scenario,seed,bundle);
if(extra){
 // Compound external shocks, same-time region invalidation, focus of two rare LOW exceptions.
 s.controls.push({kind:'shock',time:120,region:1,risk:9},{kind:'shock',time:120,region:2,risk:8},
  {kind:'focus',time:120,id:3},{kind:'focus',time:121,id:969001},{kind:'release',time:421,id:3},
  {kind:'shock',time:550,region:1,risk:0},{kind:'shock',time:640,region:2,risk:0},{kind:'release',time:985,id:969001});
 s.controls.sort((x,y)=>x.time-y.time);
}
const before=O.save(s);
assert.throws(()=>L.advance(s,180,{fail:true}),/INJECTED/);
assert.equal(O.save(s),before);
assert.throws(()=>L.advance(s,0));assert.throws(()=>L.advance(s,525601));
assert.throws(()=>L.person(s,1e6));
const faulty=structuredClone(s);faulty.regions[0].food++;
assert.throws(()=>L.advance(faulty,1));
const ref=O.advance(s,1440,'scan'),refSha=hash(O.save(ref.state));
const mid=L.advance(s,417,{audit:true});
assert.equal(L.person(mid.state,5).cls,'S-VI');
assert(O.save(mid.state)===O.save(O.advance(s,417,'scan').state));
const compact=pack(mid.state),damaged=Buffer.from(compact);
damaged[99]^=1;assert.throws(()=>unpackState(damaged),/LAYER_HASH/);
assert.throws(()=>unpackState(compact.subarray(0,-1)),/LAYER_HASH/);
const authority=await initial(b),exact=await open(authority),store=new Pages();
const part={authority,scale:compact.toString('base64'),bundle:JSON.stringify(bundle)};
const first=store.stage(part);first.commit();
const stale=store.stage(part),view=await exact.view();
assert.equal(view.mode,'exact');
await assert.rejects(()=>exact.advance({expected:exact.token(),fail:'beforeCommit'}),/INJECTED/);
assert.equal(exact.checkpoint(),authority);
const checkpoint=Pages.import(store.export()).restore();
const revived=unpackState(Buffer.from(checkpoint.scale,'base64'));
assert(O.save(mid.state)===O.save(revived));
const recovered=await open(checkpoint.authority);
assert.equal(revived.nativeSource.worldId,(await recovered.view()).worldId);
assert.equal(revived.nativeSource.bundleSha,JSON.parse(checkpoint.bundle).sha);
assert.equal(revived.nativeSource.finalSha,hash(JSON.stringify(b)));
const direct=await reopen(b);direct.advance(24);
const audit=await recovered.advance({expected:recovered.token()});
assert.deepEqual(JSON.parse(JSON.parse(recovered.checkpoint()).payload).native,await direct.save());
assert.equal(audit.accepted+audit.denied,audit.receipts);
const end=L.advance(revived,1440,{audit:true}),raw=O.save(end.state);
assert.equal(hash(raw),refSha);assert(raw===O.save(ref.state));
assert.equal(L.person(end.state,5).cls,'B-L');
assert(L.person(end.state,5).detail.calls>0);
if(extra){assert.equal(L.person(end.state,3).cls,'B-L');assert.equal(L.person(end.state,969001).cls,'M-L')}
const decoded=unpackState(pack(end.state));
for(const id of [0,3,5,6,969001,999999,...Array.from({length:2048},(_,i)=>(Math.imul(i,2654435761)>>>0)%1e6)]){
 assert.deepEqual(L.person(decoded,id),O.person(ref.state,id));
}
const next=L.advance(decoded,1500),nextRef=O.advance(ref.state,1500,'scan');
assert(O.save(next.state)===O.save(nextRef.state));
const v=L.summary(decoded);
assert.equal(v.active,1e6);assert.deepEqual(v.ledger,s.initial);
assert.equal(mid.stats.oracle+end.stats.oracle,v.detail.calls);
if(scenario==='shortage')assert(v.counts.denied>0);
const last=store.stage({...part,scale:pack(decoded).toString('base64')});last.commit();
assert.throws(()=>stale.commit(),/PAGES_STALE/);
assert.equal(store.head().id,last.id);
assert(O.save(s)===before);
console.log(JSON.stringify({scenario,seed,extra,active:v.active,finalSha:refSha,next:hash(O.save(next.state)),oracle:v.detail.calls,mid:hash(compact),midTime:417,
 pages:last.stats,sourceParts:Object.keys(b),nativeReceipts:audit.receipts,nativeNextExact:true,lookups:2054,
 ledger:v.ledger,counts:v.counts,rollback:true,corruptRejected:true,peak:process.resourceUsage().maxRSS*1024}));
