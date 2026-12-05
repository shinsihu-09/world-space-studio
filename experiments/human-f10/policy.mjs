import {rankKey,finishCohort} from '../human-h11/cohort.mjs';
import {rankH07,updateH07,validateH07} from '../human-h07/cognition.mjs';
// F10 isolated cognitive policy; not calibrated physiology or approved shared API.
export const STEP=60000000n, SCHEMA='ws-h-f10-policy-v1';
const check=(v,c)=>{if(!v)throw Error('H_F10_'+c);};
const finite=(v)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const tick=(x)=>typeof x==='string'&&/^(0|[1-9][0-9]*)$/.test(x)&&x.length<=20&&BigInt(x)%STEP===0n;
const id=(x)=>typeof x==='string'&&x.length>0&&x.length<=128;
const clamp=x=>Math.max(0,Math.min(1,x));
const compare=(a,b)=>a<b?-1:a>b?1:0;
const actions=['drink','eat','rest','work','seekWater','seekFood','shelter','observe','move','study'];
export function migrateVillageObservation(snapshot){
 const v=snapshot?.economy;
 check(id(snapshot?.worldId)&&Number.isSafeInteger(snapshot.revision)&&snapshot.revision>=0&&tick(snapshot.tick)&&v?.schema==='u05-village-candidate-v1'&&v.tick===snapshot.tick&&Array.isArray(v.people)&&v.people.length===10,'LEGACY');
 const people=v.people.map(p=>{
  const stock=v.inventory?.[p.id];
  check(id(p.id)&&id(p.cellId)&&typeof p.alive==='boolean'&&finite(p.hunger)&&finite(p.thirst)&&finite(stock?.water)&&finite(stock?.C),'LEGACY_PERSON');
  return {id:p.id,cellId:p.cellId,role:p.role,alive:p.alive,hunger:p.hunger,thirst:p.thirst,waterM3:stock.water,foodKgC:stock.C};
 });
 check(new Set(people.map(p=>p.id)).size===10,'LEGACY_IDS');
 return {schema:SCHEMA,worldId:snapshot.worldId,revision:snapshot.revision,tick:snapshot.tick,people,source:'read-only legacy U05 observation; original state unchanged'};
}
export function createCognition(legacy){
 check(legacy?.schema===SCHEMA&&id(legacy.worldId)&&tick(legacy.tick)&&Array.isArray(legacy.people)&&legacy.people.length>=1&&legacy.people.length<=2048,'SEED');
 const people=legacy.people.map(p=>{
  check(id(p.id)&&id(p.cellId)&&typeof p.alive==='boolean'&&finite(p.hunger)&&finite(p.thirst),'PERSON');
  return {id:p.id,alive:p.alive,hunger:clamp(p.hunger/180),thirst:clamp(p.thirst/120),fatigue:0,health:1,skill:0,memory:[]};
 }).sort((a,b)=>compare(a.id,b.id));
 check(new Set(people.map(p=>p.id)).size===people.length,'IDS');
 return {schema:SCHEMA,worldId:legacy.worldId,tick:legacy.tick,people,provenance:'illustrative dimensionless needs; no calibrated physiological meaning'};
}
function validate(s){
 check(s?.schema===SCHEMA&&id(s.worldId)&&tick(s.tick)&&Array.isArray(s.people)&&s.people.length>0&&s.people.length<=2048,'STATE');
 check(new Set(s.people.map(p=>p.id)).size===s.people.length,'IDS');
 if(s.h07)validateH07(s);
 for(const p of s.people)check(id(p.id)&&typeof p.alive==='boolean'&&['hunger','thirst','fatigue','health','skill'].every(k=>finite(p[k])&&p[k]<=1)&&Array.isArray(p.memory)&&p.memory.length<=16&&p.memory.every(m=>actions.includes(m.kind)&&typeof m.accepted==='boolean'&&tick(m.tick)),'STATE_PERSON');
}
export function propose(s,observation,cohortStats=null){
 validate(s);
 check(observation?.worldId===s.worldId&&observation.tick===s.tick&&Number.isSafeInteger(observation.revision)&&observation.revision>=0&&Array.isArray(observation.people)&&observation.people.length===s.people.length,'OBSERVATION');
 const byId=new Map(observation.people.map(o=>[o.id,o]));
 check(byId.size===s.people.length,'OBS_IDS');
 const intents=[],cache=s.h11Cohort?new Map():null;
 for(const p of [...s.people].sort((a,b)=>compare(a.id,b.id))){
  const o=byId.get(p.id);check(o&&id(o.cellId)&&[o.waterM3,o.foodKgC,o.localWaterM3,o.localFoodKgC,o.risk].every(x=>x===null||finite(x))&&(o.risk===null||o.risk<=1),'OBS_PERSON');
  if(!p.alive)continue;
  const recentFailure=k=>p.memory.slice(-4).filter(m=>m.kind===k&&!m.accepted).length*.15;
  let options=[];
  const offer=(kind,score,amount=0,unit=null)=>options.push({kind,score:score-recentFailure(kind),amount,unit});
  if(o.waterM3!==null&&o.waterM3>=.0001)offer('drink',2*p.thirst,.0001,'m3');
  if(o.foodKgC!==null&&o.foodKgC>=.0002)offer('eat',2*p.hunger,.0002,'kg_C');
  if(o.localWaterM3!==null&&o.localWaterM3>=.0001)offer('seekWater',1.5*p.thirst-.08,.0001,'m3');
  if(o.localFoodKgC!==null&&o.localFoodKgC>=.0002)offer('seekFood',1.5*p.hunger-.08,.0002,'kg_C');
  offer('rest',1.6*p.fatigue+.4*(1-p.health));
  if(o.risk!==null){offer('shelter',2.4*o.risk);if(observation.mode!=='h01'||o.ageDays>=6570)offer('work',.18+.2*p.skill-.8*o.risk);}
  if(observation.mode==='h01'){
   check(Number.isSafeInteger(o.ageDays)&&o.ageDays>=0&&typeof o.school==='boolean'&&(o.neighbor===null||(id(o.neighbor?.cellId)&&finite(o.neighbor.risk)&&o.neighbor.risk<=1)),'H01_OBS');
   if(o.school&&o.ageDays>=2190&&o.ageDays<6570)offer('study',.32+.15*(1-p.skill));
   if(o.neighbor&&o.risk!==null&&o.risk>o.neighbor.risk+.2)options.push({kind:'move',score:3*(o.risk-o.neighbor.risk)-recentFailure('move'),amount:1,unit:'edge',destination:o.neighbor.cellId});
  }
  offer('observe',o.risk===null||o.localWaterM3===null||o.localFoodKgC===null?.35:.03);
  if(s.h07){if(cache){const key=rankKey(p,o,s.h07.mode);let group=cache.get(key);if(!group){group={options:rankH07(p,o,s.h07.mode),ids:[]};cache.set(key,group);}group.ids.push(p.id);options=group.options.map(x=>({...x}));}else options=rankH07(p,o,s.h07.mode);}
  options.sort((a,b)=>b.score-a.score||compare(a.kind,b.kind));
  const {kind,amount,unit,destination}=options[0];
  intents.push({id:p.id+':'+s.tick,agentId:p.id,worldId:s.worldId,expectedRevision:observation.revision,tick:s.tick,cellId:o.cellId,kind,amount,unit,...(destination?{destination}:{}),alternatives:options});
 }
 if(cache&&cohortStats)for(const [key,g] of cache)cohortStats.set(key,g.ids);
 return intents;
}
// Receipts from isolated authority only. This function cannot mutate environmental pools.
export function applyReceipts(s,observation,receipts){
 const groups=new Map(),expected=propose(s,observation,groups),byId=new Map(receipts.map(r=>[r.id,r])),observed=new Map(observation.people.map(o=>[o.id,o]));
 check(receipts.length===expected.length&&byId.size===expected.length,'RECEIPT_COUNT');
 const result=structuredClone(s);result.tick=String(BigInt(s.tick)+STEP);
 const people=new Map(result.people.map(p=>[p.id,p]));
 for(const q of expected){
  const r=byId.get(q.id);
  check(r&&r.agentId===q.agentId&&r.kind===q.kind&&r.worldId===q.worldId&&r.expectedRevision===q.expectedRevision&&r.tick===q.tick&&typeof r.accepted==='boolean'&&finite(r.amount)&&r.unit===q.unit&&(r.accepted?r.amount===q.amount:r.amount===0)&&id(r.reason)&&(q.kind!=='move'||r.destination===q.destination),'RECEIPT');
  const p=people.get(q.agentId);
  if(s.h07){updateH07(p,observed.get(q.agentId),q,r,s.h07.mode,s.tick);p.memory=[...p.memory,{tick:s.tick,kind:q.kind,accepted:r.accepted}].slice(-16);continue;}
  p.hunger=clamp(p.hunger+.006);p.thirst=clamp(p.thirst+.01);p.fatigue=clamp(p.fatigue+.005);
  if(r.accepted){if(q.kind==='drink')p.thirst=clamp(p.thirst-.5);if(q.kind==='eat')p.hunger=clamp(p.hunger-.4);if(q.kind==='rest'||q.kind==='shelter')p.fatigue=clamp(p.fatigue-.2);if(q.kind==='work'){p.skill=clamp(p.skill+.01);p.fatigue=clamp(p.fatigue+.03);}if(q.kind==='study'){p.skill=clamp(p.skill+.005);p.fatigue=clamp(p.fatigue+.015);}if(q.kind==='move')p.fatigue=clamp(p.fatigue+.02);}
  p.health=clamp(p.health-((p.hunger>.9||p.thirst>.9)?.01:0));if(p.health===0)p.alive=false;
  p.memory=[...p.memory,{tick:s.tick,kind:q.kind,accepted:r.accepted}].slice(-16);
 }
 if(s.h11Cohort)finishCohort(s,result,groups,observation.revision+1);
 validate(result);return result;
}
