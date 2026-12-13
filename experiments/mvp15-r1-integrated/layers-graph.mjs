// Synchronous, generation-local dependency graph. Only immutable facts are shared.
// No rounded scores, identity-based value sharing, or speculative settlement.
import assert from 'node:assert/strict';
import {KINDS} from '../human-h07/cognition.mjs';
import {initial,update,scoreBias} from '../mvp15-p10/core.mjs';
import {init,choose as oracle} from './layers-detail.generated.mjs';
import {form,achieved,makeEdges,search} from './layers-plan.generated.mjs';

const ix=Object.fromEntries(KINDS.map((k,i)=>[k,i]));
const sites=Array.from({length:8},(_,i)=>'R'+i);
const keys=sites.map(site=>KINDS.map(kind=>site+':'+kind));
const clamp=x=>Math.min(1,Math.max(0,x));
const lots=(v,u)=>Math.floor(v*u/u+1e-10);
const local=k=>k==='seekWater'?'buyWater':k==='seekFood'?'buyFood':k;
const item=kind=>({kind,score:0,amount:0});

// For one location maintain exact success, total and last-five denial counts.
// A move invalidates this projection. Individual memory remains the original ordered window.
function evidence(d,site,stats){
 const a=new Uint8Array(30),m=d.memory;
 for(let i=0;i<m.length;i++){
  const x=m[i];if(x.site!==site)continue;
  const j=ix[x.kind];a[j]++;if(x.accepted)a[j+10]++;else if(i>=m.length-5)a[j+20]++;
 }
 stats.memoryRead+=m.length;stats.projections++;
 return {site,a};
}
function roll({site,a},m,j,accepted){
 if(m.length===12&&m[0].site===site){
  const k=ix[m[0].kind];a[k]--;if(m[0].accepted)a[k+10]--;
 }
 const expired=m[m.length-5];if(expired&&!expired.accepted&&expired.site===site)a[ix[expired.kind]+20]--;
 a[j]++;a[j+(accepted?10:20)]++;
}

// P09 uses only these projections of the trace at receipt. A one-step proof is
// valid iff the first popped edge satisfies the goal. All other paths retain UCS.
function plan(g,d,t,r,p,o,x,options,best,critical,stats){
 const blocked=d.blocked;
 const c={revision:t,goal:d.goal,trait:{industry:.5,studyPreference:.5},semantic:d.semantic,blocked};
 const goal=form(p,o,c,x);
 if(critical||!goal){stats.terminalPlans++;return {goal,status:critical?'critical':'no-goal',expanded:0,selected:best.kind}}
 const edges=makeEdges(o,c,options,best),first=edges(x,0);
 let cheapest=first[0];
 for(let i=1;i<first.length;i++)if(first[i].cost<cheapest.cost)cheapest=first[i];
 if(!achieved(x,goal)&&cheapest&&achieved(cheapest.state,goal)){
  stats.directPlans++;return {goal,status:'planned',expanded:1,selected:cheapest.action};
 }
 stats.searches++;
 const result=search({start:x,goal:y=>achieved(y,goal),edges:(y,depth)=>depth===0?first:edges(y,depth),budget:12,depth:4});
 return {goal,status:result.status==='planned'&&!result.path.length?'no-goal':result.status,expanded:result.expanded,
  selected:result.status==='planned'&&result.path.length?result.path[0]:best.kind};
}

export function createGraph(stats,{audit=false}={}){
 const evidenceByMind=new WeakMap(),observations=new Array(8),profiles=new Map();
 const alternatives=KINDS.map(item),options=[];
 const root=initial(),edges=new WeakMap(),states=new WeakMap();
 function learn(old,accepted,t){
  const prev=old?states.get(old):root;
  // An imported estimate without a node starts a new branch using its actual values.
  const key=prev??old;
  let pair=edges.get(key);if(!pair){pair=[];edges.set(key,pair)}
  const side=+accepted;
  let node=pair[side];
  if(!node){node=update(key,accepted,accepted?1:-1,0);pair[side]=node;stats.learningNodes++}
  else stats.learningHits++;
  const out={n:node.n,p:node.p,q:node.q,last:t};states.set(out,node);return out;
 }
 function view(regions,i){
  const r=regions[i],adj=regions[(i+1)%8],old=observations[i];
  // Only the job threshold is observed. Keep the full lot values for P09 deeper edges.
  if(old&&old.w===r.water&&old.f===r.food&&old.jobs===(r.cash>=1)&&old.hazard===r.risk&&old.adj===adj.risk&&old.school===r.school){
   stats.observationHits++;return old;
  }
  stats.observationNodes++;
  const risk=r.risk/10,near=adj.risk/10;
  return observations[i]={w:r.water,f:r.food,jobs:r.cash>=1,hazard:r.risk,adj:adj.risk,school:r.school,
   water:lots(r.water,.0001),food:lots(r.food,.0002),risk,near,shelter:2.4*Math.max(0,risk-.15),move:3*(risk-near)};
 }
 function choose(g,regions,t){
  const d=g.detail??init(g),i=g.region,site=sites[i],r=view(regions,i),precision=g.cls.endsWith('-VI');
  let e=evidenceByMind.get(d);
  if(!e||e.site!==site){e=evidence(d,site,stats);evidenceByMind.set(d,e)}
  const a=e.a,age=g.profile.ageDays+Math.floor(t/1440);
  let common=profiles.get(g.profile);
  if(!common||common.age!==age){
   const scale=age<2190?.55:age<6570?.8:1;
   common={age,scale,food:2000*scale,water:1.5*scale,rest:.2*(1-g.profile.health)};profiles.set(g.profile,common);stats.profileNodes++;
  }
  const hunger=clamp(g.hunger/90),thirst=clamp(g.thirst/60),fatigue=clamp(g.fatigue/180);
  const energy=clamp(hunger*2000*common.scale/common.food),water=clamp(thirst*1.5*common.scale/common.water);
  const skill=clamp(g.skill/100),cash=g.wallet,risk=r.risk;
  const stress=clamp((hunger+thirst+risk)/3),fear=d.trait.riskAversion*risk*.16;
  const critical=risk>=.5||hunger>=.7||thirst>=.7;
  let urgent=critical||g.profile.health<.5,best=null;
  options.length=0;
  function add(j,base,amount=0){
   const row=alternatives[j],kind=row.kind,b=d.belief[kind];
   const reliability=.35*(b.success/(b.success+b.failure))+.65*((1+a[j+10])/(2+a[j]));
   const follow=j===5?energy*.45*Math.min(1,amount/.003):j===4?water*.45*Math.min(1,amount/.0003):j===3&&cash<20?energy*.25:0;
   const progress=j===3?.3*clamp((120-cash)/120):0;
   const expected=base*(j<=1?1:.55+.45*reliability)+d.trait.patience*follow*reliability+.18*b.value+progress-.04*a[j+20];
   let score=expected-((j===3||j===8||j===9?fear:0)+(j===3||j===9?stress*.08:0));
   if(!critical&&(j===2||j===3||j===9)){
    const u=d.estimates[kind];if(u)score+=scoreBias(u.p,u.q);
   }
   if(j!==2&&j!==3&&j!==9&&score>=1.4)urgent=true;
   row.score=score;row.amount=amount;if(precision)options.push(row);
   if(!best||score>best.score||score===best.score&&kind<best.kind)best=row;
  }
  const food=lots(g.food,.0002),drink=lots(g.water,.0001),f=Math.min(15,food),w=Math.min(3,drink);
  const localFood=cash>=2?r.food:0,localWater=cash>=1?r.water:0;
  add(2,1.8*clamp(fatigue*480/480)+common.rest);add(6,r.shelter);
  // observe is unconditionally filtered by D12 before P09 or selection.
  if(f)add(1,2.7*energy,f*.0002);
  if(w)add(0,3.4*water,w*.0001);
  const buy=Math.min(15,localFood,Math.floor(cash/2));
  if(buy&&f<15)add(5,2.15*energy+.15*(1-f/15)-.12,buy*.0002);
  if(localWater&&w<3)add(4,2.65*water-.08,Math.min(3,localWater)*.0001);
  if(age>=6570&&r.jobs)add(3,.38+.12*skill+.85*clamp((60-cash)/60)-.5*risk-.06);
  if(r.school&&age>=2190&&age<6570)add(9,.35+.15*(1-skill));
  if(risk>r.near+.2)add(8,r.move,1);
  let trace=null;
  if(precision){
   const x={cash,food,water:drink,skill:Math.floor(skill*10000+1e-9),localFood,localWater};
   const o={ageDays:age,school:r.school,cellId:site,fee:0,foodLotPrice:2,jobOffer:{open:r.jobs,wage:1}};
   trace=plan(g,d,t,r,{hunger,thirst},o,x,options,best,urgent,stats);
  }
  const kind=trace?.selected??best.kind,amount=alternatives[ix[kind]].amount;
  const quantity=kind==='drink'||kind==='seekWater'?Math.round(amount/.0001):kind==='eat'||kind==='seekFood'?Math.round(amount/.0002):1;
  const q={action:local(kind),nativeKind:kind,quantity,d,site,trace,baseline:best.kind,precision,region:i};
  stats.decisions++;
  if(audit){
   const ref=oracle(g,regions,t);
   for(const k of ['action','nativeKind','quantity','site','baseline','precision'])assert.equal(q[k],ref[k],k);
   if(trace)for(const k of ['selected','goal','expanded','status'])assert.deepEqual(trace[k],ref.trace[k]);
   stats.oracle++;
  }
  return q;
 }
 function receive(g,q,accepted,t){
  const d=q.d,k=q.nativeKind,j=ix[k],key=keys[q.region][j],field=accepted?'success':'failure';
  const u=learn(d.estimates[k],accepted,t);d.estimates[k]=u;
  const b=d.belief[k];b[field]++;b.value=u.q;
  const sem=d.semantic[key]??(d.semantic[key]={success:0,failure:0});sem[field]++;
  for(const name in d.blocked)if(d.blocked[name]<=t)delete d.blocked[name];
  if(!accepted)d.blocked[key]=t+3;
  const m=d.memory;roll(evidenceByMind.get(d),m,j,accepted);
  if(m.length===12)m.shift();m.push({kind:k,site:q.site,accepted,time:t});
  d.calls++;d[accepted?'accepted':'denied']++;
  const tr=q.trace;if(tr){d.plans+=+(tr.status==='planned');d.changed+=+(tr.status==='planned'&&tr.selected!==q.baseline);d.expanded+=tr.expanded;d.goal=tr.goal}
  d.last={time:t,kind:k,quantity:q.quantity,accepted,baseline:q.baseline,plan:tr?.status??null,expanded:tr?.expanded??0};g.detail=d;
 }
 return {choose,receive};
}
