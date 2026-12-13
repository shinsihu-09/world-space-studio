// P07 versioned local-space authority. New simulated metric coordinates, not reconstructed observations.
// P03 retains all region, physiology, asset and action authority; no new move command.
import {createHash} from 'node:crypto';
import {sense} from '../mvp15-p07-parallel/observation.mjs';
const SCHEMA='ws-p07-owned-local-space-v1',MODEL='local-space-v1';
const check=(x,k)=>{if(!x)throw Error('P07_SPACE_'+k)},nat=x=>Number.isSafeInteger(x)&&x>=0,hash=x=>createHash('sha256').update(x).digest('hex');
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const walls=[[[15,0],[15,35]]],bounds=[0,0,100,100],portal=[10,10],range=10;
const alive=w=>new Map(w.life.people.filter(p=>w.life.cognition.people.some(m=>m.id===p.id&&m.alive)).map(p=>[p.id,p.cellId]));
// Deterministic explicit initial conditions for a *new* spatial model.
function spawn(seed,id,cell,rev){const h=createHash('sha256').update(JSON.stringify([seed,id,cell,rev])).digest(),k=h[0]%3;
 return k===0?[8+h[1]%3,8+h[2]%3]:k===1?[16+h[1]%3,8+h[2]%3]:[60+h[1]%30,60+h[2]%30]}
function validate(space,w){
 check(space?.schema===SCHEMA&&space.worldId===w.life.cognition.worldId&&space.revision===w.revision&&nat(space.seed)&&Array.isArray(space.positions)&&space.positions.length<=2048,'BINDING');
 const ids=alive(w),seen=new Set();let prior='';
 for(const p of space.positions){check(p&&typeof p.id==='string'&&p.id>prior&&ids.get(p.id)===p.cellId&&Array.isArray(p.position)&&p.position.length===2&&p.position.every(x=>Number.isFinite(x)&&x>=0&&x<=100)&&nat(p.since)&&p.since<=w.revision&&!seen.has(p.id),'POSITION');prior=p.id;seen.add(p.id)}
 check(seen.size===ids.size,'COVERAGE');return freeze(space)
}
function sort(a){return a.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)}
export function initializeSpace(w,seed=1){check(nat(seed),'SEED');return validate({schema:SCHEMA,worldId:w.life.cognition.worldId,revision:w.revision,seed,initializedAt:w.revision,positions:sort([...alive(w)].map(([id,cellId])=>({id,cellId,position:spawn(seed,id,cellId,w.revision),since:w.revision})))},w)}
export function ownPosition(s,id){const p=s.positions.find(x=>x.id===id);check(p,'IDENTITY');return freeze({cellId:p.cellId,position:[...p.position],unit:'m',revision:s.revision,since:p.since,source:MODEL,initializedAt:s.initializedAt})}
export function advanceSpace(s,previous,next){
 validate(s,previous);check(next.revision===previous.revision+1&&next.life.cognition.worldId===s.worldId,'CLOCK');
 const old=new Map(s.positions.map(p=>[p.id,p])),receipts=new Map(next.life.last.map(r=>[r.agentId,r])),positions=[];
 for(const [id,cellId] of alive(next)){
  const p=old.get(id);
  if(!p){check(!previous.life.cognition.people.some(m=>m.id===id),'ID_REUSE');positions.push({id,cellId,position:spawn(s.seed,id,cellId,next.revision),since:next.revision});continue}
  const r=receipts.get(id);check(r&&r.cellId===p.cellId,'RECEIPT');
  const moved=r.kind==='move'&&r.accepted;
  check(cellId===(moved?r.destination:p.cellId),'MOVE');
  positions.push(moved?{id,cellId,position:[...portal],since:next.revision}:p)
 }
 return validate({...s,revision:next.revision,positions:sort(positions)},next)
}
export function spaceFrame(s,w){
 validate(s,w);const sites=w.life.sites;
 // Portal signals reflect last committed *neighbor* site risk, with deterministic bounded measurement error.
 const routes=sites.map(a=>{const b=sites.find(x=>x.id!==a.id),n=(parseInt(hash(JSON.stringify([s.seed,s.revision,a.id])).slice(0,4),16)%21-10)/1000,risk=Math.max(0,Math.min(1,b.risk+n));
 return {cellId:a.id,neighborId:b.id,signals:[{id:'portal-visual',group:'visual',modality:'sight',position:portal,risk,reliability:.95,public:true},{id:'portal-audio',group:'audio',modality:'hearing',position:portal,risk:b.risk,reliability:.95,public:true}]}});
 return {geometry:{schema:'ws-p07-geometry-v1',source:'synthetic-model',modelId:MODEL,worldId:s.worldId,revision:s.revision,cells:sites.map(a=>({id:a.id,bounds,walls,targets:[{id:'portal',position:portal,kind:'hazard',public:true,reliability:.95}]})),positions:s.positions.map(p=>({id:p.id,cellId:p.cellId,position:p.position,range}))},routeSignals:routes}
}
export function visibleSocial(s,id,view){
 const p=s.positions.find(x=>x.id===id);check(p,'OBSERVER');
 const by=new Map(s.positions.map(x=>[x.id,x])),targets=view.events.filter(e=>by.get(e.subjectId)?.cellId===p.cellId).map(e=>({id:e.subjectId,position:by.get(e.subjectId).position,kind:'person',public:true,reliability:1}));
 const sight=sense({worldId:s.worldId,agentId:id,revision:s.revision,origin:p.position,range,targets,walls}),ids=new Set(sight.facts.map(f=>f.key.slice('visible:'.length)));
 return freeze({...view,events:view.events.filter(e=>ids.has(e.subjectId)),hypotheses:view.hypotheses.filter(h=>ids.has(h.subjectId)),source:'modeled departure sight at prior revision'})
}
export function saveSpace(raw,w,s){validate(s,w);const payload=JSON.stringify({worldSha:hash(raw),space:s});return JSON.stringify({payload,sha256:hash(payload)})}
export function restoreSpace(raw,w,encoded){check(typeof encoded==='string'&&encoded.length<=2000000,'SAVE');const x=JSON.parse(encoded);check(typeof x.payload==='string'&&hash(x.payload)===x.sha256,'HASH');const p=JSON.parse(x.payload);check(p.worldSha===hash(raw),'WORLD_HASH');check(nat(p.space?.initializedAt)&&p.space.initializedAt<=w.revision,'ORIGIN');return validate(p.space,w)}
