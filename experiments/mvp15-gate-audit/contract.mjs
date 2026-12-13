// Only a coordinator with an already validated P03 snapshot may call nativeDiagnostics.
import {nativeKey,buildPopulation} from '../mvp15-p05-native-integration/population-index.mjs';
const ok=(b,k)=>{if(!b)throw Error('P05_CONTRACT_'+k)};
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
export function nativeDiagnostics(w){
 const index=buildPopulation(w),s=index.summary(),minds=new Map(w.life.cognition.people.map(m=>[m.id,m])),degree=new Map(),bins=new Map(),members=new Map();
 for(const e of w.society.edges)for(const id of [e.a,e.b])degree.set(id,(degree.get(id)??0)+1);
 for(const p of w.life.people){const m=minds.get(p.id);if(!m.alive)continue;
 const d=[p.cellId,p.ageDays<6570?'minor':p.ageDays<23725?'adult':'senior',m.health<.5?'low':'stable',Math.min(3,Math.floor(m.skill*4)),Math.min(3,degree.get(p.id)??0)];
 const k=JSON.stringify(d);bins.set(k,(bins.get(k)??0)+1);members.set(p.id,p.cellId);
 }
 const joint=[...bins].map(([k,count])=>({dimensions:JSON.parse(k),count}));ok(joint.reduce((a,b)=>a+b.count,0)===s.population,'PARTITION');
 const e=w.economy,owners=[...Object.entries(e.wallets).map(([id,cash])=>({kind:'person',id,cash})),...Object.entries(e.firms).map(([id,f])=>({kind:'firm',id,cash:f.cash})),{kind:'government',id:'government',cash:e.government},{kind:'bank',id:'bank',cash:e.bank.reserve}];
 ok(owners.every(o=>Number.isSafeInteger(o.cash)&&o.cash>=0)&&owners.reduce((a,b)=>a+b.cash,0)===e.issued,'CURRENCY');
 return freeze({namespace:'P03_NATIVE',worldId:s.worldId,revision:s.revision,population:s.population,joint,dimensions:['region','age','health','skillQuartile','incidentEdgesCapped3'],income:{status:'unavailable-full-person-income',retainedWageEvents:e.last.filter(x=>x.kind==='wage').map(x=>({agentId:x.agentId,amount:x.amount,firm:x.firm}))},cashOwners:owners,issued:e.issued,geometry:'cell-only',authority:'read-only'});
}
export function selectDomain(locator,ports){
 ok(locator&&Object.keys(locator).sort().join(',')==='namespace,worldId'&&typeof locator.worldId==='string','LOCATOR');
 const p=locator.namespace==='P03_NATIVE'?ports.native:locator.namespace==='B007_SYNTHETIC'?ports.synthetic:null;
 ok(p&&p.worldId===locator.worldId,'DOMAIN');return p;
}
