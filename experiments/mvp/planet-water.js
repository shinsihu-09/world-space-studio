// MVP-03: two distinct execution modes. Synthetic lumped land/ocean cycle
// versus native externally forced Earth. Never combine their water inventories.
import {advanceLandFeedback,transferStock} from './environment.js';
import {advanceWorldCycle} from './world-cycle.js';
import {buildIntervalLedger} from '../../preview/engine/w2-interval-ledger.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('MVP_WATER_'+c);};
const nn=v=>Number.isFinite(v)&&v>=0;
const fraction=v=>nn(v)&&v<=1;
const pools=['atmosphere','surface','soil','river','ocean'];
const close=(a,b,scale=0)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b),Math.abs(scale));
const total=w=>sum(pools.map(k=>w[k]));
const defaults=Object.freeze({rainFraction:.1,landRainFraction:.8,infiltrationFraction:.5,runoffFraction:.2,baseflowFraction:.03,riverOutflowFraction:.5,surfaceEvapFraction:.01,oceanEvapFraction:.02,lightFraction:1,maxGrowthKg:null});
function validateState(s){
 check(s?.schema==='mvp-synthetic-planet-water-v1'&&typeof s.ticks==='bigint'&&s.ticks>=0n&&s.ticks%60000000n===0n,'STATE');
 check(nn(s.areaM2)&&s.areaM2>0&&nn(s.soilCapacityM3),'CONFIG');
 check(Object.keys(s.water).sort().join('|')===pools.slice().sort().join('|')&&pools.every(k=>nn(s.water[k]))&&s.water.soil<=s.soilCapacityM3,'POOLS');
 check(Object.keys(s.carbon).sort().join('|')==='atmosphere|plant'&&Object.values(s.carbon).every(nn),'CARBON');
}
export function createPlanetWater({areaM2=100,soilCapacityM3=2,atmosphere=1,surface=.5,soil=1,river=.2,ocean=10,plantCarbonKg=.1,atmosphereCarbonKg=10}={}){
 const state={schema:'mvp-synthetic-planet-water-v1',mode:'synthetic-closed-loop',mask:'synthetic-lumped-land-and-ocean-v1',ticks:0n,areaM2,soilCapacityM3,water:{atmosphere,surface,soil,river,ocean},carbon:{plant:plantCarbonKg,atmosphere:atmosphereCarbonKg},last:null,productionApproved:false};
 validateState(state);return state;
}
export function advancePlanetWater(state,options={}){
 validateState(state);
 check(Object.keys(options).every(k=>Object.hasOwn(defaults,k)),'OPTION');
 const p={...defaults,...options};check(Object.entries(p).every(([k,v])=>k==='maxGrowthKg'?(v===null||nn(v)):fraction(v)),'FRACTION');
 let w={...state.water};const postings=[];
 const move=(kind,from,to,amount)=>{
   w=transferStock(w,{from,to,amount,unit:'m3'},'m3');
   postings.push({kind,from,to,amountM3:amount});
 };
 const rain=w.atmosphere*p.rainFraction,landRain=rain*p.landRainFraction;
 move('landRain','atmosphere','surface',landRain);
 move('oceanRain','atmosphere','ocean',rain-landRain);
 move('infiltration','surface','soil',Math.min(w.surface*p.infiltrationFraction,state.soilCapacityM3-w.soil));
 move('runoff','surface','river',w.surface*p.runoffFraction);
 move('baseflow','soil','river',w.soil*p.baseflowFraction);
 move('riverDischarge','river','ocean',w.river*p.riverOutflowFraction);
 move('surfaceEvaporation','surface','atmosphere',w.surface*p.surfaceEvapFraction);
 move('oceanEvaporation','ocean','atmosphere',w.ocean*p.oceanEvapFraction);
 // Reuse stage 02 growth/transpiration; its rain is disabled because
 // rainfall has already been posted once by this water-cycle owner.
 const land=advanceLandFeedback({schema:'mvp-synthetic-land-feedback-v1',ticks:state.ticks,areaM2:state.areaM2,water:{soil:w.soil,atmosphere:w.atmosphere},carbon:state.carbon},{rainFraction:0,lightFraction:p.lightFraction,maxGrowthKg:p.maxGrowthKg});
 move('transpiration','soil','atmosphere',land.last.transpirationM3);
 check(close(w.soil,land.water.soil)&&close(w.atmosphere,land.water.atmosphere),'LAND_COUPLING');
 const start=total(state.water),end=total(w),residualM3=end-start;
 for(const k of pools){
   const incoming=sum(postings.filter(x=>x.to===k).map(x=>x.amountM3)),outgoing=sum(postings.filter(x=>x.from===k).map(x=>x.amountM3));
   check(close(w[k],sum([state.water[k],incoming,-outgoing]),Math.max(incoming,outgoing)),'POOL_BALANCE');
 }
 const carbonResidualKg=sum(Object.values(land.carbon))-sum(Object.values(state.carbon));
 check(close(end,start)&&close(sum(Object.values(land.carbon)),sum(Object.values(state.carbon))),'GLOBAL_BALANCE');
 const next={...state,ticks:land.ticks,water:w,carbon:land.carbon,last:{seconds:60,postings,waterM3:end,residualM3,carbonResidualKg,growthKg:land.last.growthKg,scope:'illustrative lumped reservoirs; not geographic or calibrated'},productionApproved:false};
 validateState(next);return next;
}
// Native-only path: authoritative water remains inside Earth. Atmospheric
// and ocean pools are unrepresented, not zero or synthetic additions.
export function advanceForcedEarthWater(world){
 const next=advanceWorldCycle(world),ledger=buildIntervalLedger(world.earth,next.earth);
 const read=kind=>{const r=ledger.rows.find(x=>x.kind===kind);check(r?.unit==='kg_H2O'&&nn(r.amount),'NATIVE_FLOW');return r.amount/1000;};
 const rainM3=read('rain'),evaporationM3=read('evaporation'),endM3=ledger.end.waterKg/1000;
 const startM3=sum([sum(world.earth.fields.surfaceWater),sum(world.earth.fields.soilWater)]);
 const residualM3=endM3-sum([startM3,rainM3,-evaporationM3]);
 check(close(endM3,sum([startM3,rainM3,-evaporationM3])),'NATIVE_BALANCE');
 return {schema:'mvp-forced-earth-water-v1',mode:'native-external-forcing',world:next,water:{surface:ledger.end.pools.surface_water.amount/1000,soil:ledger.end.pools.soil_water.amount/1000,atmosphere:null,river:null,ocean:null},last:{startM3,endM3,rainM3,evaporationM3,residualM3,scope:'native external rain/evaporation, no synthetic postings'},productionApproved:false};
}

export {validateState as validatePlanetWater};
