// Research-only D12 collective policy. Different decision semantics, not exact optimization.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {assignment} from '../mvp15-a2-d12/dispatch.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex'),json=x=>JSON.stringify(x),cmp=(a,b)=>a<b?-1:a>b?1:0;
const PERIOD=4,SAFE=new Set(['rest','work','study','shelter','observe']);
const nat=x=>Number.isSafeInteger(x)&&x>=0;
let active=null;
const eligible=(p,o)=>p.alive&&p.health>=.8&&p.hunger<.35&&p.thirst<.35&&p.fatigue<.65&&o.risk!==null&&o.risk<.5&&!o.p11?.offer&&!o.p10?.probe;
const feasible=(kind,o)=>SAFE.has(kind)&&(kind!=='work'||o.ageDays>=6570&&(!o.jobOffer||o.jobOffer.open))&&(kind!=='study'||o.school&&o.ageDays>=2190&&o.ageDays<6570);
function validateState(state,d){
 assert.equal(state.schema,'ws-d12-collective-schedule-v1');assert.equal(state.worldId,d.summary().worldId);assert.equal(state.revision,d.summary().revision);
 assert(Array.isArray(state.groups)&&state.groups.length<=2048);
 let last='';for(const g of state.groups){assert(typeof g.key==='string'&&g.key>last&&/^[a-f0-9]{64}$/.test(g.signature));last=g.key;assert(nat(g.at)&&g.at<state.revision&&g.due===g.at+PERIOD&&g.due>=state.revision);
 assert(g.option&&SAFE.has(g.option.kind)&&g.option.amount===0&&g.option.unit===null&&Number.isFinite(g.option.score)&&Number.isFinite(g.option.expected)&&Number.isFinite(g.option.base))}
 return state
}
export function openScheduler(d,save,raw=null){
 let state={schema:'ws-d12-collective-schedule-v1',worldId:d.summary().worldId,revision:d.summary().revision,groups:[]};
 if(raw!==null){const e=JSON.parse(raw);assert.equal(hash(e.payload),e.sha256);const x=JSON.parse(e.payload);assert.equal(x.nativeSha,hash(json(save)));assert.equal(x.membershipSha,hash(d.save()));state=validateState(x.state,d)}
 function advance(index,run){
  assert(!active,'D12_EVENT_BUSY');validateState(state,index);const x={map:assignment(index),state,passes:[],pass:null};active=x;
  try{const result=run();assert.equal(x.passes.length,2);assert.deepEqual(x.passes[0],x.passes[1],'PROPOSAL_RECEIPT_REPLAY');
   state={...state,revision:state.revision+1,groups:x.passes[0].next};return {result,metrics:x.passes[0].metrics}
  }finally{active=null}
 }
 function checkpoint(index,save){validateState(state,index);const payload=json({nativeSha:hash(json(save)),membershipSha:hash(index.save()),state});return json({payload,sha256:hash(payload)})}
 return Object.freeze({advance,checkpoint})
}
// This policy deliberately selects a group representative's highest-scoring non-procurement
// native option before individual rankings. Shared scores are group scores, not personal scores.
// Only discretionary safe actions enter this restricted menu; urgent/contract/probe cases
// stay with original complete individual policy. Four-minute review is a research rule.
export function beginPass(s,o,rank){
 if(!active)return;
 assert(!active.pass);assert.equal(s.worldId,active.state.worldId);assert.equal(o.revision,active.state.revision);assert(s.h07&&!s.h11Cohort,'D12_RESEARCH_MODE');
 const observations=new Map(o.people.map(p=>[p.id,p])),members=new Map(),old=new Map(active.state.groups.map(g=>[g.key,g])),selected=new Map(),next=[];
 const metrics={population:0,lowPeople:0,groupPeople:0,individualPeople:0,guardedPeople:0,infeasiblePeople:0,groupRankCalls:0,individualRankCalls:0,rankCalls:0,groupDecisions:0,heldGroups:0,dueGroups:0,changedGroups:0,newGroups:0,retiredGroups:0,groupRequests:0,individualRequests:0};
 for(const p of s.people){if(!p.alive)continue;metrics.population++;const a=active.map.get(p.id),v=observations.get(p.id);assert(a&&v);
  if(a.mode==='individual')continue;metrics.lowPeople++;
  if(!members.has(a.group))members.set(a.group,[]);members.get(a.group).push({p,o:v})
 }
 assert.equal(metrics.population,active.map.size);
 for(const [key,rows] of [...members].sort(([a],[b])=>cmp(a,b))){
  rows.sort((a,b)=>cmp(a.p.id,b.p.id));const ready=rows.filter(x=>eligible(x.p,x.o));
  if(!ready.length)continue;
  // Only shared membership and public coarse safety/service conditions are invalidation inputs.
  // Private urgency is checked independently every minute; no stale group action can bypass it.
  const publicConditions=[...new Set(rows.map(({o:v})=>json([v.cellId,v.risk===null?-1:Math.floor(v.risk*10),!!v.school,!!v.jobOffer?.open,v.jobOffer?.wage??null])))].sort(cmp);
  const signature=hash(json([rows.map(x=>x.p.id),publicConditions])),prior=old.get(key);let plan;
  if(prior&&prior.signature===signature&&o.revision<prior.due){plan=prior;metrics.heldGroups++}
  else{
   if(!prior)metrics.newGroups++;else if(prior.signature!==signature)metrics.changedGroups++;else metrics.dueGroups++;
   const rep=ready[0],options=rank(rep.p,rep.o,s.h07.mode).filter(x=>SAFE.has(x.kind)).sort((a,b)=>b.score-a.score||cmp(a.kind,b.kind));
   metrics.groupRankCalls++;assert(options.length);plan={key,signature,at:o.revision,due:o.revision+PERIOD,option:{...options[0]}};
  }
  metrics.groupDecisions++;next.push(plan);
  for(const row of rows){
   if(!eligible(row.p,row.o)){metrics.guardedPeople++;continue}
   if(!feasible(plan.option.kind,row.o)){metrics.infeasiblePeople++;continue}
   selected.set(row.p.id,plan);metrics.groupPeople++
  }
 }
 // Count all LOW guard cases, including groups with nobody eligible.
 metrics.guardedPeople=0;metrics.infeasiblePeople=0;
 for(const rows of members.values())for(const row of rows)if(!selected.has(row.p.id)){if(!eligible(row.p,row.o))metrics.guardedPeople++;else metrics.infeasiblePeople++}
 metrics.retiredGroups=active.state.groups.filter(g=>!next.some(n=>n.key===g.key)).length;
 active.pass={selected,next,metrics};
}
export function selectRank(p,o,mode,rank){
 if(!active)return rank(p,o,mode);
 const t=active.pass;assert(t);const plan=t.selected.get(p.id);
 if(!plan){t.metrics.individualRankCalls++;return rank(p,o,mode)}
 // Preserve P08–P11 adjustment/trace functions on this restricted action menu.
 // Do not copy a representative's personal planning/learning/consent trace.
 return [{...plan.option,d12Group:{key:plan.key,at:plan.at,source:'shared-discretionary-policy'}}]
}
export function finishPass(intents){
 if(!active)return intents;
 const t=active.pass;assert(t);const seen=new Set();
 for(const q of intents){assert(active.map.has(q.agentId)&&!seen.has(q.agentId));seen.add(q.agentId);const plan=t.selected.get(q.agentId);
  if(plan){assert.equal(q.kind,plan.option.kind);assert.equal(q.amount,plan.option.amount);assert.equal(q.alternatives[0].d12Group.at,plan.at);t.metrics.groupRequests++}
  else{assert(!q.alternatives[0].d12Group);t.metrics.individualRequests++}
 }
 const m=t.metrics;m.individualPeople=m.individualRequests;m.rankCalls=m.groupRankCalls+m.individualRankCalls;
 assert.equal(seen.size,m.population);assert.equal(m.population,m.groupRequests+m.individualRequests);assert.equal(m.groupRequests,m.groupPeople);
 assert.equal(m.individualRankCalls,m.individualRequests);assert.equal(m.lowPeople,m.groupPeople+m.guardedPeople+m.infeasiblePeople);
 active.passes.push({metrics:m,next:t.next});active.pass=null;return intents
}
