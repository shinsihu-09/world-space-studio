// Explicit research geometry from a trusted coordinator. No inferred native coordinates.
// The provider is never given a mutable world, private state, or an agent-facing write API.
import {sense} from './observation.mjs';
const check=(x,k)=>{if(!x)throw Error('P07_GEOMETRY_'+k)};
const finite=x=>typeof x==='number'&&Number.isFinite(x),str=x=>typeof x==='string'&&x.length>0&&x.length<=100;
const point=p=>Array.isArray(p)&&p.length===2&&p.every(v=>finite(v)&&Math.abs(v)<=1e7);
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
export function geometryDescriptor(w){
 const alive=new Set(w.life.cognition.people.filter(p=>p.alive).map(p=>p.id));
 return freeze({worldId:w.life.cognition.worldId,revision:w.revision,people:w.life.people.filter(p=>alive.has(p.id)).map(p=>({id:p.id,cellId:p.cellId}))});
}
const unavailable=()=>freeze({position:null,range:null,source:'unavailable',facts:[],visible:[]});
export function admitGeometry(world,raw){
 const d=geometryDescriptor(world);
 if(raw===null||raw===undefined)return Object.freeze({mode:'unavailable',observe:unavailable});
 // Only declared synthetic model is currently admitted; measured geometry needs an approved source contract.
 const frame=structuredClone(raw);
 check(frame?.schema==='ws-p07-geometry-v1'&&frame.source==='synthetic-model'&&str(frame.modelId)&&frame.worldId===d.worldId&&frame.revision===d.revision,'BINDING');
 check(Array.isArray(frame.positions)&&frame.positions.length<=d.people.length&&Array.isArray(frame.cells)&&frame.cells.length<=128,'SHAPE');
 const persons=new Map(d.people.map(p=>[p.id,p.cellId])),positions=new Map(),cells=new Map();
 for(const c of frame.cells){
  check(str(c.id)&&!cells.has(c.id)&&Array.isArray(c.bounds)&&c.bounds.length===4&&c.bounds.every(finite)&&c.bounds[0]<c.bounds[2]&&c.bounds[1]<c.bounds[3]&&Array.isArray(c.walls)&&c.walls.length<=1024&&c.walls.every(w=>Array.isArray(w)&&w.length===2&&w.every(point))&&Array.isArray(c.targets)&&c.targets.length<=1015,'CELL');
  const inside=p=>point(p)&&p[0]>=c.bounds[0]&&p[0]<=c.bounds[2]&&p[1]>=c.bounds[1]&&p[1]<=c.bounds[3];
  const seen=new Set();
  for(const t of c.targets){check(str(t.id)&&!seen.has(t.id)&&inside(t.position)&&['resource','hazard','person'].includes(t.kind)&&typeof t.public==='boolean'&&finite(t.reliability)&&t.reliability>=0&&t.reliability<=1,'TARGET');seen.add(t.id)}
  check(c.walls.every(w=>w.every(inside)),'WALL');
  cells.set(c.id,{...c,inside});
 }
 for(const p of frame.positions){
  const c=cells.get(p.cellId);
  check(persons.get(p.id)===p.cellId&&!positions.has(p.id)&&c&&c.inside(p.position)&&finite(p.range)&&p.range>=0&&p.range<=10000,'POSITION');
  positions.set(p.id,p);
 }
 function observe(id){
  const p=positions.get(id);if(!p)return unavailable();
  const c=cells.get(p.cellId),s=sense({worldId:d.worldId,agentId:id,revision:d.revision,origin:p.position,range:p.range,targets:c.targets,walls:c.walls});
  const visible=s.facts.map(f=>{const t=c.targets.find(x=>'visible:'+x.id===f.key);return {id:t.id,kind:t.kind,distanceM:Math.hypot(t.position[0]-p.position[0],t.position[1]-p.position[1]),confidence:f.confidence}});
  return freeze({position:[...p.position],range:p.range,source:'synthetic-model',modelId:frame.modelId,unit:'m',facts:s.facts,visible});
 }
 return Object.freeze({mode:'synthetic-model',observe});
}
