// MVP-10: opt-in toy human agents, not calibrated human physiology.
// Two abstract sites in the same synthetic region; water and food consumed
// return immediately to atmosphere/available nutrients (no body stock).
import {validateFoodWeb} from './food-web.js';
import {transferStock} from './environment.js';
const DT=60000000n, sites=['land','river'], schema='mvp-humans-v1';
const check=(v,c)=>{if(!v)throw Error('MVP_HUMAN_'+c);};
const nn=v=>Number.isFinite(v)&&v>=0;
const close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const total=o=>Object.values(o).reduce((a,b)=>a+b,0);
const tick=t=>typeof t==='bigint'&&t>=0n&&t%DT===0n;
export function validateHumans(h,t,max=10){
 check(h?.schema===schema&&tick(t)&&h.tick===String(t)&&Array.isArray(h.people)&&h.people.length>=1&&h.people.length<=max,'STATE');
 check(h.people.every((p,i)=>p.id==='H'+(i+1)&&sites.includes(p.location)&&typeof p.alive==='boolean'&&Number.isSafeInteger(p.thirst)&&p.thirst>=0&&Number.isSafeInteger(p.hunger)&&p.hunger>=0),'PEOPLE');
 check(Array.isArray(h.outcomes)&&h.outcomes.length<=(max===30?120:20)&&h.outcomes.every(o=>typeof o.id==='string'&&o.tick===h.tick&&typeof o.accepted==='boolean'&&typeof o.reason==='string'),'OUTCOMES');
 return h;
}
export function createHumans(count,t=0n,max=10){
 check(Number.isInteger(count)&&count>=1&&count<=max,'COUNT');
 return validateHumans({schema,tick:String(t),people:Array.from({length:count},(_,i)=>({id:'H'+(i+1),location:i%2?'river':'land',thirst:3,hunger:3,alive:true})),outcomes:[]},t,max);
}
export function observeHumans(world,h,max=10){
 validateHumans(h,world.ticks,max);
 return {tick:h.tick,people:structuredClone(h.people),resources:{waterM3:{...world.food.bgc.heat.planet.water},plantKgC:validateFoodWeb(world.food).C.plant},outcomes:structuredClone(h.outcomes)};
}
export function proposeActions(observation){
 return observation.people.filter(p=>p.alive).map(p=>{
  const thirsty=p.thirst>=3, hungry=p.hunger>=3;
  let kind,unit,amount,source;
  if(thirsty&&p.location==='river'){kind='drink';unit='m3';amount=.0001;source='river';}
  else if(thirsty&&p.location==='land'){kind='move';unit='edge';amount=1;source='river';}
  else if(hungry&&p.location==='land'){kind='eat';unit='kg_C';amount=.0001;source='plant';}
  else if(hungry){kind='move';unit='edge';amount=1;source='land';}
  else return null;
  return {id:p.id+':'+observation.tick,agentId:p.id,tick:observation.tick,location:p.location,kind,unit,amount,source};
 }).filter(Boolean);
}
// Only the manager calls this after an accepted nature interval; proposals
// are evaluated against the previous observation, current resource ownership,
// and the current tick. No caller-provided state mutations are accepted.
export function applyAtTick(previous,nature,h,requests){
 validateHumans(h,previous.ticks);
 check(nature.ticks===previous.ticks+DT&&Array.isArray(requests)&&requests.length<=20,'INTERVAL');
 const people=structuredClone(h.people),outcomes=[],seen=new Set(),acted=new Set();
 const f=nature.food,b=f.bgc,heat=b.heat,planet=heat.planet;
 let water={...planet.water}; const stocks=validateFoodWeb(f);
 const w0=total(water),e0=Object.fromEntries(['C','N','P'].map(k=>[k,total(stocks[k])]));
 const postings=[];
 for(const p of people)if(p.alive){p.thirst++;p.hunger++;}
 for(const q of requests){
   const id=typeof q?.id==='string'?q.id.slice(0,100):'invalid';
   const p=people.find(x=>x.id===q?.agentId);
   let reason='accepted';
   if(seen.has(id))reason='duplicate';
   else if(!p||!p.alive)reason='agent';
   else if(q.tick!==h.tick)reason='stale_tick';
   else if(id!==p.id+':'+h.tick)reason='request_id';
   else if(acted.has(p.id))reason='already_acted';
   else if(q.location!==p.location)reason='location';
   else if(!nn(q.amount)||q.amount<=0)reason='amount';
   else if(q.kind==='move'){
     if(q.unit!=='edge'||q.amount!==1)reason='unit_or_amount';
     else if(!sites.includes(q.source)||q.source===p.location)reason='destination';
     else p.location=q.source;
   }else if(q.kind==='drink'){
     if(q.unit!=='m3'||q.amount>.0001)reason='unit_or_amount';
     else if(p.location!=='river'||q.source!=='river')reason='ownership';
     else if(water.river<q.amount)reason='insufficient_water';
     else {water=transferStock(water,{from:'river',to:'atmosphere',amount:q.amount,unit:'m3'},'m3');postings.push({kind:'humanDrink',from:'river',to:'atmosphere',amount:q.amount,unit:'m3'});p.thirst=0;}
   }else if(q.kind==='eat'){
     if(q.unit!=='kg_C'||q.amount>.0001)reason='unit_or_amount';
     else if(p.location!=='land'||q.source!=='plant')reason='ownership';
     else if(stocks.C.plant<q.amount)reason='insufficient_food';
     else {
       const fraction=q.amount/stocks.C.plant;
       for(const k of ['C','N','P']){
         const to=k==='C'?'atmosphere':'available',amount=k==='C'?q.amount:stocks[k].plant*fraction,unit='kg_'+k;
         stocks[k]=transferStock(stocks[k],{from:'plant',to,amount,unit},unit);
         postings.push({kind:'humanEat',element:k,from:'plant',to,amount,unit});
       }
       p.hunger=0;
     }
   }else reason='action';
   seen.add(id);
   if(reason==='accepted')acted.add(p.id);
   outcomes.push({id,tick:String(nature.ticks),agentId:p?.id??null,kind:typeof q?.kind==='string'?q.kind.slice(0,30):'invalid',accepted:reason==='accepted',reason,amount:reason==='accepted'?q.amount:0,unit:reason==='accepted'?q.unit:null,location:p?.location??null});
 }
 for(const p of people)if(p.thirst>=1440||p.hunger>=10080)p.alive=false;
 const nextBgc={...b,heat:{...heat,planet:{...planet,water,carbon:{plant:stocks.C.plant,atmosphere:stocks.C.atmosphere}}},nitrogen:{...b.nitrogen,plant:stocks.N.plant,available:stocks.N.available},phosphorus:{...b.phosphorus,plant:stocks.P.plant,available:stocks.P.available}};
 const nextFood={...f,bgc:nextBgc},verified=validateFoodWeb(nextFood);
 check(close(total(water),w0),'WATER_BALANCE');
 for(const k of ['C','N','P'])check(close(total(verified[k]),e0[k]),'ELEMENT_BALANCE');
 const humans=validateHumans({schema,tick:String(nature.ticks),people,outcomes},nature.ticks);
 return {state:{...nature,food:nextFood},humans,ledger:{postings,waterResidualM3:total(water)-w0,residualKg:Object.fromEntries(['C','N','P'].map(k=>[k,total(verified[k])-e0[k]]))}};
}
