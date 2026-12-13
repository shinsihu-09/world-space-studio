// P07 causal native session. P03 is the only transaction authority.
// Spatial inputs are explicitly modeled, not inferred native geography.
// Coordinator-only provider and save/advance; agent capabilities expose only self.
import {createHash} from 'node:crypto';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import * as W from '../mvp15-p07-parallel/generated-causal/world-belief.mjs';
import * as P from '../mvp15-p07-parallel/generated-causal/world-p08.mjs';
import * as G from '../mvp15-p07-parallel/generated-causal/world-p09.mjs';
import * as Q from '../mvp15-p07-parallel/generated-causal/world-p10.mjs';
import {initializeLearning,restoreLearning,saveLearning,advanceLearning,learningContext,learningView} from '../mvp15-p10/learning.mjs';
import * as J from '../mvp15-p07-parallel/generated-causal/world-p11.mjs';
import {initializeContracts,restoreContracts,saveContracts,contractContext,settleContracts,advanceContracts,contractView} from '../mvp15-p11/contracts.mjs';
import {initializeLab,restoreLab,saveLab,advanceLab,labView} from '../mvp15-p12/lab.mjs';
import {initializePlans,restorePlans,savePlans,advancePlans,planContext,planView} from '../mvp15-p09/planner.mjs';
import {initializeMind,restoreMind,saveMind,advanceMind,decisionContext,mindView} from '../mvp15-p08/memory.mjs';
import {admitGeometry,geometryDescriptor} from '../mvp15-p07-parallel/geometry.mjs';
import {sample,fuse} from '../mvp15-p07-parallel/fusion.mjs';
import {createAuthorityChannel} from '../mvp15-p07-parallel/channel.mjs';
import {createSocialChannel} from '../mvp15-p07-parallel/social.mjs';
import {project} from '../mvp15-p07-parallel/observation.mjs';
import {buildPopulation} from '../mvp15-p05-native-integration/population-index.mjs';
import {initializeSpace,restoreSpace,saveSpace,advanceSpace,spaceFrame,ownPosition,visibleSocial} from '../mvp15-p07-space/space.mjs';
const ok=(v,k)=>{if(!v)throw Error('P07_SESSION_'+k)},nat=x=>Number.isSafeInteger(x)&&x>=0;
const ratio=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const str=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const hash=x=>createHash('sha256').update(x).digest('hex');
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const clone=x=>freeze(structuredClone(x));
const TTL=2,DECAY=.8,MIN=.5,MAX=2048,SCHEMA='ws-p07-causal-session-v1';
const modes=new Set(['legacy','sensed']);
const living=w=>new Set(w.life.cognition.people.filter(p=>p.alive).map(p=>p.id));
function descriptor(w){
 const d=geometryDescriptor(w);
 // Known route topology only, no hidden risk or private body/economic state.
 return freeze({...d,regions:w.life.sites.map(s=>s.id)});
}
function frameFor(w,raw){
 if(raw===null)return {geo:admitGeometry(w,null),routes:new Map(),walls:new Map(),modelId:null};
 const f=structuredClone(raw);ok(f&&f.geometry&&Array.isArray(f.routeSignals)&&f.routeSignals.length<=128,'FRAME');
 const geo=admitGeometry(w,f.geometry),ids=new Set(w.life.sites.map(s=>s.id)),routes=new Map(),walls=new Map(f.geometry.cells.map(c=>[c.id,c.walls]));
 for(const r of f.routeSignals){
  ok(ids.has(r.cellId)&&ids.has(r.neighborId)&&r.cellId!==r.neighborId&&Array.isArray(r.signals)&&r.signals.length<=16&&!routes.has(r.cellId),'ROUTE');
  // Validate every signal, even when no observer is currently in range.
  sample({worldId:w.life.cognition.worldId,agentId:'validation',revision:w.revision,cellId:r.cellId,neighborId:r.neighborId,origin:[0,0],signals:r.signals,walls:walls.get(r.cellId)??[]});
  routes.set(r.cellId,r);
 }
 return {geo,routes,walls,modelId:f.geometry.modelId};
}
function memoryValid(m,revision){ok(m&&str(m.id)&&str(m.cellId)&&str(m.neighborId)&&m.cellId!==m.neighborId&&ratio(m.risk)&&ratio(m.confidence)&&nat(m.seen)&&m.seen<revision&&revision-m.seen<=TTL+1&&['direct','single','fused'].includes(m.source),'MEMORY')}
function usable(m,p,r){return m&&p.cellId===m.cellId&&p.neighbor?.cellId===m.neighborId&&r-m.seen<=TTL&&m.confidence*DECAY**(r-m.seen)>=MIN?{risk:m.risk,confidence:m.confidence*DECAY**(r-m.seen)}:null}
function encode(raw,world,mode,mem){
 const payload=JSON.stringify({schema:SCHEMA,worldSha:hash(raw),worldId:world.life.cognition.worldId,revision:world.revision,mode,entries:[...mem.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)});
 return JSON.stringify({payload,sha256:hash(payload)});
}
function decode(raw,world,sidecar,mode){
 if(sidecar===null)return new Map();
 ok(typeof sidecar==='string'&&sidecar.length<=2000000,'SIDE_SIZE');
 const e=JSON.parse(sidecar);ok(typeof e.payload==='string'&&hash(e.payload)===e.sha256,'HASH');const p=JSON.parse(e.payload);
 ok(p.schema===SCHEMA&&p.worldSha===hash(raw)&&p.worldId===world.life.cognition.worldId&&p.revision===world.revision&&p.mode===mode&&Array.isArray(p.entries)&&p.entries.length<=MAX,'PAIR');
 const alive=living(world),cells=new Map(world.life.people.map(p=>[p.id,p.cellId])),mem=new Map();
 for(const m of p.entries){memoryValid(m,world.revision);ok(alive.has(m.id)&&cells.get(m.id)===m.cellId&&!mem.has(m.id),'ENTRY');mem.set(m.id,clone(m))}
 return mem;
}
export async function openSession(raw,{mode='legacy',provider=null,sidecar=null,maxObservers=128,spatial=null,psychology=null,planning=null,learning=null,cooperation=null,invention=null}={}){
 ok(modes.has(mode)&& (provider===null||typeof provider==='function')&&nat(maxObservers)&&maxObservers>=1&&maxObservers<=MAX,'OPTIONS');
 let world=await B.restore(raw),memory=decode(raw,world,sidecar,mode),alive=living(world),population=buildPopulation(world),last=new Map();
 ok(spatial===null||mode==='sensed'&&provider===null,'SPATIAL_OPTIONS');
 let space=spatial===null?null:spatial.initialize===true?initializeSpace(world,spatial.seed):restoreSpace(raw,world,spatial.save);
 let psyche=psychology===null?null:psychology.initialize===true?initializeMind(world,psychology.seed,psychology.influence):restoreMind(raw,world,psychology.save);
 ok(planning===null||psyche!==null,'PLANNING_REQUIRES_MEMORY');
 let plans=planning===null?null:planning.initialize===true?initializePlans(world,planning):restorePlans(raw,world,planning.save);
 ok(learning===null||plans!==null&&psyche!==null,'LEARNING_REQUIRES_PLANNING');
 let learned=learning===null?null:learning.initialize===true?initializeLearning(world,learning):restoreLearning(raw,world,learning.save);
 ok(cooperation===null||learned!==null&&space!==null,'COOPERATION_REQUIRES_LEARNING_SPACE');
 let contracts=cooperation===null?null:cooperation.initialize===true?initializeContracts(world,cooperation):restoreContracts(raw,world,cooperation.save);
 ok(invention===null||contracts!==null,'INVENTION_REQUIRES_COOPERATION');
 let lab=invention===null?null:invention.initialize===true?initializeLab(world,invention):restoreLab(raw,world,invention.save);
 const handles=new Map(),reverse=new WeakMap();let busy=false;
 const worldId=world.life.cognition.worldId;
 const available=()=>ok(!busy,'BUSY');
 function read(id){available();ok(alive.has(id),'DEAD');return last.get(id)??freeze({identity:{namespace:'P03_NATIVE',worldId,agentId:id},revision:world.revision,current:project(world,id),...(space?{currentSpace:ownPosition(space,id)}:{}),...(psyche?{psychology:mindView(psyche,id)}:{}),...(plans?{planning:planView(plans,id)}:{}),...(learned?{learning:learningView(learned,id)}:{}),...(contracts?{cooperation:contractView(contracts,id)}:{}),...(lab?{invention:labView(lab,id)}:{}),decisionEvidence:null,feedback:null,social:null})}
 function bind(key){available();ok(key&&Object.keys(key).length===3&&key.namespace==='P03_NATIVE'&&key.worldId===worldId&&alive.has(key.agentId)&&!handles.has(key.agentId)&&handles.size<maxObservers,'BIND');const id=key.agentId;const h=Object.freeze({read(){ok(handles.get(id)===h,'REVOKED');return read(id)}});handles.set(id,h);reverse.set(h,id);return h}
 function revoke(h){available();const id=reverse.get(h);ok(handles.get(id)===h,'REVOKED');handles.delete(id);reverse.delete(h);last.delete(id)}
 function advance(expectedRevision){
  available();ok(expectedRevision===world.revision,'STALE');busy=true;
  try{
   const frame=frameFor(world,space?spaceFrame(space,world):provider===null?null:provider(descriptor(world)));
   const authority=createAuthorityChannel(world,{maxObservers}),social=createSocialChannel(world,{maxObservers,limit:32});
   const caps=new Map([...handles.keys()].map(id=>[id,[authority.bind(id),social.bind(id)]]));
   const staged=new Map(),evidence=new Map(),contexts=new Map();let calls=0;
   const next=(contracts?J:learned?Q:plans?G:psyche?P:W).advanceWithObservation(world,o=>{
    ok(++calls===1&&o.worldId===worldId&&o.revision===world.revision,'CLOCK');
    const people=o.people.map(p=>{
     if(!alive.has(p.id))return p;
     const g=frame.geo.observe(p.id),r=frame.routes.get(p.cellId),prior=memory.get(p.id),known=p.neighbor?.cellId;
     const source=mode==='legacy'?'legacy-regional':space?'owned-modeled-space':'synthetic-sensed';
     let result;
     if(mode==='legacy')result={status:'direct',risk:p.neighbor?.risk??null,confidence:known?1:0,conflict:false,corrected:false,evidenceCount:0};
     else if(known&&g.position!==null&&r?.neighborId===known){
      const sensed=sample({worldId,agentId:p.id,revision:o.revision,cellId:p.cellId,neighborId:known,origin:g.position,signals:r.signals,walls:frame.walls.get(p.cellId)??[]});
      result=fuse(sensed,{memory:usable(prior,p,o.revision)});
     }else{
      const m=usable(prior,p,o.revision);result={status:m?'memory':'unknown',risk:m?.risk??null,confidence:m?.confidence??0,conflict:false,corrected:false,evidenceCount:0};
     }
     // A conflict removes old memory; a remembered value never refreshes its own clock.
     if(known&&result.risk!==null&&['direct','single','fused'].includes(result.status)){
      staged.set(p.id,freeze({id:p.id,cellId:p.cellId,neighborId:known,risk:result.risk,confidence:result.confidence,seen:o.revision,source:result.status}));
     }else if(result.status==='memory'&&prior)staged.set(p.id,prior);
     const neighbor=known&&result.risk!==null?{cellId:known,risk:result.risk}:null;
     evidence.set(p.id,freeze({revision:o.revision,cellId:p.cellId,neighborId:known??null,source,modelId:frame.modelId,position:g.position,visible:g.visible,status:result.status,risk:result.risk,confidence:result.confidence,conflict:result.conflict,evidenceCount:result.evidenceCount}));
     const observed=mode==='legacy'?p:{...p,neighbor};
     if(!psyche)return observed;
     const context=decisionContext(psyche,p.id,observed,o.revision);contexts.set(p.id,context);return {...observed,p08:context.bias,...(plans?{p09:planContext(plans,psyche,p.id,o.revision)}:{}),...(learned?{p10:learningContext(learned,psyche,p.id,observed.cellId,o.revision)}:{}),...(contracts?{p11:contractContext(contracts,p.id,o.revision)}:{})};
    });
    return {...o,people};
   });
   ok(calls===1,'TRANSFORM');const settled=contracts?settleContracts(contracts,world,next):null;const nextLab=lab?advanceLab(lab,world,next):null;if(settled||nextLab)B.metrics(next);authority.advance(next);social.advance(next);
   const nextAlive=living(next),nextPop=buildPopulation(next),nextCells=new Map(next.life.people.map(p=>[p.id,p.cellId])),views=new Map(),nextSpace=space?advanceSpace(space,world,next):null,nextPsyche=psyche?advanceMind(psyche,world,next,contexts):null,nextPlans=plans?advancePlans(plans,world,next):null,nextLearning=learned?advanceLearning(learned,psyche,world,next,space):null,nextContracts=contracts?advanceContracts(contracts,world,next,nextLearning,settled):null;
   for(const [id,m] of staged)if(!nextAlive.has(id)||nextCells.get(id)!==m.cellId)staged.delete(id);
   for(const [id,[a,s]] of caps){if(!nextAlive.has(id))continue;const ar=a.read(),sr=s.read(),ev=evidence.get(id);ok(ar.revision===next.revision&&sr.revision===next.revision&&ev?.revision===world.revision,'GENERATION');views.set(id,freeze({identity:{namespace:'P03_NATIVE',worldId,agentId:id},revision:next.revision,current:ar.observation,...(nextSpace?{currentSpace:ownPosition(nextSpace,id)}:{}),...(nextPsyche?{psychology:mindView(nextPsyche,id)}:{}),...(nextPlans?{planning:planView(nextPlans,id)}:{}),...(nextLearning?{learning:learningView(nextLearning,id)}:{}),...(nextContracts?{cooperation:contractView(nextContracts,id)}:{}),...(nextLab?{invention:labView(nextLab,id)}:{}),decisionEvidence:ev,feedback:ar.feedback,social:space?visibleSocial(space,id,sr):sr}))}
   const counts={};for(const e of evidence.values())counts[e.status]=(counts[e.status]??0)+1;
   const result=freeze({revision:next.revision,population:nextAlive.size,observed:evidence.size,counts,memories:staged.size,modelId:frame.modelId,mode});
   // Single synchronous commit after validation of world, receipts, spatial and population state.
   world=next;memory=staged;alive=nextAlive;population=nextPop;last=views;space=nextSpace;psyche=nextPsyche;plans=nextPlans;learned=nextLearning;contracts=nextContracts;lab=nextLab;
   for(const [id,h] of handles)if(!alive.has(id)){handles.delete(id);reverse.delete(h)}
   return result;
  }finally{busy=false}
 }
 async function save(){available();busy=true;try{const raw=await B.save(world);return freeze({world:raw,sidecar:encode(raw,world,mode,memory),...(space?{spatial:saveSpace(raw,world,space)}:{}),...(psyche?{psychology:saveMind(raw,world,psyche)}:{}),...(plans?{planning:savePlans(raw,world,plans)}:{}),...(learned?{learning:saveLearning(raw,world,learned)}:{}),...(contracts?{cooperation:saveContracts(raw,world,contracts)}:{}),...(lab?{invention:saveLab(raw,world,lab)}:{})})}finally{busy=false}}
 return Object.freeze({bind,revoke,advance,save,population(){available();return population.summary()},person(key){available();return population.person(key)},summary(){available();return freeze({worldId,revision:world.revision,mode,memories:memory.size,activeObservers:handles.size,scope:'P03 authority; modeled sensory input; not actual native coordinates'})}});
}
