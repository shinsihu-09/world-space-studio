// C006: bounded, deterministic fusion of synthetic sensory evidence for a known route.
// A trusted coordinator supplies fixtures. Never read hidden authoritative risk to construct signals.
import {sense} from './observation.mjs';
import {prepare} from './belief-memory.mjs';
const check=(x,k)=>{if(!x)throw Error('P07_FUSION_'+k)};
const str=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const ratio=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const point=x=>Array.isArray(x)&&x.length===2&&x.every(v=>Number.isFinite(v)&&Math.abs(v)<=10000);
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
export function sample({worldId,agentId,revision,cellId,neighborId,origin,signals,walls=[]}){
 check(str(worldId)&&str(agentId)&&rev(revision)&&str(cellId)&&str(neighborId)&&cellId!==neighborId&&point(origin)&&Array.isArray(signals)&&signals.length<=16&&Array.isArray(walls)&&walls.length<=16&&walls.every(w=>Array.isArray(w)&&w.length===2&&w.every(point)),'INPUT');
 const ids=new Set(),facts=[];
 for(const s of signals){
  check(s&&str(s.id)&&!ids.has(s.id)&&str(s.group)&&['sight','hearing'].includes(s.modality)&&point(s.position)&&ratio(s.risk)&&ratio(s.reliability)&&typeof s.public==='boolean','SIGNAL');ids.add(s.id);
  if(!s.public)continue;
  let confidence=0;
  if(s.modality==='sight'){
   const result=sense({worldId,agentId,revision,origin,range:10,targets:[{id:s.id,position:s.position,kind:'hazard',public:true,reliability:s.reliability}],walls});
   confidence=result.facts[0]?.confidence??0;
  }else{
   const d=Math.hypot(s.position[0]-origin[0],s.position[1]-origin[1]);
   // Synthetic acoustic range and conservative attenuation for presence of any barrier.
   // No physical acoustics or actual P03 coordinates are implied.
   confidence=d<=20?s.reliability*(1-d/20)*(walls.length?.8:1)*.8:0;
  }
  if(confidence>0)facts.push({id:s.id,group:s.group,modality:s.modality,risk:s.risk,confidence,revision,cellId,neighborId});
 }
 return freeze({worldId,agentId,revision,cellId,neighborId,facts});
}
export function fuse(envelope,{direct=null,memory=null}={}){
 check(envelope&&str(envelope.worldId)&&str(envelope.agentId)&&rev(envelope.revision)&&str(envelope.cellId)&&str(envelope.neighborId)&&Array.isArray(envelope.facts)&&envelope.facts.length<=16,'ENVELOPE');
 const ids=new Set(),groups=new Map(),all=[];
 for(const f of envelope.facts){
  check(f&&str(f.id)&&!ids.has(f.id)&&str(f.group)&&['sight','hearing'].includes(f.modality)&&ratio(f.risk)&&ratio(f.confidence)&&f.revision===envelope.revision&&f.cellId===envelope.cellId&&f.neighborId===envelope.neighborId,'FACT');ids.add(f.id);
  if(f.confidence<.5)continue;all.push(f);
  const old=groups.get(f.group);if(!old||f.confidence>old.confidence||f.confidence===old.confidence&&f.id<old.id)groups.set(f.group,f);
 }
 const values=[...groups.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 const contradictory=all.some(a=>all.some(b=>Math.abs(a.risk-b.risk)>=.25));
 const base={evidenceCount:all.length,independentGroups:values.length,conflict:contradictory,revision:envelope.revision};
 if(direct!==null){check(ratio(direct),'DIRECT');return freeze({...base,status:'direct',risk:direct,confidence:1,corrected:all.some(f=>Math.abs(f.risk-direct)>=.25)})}
 if(contradictory)return freeze({...base,status:'conflict',risk:null,confidence:0,corrected:false});
 if(values.length>=2&&new Set(values.map(f=>f.modality)).size>=2){
  const weight=values.reduce((a,b)=>a+b.confidence,0);
  return freeze({...base,status:'fused',risk:values.reduce((a,b)=>a+b.risk*b.confidence,0)/weight,confidence:Math.max(...values.map(f=>f.confidence)),corrected:false});
 }
 if(values.length===1&&values[0].confidence>=.75)return freeze({...base,status:'single',risk:values[0].risk,confidence:values[0].confidence,corrected:false});
 if(memory!==null){check(ratio(memory.risk)&&ratio(memory.confidence),'MEMORY');if(memory.confidence>=.5)return freeze({...base,status:'memory',risk:memory.risk,confidence:memory.confidence,corrected:false})}
 return freeze({...base,status:'unknown',risk:null,confidence:0,corrected:false});
}
export function transform(observation,previous,{mode='direct',hideA=false}={}){
 check(['direct','agree','conflict','occluded','correction'].includes(mode)&&typeof hideA==='boolean','MODE');
 const p=prepare(observation,previous,{hideA});
 const old=new Map(p.belief.entries.map(e=>[e.id,e])),diagnostic=new Map(p.diagnostics.map(d=>[d.id,d])),rows=[];
 const people=p.observation.people.map((person,i)=>{
  if(person.cellId!=='A')return person;
  const d=diagnostic.get(person.id),e=old.get(person.id),raw=observation.people[i];
  if(!e)return person; // No sensory fixture may create a route not previously known.
  const signals=mode==='direct'?[]:[{id:'visual',group:'visual-source',modality:'sight',position:[2,0],risk:0,reliability:.9,public:true},{id:'audio',group:'audio-source',modality:'hearing',position:[2,0],risk:mode==='conflict'||mode==='correction'?.9:0,reliability:.95,public:true}];
  const envelope=sample({worldId:observation.worldId,agentId:person.id,revision:observation.revision,cellId:person.cellId,neighborId:e.neighborId,origin:[0,0],signals,walls:mode==='occluded'?[[[1,-1],[1,1]]]:[]});
  const result=fuse(envelope,{direct:hideA?null:raw.neighbor?.risk??null,memory:d.selected?{risk:d.selected.risk,confidence:d.selected.confidence}:null});
  rows.push({id:person.id,...result});
  return hideA?{...person,neighbor:result.risk===null?null:{cellId:e.neighborId,risk:result.risk}}:person;
 });
 return {observation:{...p.observation,people},belief:p.belief,rows:freeze(rows)};
}
