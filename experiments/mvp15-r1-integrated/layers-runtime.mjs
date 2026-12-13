// Hierarchy: ID range -> immutable profile -> current local view -> private exception.
// Each leaf owns its assets and receipt. Decisions can share predicates, never stock.
import assert from 'node:assert/strict';
import {Organization,Calendar} from '../mvp15-a3-hocf/organization.mjs';
import * as original from '../mvp15-a3-hocf/engine.mjs';
import {bindControl} from './layers-source.generated.mjs';
import {layered} from './layers-kernel.generated.mjs';
import {createGraph} from './layers-graph.mjs';
export {opening,person,summary,validate,save,restore} from '../mvp15-a3-hocf/engine.mjs';

function simpleProjection(stats){
 const leaves=new Array(256);
 return (g,r,neighbor,t)=>{
  // Predicate equivalence for the pinned policy, evaluated again after each event.
  const age=g.profile.ageDays+Math.floor(t/1440);
  const k=(r.risk>=7)<<7|(neighbor.risk<7)<<6|(g.thirst>=60)<<5|(g.water>0)<<4|
    (g.hunger>=90)<<3|(g.food>0)<<2|(g.fatigue>=180)<<1|+(age>=6570);
  // School eligibility is a second level only where the adult predicate is false.
  const child=age<6570&&age>=2190&&r.school?1:0;
  const node=leaves[k]??(leaves[k]=[]);
  if(node[child]){stats.simpleHits++;return node[child]}
  stats.simpleNodes++;
  return node[child]=r.risk>=7?(neighbor.risk<7?'move':'shelter'):
   g.thirst>=60?(g.water?'drink':'buyWater'):g.hunger>=90?(g.food?'eat':'buyFood'):
   g.fatigue>=180?'rest':age>=6570?'work':child?'study':'rest';
 };
}

export function advance(previous,target,{audit=false,fail=false,forceOriginal=false}={}){
 const begin=performance.now();
 original.validate(previous);assert(Number.isSafeInteger(target)&&target>previous.time&&target<=525600);
 const valid=performance.now();
 if(forceOriginal||previous.groups.some(g=>g.detail&&g.detail.memory.some(m=>!/^R[0-7]$/.test(m.site)))){
  const result=original.advance(previous,target,'scan',{fail});result.stats.fallback=1;return result;
 }
 const s=structuredClone(previous),cloned=performance.now();
 const stats={groupTransitions:0,individualTransitions:0,personActions:0,eventInstants:0,controlEvents:0,
  invalidatedGroups:0,splits:0,merges:0,decisions:0,oracle:0,memoryRead:0,projections:0,profileNodes:0,
  simpleNodes:0,simpleHits:0,observationNodes:0,observationHits:0,learningNodes:0,learningHits:0,
  terminalPlans:0,directPlans:0,searches:0,affineMinutes:0,skippedEmpty:0,maxInterval:0,fallback:0,
  boundaries:{nativeSignal:0,shock:0,focus:0,release:0},transactions:0,denied:0};
 const graph=createGraph(stats,{audit});graph.simple=simpleProjection(stats);
 const groups=new Map(),profiles=new Map(),regionIndex=s.regions.map(()=>new Set());
 const calendar=new Calendar(),org=new Organization('layers');
 function schedule(g,t){g.next=t;calendar.schedule(g.lo,t)}
 function add(g){assert(!groups.has(g.lo));groups.set(g.lo,g);regionIndex[g.region].add(g.lo);schedule(g,g.next)}
 function remove(g){groups.delete(g.lo);regionIndex[g.region].delete(g.lo);calendar.cancel(g.lo)}
 for(const g of s.groups){
  const key=JSON.stringify(g.profile);
  if(!profiles.has(key))profiles.set(key,Object.freeze(g.profile));
  g.profile=profiles.get(key);add(g);
 }
 stats.profiles=profiles.size;
 const control=bindControl({groups,regionIndex,schedule,stats,s,remove,add});
 const start=performance.now();
 let now=s.time;
 while(now<target){
  // Exact minimum of all pending windows and external events. Never cross a control.
  let t=s.controls[0]?.time??Infinity;
  for(const when of calendar.buckets.keys())if(when<t)t=when;
  assert(t>now);if(t>target){stats.skippedEmpty+=target-now;break}
  stats.skippedEmpty+=t-now-1;now=t;stats.eventInstants++;org.begin(t);
  org.run('control',()=>{
   while(s.controls[0]?.time===t){
    const e=s.controls.shift();stats.boundaries[e.kind]++;control(e,t);
   }
  });
  const due=org.run('select',()=>calendar.take(t));
  org.run('commit',()=>{
   for(const id of due){
    const g=groups.get(id),old=g.region,k=g.hi-id;
    assert(g.next===t&&g.last<t);
    // The pinned kernel applies (hunger, thirst, fatigue) += dt*(1,1,1) once
    // for k people until their next cadence, threshold or invalidating event.
    stats.affineMinutes+=k*(t-g.last);stats.maxInterval=Math.max(stats.maxInterval,t-g.last);
    const denied=g.denied;
    layered(s,g,t,graph);
    if(old!==g.region){regionIndex[old].delete(id);regionIndex[g.region].add(id)}
    if(g.lastKind==='work'||g.lastKind==='buyFood'||g.lastKind==='buyWater')stats.transactions++;
    stats.denied+=(g.denied-denied)*k;
    if(g.cls.endsWith('-L'))stats.groupTransitions++;else stats.individualTransitions++;
    stats.personActions+=k;schedule(g,g.next);
   }
  });
 }
 const end=performance.now();
 s.time=target;s.groups=[...groups.values()].sort((a,b)=>a.lo-b.lo);
 if(fail)throw Error('D12_TIME_INJECTED');
 original.validate(s);
 assert.equal(stats.personActions,s.counts.accepted+s.counts.denied-previous.counts.accepted-previous.counts.denied);
 assert.equal(stats.denied,s.counts.denied-previous.counts.denied);
 assert.equal(calendar.ids.size,groups.size);
 stats.organization=org.report();
 stats.ms={inputValidation:valid-begin,clone:cloned-valid,index:start-cloned,events:end-start,commitValidation:performance.now()-end};
 return {state:s,stats};
}
