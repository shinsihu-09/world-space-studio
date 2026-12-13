// C-005 isolated belief sidecar, owned by trusted coordinator. Confidence/TTL are synthetic model parameters.
import {createHash} from 'node:crypto';
const check=(x,k)=>{if(!x)throw Error('P07_BELIEF_'+k)};
const str=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const ratio=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const hash=s=>createHash('sha256').update(s).digest('hex');
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const trust=Object.freeze({direct:1,coordinatorReport:.7,unverifiedReport:.25});
const confidence=(f,r)=>trust[f.source]*.8**(r-f.seen);
const eligible=(f,r)=>r-f.seen<=2&&confidence(f,r)>=.5;
function fact(f,r){check(f&&str(f.cellId)&&str(f.neighborId)&&f.cellId!==f.neighborId&&ratio(f.risk)&&rev(f.seen)&&f.seen<=r&&Object.hasOwn(trust,f.source),'FACT')}
function validate(b){
 check(b?.schema==='ws-p07-neighbor-memory-v1'&&str(b.worldId)&&rev(b.revision)&&Array.isArray(b.entries)&&b.entries.length<=2048,'STATE');
 const ids=new Set();for(const e of b.entries){check(str(e.id)&&!ids.has(e.id)&&str(e.cellId)&&str(e.neighborId)&&e.cellId!==e.neighborId,'ENTRY');ids.add(e.id);if(e.direct){fact(e.direct,b.revision);check(e.direct.source==='direct'&&e.direct.cellId===e.cellId&&e.direct.neighborId===e.neighborId,'DIRECT')}if(e.report){fact(e.report,b.revision);check(e.report.source!=='direct'&&e.report.cellId===e.cellId&&e.report.neighborId===e.neighborId,'REPORT')} }
 return b;
}
// Inputs are delivered by the experiment coordinator, not accepted from agent callbacks.
// The coordinator chooses report authority class; no actual cryptographic authentication.
export function prepare(observation,previous,{hideA=false,reports=[]}={}){
 const o=observation;check(str(o?.worldId)&&rev(o.revision)&&Array.isArray(o.people)&&o.people.length<=2048&&new Set(o.people.map(p=>p.id)).size===o.people.length&&typeof hideA==='boolean'&&Array.isArray(reports)&&reports.length<=2048,'OBS');
 if(previous){validate(previous);check(previous.worldId===o.worldId&&previous.revision+1===o.revision,'CLOCK')}
 const old=new Map((previous?.entries??[]).map(e=>[e.id,e])),byReport=new Map();
 for(const x of reports){check(x&&str(x.agentId)&&str(x.cellId)&&str(x.neighborId)&&ratio(x.risk)&&x.revision===o.revision&&['coordinatorReport','unverifiedReport'].includes(x.source)&&!byReport.has(x.agentId),'DELIVERY');byReport.set(x.agentId,x)}
 const entries=[],diagnostics=[];
 const people=o.people.map(p=>{
  check(str(p.id)&&str(p.cellId),'ACTOR');const hidden=hideA&&p.cellId==='A',prior=old.get(p.id);
  let e=prior?.cellId===p.cellId?{...prior}:null;
  if(!hidden&&p.neighbor){check(str(p.neighbor.cellId)&&p.neighbor.cellId!==p.cellId&&ratio(p.neighbor.risk),'VISIBLE');e={id:p.id,cellId:p.cellId,neighborId:p.neighbor.cellId,direct:{cellId:p.cellId,neighborId:p.neighbor.cellId,risk:p.neighbor.risk,seen:o.revision,source:'direct'},report:e?.neighborId===p.neighbor.cellId?e.report:null}}
  const report=byReport.get(p.id);
  if(report){check(e&&report.cellId===e.cellId&&report.neighborId===e.neighborId,'ROUTE');e={...e,report:{cellId:e.cellId,neighborId:e.neighborId,risk:report.risk,seen:o.revision,source:report.source}};byReport.delete(p.id)}
  if(e){if(e.direct&&o.revision-e.direct.seen>2)e.direct=null;if(e.report&&o.revision-e.report.seen>2)e.report=null;entries.push(e)}
  const selected=[e?.direct,e?.report].filter(f=>f&&eligible(f,o.revision)).sort((a,b)=>confidence(b,o.revision)-confidence(a,o.revision)||b.seen-a.seen||Number(b.source==='direct')-Number(a.source==='direct'))[0]??null;
  const neighbor=hidden?(selected?{cellId:selected.neighborId,risk:selected.risk}:null):p.neighbor;
  diagnostics.push({id:p.id,cellId:p.cellId,hidden,selected:selected?{...selected,confidence:confidence(selected,o.revision)}:null,neighbor:neighbor??null,report:e?.report??null});
  return hidden?{...p,neighbor}:p;
 });
 check(byReport.size===0,'UNKNOWN_ACTOR');
 return {observation:{...o,people},belief:freeze(validate({schema:'ws-p07-neighbor-memory-v1',worldId:o.worldId,revision:o.revision,entries})),diagnostics:freeze(diagnostics)};
}
// Pair sidecar with exact committed world bytes; corruption detection, not authentication.
export function pack(worldSave,b){
 validate(b);check(typeof worldSave==='string','SAVE');const payload=JSON.stringify({worldSha:hash(worldSave),belief:b});return JSON.stringify({payload,sha256:hash(payload)});
}
export function unpack(worldSave,raw,expectedWorldId,expectedRevision){
 check(typeof raw==='string'&&raw.length<=2000000,'SAVE');const e=JSON.parse(raw);check(typeof e.payload==='string'&&hash(e.payload)===e.sha256,'HASH');const p=JSON.parse(e.payload);check(p.worldSha===hash(worldSave),'WORLD_HASH');const b=validate(p.belief);check(b.worldId===expectedWorldId&&b.revision+1===expectedRevision,'PAIR');return freeze(b);
}
