// Copied into out/ by build.mjs. No public references into the working generation.
import * as pinned from '../../w09-recovery/generated/world-p02.mjs';
import {step,validate} from './world-p02.mjs';
import {bind} from '../index.mjs';

const fields=['waterM3','foodKgC','hunger','thirst','fatigue','health','skill'];
const owner=Symbol(),slot=Symbol();
const requireValue=(ok,why)=>{if(!ok)throw Error('SOA_'+why)};
const descriptors=fields.map((key,j)=>({
 enumerable:true,configurable:false,
 get(){return this[owner].data[j][this[slot]]},
 set(v){
  const table=this[owner],i=this[slot];
  requireValue(table.open&&table.ids[i]===this.id,'WRITE');
  requireValue(Number.isFinite(v)&&v>=0&&(j<2||v<=1),'NUMBER');
  table.writes++;
  if(!Object.is(table.data[j][i],v)){
   table.touched[i]|=1<<j;
   table.data[j][i]=v;
  }
 }
}));
function view(row,t,i,a,b){
 const out={};
 Object.defineProperties(out,{[owner]:{value:t},[slot]:{value:i}});
 for(const k of Object.keys(row)){
  const j=fields.indexOf(k);
  if(j>=a&&j<b){
   requireValue(Number.isFinite(row[k]),'COLUMN');
   t.data[j][i]=row[k];
   Object.defineProperty(out,k,descriptors[j]);
  }else Object.defineProperty(out,k,{value:row[k],writable:true,enumerable:true,configurable:true});
 }
 for(let j=a;j<b;j++)requireValue(Object.hasOwn(out,fields[j]),'MISSING');
 return out;
}
function append(t,life){
 const n=life.people.length;
 requireValue(n>=t.ids.length&&n<=2048&&n===life.cognition.people.length,'SIZE');
 if(n>t.capacity){
  const cap=Math.min(2048,Math.max(n,2*t.capacity));
  t.data=t.data.map(old=>{const a=new Float64Array(cap);a.set(old);return a});
  t.capacity=cap;t.growth++;
 }
 const start=t.ids.length;
 for(let i=start;i<n;i++){
  const p=life.people[i];
  requireValue(!t.slots.has(p.id),'ID_REUSE');
  t.slots.set(p.id,i);t.ids.push(p.id);
  t.body.set(p.id,life.people[i]=view(p,t,i,0,2));
 }
 for(let j=start;j<n;j++){
  const p=life.cognition.people[j],i=t.slots.get(p.id);
  requireValue(i!==undefined&&!t.mind.has(p.id),'INDEX');
  t.mind.set(p.id,life.cognition.people[j]=view(p,t,i,2,7));
 }
 bind(life.people,t.body);bind(life.cognition.people,t.mind);
}
function table(life){
 const t={ids:[],slots:new Map(),mind:new Map(),body:new Map(),open:false,
  capacity:life.people.length,growth:0,writes:0,data:fields.map(()=>new Float64Array(life.people.length))};
 append(t,life);return t;
}
// All scalar side writes are covered here. Memory entries, decisions and traits
// are replaced or read-only. H07 mutates three accounts and individual beliefs.
function fork(h){
 if(!h)return h;
 const belief={...h.belief};
 for(const k of Object.keys(belief))belief[k]={...belief[k]};
 return {...h,energy:{...h.energy},water:{...h.water},rest:{...h.rest},belief};
}
function before(w,t){
 const body=w.life.people,mind=w.life.cognition.people;
 return {
  n:body.length,writes:t.writes,capacity:t.capacity,growth:t.growth,data:t.data.map(a=>a.slice()),
  side:body.map(p=>[p.cellId,p.pregnancyDays,p.ageDays,p.educationMinutes]),
  mind:mind.map(p=>[p.alive,p.memory,p.h07])
 };
}
function rollback(w,t,b){
 for(let i=b.n;i<t.ids.length;i++){
  const id=t.ids[i];t.body.delete(id);t.mind.delete(id);t.slots.delete(id);
 }
 t.writes=b.writes;t.ids.length=b.n;t.capacity=b.capacity;t.data=b.data;t.growth=b.growth;
 const life=w.life;
 life.people.length=life.cognition.people.length=b.n;
 for(let i=0;i<b.n;i++){
  const p=life.people[i],q=life.cognition.people[i];
  [p.cellId,p.pregnancyDays,p.ageDays,p.educationMinutes]=b.side[i];
  [q.alive,q.memory]=b.mind[i];
  if(b.mind[i][2])q.h07=b.mind[i][2];
 }
}
function draft(w){
 const l=w.life,c=l.cognition;
 // Previous receipts are only validated for shape/length before replacement.
 const d=structuredClone({...w,life:{...l,people:null,last:null,cognition:{...c,people:null}}});
 d.life.last=l.last;d.life.people=l.people;d.life.cognition.people=c.people;
 for(const p of c.people)if(p.alive&&p.h07)p.h07=fork(p.h07);
 return d;
}
function diff(w,d,t,b){
 const masks=[],actors=[],wallets=[],trust=[],writes=[];
 let count=0;
 for(let i=0;i<t.ids.length;i++){
  const id=t.ids[i],p=d.life.people[i],prior=b.side[i];
  let bits=0;
  for(let j=0;j<fields.length;j++){
   if(i>=b.n||!Object.is(b.data[j][i],t.data[j][i])){bits|=1<<j;count++}
  }
  if(bits)masks.push([id,bits]);
  if(t.touched[i])writes.push([id,t.touched[i]]);
  requireValue(i>=b.n||!(bits&~t.touched[i]),'DIRTY');
  if(!prior||p.cellId!==prior[0]||p.pregnancyDays!==prior[1]||p.ageDays!==prior[2]||p.educationMinutes!==prior[3])actors.push(id);
  if(w.economy.wallets[id]!==d.economy.wallets[id])wallets.push(id);
  if(w.society.trust[id]!==d.society.trust[id])trust.push(id);
 }
 const minds=d.life.cognition.people.filter((p,i)=>i>=b.n||p.memory!==b.mind[i][1]||p.alive!==b.mind[i][0]).map(p=>p.id);
 return {masks,writes,actors,minds,wallets,trust,count,total:t.ids.length*fields.length,
  sections:['life.last','life.events','life.history','life.ledger','economy','society','society.edges','regions','city','cells','technology','h10','housing','last','counts','revision']};
}
function session(initial,fallback=null){
 let w=initial,busy=false,generation=0,dirty=null,materializations=0;
 const t=fallback?null:table(w.life),tokens=new WeakMap();
 const check=()=>requireValue(!busy,'BUSY');
 function run(count=1,failAfter=0){
  check();requireValue(Number.isSafeInteger(count)&&count>=1&&count<=240,'COUNT');
  requireValue(Number.isSafeInteger(failAfter)&&failAfter>=0&&failAfter<=count,'FAULT');
  busy=true;
  let b;
  try{
   if(!t){
    const d=pinned.advanceBatch(w,failAfter||count);
    if(failAfter)throw Error('SOA_INJECTED_'+failAfter);
    w=d;generation++;dirty={full:true,reason:fallback};return;
   }
   validate(w);
   b=before(w,t);t.open=true;t.writes=0;t.touched=new Uint8Array(2048);
   const d=draft(w);
   for(let i=1;i<=count;i++){
    step(d,true);
    if(d.life.people.length!==t.ids.length)append(t,d.life);
    if(i===failAfter)throw Error('SOA_INJECTED_'+i);
   }
   const changes=diff(w,d,t,b);
   w=d;dirty=changes;generation++;
  }catch(err){
   if(b)rollback(w,t,b);
   throw err;
  }finally{if(t)t.open=false;busy=false}
 }
 const api={
  run,
  async save(){check();busy=true;try{return await pinned.save(w)}finally{busy=false}},
  snapshot(){check();materializations++;return structuredClone(w)},
  dirty(){check();return structuredClone(dirty)},
  handle(id){
   check();requireValue(t&&t.slots.has(id),'ID');
   const h=Object.freeze({id,generation,slot:t.slots.get(id)});
   tokens.set(h,generation);return h;
  },
  read(h,key){
   check();const j=fields.indexOf(key);
   requireValue(t&&tokens.get(h)===generation&&t.ids[h.slot]===h.id&&j>=0,'STALE');
   return t.data[j][h.slot];
  },
  summary(){
   check();const active=w.life.cognition.people.filter(p=>p.alive).length;
   return {mode:fallback?'native':'SoA Float64',fallback,revision:w.revision,generation,
    logical:w.life.people.length,active,capacity:t?.capacity,growth:t?.growth,
    typedBytes:t?t.capacity*8*fields.length:0,dirty:dirty?.count,total:t?t.ids.length*fields.length:0,
    writes:t?.writes,materializations,transactions:w.life.counts.accepted+w.life.counts.rejected,
    cells:w.life.sites.map(a=>({id:a.id,food:a.foodKgC,water:a.waterM3,risk:a.risk}))};
  }
 };
 return Object.freeze(api);
}
// Canonical, validated JSON checkpoints are trees. In-memory graphs cannot
// prove ownership from a hash, so they stay on the native implementation.
export async function restore(raw){
 const w=await pinned.restore(raw);
 return session(w,w.life.cognition.h11Cohort?'prior cohort required':null);
}
export function admit(world){
 const copy=structuredClone(world);
 const seen=new WeakSet();
 function scan(x){
  if(!x||typeof x!=='object'||seen.has(x))return;
  seen.add(x);
  requireValue(!(typeof SharedArrayBuffer!=='undefined'&&(x instanceof SharedArrayBuffer||x.buffer instanceof SharedArrayBuffer)),'SHARED');
  if(x instanceof Map||x instanceof Set)for(const pair of x.entries())scan(pair);
  for(const v of Object.values(x))scan(v);
 }
 scan(copy);pinned.metrics(copy);return session(copy,'native graph ownership');
}
export function advanceBatch(w,count){const a=admit(w);a.run(count);return a.snapshot()}
export function advance(w){return advanceBatch(w,1)}
