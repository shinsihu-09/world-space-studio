// MVP-06: aggregate biomass, not individual organisms or calibrated ecology.
// Land C/N/P pools remain owned by stage 05. Aquatic dissolved C is separate;
// available N/P is a shared lumped nutrient reservoir, not geographic transport.
import {createBiogeochemistry,advanceBiogeochemistry,STOICH} from './biogeochemistry.js';
import {transferStock} from './environment.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('MVP_FOOD_'+c);};
const nn=v=>Number.isFinite(v)&&v>=0;
const E=['C','N','P'],organic=['herbivore','predator','aquaticProducer','aquaticConsumer','aquaticDetritus'];
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const ratio=k=>k==='C'?1:STOICH[k];
function stocks(s){
 const b=s.bgc;
 return {C:{...b.heat.planet.carbon,...b.detritalCarbon,...s.extra.C},N:{...b.nitrogen,...s.extra.N},P:{...b.phosphorus,...s.extra.P}};
}
function validate(s){
 check(s?.schema==='mvp-synthetic-food-web-v1'&&s.bgc?.schema==='mvp-synthetic-bgc-v1'&&s.ticks===s.bgc.ticks&&typeof s.ticks==='bigint','STATE');
 for(const k of E){
   const expected=k==='C'?[...organic,'dissolved']:organic;
   check(Object.keys(s.extra[k]).sort().join('|')===expected.slice().sort().join('|'),'POOLS');
 }
 const v=stocks(s);
 for(const k of E)check(Object.values(v[k]).every(nn)&&Number.isFinite(sum(Object.values(v[k]))),'STOCK');
 for(const k of ['N','P'])for(const p of [...organic,'plant','litter','soil'])check(close(v[k][p],v.C[p]*ratio(k)),'STOICHIOMETRY');
 return v;
}
export function createFoodWeb({bgc=createBiogeochemistry(),herbivore=.02,predator=.005,aquaticProducer=.03,aquaticConsumer=.01,aquaticDetritus=.005,dissolved=1}={}){
 const C={herbivore,predator,aquaticProducer,aquaticConsumer,aquaticDetritus,dissolved};
 check(Object.values(C).every(nn),'INITIAL');
 const extra={C,N:Object.fromEntries(organic.map(p=>[p,C[p]*STOICH.N])),P:Object.fromEntries(organic.map(p=>[p,C[p]*STOICH.P]))};
 const s={schema:'mvp-synthetic-food-web-v1',ticks:bgc.ticks,bgc,extra,last:null,productionApproved:false};validate(s);return s;
}
export function advanceFoodWeb(state,{rainFraction=.001}={}){
 const before=validate(state),bgc=advanceBiogeochemistry(state.bgc,{rainFraction}),v=stocks({...state,bgc}),postings=[];
 const move=(k,kind,from,to,amount)=>{
   const unit='kg_'+k;v[k]=transferStock(v[k],{from,to,amount,unit},unit);postings.push({element:k,kind,from,to,amount,unit});
 };
 // Move an organic C/N/P bundle in the same fraction, avoiding independent
 // depletion or creation. All modeled biomass is carbon mass, not headcount.
 const bundle=(kind,from,toC,toNP,f)=>{
   check(nn(f)&&f<=1,'FRACTION');
   move('C',kind,from,toC,v.C[from]*f);
   for(const k of ['N','P'])move(k,kind,from,toNP,v[k][from]*f);
 };
 const consume=(kind,prey,consumer,waste)=>{
   const eatenKg=Math.min(v.C[prey]*.2,v.C[consumer]*.3);
   const f=v.C[prey]===0?0:eatenKg/v.C[prey];
   const assimilated=eatenKg*.6;
   bundle(kind+'Assimilation',prey,consumer,consumer,f*.6);
   const remainingFraction=v.C[prey]===0?0:Math.min(1,(eatenKg-assimilated)/v.C[prey]);
   bundle(kind+'Waste',prey,waste,waste,remainingFraction);
   return {eatenKg,assimilatedKg:assimilated};
 };
 // Aquatic photosynthesis consumes dissolved carbon and shared available
 // nutrients; no nutrient or dissolved-carbon input is invented.
 const heat=bgc.heat,wet=heat.planet.water.ocean>0,light=heat.last.lightFraction;
 const temp=heat.heatJ.ocean/heat.capacityJPerK.ocean;
 const tFactor=Math.max(0,Math.min(1,(temp-273.15)/10,(323.15-temp)/20));
 const aquaticGrowthKg=wet?Math.min(v.C.aquaticProducer*.12*light*tFactor,v.C.dissolved,v.N.available/STOICH.N,v.P.available/STOICH.P)*(1-8*Number.EPSILON):0;
 move('C','aquaticFixation','dissolved','aquaticProducer',aquaticGrowthKg);
 for(const k of ['N','P'])move(k,'aquaticUptake','available','aquaticProducer',aquaticGrowthKg*ratio(k));
 const feeding={herbivore:consume('herbivory','plant','herbivore','litter'),predator:consume('predation','herbivore','predator','litter'),aquatic:wet?consume('aquaticFeeding','aquaticProducer','aquaticConsumer','aquaticDetritus'):{eatenKg:0,assimilatedKg:0}};
 for(const p of ['herbivore','predator','aquaticConsumer']){
   const aquatic=p==='aquaticConsumer';
   bundle('respiration',p,aquatic?'dissolved':'atmosphere','available',.01);
   bundle('animalMortality',p,aquatic?'aquaticDetritus':'litter',aquatic?'aquaticDetritus':'litter',aquatic&&!wet?.1:.005);
 }
 bundle('aquaticProducerMortality','aquaticProducer','aquaticDetritus','aquaticDetritus',wet?.003:.1);
 bundle('aquaticDecomposition','aquaticDetritus','dissolved','available',.02);
 const nextBgc={...bgc,heat:{...bgc.heat,planet:{...bgc.heat.planet,carbon:{atmosphere:v.C.atmosphere,plant:v.C.plant}}},detritalCarbon:{litter:v.C.litter,soil:v.C.soil},nitrogen:Object.fromEntries(['available','plant','litter','soil'].map(p=>[p,v.N[p]])),phosphorus:Object.fromEntries(['available','plant','litter','soil'].map(p=>[p,v.P[p]]))};
 const extra=Object.fromEntries(E.map(k=>[k,Object.fromEntries(Object.keys(state.extra[k]).map(p=>[p,v[k][p]]))]));
 const next={...state,bgc:nextBgc,extra,ticks:bgc.ticks,last:null,productionApproved:false},after=validate(next),residualKg={};
 const allPostings=[...bgc.last.postings,...postings];
 for(const k of E){
   residualKg[k]=sum(Object.values(after[k]))-sum(Object.values(before[k]));
   check(close(sum(Object.values(after[k])),sum(Object.values(before[k]))),'GLOBAL_BALANCE');
   for(const p of Object.keys(before[k])){
     const incoming=sum(allPostings.filter(x=>x.element===k&&x.to===p).map(x=>x.amount)),outgoing=sum(allPostings.filter(x=>x.element===k&&x.from===p).map(x=>x.amount));
     check(close(after[k][p],sum([before[k][p],incoming,-outgoing])),'POOL_BALANCE');
   }
 }
 next.last={seconds:60,feeding,aquaticGrowthKg,residualKg,postings:allPostings,biomassKgC:Object.fromEntries(['plant',...organic].map(p=>[p,v.C[p]])),scope:'synthetic biomass cohorts; shared nutrients; no population counts, movement or native feedback; nested BGC diagnostics pre-feeding'};
 return next;
}

// Readback of validated, copied elemental pools for downstream events.
export {validate as validateFoodWeb};
