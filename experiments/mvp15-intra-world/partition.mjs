// Read-only tasks over a single committed P03 world. No transaction or policy authority.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {project} from '../mvp15-p07-parallel/observation.mjs';
export const hash=x=>createHash('sha256').update(x).digest('hex');
export const digest=x=>hash(JSON.stringify(x));
export const cases=Object.freeze([{id:'normal-1000',n:1000,seed:37,scenario:'normal',ticks:12},{id:'shortage-100',n:100,seed:29,scenario:'shortage',ticks:24}].map(Object.freeze));
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const bits=x=>{assert(Number.isFinite(x)&&x>=0);const b=Buffer.alloc(8);b.writeDoubleBE(x);return b.toString('hex')};
const nat=x=>Number.isSafeInteger(x)&&x>=0;
const safe=(a,b)=>{assert(nat(a)&&nat(b)&&nat(a+b),'CURRENCY');return a+b};
const ident=x=>typeof x==='string'&&x.length>0;
const PAGE=32,SLOTS=3;
export function prepare(w,worldSha,checkpointSha,commit){
 assert(/^[a-f0-9]{64}$/.test(worldSha)&&/^[a-f0-9]{64}$/.test(checkpointSha)&&/^[a-f0-9]{40}$/.test(commit));
 const l=w.life,c=l.cognition,sites=new Map(l.sites.map(s=>[s.id,s])),minds=new Map(c.people.map(m=>[m.id,m])),bodies=new Map(l.people.map(p=>[p.id,p]));
 assert.equal(minds.size,c.people.length);assert.equal(bodies.size,l.people.length);assert.equal(sites.size,l.sites.length);
 const live=c.people.filter(m=>m.alive),edges=new Map(live.map(m=>[m.id,[]])),regions=new Map();
 for(const e of w.society.edges){edges.get(e.a)?.push(e);edges.get(e.b)?.push(e)}
 for(const m of live){
  const p=bodies.get(m.id);assert(p&&sites.has(p.cellId)&&ident(p.household));
  const s=sites.get(p.cellId);assert(nat(w.economy.wallets[p.id])&&nat(w.society.trust[p.id]));
  const row={id:p.id,body:{id:p.id,cellId:p.cellId,household:p.household,waterM3:p.waterM3,foodKgC:p.foodKgC},mind:{id:m.id,alive:m.alive,hunger:m.hunger,thirst:m.thirst,fatigue:m.fatigue,health:m.health},wallet:w.economy.wallets[p.id],trust:w.society.trust[p.id],relations:edges.get(p.id).map(e=>structuredClone(e))};
  if(!regions.has(p.cellId))regions.set(p.cellId,{site:{id:s.id,risk:s.risk,waterM3:s.waterM3,foodKgC:s.foodKgC},rows:[]});
  regions.get(p.cellId).rows.push(row);
 }
 const header={schema:'ws-native-projection-task-v1',worldId:c.worldId,revision:w.revision,tick:c.tick,worldSha,checkpointSha,commit};
 const tasks=[],loads=[0,0,0];
 for(const [region,{site,rows}] of [...regions].sort(([a],[b])=>cmp(a,b))){
  rows.sort((a,b)=>cmp(a.id,b.id));
  for(let i=0;i<rows.length;i+=PAGE){
   const slot=loads.indexOf(Math.min(...loads)),page=rows.slice(i,i+PAGE),id=tasks.length;
   const payload={header,id,slot,region,site,rows:page};tasks.push({id,slot,region,ids:page.map(r=>r.id),inputSha:digest(payload),payload});loads[slot]+=page.length;
  }
 }
 const manifest={header,population:live.length,loads,tasks:tasks.map(({payload,...t})=>t)};
 return {manifest,packets:loads.map((_,slot)=>({slot,manifestSha:digest(manifest),tasks:tasks.filter(t=>t.slot===slot).map(t=>t.payload)}))};
}
export function execute(packet,manifest){
 assert.equal(packet.manifestSha,digest(manifest),'MANIFEST');assert(Number.isInteger(packet.slot)&&packet.slot>=0&&packet.slot<SLOTS);
 const assigned=manifest.tasks.filter(t=>t.slot===packet.slot);assert.equal(packet.tasks.length,assigned.length,'TASK_COUNT');
 const results=packet.tasks.map((t,i)=>{
  const a=assigned[i];assert.equal(digest(t),a.inputSha,'INPUT_SHA');assert.deepEqual(t.header,manifest.header);assert.equal(t.id,a.id);assert.equal(t.slot,packet.slot);assert.equal(t.region,a.region);assert.equal(t.site.id,t.region);assert.deepEqual(t.rows.map(r=>r.id),a.ids);
  const rows=t.rows.map(r=>{
   assert.equal(r.id,r.body.id);assert.equal(r.id,r.mind.id);assert.equal(r.body.cellId,t.region);assert(r.mind.alive);assert(nat(r.wallet)&&nat(r.trust));
   // Original P07 projection runs on a scoped, minimal read-only snapshot.
   const w={schema:'ws-p03-soa-boundary-a-v1',revision:t.header.revision,life:{people:[r.body],cognition:{worldId:t.header.worldId,tick:t.header.tick,people:[r.mind]},sites:[t.site]}};
   return {id:r.id,region:t.region,household:r.body.household,wallet:r.wallet,trust:r.trust,waterBits:bits(r.body.waterM3),foodBits:bits(r.body.foodKgC),relations:r.relations,observation:project(w,r.id)};
  });
  return {id:t.id,inputSha:a.inputSha,rows};
 });
 const body={slot:packet.slot,manifestSha:packet.manifestSha,results};return {body,sha:digest(body)};
}
export function merge(manifest,outputs){
 assert.equal(outputs.length,SLOTS,'SLOTS');const seen=new Set(),rows=new Map(),tasks=new Set();
 for(const out of outputs){
  assert.equal(digest(out.body),out.sha,'OUTPUT_SHA');const {slot,manifestSha,results}=out.body;
  assert(Number.isInteger(slot)&&slot>=0&&slot<SLOTS&&!seen.has(slot),'DUPLICATE_SLOT');seen.add(slot);assert.equal(manifestSha,digest(manifest),'STALE');
  const expected=manifest.tasks.filter(t=>t.slot===slot);assert.equal(results.length,expected.length,'MISSING_TASK');
  for(let i=0;i<results.length;i++){
   const r=results[i],t=expected[i];assert.equal(r.id,t.id);assert(!tasks.has(r.id),'DUPLICATE_TASK');tasks.add(r.id);assert.equal(r.inputSha,t.inputSha);assert.deepEqual(r.rows.map(p=>p.id),t.ids);
   for(const p of r.rows){assert(!rows.has(p.id)&&p.region===t.region,'MEMBERSHIP');assert.equal(p.observation.agentId,p.id);assert.equal(p.observation.worldId,manifest.header.worldId);assert.equal(p.observation.revision,manifest.header.revision);assert.equal(p.observation.cellId,p.region);assert(nat(p.wallet)&&nat(p.trust));rows.set(p.id,p)}
  }
 }
 assert.equal(rows.size,manifest.population);assert.equal(tasks.size,manifest.tasks.length);
 const ordered=[...rows.values()].sort((a,b)=>cmp(a.id,b.id)),groups=new Map(),regions=new Map();let wallet=0;
 for(const p of ordered){wallet=safe(wallet,p.wallet);regions.set(p.region,(regions.get(p.region)??0)+1);if(!groups.has(p.household))groups.set(p.household,new Set());groups.get(p.household).add(p.region)}
 return {rows:ordered,wallet,population:ordered.length,regions:Object.fromEntries([...regions].sort(([a],[b])=>cmp(a,b))),households:groups.size,crossRegionHouseholds:[...groups.values()].filter(s=>s.size>1).length};
}
