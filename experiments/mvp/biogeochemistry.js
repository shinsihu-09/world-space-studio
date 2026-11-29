// MVP-05: fixed illustrative C:N:P stoichiometry and conservative recycling.
// Existing planet atmosphere/plant carbon remains the sole owner of those pools.
import {createPlanetHeat,advancePlanetHeat} from './planet-heat.js';
import {transferStock} from './environment.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('MVP_BGC_'+c);};
const nn=v=>Number.isFinite(v)&&v>=0;
const close=(a,b,scale=0)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b),Math.abs(scale));
export const STOICH=Object.freeze({N:.05,P:.005});
const elements=['C','N','P'];
function stocks(s){return {C:{...s.heat.planet.carbon,...s.detritalCarbon},N:{...s.nitrogen},P:{...s.phosphorus}};}
function validate(s){
 check(s?.schema==='mvp-synthetic-bgc-v1'&&s.heat?.schema==='mvp-synthetic-planet-heat-v1'&&s.ticks===s.heat.ticks&&typeof s.ticks==='bigint','STATE');
 check(Object.keys(s.detritalCarbon).sort().join('|')==='litter|soil','C_POOLS');
 const v=stocks(s);
 check(Object.keys(v.C).sort().join('|')==='atmosphere|litter|plant|soil','C_POOLS');
 for(const k of ['N','P'])check(Object.keys(v[k]).sort().join('|')==='available|litter|plant|soil','NUTRIENT_POOLS');
 for(const k of elements)check(Object.values(v[k]).every(nn)&&Number.isFinite(sum(Object.values(v[k]))),'STOCK');
 for(const k of ['N','P'])for(const p of ['plant','litter','soil'])check(close(v[k][p],v.C[p]*STOICH[k]),'STOICHIOMETRY');
 return v;
}
export function createBiogeochemistry({heat=createPlanetHeat({longitudeDeg:180}),litterCarbonKg=.05,soilCarbonKg=.5,availableN=.1,availableP=.01}={}){
 const c=heat.planet.carbon,detritalCarbon={litter:litterCarbonKg,soil:soilCarbonKg};
 const nutrient=(ratio,available)=>({available,plant:c.plant*ratio,litter:litterCarbonKg*ratio,soil:soilCarbonKg*ratio});
 const s={schema:'mvp-synthetic-bgc-v1',ticks:heat.ticks,heat,detritalCarbon,nitrogen:nutrient(STOICH.N,availableN),phosphorus:nutrient(STOICH.P,availableP),last:null,productionApproved:false};
 validate(s);return s;
}
export function advanceBiogeochemistry(state,{rainFraction=.001}={}){
 const start=validate(state),v=stocks(state),postings=[];
 const move=(element,kind,from,to,amount)=>{
   const unit='kg_'+element;
   v[element]=transferStock(v[element],{from,to,amount,unit},unit);
   postings.push({element,kind,from,to,amount,unit});
 };
 // Mineralization first: soil organic matter releases C to air and N/P to
 // available pools. Litter decomposition returns organics to soil.
 const fractionMove=(kind,from,toC,toNP,f)=>{
   move('C',kind,from,toC,v.C[from]*f);
   for(const k of ['N','P'])move(k,kind,from,toNP,v[k][from]*f);
 };
 fractionMove('mineralization','soil','atmosphere','available',.001);
 fractionMove('decomposition','litter','soil','soil',.01);
 const tempK=state.heat.heatJ.land/state.heat.capacityJPerK.land;
 const temperatureFactor=Math.max(0,Math.min(1,(tempK-273.15)/10,(323.15-tempK)/20));
 const nutrientCap=Math.min(v.N.available/STOICH.N,v.P.available/STOICH.P);
 const maxGrowthKg=nutrientCap*temperatureFactor*(1-8*Number.EPSILON);
 // Apply the nutrient cap before fixation/transpiration, not as a correction
 // afterwards. Heat/water remain owned by the existing stage 04/03 modules.
 const prepared={...state.heat,planet:{...state.heat.planet,carbon:{atmosphere:v.C.atmosphere,plant:v.C.plant}}};
 const heat=advancePlanetHeat(prepared,{maxGrowthKg,rainFraction}),growthKg=heat.planet.last.growthKg;
 check(nn(growthKg)&&growthKg<=maxGrowthKg,'GROWTH');
 move('C','fixation','atmosphere','plant',growthKg);
 check(close(v.C.plant,heat.planet.carbon.plant)&&close(v.C.atmosphere,heat.planet.carbon.atmosphere),'CARBON_OWNER');
 for(const k of ['N','P'])move(k,'uptake','available','plant',growthKg*STOICH[k]);
 fractionMove('mortality','plant','litter','litter',.002);
 const next={...state,ticks:heat.ticks,heat:{...heat,planet:{...heat.planet,carbon:{atmosphere:v.C.atmosphere,plant:v.C.plant}}},detritalCarbon:{litter:v.C.litter,soil:v.C.soil},nitrogen:v.N,phosphorus:v.P,last:null,productionApproved:false};
 const end=validate(next),residualKg={};
 for(const k of elements){
   const a=sum(Object.values(start[k])),b=sum(Object.values(end[k]));residualKg[k]=b-a;check(close(a,b),'GLOBAL_BALANCE');
   for(const p of Object.keys(start[k])){
     const incoming=sum(postings.filter(x=>x.element===k&&x.to===p).map(x=>x.amount)),outgoing=sum(postings.filter(x=>x.element===k&&x.from===p).map(x=>x.amount));
     check(close(end[k][p],sum([start[k][p],incoming,-outgoing]),Math.max(incoming,outgoing)),'POOL_BALANCE');
   }
 }
 next.last={growthKg,temperatureFactor,nutrientCapKg:nutrientCap,maxGrowthKg,residualKg,postings,scope:'synthetic fixed stoichiometry; native mineral and carbon inventories not combined; nested heat/water last is pre-mortality diagnostic'};
 return next;
}

export {validate as validateBiogeochemistry};
