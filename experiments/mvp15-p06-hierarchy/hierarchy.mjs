// Isolated B007 synthetic-range execution. Not a migration or replacement for P03.
// Each interval represents identical per-member state. Splits preserve exact state, not averages.
import {createHash} from 'node:crypto';
export const SCHEMA='ws-p06-synthetic-execution-v1';
const F=['wallet','deposit','food','water'],H=8,MAX_GROUPS=120000,MAX_DETAIL=128,MAX_BYTES=64*1024*1024;
const ok=(x,k)=>{if(!x)throw Error('P06_HIER_'+k)},nat=x=>Number.isSafeInteger(x)&&x>=0;
const add=(a,b)=>{const n=a+b;ok(nat(n),'OVERFLOW');return n},mul=(a,b)=>{const n=a*b;ok(nat(n),'OVERFLOW');return n};
const hash=x=>createHash('sha256').update(x).digest('hex'),copy=structuredClone;
const clamp=x=>Math.max(0,Math.min(1000,x)),size=g=>g.end-g.start;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const counters=()=>({drink:0,eat:0,buyWater:0,buyFood:0,work:0,rest:0,move:0,denied:0,birth:0,death:0,plans:0,consumedWater:0,consumedFood:0});
const assets=()=>Object.fromEntries(F.map(f=>[f,0]));
const mode=g=>g.pinned?'detailed':size(g)===1?'light':'group';
function one(g,id){return {...copy(g),start:id,end:id+1}}
function totals(s){
 const a={...s.estate};let live=0;
 for(const g of s.groups){live=add(live,size(g));for(const f of F)a[f]=add(a[f],mul(size(g),g[f]))}
 for(const r of s.regions){a.wallet=add(a.wallet,r.cash);a.food=add(a.food,r.food);a.water=add(a.water,r.water)}
 a.food=add(a.food,s.counts.consumedFood);a.water=add(a.water,s.counts.consumedWater);
 return {a,live};
}
const groupKeys='age,deposit,end,food,health,history,hunger,income,nextPlan,pinned,plan,region,skill,start,thirst,wallet,water';
function goodGroup(g,s){ok(Object.keys(g).sort().join(',')===groupKeys&&nat(g.start)&&nat(g.end)&&g.end>g.start&&g.end<=s.nextId&&nat(g.region)&&g.region<s.regions.length&&[g.age,g.skill,g.income,g.nextPlan].every(nat)&&['work','rest','move'].includes(g.plan)&&[g.health,g.hunger,g.thirst].every(v=>nat(v)&&v<=1000)&&F.every(f=>nat(g[f]))&&typeof g.pinned==='boolean'&&(!g.pinned||size(g)===1)&&Array.isArray(g.history)&&g.history.length<=H&&g.history.every((e,i)=>Array.isArray(e)&&e.length===3&&nat(e[0])&&e[0]<=s.tick&&(i===0||g.history[i-1][0]<e[0])&&Object.hasOwn(counters(),e[1])&&typeof e[2]==='boolean'),'GROUP')}
function checkEvents(s){let last=-1;for(const e of s.events){ok(nat(e.tick)&&e.tick>s.tick&&e.tick>=last&&['shock','focus','release','birth'].includes(e.kind),'EVENT');last=e.tick;if(e.kind==='shock')ok(nat(e.region)&&e.region<s.regions.length&&nat(e.risk)&&e.risk<=1000,'SHOCK');else if(e.kind==='birth')ok(nat(e.region)&&e.region<s.regions.length,'BIRTH');else ok(nat(e.id)&&e.id<s.nextId,'FOCUS')}}
export function validate(s){
 ok(s?.schema===SCHEMA&&typeof s.worldId==='string'&&s.worldId.startsWith('p06-research:')&&nat(s.tick)&&nat(s.nextId)&&nat(s.initialPopulation)&&Array.isArray(s.groups)&&s.groups.length<=MAX_GROUPS&&Array.isArray(s.regions)&&s.regions.length===100&&Array.isArray(s.archive)&&s.archive.length<=MAX_GROUPS&&Array.isArray(s.events)&&s.events.length<=1024,'STATE');
 for(const r of s.regions)ok(['cash','water','food','risk'].every(k=>nat(r[k]))&&r.risk<=1000,'REGION');
 ok(F.every(f=>nat(s.initialAssets[f])&&nat(s.estate[f]))&&Object.keys(counters()).every(k=>nat(s.counts[k])),'LEDGER');
 let last=0,pins=0;for(const g of s.groups){goodGroup(g,s);ok(g.start>=last&&g.health>0,'LIVE_INTERVAL');last=g.end;pins+=Number(g.pinned)}
 ok(pins<=MAX_DETAIL,'DETAIL_LIMIT');
 let dead=0;const spans=s.groups.map(g=>[g.start,g.end]);
 for(const g of s.archive){goodGroup(g,s);ok(g.health===0,'ARCHIVE');dead=add(dead,size(g));spans.push([g.start,g.end])}
 spans.sort((a,b)=>a[0]-b[0]);let end=0;for(const [a,b] of spans){ok(a===end,'ID_COVERAGE');end=b}ok(end===s.nextId,'ID_COVERAGE');
 const {a,live}=totals(s);ok(dead===s.counts.death&&live===s.initialPopulation+s.counts.birth-s.counts.death&&s.nextId===s.initialPopulation+s.counts.birth&&F.every(f=>a[f]===s.initialAssets[f]),'CONSERVATION');checkEvents(s);return s;
}
// B007 opening is the only import here. Reject nonuniform/previously mutated groups.
export function opening(base,events=[]){
 ok(base?.schema==='ws-p05-isolated-v0.1'&&base.revision===0&&base.births===0&&base.deaths===0&&base.relations.length===0&&Object.values(base.estate).every(x=>x===0),'B007_OPENING_ONLY');
 const groups=base.groups.map(g=>{
  const n=g.end-g.start;ok(n>0&&['exact','synthetic'].includes(g.kind)&&['wallet','deposit','foodMgC','waterMl'].every(f=>nat(g[f])&&g[f]%n===0)&&(g.kind==='exact'?n===1&&eq(g.history,['opening']):g.history.length===0),'B007_NONUNIFORM');
  return {start:g.start,end:g.end,region:g.region,age:g.age,skill:g.skill,income:g.income,wallet:g.wallet/n,deposit:g.deposit/n,food:g.foodMgC/n,water:g.waterMl/n,health:700+g.health*100,hunger:0,thirst:0,plan:'work',nextPlan:1,pinned:g.kind==='exact',history:[]};
 });
 const regionN=Array(100).fill(0);for(const g of groups)regionN[g.region]+=size(g);
 // Explicit research-only opening regional treasury and stock, including empty regions for migration.
 const regions=regionN.map(n=>({cash:mul(n+1,4000),food:mul(n+1,4000),water:mul(n+1,4000),risk:0}));
 const s={schema:SCHEMA,worldId:'p06-research:'+base.worldId,tick:0,nextId:base.nextId,initialPopulation:base.initialPopulation,initialAssets:assets(),estate:assets(),counts:counters(),regions,groups,archive:[],events:copy(events).sort((a,b)=>a.tick-b.tick)};
 s.initialAssets=totals(s).a;return validate(s);
}
function locate(groups,id){let lo=0,hi=groups.length;while(lo<hi){const m=(lo+hi)>>1;if(groups[m].end<=id)lo=m+1;else hi=m}return groups[lo]?.start<=id?lo:-1}
function focus(s,id,pinned){const i=locate(s.groups,id);if(i<0)return;const g=s.groups[i],parts=[];if(g.start<id)parts.push({...g,end:id});parts.push({...one(g,id),pinned});if(id+1<g.end)parts.push({...g,start:id+1});s.groups.splice(i,1,...parts)}
function applyEvents(s,t){
 while(s.events[0]?.tick===t){const e=s.events.shift();if(e.kind==='shock')s.regions[e.region].risk=e.risk;
 else if(e.kind==='focus'||e.kind==='release')focus(s,e.id,e.kind==='focus');
 else{s.groups.push({start:s.nextId,end:s.nextId+1,region:e.region,age:0,skill:0,income:0,wallet:0,deposit:0,food:0,water:0,health:1000,hunger:0,thirst:0,plan:'rest',nextPlan:t,pinned:false,history:[]});s.nextId++;s.counts.birth++}}
}
function action(g,r,t,c){
 // Slower planning every 60 minutes; immediate physiological and hazard overrides.
 if(t>=g.nextPlan){g.plan=g.age===0?'rest':g.health<500?'rest':'work';g.nextPlan=t+60;c.plans=add(c.plans,size(g))}
 if(r.risk>=700)return 'move';
 if(g.thirst>=4&&g.water>=1)return 'drink';
 if(g.thirst>=4&&g.water===0&&g.wallet>=1)return 'buyWater';
 if(g.hunger>=6&&g.food>=1)return 'eat';
 if(g.hunger>=6&&g.food===0&&g.wallet>=1)return 'buyFood';
 return g.plan==='work'?'work':'rest';
}
function allowed(g,r,a){const n=size(g);if(a==='buyWater')return Math.min(n,r.water);if(a==='buyFood')return Math.min(n,r.food);if(a==='work')return Math.min(n,r.cash);return n}
function applyAction(g,r,a,accepted,t,s){
 const n=size(g);s.counts[a]=add(s.counts[a],n);if(!accepted)s.counts.denied=add(s.counts.denied,n);
 g.thirst=clamp(g.thirst+1);g.hunger=clamp(g.hunger+1);
 if(accepted){
  if(a==='drink'){g.water--;g.thirst=Math.max(0,g.thirst-5);s.counts.consumedWater=add(s.counts.consumedWater,n)}
  else if(a==='eat'){g.food--;g.hunger=Math.max(0,g.hunger-7);s.counts.consumedFood=add(s.counts.consumedFood,n)}
  else if(a==='buyWater'){g.wallet--;g.water++;r.cash=add(r.cash,n);r.water-=n}
  else if(a==='buyFood'){g.wallet--;g.food++;r.cash=add(r.cash,n);r.food-=n}
  else if(a==='work'){g.wallet++;r.cash-=n}
  else if(a==='move'){g.region=(g.region+1)%s.regions.length;g.nextPlan=t+1}
 }
 g.health=clamp(g.health-(g.thirst>20?10:0)-(g.hunger>30?5:0)+(accepted&&a==='rest'&&g.thirst<=20&&g.hunger<=30?1:0));
 g.history=[...g.history,[t,a,accepted]].slice(-H);
 if(!g.health){s.counts.death=add(s.counts.death,n);for(const f of F)s.estate[f]=add(s.estate[f],mul(n,g[f]));s.archive.push(g);return false}return true;
}
function merge(groups){
 const out=[];for(const g of groups){const prev=out.at(-1);
  if(prev&&prev.end===g.start&&!prev.pinned&&!g.pinned){const {start:a,end:b,...x}=prev,{start:c,end:d,...y}=g;if(eq(x,y)){prev.end=g.end;continue}}
  out.push(g);
 }return out;
}
export function step(previous,expectedTick,fail=false){
 ok(expectedTick===previous.tick,'STALE');const s=copy(previous),t=add(s.tick,1);applyEvents(s,t);const next=[];let calls=0,shared=0,splits=0;
 for(const g of s.groups){
  const r=s.regions[g.region],a=action(g,r,t,s.counts),n=allowed(g,r,a);calls++;shared+=size(g)-1;
  if(n>0){const q={...g,end:g.start+n};if(applyAction(q,r,a,true,t,s))next.push(q)}
  if(n<size(g)){const q={...g,start:g.start+n};if(n>0)splits++;if(applyAction(q,r,a,false,t,s))next.push(q)}
 }
 s.groups=merge(next);s.tick=t;
 if(fail)throw Error('P06_HIER_INJECTED');
 validate(s);return {state:s,metrics:{calls,shared,splits,intervals:s.groups.length}};
}
export function summary(s){
 const modes={detailed:0,light:0,group:0};for(const g of s.groups)modes[mode(g)]+=size(g);
 return {worldId:s.worldId,tick:s.tick,tickUs:String(BigInt(s.tick)*60000000n),population:totals(s).live,modes,intervals:s.groups.length,archiveIntervals:s.archive.length,counts:{...s.counts},assets:totals(s).a,scope:'B007 synthetic research; not native P03'};
}
export function person(s,id){ok(nat(id),'ID');const i=locate(s.groups,id);if(i>=0){const g=s.groups[i];return {...one(g,id),mode:mode(g),source:'synthetic interval; not native biography',alive:true}}const g=s.archive.find(q=>q.start<=id&&id<q.end);return g?{...one(g,id),mode:'archived',source:'synthetic interval; not native biography',alive:false}:null}
export function save(s){validate(s);const payload=JSON.stringify(s),raw=JSON.stringify({schema:SCHEMA,payload,sha256:hash(payload)});ok(Buffer.byteLength(raw)<=MAX_BYTES,'SAVE_LIMIT');return raw}
export function restore(raw){ok(typeof raw==='string'&&Buffer.byteLength(raw)<=MAX_BYTES,'SAVE_LIMIT');const x=JSON.parse(raw);ok(x.schema===SCHEMA&&typeof x.payload==='string'&&hash(x.payload)===x.sha256,'HASH');return validate(JSON.parse(x.payload))}
