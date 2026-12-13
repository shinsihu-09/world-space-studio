// P07 isolated read-only projection. Never pass a world snapshot to a policy.
import {createHash} from 'node:crypto';
const check=(v,k)=>{if(!v)throw Error('P07_'+k)};
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const unit=x=>finite(x)&&x>=0&&x<=1;
const str=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const hash=s=>createHash('sha256').update(s).digest('hex');
const fields=['hunger','thirst','fatigue','health'];
export function project(w,id){
 check(w?.schema==='ws-p03-soa-boundary-a-v1'&&rev(w.revision)&&str(id),'SNAPSHOT');
 const l=w.life,c=l.cognition;
 check(str(c.worldId)&&typeof c.tick==='string'&&/^\d+$/.test(c.tick)&&BigInt(c.tick)===BigInt(w.revision)*60000000n,'CLOCK');
 const p=l.people.find(p=>p.id===id),m=c.people.find(p=>p.id===id);
 check(p&&m&&m.alive&&fields.every(k=>unit(m[k])),'IDENTITY');
 const s=l.sites.find(s=>s.id===p.cellId);check(s&&unit(s.risk),'SITE');
 const fact=(key,value,unit,source,confidence)=>({key,value,unit,source,confidence,observedAtRevision:w.revision});
 check([p.waterM3,p.foodKgC,s.waterM3,s.foodKgC].every(v=>finite(v)&&v>=0),'RESOURCE');
 return freeze({schema:'ws-p07-observation-v1',worldId:c.worldId,agentId:id,revision:w.revision,observedAtRevision:w.revision,tick:c.tick,cellId:p.cellId,source:'P03 committed snapshot; synthetic regional model',spatialResolution:'cell only; metric position unavailable',facts:[
 ...fields.map(k=>fact(k,m[k],'ratio','self',1)),
 fact('waterM3',p.waterM3,'m3','self',1),fact('foodKgC',p.foodKgC,'kg_C','self',1),
 fact('risk',s.risk,'ratio','local model',.8),
 fact('waterAvailable',s.waterM3>0,'boolean','local model',.8),
 fact('foodAvailable',s.foodKgC>0,'boolean','local model',.8)
 ]});
}
// Geometry is an explicitly synthetic optional sensor input, not P03 geography.
export function sense({worldId,agentId,revision,origin,range,targets,walls=[]}){
 check(str(worldId)&&str(agentId)&&rev(revision)&&finite(range)&&range>=0&&range<=10000&&Array.isArray(targets)&&targets.length<=1024&&Array.isArray(walls)&&walls.length<=1024,'SENSOR');
 const point=p=>Array.isArray(p)&&p.length===2&&p.every(finite);
 check(point(origin)&&walls.every(w=>Array.isArray(w)&&w.length===2&&w.every(point)),'GEOMETRY');
 // Closed segment intersection, including touching and collinear overlap.
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const intersects=(a,b,c,d)=>Math.max(Math.min(a[0],b[0]),Math.min(c[0],d[0]))<=Math.min(Math.max(a[0],b[0]),Math.max(c[0],d[0]))&&Math.max(Math.min(a[1],b[1]),Math.min(c[1],d[1]))<=Math.min(Math.max(a[1],b[1]),Math.max(c[1],d[1]))&&cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0;
 const seen=new Set(),facts=[];
 for(const t of targets){
 check(str(t.id)&&!seen.has(t.id)&&point(t.position)&&unit(t.reliability)&&['resource','hazard','person'].includes(t.kind)&&typeof t.public==='boolean','TARGET');seen.add(t.id);
 const d=Math.hypot(t.position[0]-origin[0],t.position[1]-origin[1]);
 if(!t.public||d>range||walls.some(([a,b])=>intersects(origin,t.position,a,b)))continue;
 facts.push({key:'visible:'+t.id,value:t.kind,unit:'category',source:'synthetic sight',confidence:t.reliability*(range?1-.5*d/range:1),observedAtRevision:revision});
 }
 return freeze({schema:'ws-p07-observation-v1',worldId,agentId,revision,observedAtRevision:revision,source:'synthetic geometry',facts});
}
const allowedSource=new Set(['self','local model','synthetic sight','reported','inference']);
function validateFact(f,r){
 check(f&&str(f.key)&&str(f.unit)&&allowedSource.has(f.source)&&unit(f.confidence)&&rev(f.observedAtRevision)&&f.observedAtRevision<=r&&((finite(f.value))||typeof f.value==='boolean'||str(f.value)),'FACT');
 check(!f.key.startsWith('private:')&&(!f.key.startsWith('intent:')||f.source==='inference'&&f.confidence<=.5),'PRIVATE');
}
export function beliefs(previous,o,{limit=32,ttl=60}={}){
 check(o?.schema==='ws-p07-observation-v1'&&str(o.worldId)&&str(o.agentId)&&rev(o.revision)&&Array.isArray(o.facts)&&o.facts.length<=1024&&Number.isInteger(limit)&&limit>=1&&limit<=128&&rev(ttl),'ENVELOPE');
 if(previous){check(previous.worldId===o.worldId&&previous.agentId===o.agentId&&previous.revision<o.revision,'STALE');check(Array.isArray(previous.facts)&&previous.facts.length<=128,'STORE')}
 const by=new Map();
 for(const f of previous?.facts??[]){validateFact(f,previous.revision);if(o.revision-f.observedAtRevision<=ttl)by.set(f.key,{...f})}
 for(const f of o.facts){validateFact(f,o.revision);if(o.revision-f.observedAtRevision>ttl)continue;const old=by.get(f.key);
 if(!old||f.observedAtRevision>=old.observedAtRevision&&(f.source==='self'||f.source==='local model'||f.confidence>=old.confidence))by.set(f.key,{...f});
 }
 const facts=[...by.values()].sort((a,b)=>b.observedAtRevision-a.observedAtRevision||b.confidence-a.confidence||(a.key<b.key?-1:a.key>b.key?1:0)).slice(0,limit);
 return freeze({schema:'ws-p07-beliefs-v1',worldId:o.worldId,agentId:o.agentId,revision:o.revision,facts});
}
export function checkpoint(b){const payload=JSON.stringify(b);return JSON.stringify({payload,sha256:hash(payload)})}
export function restore(raw){check(typeof raw==='string'&&raw.length<=1000000,'SAVE');const e=JSON.parse(raw);check(typeof e.payload==='string'&&hash(e.payload)===e.sha256,'HASH');const b=JSON.parse(e.payload);check(b.schema==='ws-p07-beliefs-v1'&&str(b.worldId)&&str(b.agentId)&&rev(b.revision)&&Array.isArray(b.facts)&&b.facts.length<=128,'STORE');const keys=new Set();for(const f of b.facts){validateFact(f,b.revision);check(!keys.has(f.key),'DUPLICATE');keys.add(f.key)}return freeze(b)}
// Validate legacy receipt correlation only. Do not execute action or alter physiology.
export function correlate(intent,receipt){
 check(intent&&receipt&&['id','agentId','worldId','expectedRevision','tick','kind','unit'].every(k=>intent[k]===receipt[k])&&typeof receipt.accepted==='boolean'&&finite(intent.amount)&&intent.amount>=0&&finite(receipt.amount)&&receipt.amount===(receipt.accepted?intent.amount:0)&&str(receipt.reason)&&(intent.kind!=='move'||receipt.destination===intent.destination),'RECEIPT');
 return freeze({requestId:intent.id,accepted:receipt.accepted,reason:receipt.reason,amount:receipt.amount,unit:receipt.unit});
}
