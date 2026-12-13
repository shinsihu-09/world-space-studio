// Exact D12 action dispatch over original P03/P07–12. No change to authority or decision rules.
import assert from 'node:assert/strict';
import {rankKey} from '../human-h11/cohort.mjs';
import {decodeIds} from '../mvp15-a1-d12/d12.mjs';
let active=null;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function assignment(d12){
 const {payload}=JSON.parse(d12.save()),ids=decodeIds(JSON.parse(payload).ids),map=new Map();
 for(const g of d12.groups())for(const [a,b] of g.ranges)for(let i=a;i<b;i++){assert(!map.has(ids[i]));map.set(ids[i],{cls:g.cls,group:g.key+':'+g.index,mode:g.mode})}
 assert.equal(map.size,d12.summary().population);return map
}
export function withDispatch(d12,run){
 assert(!active,'D12_BUSY');const x={map:assignment(d12),revision:d12.summary().revision,passes:[],pass:null};
 active=x;
 try{const result=run();assert.equal(x.passes.length,2,'D12_TWO_NATIVE_PASSES');assert.deepEqual(x.passes[0],x.passes[1],'D12_RECEIPT_REPLAY');return {result,metrics:x.passes[0]}}finally{active=null}
}
export function beginPass(s,o){
 if(!active)return;
 assert.equal(o.revision,active.revision);assert.equal(o.worldId,s.worldId);
 assert(!active.pass,'D12_PASS_BUSY');active.pass={cache:new Map(),rankCalls:0,rankReuses:0,rankRequests:0};
}
// Exact rankH07 key is the preexisting H11 proven rank contract. Strip only P08–P11
// observations which are used later by the unmodified individual adjustment pipeline.
export function sharedRank(p,o,mode,rank){
 if(!active)return rank(p,o,mode);
 const t=active.pass;assert(t);t.rankRequests++;
 const {p08,p09,p10,p11,...base}=o,key=rankKey(p,base,mode);
 if(t.cache.has(key)){t.rankReuses++;return t.cache.get(key).map(x=>({...x}))}
 const result=rank(p,o,mode);t.rankCalls++;t.cache.set(key,result.map(x=>({...x})));return result
}
const fields=q=>[q.kind,q.amount,q.unit,q.destination??null];
// Actual LOW dispatch compresses equal action templates before the original native authority
// expands individual receipt requests. Divergent top actions split the effective group.
export function finishPass(intents){
 if(!active)return intents;
 const t=active.pass;assert(t);const groups=new Map(),independent=[],seen=new Set();
 for(const q of intents){const a=active.map.get(q.agentId);assert(a&&!seen.has(q.agentId),'D12_SCOPE');seen.add(q.agentId);
  if(a.mode==='individual'){independent.push(q);continue}
  const k=JSON.stringify([a.group,fields(q)]);if(!groups.has(k))groups.set(k,{template:fields(q),rows:[],group:a.group});groups.get(k).rows.push(q)
 }
 assert.equal(seen.size,active.map.size);
 const effective=new Map(),subgroups=new Map();let collectiveUnits=0,collectivePeople=0,exceptionPeople=0,commonActionReuses=0;
 for(const g of groups.values()){subgroups.set(g.group,(subgroups.get(g.group)??0)+1);
  if(g.rows.length>1){collectiveUnits++;collectivePeople+=g.rows.length;commonActionReuses+=g.rows.length-1}else exceptionPeople++;
  const [kind,amount,unit,destination]=g.template;
  for(const row of g.rows){const q={...row,kind,amount,unit,...(destination!==null?{destination}:{})};assert(equal(q,row));effective.set(q.agentId,q)}
 }
 for(const q of independent)effective.set(q.agentId,q);
 const output=intents.map(q=>effective.get(q.agentId));
 assert.deepEqual(output,intents);
 const metrics={population:intents.length,collectiveUnits,collectivePeople,exceptionPeople,independentPeople:independent.length,commonActionReuses,splitGroups:[...subgroups.values()].filter(n=>n>1).length,actionUnits:collectiveUnits+exceptionPeople+independent.length,rankRequests:t.rankRequests,rankCalls:t.rankCalls,rankReuses:t.rankReuses};
 assert.equal(metrics.rankCalls+metrics.rankReuses,metrics.rankRequests);
 assert.equal(collectivePeople+exceptionPeople+independent.length,intents.length);
 active.passes.push(metrics);active.pass=null;return output
}
