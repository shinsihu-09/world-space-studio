import {SCHEMA,createCognition,propose,applyReceipts} from './policy.mjs';
// Explicit synthetic local authority. Not integrated with native earth or operational saves.
export function createTrial(count,scarce=false){
 if(![10,100].includes(count))throw Error('H_TRIAL_COUNT');
 const people=Array.from({length:count},(_,i)=>({id:'H'+(i+1),alive:true,cellId:'synthetic-cell',hunger:(i%5)*40,thirst:(i%7)*20,waterM3:0,foodKgC:0}));
 const s=createCognition({schema:SCHEMA,worldId:'h-f10-synthetic-'+count+(scarce?'-scarce':''),tick:'0',people});
 return {cognition:s,revision:0,people,waterM3:scarce?.0005:.1,foodKgC:scarce?.001:.2,consumedWaterM3:0,consumedFoodKgC:0,scarce,history:[],last:[]};
}
export function advanceTrial(previous){
 const t=structuredClone(previous),s=t.cognition;
 const observation={worldId:s.worldId,tick:s.tick,revision:t.revision,people:t.people.map(p=>({id:p.id,cellId:p.cellId,waterM3:p.waterM3,foodKgC:p.foodKgC,localWaterM3:t.waterM3,localFoodKgC:t.foodKgC,risk:0}))};
 const intents=propose(s,observation),people=new Map(t.people.map(p=>[p.id,p]));
 const receipts=intents.map(q=>{
  let accepted=true;const p=people.get(q.agentId);
  if(q.kind==='seekWater'){accepted=t.waterM3>=q.amount;if(accepted){t.waterM3-=q.amount;p.waterM3+=q.amount;}}
  if(q.kind==='seekFood'){accepted=t.foodKgC>=q.amount;if(accepted){t.foodKgC-=q.amount;p.foodKgC+=q.amount;}}
  if(q.kind==='drink'){accepted=p.waterM3>=q.amount;if(accepted){p.waterM3-=q.amount;t.consumedWaterM3+=q.amount;}}
  if(q.kind==='eat'){accepted=p.foodKgC>=q.amount;if(accepted){p.foodKgC-=q.amount;t.consumedFoodKgC+=q.amount;}}
  return {...q,accepted,amount:accepted?q.amount:0,reason:accepted?'synthetic_authority_accepted':'insufficient_stock'};
 });
 t.cognition=applyReceipts(s,observation,receipts);t.revision++;
 const sum=k=>t.people.reduce((a,p)=>a+p[k],0);
 const residual={water:t.waterM3+sum('waterM3')+t.consumedWaterM3-(t.scarce?.0005:.1),food:t.foodKgC+sum('foodKgC')+t.consumedFoodKgC-(t.scarce?.001:.2)};
 if(Math.abs(residual.water)>1e-10||Math.abs(residual.food)>1e-10||[t.waterM3,t.foodKgC,...t.people.flatMap(p=>[p.waterM3,p.foodKgC])].some(x=>!Number.isFinite(x)||x<0))throw Error('H_TRIAL_BALANCE');
 t.last=receipts;t.history=[...t.history,{tick:t.cognition.tick,accepted:receipts.filter(r=>r.accepted).length,rejected:receipts.filter(r=>!r.accepted).length,residual}].slice(-1440);return t;
}
