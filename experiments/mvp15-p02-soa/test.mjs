import test from 'node:test';
import a from 'node:assert/strict';
import * as B from '../w09-recovery/generated/world-p02.mjs';
import * as C from './out/kernel.mjs';
import {initCohort} from '../human-h11/cohort.mjs';
import {isDeepStrictEqual as same} from 'node:util';
import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
const base=()=>B.createVillage(10);
async function pair(w,n){
 const start=await B.save(w),k=await C.restore(start);
 const target=B.advanceBatch(w,n);
 k.run(n);
 a.ok(await k.save()===await B.save(target),'full comparison');
 a.ok(start===await B.save(w));
 const z=await C.restore(await k.save());z.run();
 a.ok(await z.save()===await B.save(B.advance(target)));
 audit(await B.restore(start),k.snapshot(),k.dirty());
 return [target,k];
}
export function audit(x,y,d){
 const masks=new Map(d.masks),rows=w=>new Map(w.life.cognition.people.map(p=>[p.id,p])),left=rows(x),right=rows(y);
 const body=new Map(x.life.people.map(p=>[p.id,p]));
 const keys=['waterM3','foodKgC','hunger','thirst','fatigue','health','skill'];
 let net=0;
 for(const p of y.life.people){
  const id=p.id,old=body.get(id),m=left.get(id),q=right.get(id);
  let bits=0;
  keys.forEach((k,i)=>{if(!old||!Object.is(i<2?old[k]:m[k],i<2?p[k]:q[k])){bits|=1<<i;net++}});
  a.equal(masks.get(id)??0,bits);
  const side=o=>o&&Object.fromEntries(Object.entries(o).filter(([k])=>!keys.includes(k)));
  for(const [l,r,list] of [[side(old),side(p),d.actors],[side(m),side(q),d.minds],[x.economy.wallets[id],y.economy.wallets[id],d.wallets],[x.society.trust[id],y.society.trust[id],d.trust]]){
   if(!same(l,r))a.ok(list.includes(id),'missed side '+id);
  }
 }
 a.equal(net,d.count);
 for(const k in y)if(k!=='life'&&!same(x[k],y[k]))a.ok(d.sections.includes(k),k);
 for(const k in y.life)if(!['people','cognition'].includes(k)&&!same(x.life[k],y.life[k]))a.ok(d.sections.includes('life.'+k)||d.sections.includes('life.ledger'));
}
test('birth, exact growth and abort after append',async()=>{
 let w=base();for(let i=0;i<6;i++)w=B.advanceBatch(w,i===5?239:240);
 const raw=await B.save(w),k=await C.restore(raw);
 a.throws(()=>k.run(3,2),/INJECTED_2/);a.ok(await k.save()===raw);a.equal(k.summary().capacity,10);
 k.run(3);const [z,q]=await pair(w,3);
 a.equal(z.life.counts.births,1);a.equal(q.summary().growth,1);a.equal(q.handle('BORN-1').slot,10);
 a.ok(await k.save()===await q.save());a.equal(z.economy.wallets['BORN-1']>=0,true);
});
test('death, estate, stable tombstone and live relation refresh',async()=>{
 let w=B.advanceBatch(B.createVillage(100),60);
 const p=w.life.people.find(x=>x.foodKgC>0),q=w.life.cognition.people.find(x=>x.id===p.id);
 const site=w.life.sites.find(x=>x.id===p.cellId);site.waterM3-=.001;p.waterM3+=.001;
 q.health=.001;q.thirst=1;q.h07.water.initial+=20;q.h07.water.deficit+=20;
 const [z,k]=await pair(w,60);
 a.equal(z.life.counts.deaths,1);a.equal(k.read(k.handle(p.id),'health'),0);
 const dead=z.life.people.find(x=>x.id===p.id);a.equal(dead.foodKgC+dead.waterM3,0);
 a.ok(!z.society.edges.some(e=>[e.a,e.b].includes(p.id)));
});
test('migration, identity, household and edge turnover',async()=>{
 const w=B.createVillage(100,'shortage'),[z]=await pair(w,60);
 a.ok(z.life.counts.moves>0&&z.h10.governance.relationsRemoved>0&&z.h10.governance.relationsAdded>w.h10.governance.relationsAdded);
 a.ok(z.life.people.some((p,i)=>p.cellId!==w.life.people[i].cellId));
 a.deepEqual(z.life.people.map(p=>[p.id,p.household]),w.life.people.map(p=>[p.id,p.household]));
});
test('cohort keeps prior cognition',async()=>{
 const w=initCohort(base()),k=await C.restore(await B.save(w));
 k.run(12);a.equal(k.summary().mode,'native');a.equal(k.snapshot().life.cognition.h11Cohort.minute,12);
 a.ok(await k.save()===await B.save(B.advanceBatch(w,12)));
});
test('H2 ownership alias, cycle, Date, getter, shared buffer, native graph',()=>{
 const w=base();let calls=0;
 w.alias=w.life.cognition.people[0];w.self=w;w.extra=new Date(0);
 Object.defineProperty(w,'read',{enumerable:true,get(){calls++;return 3}});
 const k=C.admit(w);a.equal(calls,1);k.run(2);
 const x=k.snapshot();a.equal(x.self,x);a.equal(x.alias,x.life.cognition.people[0]);a.equal(x.extra.getTime(),0);
 a.equal(x.read,3);a.equal(w.revision,0);
 w.buffer=new SharedArrayBuffer(16);a.throws(()=>C.admit(w),/SHARED/);
});
test('handles expire and snapshots, save and dirty lists cannot mutate authority',async()=>{
 const raw=await B.save(base()),k=await C.restore(raw),h=k.handle('H1');
 a.throws(()=>k.handle('missing'),/ID/);a.throws(()=>k.read({...h},'health'),/STALE/);
 a.equal(k.read(h,'health'),1);const x=k.snapshot();x.life.people[0].foodKgC=5;
 const pending=k.save();a.throws(()=>k.run(),/BUSY/);a.ok(await pending===raw);
 k.run(12);a.throws(()=>k.read(h,'health'),/STALE/);
 const d=k.dirty();a.ok(k.summary().writes>d.count);d.masks.length=0;a.ok(k.dirty().masks.length);
 const y=k.snapshot();y.life.cognition.people[0].h07.reward++;y.economy.wallets.H1++;
 a.ok(await k.save()===await B.save(B.advanceBatch(base(),12)));a.equal(x.revision,0);
});
test('malformed, duplicate, nonfinite, corrupted physical and currency ledgers',async()=>{
 const raw=await B.save(base());
 await a.rejects(C.restore('x'));await a.rejects(C.restore(raw.replace('"sha256":"','"sha256":"1')));
 for(const f of [w=>w.initial.C++,w=>w.economy.wallets.H1++,w=>w.life.people[1].id='H1',w=>w.life.people[0].waterM3=NaN,w=>delete w.life.cognition.people[0].skill,w=>w.life.cognition.people[0].health=null]){
  const w=base();f(w);a.throws(()=>C.admit(w));a.throws(()=>B.advance(w));
 }
 const r=JSON.parse(raw),p=JSON.parse(r.payload);p.initial.C++;r.payload=JSON.stringify(p);r.sha256=hash(r.payload);await a.rejects(C.restore(JSON.stringify(r)),/BALANCE/);
});
test('negative zero follows legacy JSON, count limits and 240 tick compatibility',async()=>{
 const x=base();x.life.people[0].waterM3=-0;
 a.ok(Object.is(C.admit(x).snapshot().life.people[0].waterM3,-0));
 const serialized=await B.save(x);a.ok(Object.is((await B.restore(serialized)).life.people[0].waterM3,+0));const admitted=await C.restore(serialized);a.ok(Object.is(admitted.read(admitted.handle("H1"),"waterM3"),+0));
 const [y,k]=await pair(x,240);
 for(const n of [0,-1,241,Infinity,NaN,1.1,'12'])a.throws(()=>k.run(n),/COUNT/);
 a.ok(await B.save(C.advance(y))===await B.save(B.advance(y)));
});
test('mid-batch rollback includes all ledgers and before images, deterministic retry',async()=>{
 const w=base(),raw=await B.save(w),k=await C.restore(raw);k.run(7);
 const initial=await k.save(),diag=k.summary(),dirty=k.dirty();
 a.throws(()=>k.run(12,6),/INJECTED_6/);a.deepEqual(k.summary(),diag);a.deepEqual(k.dirty(),dirty);
 a.ok(await k.save()===initial);k.run(12);a.ok(await k.save()===await B.save(B.advanceBatch(w,19)));
});
