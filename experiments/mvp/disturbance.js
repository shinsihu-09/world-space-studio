// MVP-07: scripted, bounded synthetic events. Not disaster forecasting.
// One lumped land region; no geographical fire spread or combustion energy.
import {createFoodWeb,advanceFoodWeb,validateFoodWeb} from './food-web.js';
import {transferStock} from './environment.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('MVP_DISTURBANCE_'+c);};
const E=['C','N','P'],affected=['plant','herbivore','predator'];
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const seedOK=v=>Number.isSafeInteger(v)&&v>=0&&v<=0xffffffff;
const waterTotal=f=>sum([...Object.values(f.bgc.heat.planet.water),f.bgc.heat.iceM3]);
const landBiomass=v=>sum(affected.map(p=>v.C[p]));
export function createDisturbanceWorld({food=createFoodWeb(),seed=1}={}){
 validateFoodWeb(food);check(seedOK(seed),'SEED');
 return {schema:'mvp-disturbance-v1',ticks:food.ticks,food,seed,last:null,productionApproved:false};
}
export function advanceDisturbanceWorld(state,{event='none'}={}){
 check(state?.schema==='mvp-disturbance-v1'&&state.ticks===state.food.ticks&&seedOK(state.seed),'STATE');
 check(['none','drought','fire'].includes(event),'EVENT');
 const before=validateFoodWeb(state.food),rainFraction=event==='drought'?0:.001;
 const food=advanceFoodWeb(state.food,{rainFraction}),v=validateFoodWeb(food),postings=[];
 // One deterministic seed advance per interval, even for the control.
 const seed=(Math.imul(1664525,state.seed)+1013904223)>>>0,draw=seed/4294967296;
 const soilDepthM=food.bgc.heat.planet.water.soil/food.bgc.heat.planet.areaM2;
 const moistureThresholdM=.0075,dry=soilDepthM<moistureThresholdM;
 const triggered=event!=='none'&&dry&&(event!=='fire'||v.C.plant>0);
 const severity=triggered?(event==='fire'?.25+.25*draw:.1+.1*draw):0;
 const beforeDamageKgC=landBiomass(v),plantBeforeDamageKgC=v.C.plant;
 const move=(k,kind,from,to,amount)=>{
   const unit='kg_'+k;v[k]=transferStock(v[k],{from,to,amount,unit},unit);postings.push({element:k,kind,from,to,amount,unit});
 };
 if(triggered){
   for(const p of affected){
     const f=severity*(p==='plant'?1:.5);
     for(const k of E){
       const destination=event==='fire'&&p==='plant'?(k==='C'?'atmosphere':'available'):'litter';
       move(k,event,p,destination,v[k][p]*f);
     }
   }
 }
 const b=food.bgc,nextBgc={...b,heat:{...b.heat,planet:{...b.heat.planet,carbon:{atmosphere:v.C.atmosphere,plant:v.C.plant}}},detritalCarbon:{litter:v.C.litter,soil:v.C.soil},nitrogen:Object.fromEntries(Object.keys(b.nitrogen).map(p=>[p,v.N[p]])),phosphorus:Object.fromEntries(Object.keys(b.phosphorus).map(p=>[p,v.P[p]]))};
 const extra=Object.fromEntries(E.map(k=>[k,Object.fromEntries(Object.keys(food.extra[k]).map(p=>[p,v[k][p]]))]));
 const nextFood={...food,bgc:nextBgc,extra},after=validateFoodWeb(nextFood),all=[...food.last.postings,...postings],residualKg={};
 for(const k of E){
   residualKg[k]=sum(Object.values(after[k]))-sum(Object.values(before[k]));
   check(close(sum(Object.values(after[k])),sum(Object.values(before[k]))),'GLOBAL_BALANCE');
   for(const p of Object.keys(before[k])){
     const incoming=sum(all.filter(x=>x.element===k&&x.to===p).map(x=>x.amount)),outgoing=sum(all.filter(x=>x.element===k&&x.from===p).map(x=>x.amount));
     check(close(after[k][p],sum([before[k][p],incoming,-outgoing])),'POOL_BALANCE');
   }
 }
 const waterResidualM3=waterTotal(nextFood)-waterTotal(state.food);
 check(close(waterTotal(nextFood),waterTotal(state.food))&&close(waterTotal(nextFood),waterTotal(food)),'WATER_BALANCE');
 const lostKgC=beforeDamageKgC-landBiomass(after),plantLostKgC=plantBeforeDamageKgC-after.C.plant;
 check(lostKgC>=0&&plantLostKgC>=0&&close(lostKgC,sum(postings.filter(p=>p.element==='C').map(p=>p.amount))),'DAMAGE_BALANCE');
 const plantChangeKgC=after.C.plant-before.C.plant;
 return {...state,food:nextFood,ticks:food.ticks,seed,last:{event,triggered,region:'synthetic-lumped-land',startTicks:String(state.ticks),endTicks:String(food.ticks),seedBefore:state.seed,seedAfter:seed,rainFraction,soilDepthM,moistureThresholdM,severity,beforeDamageKgC,plantBeforeDamageKgC,plantLostKgC,lostKgC,plantChangeKgC,plantKgC:after.C.plant,residualKg,waterResidualM3,postings:all,eventPostings:postings,scope:'scripted event; drought suppresses rain; fire fuel bounded; no fire heat/spread; nested food diagnostics pre-event'},productionApproved:false};
}
