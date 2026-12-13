// P07-C-003: trusted coordinator owns this factory and advance capability.
// Agents receive only a bound observer object. Not a process/security sandbox.
import {project,beliefs,checkpoint,correlate} from './observation.mjs';
const require=(v,k)=>{if(!v)throw Error('P07_CHANNEL_'+k)};
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const ident=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const bodyFields=['hunger','thirst','fatigue','health'];
const own=(v,k)=>Object.hasOwn(v,k);
function index(w){
 require(w?.schema==='ws-p03-soa-boundary-a-v1'&&integer(w.revision)&&w.life?.revision===w.revision,'SNAPSHOT');
 const l=w.life,c=l.cognition;require(ident(c.worldId)&&typeof c.tick==='string'&&/^\d+$/.test(c.tick)&&BigInt(c.tick)===BigInt(w.revision)*60000000n,'CLOCK');
 require(Array.isArray(l.people)&&Array.isArray(c.people)&&l.people.length===c.people.length&&Array.isArray(l.sites)&&Array.isArray(l.last),'SHAPE');
 const bodies=new Map(),minds=new Map(),sites=new Map(),parts=new Map();
 for(const s of l.sites){require(ident(s.id)&&!sites.has(s.id),'SITE');sites.set(s.id,{id:s.id,risk:s.risk,waterM3:s.waterM3,foodKgC:s.foodKgC});parts.set(s.id,0)}
 for(const p of l.people){require(ident(p.id)&&!bodies.has(p.id)&&sites.has(p.cellId),'BODY');bodies.set(p.id,{id:p.id,cellId:p.cellId,waterM3:p.waterM3,foodKgC:p.foodKgC})}
 for(const m of c.people){require(bodies.has(m.id)&&!minds.has(m.id)&&typeof m.alive==='boolean'&&integer(m.h07?.steps)&&Array.isArray(m.h07?.memory),'MIND');
 const v={id:m.id,alive:m.alive,steps:m.h07.steps,denials:m.h07.denials,last:m.h07.memory.length?{...m.h07.memory.at(-1)}:null,...Object.fromEntries(bodyFields.map(k=>[k,m[k]]))};
 minds.set(m.id,v);if(m.alive){const cell=bodies.get(m.id).cellId;parts.set(cell,parts.get(cell)+1)}
 }
 return {schema:w.schema,worldId:c.worldId,tick:c.tick,revision:w.revision,bodies,minds,sites,parts};
}
function local(g,id){
 const b=g.bodies.get(id),m=g.minds.get(id);require(b&&m?.alive,'IDENTITY');
 return project({schema:g.schema,revision:g.revision,life:{people:[b],cognition:{worldId:g.worldId,tick:g.tick,people:[m]},sites:[g.sites.get(b.cellId)]}},id);
}
const reportKeys=new Set(['risk','foodAvailable','waterAvailable']);
export function createAuthorityChannel(initial,{maxObservers=128}={}){
 require(integer(maxObservers)&&maxObservers>0&&maxObservers<=2048,'CAP');
 let g=index(initial),latest=new Map();
 const sessions=new Map();
 function bind(id){
  require(!sessions.has(id)&&sessions.size<maxObservers&&g.minds.get(id)?.alive,'BIND');
  let state=null,lastRead=null;const pending=new Map();
  const read=()=>{
   if(lastRead?.revision===g.revision)return lastRead;
   const observed=local(g,id);
   const extra=[...pending.values()].filter(f=>f.observedAtRevision<=g.revision&&g.revision-f.observedAtRevision<=60);
   pending.clear();
   const envelope=freeze({...observed,facts:[...observed.facts,...extra]});
   state=beliefs(state,envelope);
   lastRead=freeze({revision:g.revision,observation:observed,belief:state,feedback:latest.get(id)??null});
   return lastRead;
  };
  function report(value){
   require(value&&typeof value==='object'&&Object.keys(value).length===2&&own(value,'key')&&own(value,'value')&&reportKeys.has(value.key),'REPORT_SCHEMA');
   require(value.key==='risk'?typeof value.value==='number'&&Number.isFinite(value.value)&&value.value>=0&&value.value<=1:typeof value.value==='boolean','REPORT_VALUE');
   pending.set(value.key,{key:'report:'+value.key,value:value.value,unit:value.key==='risk'?'ratio':'boolean',source:'reported',confidence:.25,observedAtRevision:g.revision});
  }
  const api=Object.freeze({read,report,saveBelief:()=>checkpoint(read().belief)});
  sessions.set(id,api);return api;
 }
 function advance(w){
  const next=index(w);require(next.worldId===g.worldId&&next.revision===g.revision+1,'REVISION');
  const nextFeedback=new Map(),seen=new Set(),receipts=w.life.last;
  for(const r of receipts){
   require(r&&ident(r.agentId)&&!seen.has(r.agentId)&&g.minds.get(r.agentId)?.alive,'RECEIPT_ACTOR');seen.add(r.agentId);
   const id=r.agentId,prior=g.minds.get(id),after=next.minds.get(id),b=g.bodies.get(id),nextBody=next.bodies.get(id),a=r.alternatives?.[0];
   require(after&&nextBody&&a&&r.id===id+':'+g.tick&&r.worldId===g.worldId&&r.expectedRevision===g.revision&&r.tick===g.tick&&r.cellId===b.cellId&&r.kind===a.kind&&r.unit===a.unit,'RECEIPT_ID');
   // The proposal is reconstructed from the recorded winning alternative, not independently regenerated.
   const q={id:r.id,agentId:id,worldId:g.worldId,expectedRevision:g.revision,tick:g.tick,kind:a.kind,amount:a.amount,unit:a.unit,...(a.destination?{destination:a.destination}:{})};
   const out=correlate(q,r),memory=after.last;
   require(after.steps===prior.steps+1&&after.denials===prior.denials+(r.accepted?0:1)&&memory?.tick===g.tick&&memory.kind===r.kind&&memory.accepted===r.accepted&&memory.reason===r.reason&&memory.site===b.cellId,'H07_FEEDBACK');
   require(nextBody.cellId===(r.kind==='move'&&r.accepted?r.destination:b.cellId),'MOVE');
   if(sessions.has(id))nextFeedback.set(id,freeze({...out,kind:r.kind,revision:next.revision,alive:after.alive,before:Object.fromEntries(bodyFields.map(k=>[k,prior[k]])),after:Object.fromEntries(bodyFields.map(k=>[k,after[k]]))}));
  }
  require(seen.size===[...g.minds.values()].filter(m=>m.alive).length,'RECEIPT_COUNT');
  g=next;latest=nextFeedback;
 }
 return Object.freeze({bind,advance,summary:()=>freeze({worldId:g.worldId,revision:g.revision,indexed:g.bodies.size,liveByCell:Object.fromEntries(g.parts),observers:sessions.size})});
}
