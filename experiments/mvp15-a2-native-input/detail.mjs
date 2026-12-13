// Research-only projection of aggregate state into existing pure decision functions.
// No claim to preserve native private physiological/memory state. Integer lot authority remains local.
import assert from 'node:assert/strict';
import {initPerson,rankH07,KINDS} from '../human-h07/cognition.mjs';
import {planOptions} from '../mvp15-p09/planner.mjs';
import {initial,update,scoreBias} from '../mvp15-p10/core.mjs';
const nat=x=>Number.isSafeInteger(x)&&x>=0,ratio=x=>Number.isFinite(x)&&x>=0&&x<=1,cmp=(a,b)=>a<b?-1:a>b?1:0,clamp=x=>Math.max(0,Math.min(1,x));
export const detailed=g=>g.cls.endsWith('-I')||g.cls.endsWith('-VI');
const supported=new Set(['work','study','rest','drink','eat','seekWater','seekFood','move','shelter']);
const toLocal=k=>k==='seekWater'?'buyWater':k==='seekFood'?'buyFood':k;
function init(g){
 const p=initPerson({id:'D12-'+g.lo,hunger:0,thirst:0,fatigue:0},g.profile.ageDays);
 return {schema:'detail-v1',trait:p.h07.trait,belief:p.h07.belief,memory:[],estimates:{},semantic:{},goal:null,blocked:{},calls:0,plans:0,changed:0,expanded:0,accepted:0,denied:0,last:null};
}
export function validateDetail(g){
 if(g.detail===undefined)return;
 const d=g.detail;assert(g.hi-g.lo===1&&d.schema==='detail-v1'&&['calls','plans','changed','expanded','accepted','denied'].every(k=>nat(d[k]))&&d.calls===d.accepted+d.denied&&d.plans<=d.calls&&d.changed<=d.plans&&d.calls<=g.acts);
 assert(d.trait&&Number.isFinite(d.trait.riskAversion)&&Number.isFinite(d.trait.patience));
 assert(Object.keys(d.belief).length===KINDS.length&&KINDS.every(k=>{const b=d.belief[k];return nat(b?.success)&&b.success>=1&&nat(b.failure)&&b.failure>=1&&Number.isFinite(b.value)&&Math.abs(b.value)<=2}));
 assert.equal(Object.values(d.belief).reduce((s,b)=>s+b.success+b.failure-2,0),d.calls);
 assert(Object.keys(d.estimates).length<=KINDS.length&&Object.entries(d.estimates).every(([k,e])=>KINDS.includes(k)&&nat(e.n)&&ratio(e.p)&&Number.isFinite(e.q)&&Math.abs(e.q)<=2&&nat(e.last)&&e.last<=g.last));
 assert.equal(Object.values(d.estimates).reduce((s,e)=>s+e.n,0),d.calls);
 assert(Array.isArray(d.memory)&&d.memory.length<=12&&d.memory.every(m=>KINDS.includes(m.kind)&&typeof m.site==='string'&&typeof m.accepted==='boolean'&&nat(m.time)&&m.time<=g.last));
 assert(d.last===null&&d.calls===0||d.last&&nat(d.last.time)&&d.last.time<=g.last&&KINDS.includes(d.last.kind)&&typeof d.last.accepted==='boolean');
}
export function project(g,regions,t){
 const d=g.detail??init(g),r=regions[g.region],target=(g.region+1)%regions.length,site='R'+g.region;
 const ageDays=g.profile.ageDays+Math.floor(t/1440),scale=ageDays<2190?.55:ageDays<6570?.8:1;
 const p={id:'D12-'+g.lo,alive:true,health:g.profile.health,hunger:clamp(g.hunger/90),thirst:clamp(g.thirst/60),fatigue:clamp(g.fatigue/180),skill:clamp(g.skill/100)};
 p.h07={scale,trait:d.trait,energy:{deficit:p.hunger*2000*scale},water:{deficit:p.thirst*1.5*scale},rest:{deficit:p.fatigue*480},stress:clamp((p.hunger+p.thirst+r.risk/10)/3),belief:d.belief,memory:d.memory};
 // Expose actual abstract lot balances to the original rank/plan functions.
 // The conversion is a decision input convention, not observed physical stock.
 const o={id:p.id,cellId:site,ageDays,school:r.school,waterM3:g.water*.0001,foodKgC:g.food*.0002,localWaterM3:g.wallet>=1?r.water*.0001:0,localFoodKgC:g.wallet>=2?r.food*.0002:0,risk:r.risk/10,neighbor:{cellId:'R'+target,risk:regions[target].risk/10},cash:g.wallet,fee:0,foodLotPrice:2,jobOffer:{open:r.cash>=1,wage:1}};
 return {d,p,o}
}
export function choose(g,regions,t){
 assert(detailed(g)&&g.hi-g.lo===1);const {d,p,o}=project(g,regions,t);
 // Original H07 ranking, followed by existing P10 score bias and optional P09 planner.
 let options=rankH07(p,o,'adaptive').filter(x=>supported.has(x.kind));
 assert(options.length>0);
 const critical=o.risk>=.5||p.hunger>=.7||p.thirst>=.7;
 options=options.map(x=>{const e=d.estimates[x.kind];return !critical&&e&&['work','rest','study'].includes(x.kind)?{...x,score:x.score+scoreBias(e.p,e.q)}:x});
 const baseline=[...options].sort((a,b)=>b.score-a.score||cmp(a.kind,b.kind))[0].kind;
 const precision=g.cls.endsWith('-VI');
 if(precision){
  const semantic=d.semantic,blocked=Object.fromEntries(Object.entries(d.blocked).filter(([,v])=>v>t));
  o.p09={revision:t,influence:true,budget:12,goal:d.goal,blocked,semantic,trait:{industry:.5,studyPreference:.5}};
  options=planOptions(options,p,o)
 }
 const top=options.sort((a,b)=>b.score-a.score||cmp(a.kind,b.kind))[0],tr=top.p09??null;
 assert(!precision||tr&&tr.selected===top.kind);
 const water=['drink','seekWater'].includes(top.kind),food=['eat','seekFood'].includes(top.kind),unit=water?.0001:food?.0002:1;
 const quantity=water||food?Math.round(top.amount/unit):1;
 assert(Number.isSafeInteger(quantity)&&quantity>=1&&quantity<=(water?3:food?15:1));
 if(water||food)assert(Math.abs(top.amount-quantity*unit)<1e-12);
 return {action:toLocal(top.kind),nativeKind:top.kind,quantity,d,site:o.cellId,trace:tr,baseline,precision};
}
export function receipt(g,q,accepted,t){
 const d=q.d,k=q.nativeKind,site=q.site,reward=accepted?1:-1;
 d.estimates[k]=update(d.estimates[k]??initial(),accepted,reward,t);
 const b=d.belief[k];b[accepted?'success':'failure']++;b.value=d.estimates[k].q;
 const key=site+':'+k,sem=d.semantic[key]??{success:0,failure:0};sem[accepted?'success':'failure']++;d.semantic[key]=sem;
 d.blocked=Object.fromEntries(Object.entries(d.blocked).filter(([,v])=>v>t));if(!accepted)d.blocked[key]=t+3;
 d.memory.push({kind:k,site,accepted,time:t});if(d.memory.length>12)d.memory.shift();
 d.calls++;d[accepted?'accepted':'denied']++;if(q.trace){d.plans+=Number(q.trace.status==='planned');d.changed+=Number(q.trace.status==='planned'&&q.trace.selected!==q.baseline);d.expanded+=q.trace.expanded;d.goal=q.trace.goal}
 d.last={time:t,kind:k,quantity:q.quantity,accepted,baseline:q.baseline,plan:q.trace?.status??null,expanded:q.trace?.expanded??0};g.detail=d
}
export function detailSummary(s){
 const a={identities:0,calls:0,plans:0,changed:0,expanded:0,accepted:0,denied:0,learned:0,byClass:{}};
 for(const g of s.groups)if(g.detail){const d=g.detail;a.identities++;for(const k of ['calls','plans','changed','expanded','accepted','denied'])a[k]+=d[k];a.learned+=Object.values(d.estimates).reduce((s,e)=>s+e.n,0);const k=g.cls;a.byClass[k]=(a.byClass[k]??0)+1}
 return a
}
