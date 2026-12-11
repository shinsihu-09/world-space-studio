import {addCarbon,validCarbon} from '../human-h11/carbon-precision.mjs';
import {initPerson,validateH07} from '../human-h07/cognition.mjs';
import {STEP,SCHEMA,createCognition,migrateVillageObservation,propose,applyReceipts} from '../human-f10/policy.mjs';
export const VERSION='ws-w04-life-v1';
const DAY=1440n*STEP,check=(v,c)=>{if(!v)throw Error('H01_'+c);},nn=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0,integer=x=>Number.isSafeInteger(x)&&x>=0,ident=x=>typeof x==='string'&&x.length>0&&x.length<=128,close=(a,b)=>Math.abs(a-b)<=1e-10;
// Optional compensated arithmetic for large regional water stores. The carry records rounding, not a new pool.
export function enableWaterPrecision(t){for(const s of t.sites){if(s.waterRoundoff===undefined)s.waterRoundoff=0;}return t;}
export function addSiteWater(s,delta){check(Number.isFinite(delta),'WATER_DELTA');if(s.waterRoundoff===undefined){s.waterM3+=delta;return;}if(delta===0)return;const plain=s.waterM3+delta;check(nn(plain),'WATER_TRANSFER');const y=delta-s.waterRoundoff,next=s.waterM3+y;if(plain===0||next<0){s.waterM3=plain;s.waterRoundoff=0;return;}s.waterRoundoff=(next-s.waterM3)-y;s.waterM3=next;}
const total=(a,k)=>a.reduce((s,p)=>s+p[k],0),cmp=(a,b)=>a<b?-1:a>b?1:0;
const counts=()=>({births:0,deaths:0,moves:0,studies:0,blocked:0,accepted:0,rejected:0});
function make(seed,{scarce=false,risk=false,blocked=false}={}){
 const cognition=createCognition(seed),n=seed.people.length;
 const people=seed.people.map((p,i)=>({id:p.id,cellId:i%2?'B':'A',household:'G'+Math.floor(i/2),ageDays:(i%5===4?10:25+i%12)*365,sex:i%2?'F':'M',waterM3:p.waterM3,foodKgC:p.foodKgC,educationMinutes:0,pregnancyDays:null,legacyCellId:p.cellId}));
 // Illustrative already-pregnant household member, due after one simulated day.
 const mother=people.find(p=>p.sex==='F'&&p.ageDays>=6570&&cognition.people.find(x=>x.id===p.id).alive);
 if(mother)mother.pregnancyDays=279;
 const budget=scarce?{waterM3:.0005,foodKgC:.001}:{waterM3:n*.02,foodKgC:n*.025};
 const sites=[{id:'A',waterM3:budget.waterM3/2,foodKgC:budget.foodKgC/2,risk:risk?.95:0,school:true},{id:'B',waterM3:budget.waterM3/2,foodKgC:budget.foodKgC/2,risk:0,school:true}];
 const t={schema:VERSION,source:'synthetic finite stocks; illustrative physiology, age, gestation and education; no native earth mutation',cognition,revision:0,startTick:seed.tick,people,sites,blocked,initial:{population:cognition.people.filter(p=>p.alive).length,waterM3:budget.waterM3+total(people,'waterM3'),foodKgC:budget.foodKgC+total(people,'foodKgC')},consumed:{waterM3:0,foodKgC:0},counts:counts(),birthSerial:0,history:[],last:[],events:[]};
 return validate(t);
}
export function createLife(n,options={}){
 check([10,100,1000].includes(n),'COUNT');
 const people=Array.from({length:n},(_,i)=>({id:'H'+(i+1),cellId:'synthetic',alive:true,hunger:(i%5)*40,thirst:(i%7)*20,waterM3:0,foodKgC:0}));
 return make({schema:SCHEMA,worldId:'h01-'+n+'-'+(options.scarce?'scarce':'normal')+(options.risk?'-risk':'')+(options.blocked?'-blocked':''),tick:'0',people},options);
}
export function migrateLegacy(snapshot){return make(migrateVillageObservation(snapshot));}
export function metrics(t){
 const living=t.cognition.people.filter(p=>p.alive),alive=new Set(living.map(p=>p.id)),n=living.length;
 const regional=Object.fromEntries(t.sites.map(s=>[s.id,t.people.filter(p=>p.cellId===s.id&&alive.has(p.id)).length]));
 return {tick:t.cognition.tick,population:n,households:new Set(t.people.filter(p=>alive.has(p.id)).map(p=>p.household)).size,regional,meanHunger:n?total(living,'hunger')/n:null,meanThirst:n?total(living,'thirst')/n:null,waterM3:total(t.sites,'waterM3'),foodKgC:total(t.sites,'foodKgC'),residual:{population:n-(t.initial.population+t.counts.births-t.counts.deaths),water:total(t.sites,'waterM3')+total(t.people,'waterM3')+t.consumed.waterM3-t.initial.waterM3-(t.waterBoundary?.waterM3??0),food:total(t.sites,'foodKgC')+total(t.people,'foodKgC')+t.consumed.foodKgC-t.initial.foodKgC-(t.marketBoundary?.inKgC??0)+(t.marketBoundary?.outKgC??0)},...t.counts};
}
export function validate(t){
 check(t?.schema===VERSION&&t.cognition?.schema===SCHEMA&&ident(t.cognition.worldId)&&typeof t.cognition.tick==='string'&&/^\d+$/.test(t.cognition.tick)&&typeof t.startTick==='string'&&/^\d+$/.test(t.startTick)&&BigInt(t.cognition.tick)===BigInt(t.startTick)+BigInt(t.revision)*STEP&&integer(t.revision),'CLOCK');
 check(Array.isArray(t.people)&&t.people.length>=1&&t.people.length<=2048&&Array.isArray(t.cognition.people)&&t.cognition.people.length===t.people.length&&t.sites?.length===2&&t.sites[0].id==='A'&&t.sites[1].id==='B'&&typeof t.blocked==='boolean','SHAPE');
 const ids=new Set(t.people.map(p=>p.id)),cids=new Set(t.cognition.people.map(p=>p.id));
 check(ids.size===t.people.length&&cids.size===ids.size&&[...ids].every(x=>cids.has(x)),'IDS');
 for(const p of t.people)check(ident(p.id)&&ident(p.household)&&['A','B'].includes(p.cellId)&&integer(p.ageDays)&&['M','F'].includes(p.sex)&&nn(p.waterM3)&&nn(p.foodKgC)&&integer(p.educationMinutes)&&(p.pregnancyDays===null||(p.sex==='F'&&integer(p.pregnancyDays)&&p.pregnancyDays<280)),'PERSON');
 for(const p of t.cognition.people)check(typeof p.alive==='boolean'&&['hunger','thirst','fatigue','health','skill'].every(k=>nn(p[k])&&p[k]<=1)&&Array.isArray(p.memory)&&p.memory.length<=16&&p.memory.every(m=>typeof m.tick==='string'&&/^\d+$/.test(m.tick)&&BigInt(m.tick)<BigInt(t.cognition.tick)&&typeof m.accepted==='boolean'&&['drink','eat','rest','work','seekWater','seekFood','shelter','observe','move','study'].includes(m.kind)),'COGNITION');
 if(t.cognition.h07)validateH07(t.cognition);
 for(const s of t.sites)check(nn(s.waterM3)&&(s.waterRoundoff===undefined||(Number.isFinite(s.waterRoundoff)&&Math.abs(s.waterRoundoff)<=Number.EPSILON*Math.max(1,s.waterM3)))&&nn(s.foodKgC)&&validCarbon(s,['foodKgC'])&&nn(s.risk)&&s.risk<=1&&typeof s.school==='boolean','SITE');
 check(integer(t.initial?.population)&&nn(t.initial?.waterM3)&&nn(t.initial?.foodKgC)&&nn(t.consumed?.waterM3)&&nn(t.consumed?.foodKgC)&&validCarbon(t.consumed,['foodKgC'])&&Object.keys(counts()).every(k=>integer(t.counts?.[k]))&&integer(t.birthSerial)&&Array.isArray(t.history)&&t.history.length<=2160&&Array.isArray(t.last)&&t.last.length<=2048&&Array.isArray(t.events)&&t.events.length<=256,'LEDGER');
 if(t.historyStride!==undefined)check([60,1440].includes(t.historyStride),'HISTORY_STRIDE');
 if(t.waterBoundary!==undefined)check(nn(t.waterBoundary.waterM3)&&(t.waterBoundary.waterRoundoff===undefined||Number.isFinite(t.waterBoundary.waterRoundoff)),'WATER_BOUNDARY');
 if(t.marketBoundary!==undefined)check(nn(t.marketBoundary.inKgC)&&nn(t.marketBoundary.outKgC),'MARKET_BOUNDARY');
 const m=metrics(t);check(m.residual.population===0&&Object.values(m.regional).reduce((a,b)=>a+b,0)===m.population&&close(m.residual.water,0)&&close(m.residual.food,0),'BALANCE');return t;
}
export function advanceLife(previous,market=null){
 validate(previous);const t=structuredClone(previous),s=t.cognition,byId=new Map(t.people.map(p=>[p.id,p])),sites=new Map(t.sites.map(p=>[p.id,p]));
 const observation={mode:'h01',worldId:s.worldId,tick:s.tick,revision:t.revision,people:t.people.map(p=>{const a=sites.get(p.cellId),b=t.sites.find(x=>x.id!==a.id);return {id:p.id,cellId:p.cellId,ageDays:p.ageDays,school:a.school,waterM3:p.waterM3,foodKgC:p.foodKgC,localWaterM3:a.waterM3,localFoodKgC:a.foodKgC,risk:a.risk,neighbor:{cellId:b.id,risk:b.risk},...(s.h07&&market?.observe?market.observe(p,a):{})};})};
 const intents=propose(s,observation),event=[];
 // Deterministic rotating order avoids fixed identifier precedence.
 const ordered=intents.length?[...intents.slice(t.revision%intents.length),...intents.slice(0,t.revision%intents.length)]:[];
 const receipts=ordered.map(q=>{
  const p=byId.get(q.agentId),a=sites.get(p.cellId);let accepted=true,reason='accepted';
  if(q.kind==='seekWater'||q.kind==='seekFood'){
   const k=q.kind==='seekWater'?'waterM3':'foodKgC';accepted=a[k]>=q.amount;if(q.kind==='seekFood'&&market){const result=market.buy(q,p,a);accepted=result.accepted;if(!accepted)reason=result.reason;}if(q.kind==='seekWater'&&accepted&&market?.access&&!market.access(q,p,a)){accepted=false;reason='service_capacity';}if(accepted){if(k==='waterM3')addSiteWater(a,-q.amount);else addCarbon(a,k,-q.amount);p[k]+=q.amount;}
  }else if(q.kind==='drink'||q.kind==='eat'){
   const k=q.kind==='drink'?'waterM3':'foodKgC';accepted=p[k]>=q.amount;if(accepted){p[k]-=q.amount;if(k==='foodKgC')addCarbon(t.consumed,k,q.amount);else addSiteWater(t.consumed,q.amount);}
  }else if(q.kind==='move'){
   accepted=!t.blocked&&sites.has(q.destination)&&q.destination!==p.cellId&&(!market?.move||market.move(q,p,a));
   if(accepted){const from=p.cellId;p.cellId=q.destination;t.counts.moves++;event.push({kind:'move',id:p.id,from,to:p.cellId});}
   else {reason='route_blocked';t.counts.blocked++;}
  }else if(q.kind==='study'){accepted=a.school&&p.ageDays>=2190&&p.ageDays<6570;if(accepted&&market?.access&&!market.access(q,p,a)){accepted=false;reason='service_capacity';}if(accepted){p.educationMinutes++;t.counts.studies++;}}
  if(q.kind==='shelter'&&market?.shelter&&!market.shelter(q,p,a,t)){accepted=false;reason='housing_capacity';}
  if(q.kind==='work'&&market){const result=market.work(q,p,a,t);accepted=result.accepted;if(!accepted)reason=result.reason;}
  if(!accepted&&reason==='accepted')reason='insufficient_stock_or_access';
  t.counts[accepted?'accepted':'rejected']++;
  return {...q,accepted,amount:accepted?q.amount:0,reason};
 });
 t.cognition=applyReceipts(s,observation,receipts);t.revision++;
 const old=new Map(s.people.map(p=>[p.id,p])),live=new Map(t.cognition.people.map(p=>[p.id,p]));
 for(const p of t.cognition.people)if(old.get(p.id).alive&&!p.alive){t.counts.deaths++;byId.get(p.id).pregnancyDays=null;event.push({kind:'death',id:p.id,...(p.h07?{cause:p.h07.deathCause}: {})});}
 if(BigInt(t.cognition.tick)-BigInt(t.startTick)>0n&&(BigInt(t.cognition.tick)-BigInt(t.startTick))%DAY===0n){
  for(const p of [...t.people])if(live.get(p.id).alive){
   p.ageDays++;
   if(p.pregnancyDays!==null){
    p.pregnancyDays++;
    if(p.pregnancyDays>=280&&t.people.length<2048){
     const id='BORN-'+(++t.birthSerial);check(!byId.has(id),'BIRTH_ID');
     t.people.push({id,cellId:p.cellId,household:p.household,ageDays:0,sex:t.birthSerial%2?'F':'M',waterM3:0,foodKgC:0,educationMinutes:0,pregnancyDays:null,legacyCellId:null});
     const newborn={id,alive:true,hunger:.1,thirst:.1,fatigue:0,health:1,skill:0,memory:[]};if(s.h07)initPerson(newborn,0);t.cognition.people.push(newborn);t.counts.births++;p.pregnancyDays=null;event.push({kind:'birth',id,parent:p.id,household:p.household});
    }else if(p.pregnancyDays>=280)p.pregnancyDays=279;
   }else if(p.sex==='F'&&p.ageDays>=18*365&&p.ageDays<40*365&&live.get(p.id).health>.8&&sites.get(p.cellId).foodKgC>.01&&t.people.some(q=>q.household===p.household&&q.sex==='M'&&q.ageDays>=6570&&live.get(q.id)?.alive)&&((t.revision/1440+t.people.indexOf(p))%365===0)){p.pregnancyDays=0;event.push({kind:'pregnancy',id:p.id});}
  }
 }
 t.last=receipts;t.events=[...t.events,...event.map(e=>({...e,tick:t.cognition.tick}))].slice(-256);
 if(t.revision%(t.historyStride??60)===0)t.history=[...t.history,metrics(t)].slice(-2160);
 return validate(t);
}
export function serialize(t){return JSON.stringify(validate(t));}
export function restore(raw){check(typeof raw==='string'&&raw.length<=20000000,'SAVE_SIZE');return validate(JSON.parse(raw));}
