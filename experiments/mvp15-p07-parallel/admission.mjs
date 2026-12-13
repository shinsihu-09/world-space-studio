// C008: admission bridge, not a migration. The trusted coordinator owns the factory.
import {createAuthorityChannel} from './channel.mjs';
const check=(x,k)=>{if(!x)throw Error('P07_ADMISSION_'+k)};
const str=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const nat=x=>Number.isSafeInteger(x)&&x>=0;
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
export const P05_PIN='58da0ef47f7764601047cf5c4b14d54504d376e5';
export function inspectResearchPopulation(s){
 // This is a descriptor for B's actual pinned validated v0.1 population, not its validator.
 check(s?.schema==='ws-p05-isolated-v0.1'&&str(s.worldId)&&nat(s.revision)&&Array.isArray(s.groups)&&s.groups.length<=1000000,'P05_SCHEMA');
 let exact=0,synthetic=0,last=0;
 for(const g of s.groups){check(nat(g.start)&&nat(g.end)&&g.start>=last&&g.end>g.start&&nat(g.region)&&g.region<10000&&['exact','synthetic'].includes(g.kind),'RANGE');last=g.end;const n=g.end-g.start;if(g.kind==='exact'){check(n===1,'SINGLETON');exact++}else synthetic+=n;check(nat(exact+synthetic)&&exact+synthetic<=100000000,'POPULATION')}
 return freeze({source:'P05 independent research',pin:P05_PIN,worldId:s.worldId,commandRevision:s.revision,population:exact+synthetic,exact,synthetic,identity:'numeric intervals; no native identity equivalence',units:'synthetic integer mg_C / mL; no native conversion',geometry:'unavailable',agentAdmission:false,reason:'P05_RESEARCH_NOT_NATIVE_AUTHORITY'});
}
export function createNativeAdmission(w,{maxObservers=128}={}){
 let channel=createAuthorityChannel(w,{maxObservers}),worldId=w.life.cognition.worldId,revision=w.revision;
 const handles=new Map();
 function open(key){
  check(key&&Object.keys(key).length===3&&key.namespace==='P03_NATIVE'&&key.worldId===worldId&&str(key.agentId),'NATIVE_IDENTITY');
  check(!handles.has(key.agentId),'BOUND');
  const agentId=key.agentId,observer=channel.bind(agentId);
  const handle=Object.freeze({read(){
    const r=observer.read();
    return freeze({identity:{namespace:'P03_NATIVE',worldId,agentId},revision:r.revision,tick:r.observation.tick,region:{id:r.observation.cellId,resolution:'cell'},metricPosition:null,metricDistance:null,lineOfSight:'unknown',observation:r.observation,belief:r.belief,feedback:r.feedback});
  }});
  // capture ID independently of caller-owned object before returning a capability
  handles.set(agentId,handle);return handle;
 }
 function advance(next){channel.advance(next);revision=next.revision}
 return Object.freeze({open,advance,summary:()=>freeze({worldId,revision,native:channel.summary(),geometry:'unavailable',populationMapping:'not approved'})});
}
