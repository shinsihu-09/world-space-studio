// Isolated P07 coordinator gateway; no external intent/receipt input and no P03 schema change.
import * as B from '../w09-recovery/generated/world-p03.mjs';
import {createAuthorityChannel} from './channel.mjs';
import {createSocialChannel} from './social.mjs';
import {project,beliefs} from './observation.mjs';
const check=(x,k)=>{if(!x)throw Error('P07_GATEWAY_'+k)};
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
export async function openGateway(raw,{maxObservers=128,limit=32}={}){
 check(Number.isInteger(maxObservers)&&maxObservers>=1&&maxObservers<=2048&&Number.isInteger(limit)&&limit>=1&&limit<=32,'CAP');
 let world=await B.restore(raw);
 const worldId=world.life.cognition.worldId,active=new Map(),handles=new WeakMap();
 const live=w=>new Set(w.life.cognition.people.filter(p=>p.alive).map(p=>p.id));
 let living=live(world);
 function view(id,obs,belief,feedback,social){
  return freeze({identity:{namespace:'P03_NATIVE',worldId,agentId:id},revision:obs.revision,tick:obs.tick,region:{id:obs.cellId,resolution:'cell'},metricPosition:null,metricDistance:null,lineOfSight:'unknown',observation:obs,belief,feedback,social,sourceScope:'trusted coordinator; regional visibility fixture; not metric sight or authentication'});
 }
 function open(key){
  check(key&&Object.keys(key).length===3&&key.namespace==='P03_NATIVE'&&key.worldId===worldId&&typeof key.agentId==='string'&&living.has(key.agentId),'IDENTITY');
  const id=key.agentId;check(!active.has(id)&&active.size<maxObservers,'SUBSCRIPTION');
  const obs=project(world,id);
  const record={view:view(id,obs,beliefs(null,obs),null,freeze({worldId,agentId:id,cellId:obs.cellId,revision:world.revision,events:[],hypotheses:[]})),handle:null};
  const handle=Object.freeze({read(){check(active.get(id)===record&&living.has(id),'REVOKED');return record.view}});
  record.handle=handle;handles.set(handle,id);active.set(id,record);return handle;
 }
 function close(handle){
  const id=handles.get(handle);check(id!==undefined&&active.get(id)?.handle===handle,'REVOKED');
  active.delete(id);handles.delete(handle);
 }
 function advanceOne(expectedRevision){
  check(expectedRevision===world.revision,'STALE');
  // Prepare both independent validators on the previous authoritative snapshot. Neither
  // validator nor staged views survive a failed tick. Only the coordinator runs B.advance.
  const native=createAuthorityChannel(world,{maxObservers});
  const social=createSocialChannel(world,{maxObservers,limit});
  const caps=new Map([...active.keys()].map(id=>[id,[native.bind(id),social.bind(id)]]));
  const next=B.advance(world),nextLiving=live(next);
  native.advance(next);social.advance(next);
  const staged=new Map();
  for(const [id,record] of active){
   if(!nextLiving.has(id))continue;
   const [n,s]=caps.get(id),a=n.read(),b=s.read();
   check(a.revision===next.revision&&b.revision===next.revision&&a.observation.agentId===id&&b.agentId===id&&a.observation.cellId===b.cellId,'CROSS_GENERATION');
   staged.set(id,view(id,a.observation,beliefs(record.view.belief,a.observation),a.feedback,b));
  }
  // No caller callback or mutable receipt object crosses this boundary.
  world=next;living=nextLiving;
  for(const [id,r] of active){if(!staged.has(id)){active.delete(id);handles.delete(r.handle)}else r.view=staged.get(id)}
  return summary();
 }
 function summary(){return freeze({worldId,revision:world.revision,population:living.size,activeObservers:active.size,maxObservers,metricGeometry:'unavailable',beliefPersistence:'session-only; new capability after restore'})}
 return Object.freeze({open,close,advanceOne,summary,save:()=>B.save(world)});
}
