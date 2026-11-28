// MVP-02: read-only native environment and conservative synthetic feedback.
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('MVP_ENV_'+c);};
const nn=v=>Number.isFinite(v)&&v>=0;
const unit=v=>nn(v)&&v<=1;
const tolerance=(...v)=>1e-8+1e-12*Math.max(1,...v.map(Math.abs));
const DAY=86400000000n;
// Explicit illustrative proxies, not observed or forecast temperature/radiation.
function proxy(ticks){
 check(typeof ticks==='bigint'&&ticks>=0n,'CLOCK');
 const phase=Number(ticks%DAY)/Number(DAY),light=Math.max(0,Math.sin(2*Math.PI*phase));
 return {lightFraction:light,temperatureK:283+10*light,source:'synthetic-uniform-diurnal-proxy-v1'};
}
export function observeEnvironment(earth,cellId){
 const g=earth.grid,f=earth.fields,i=g.cellIndex.get(cellId);
 check(Number.isInteger(i)&&i>=0&&i<g.cellCount,'CELL');
 const area=g.areas[i],cover=f.vegetationCover[i],soil=f.soilWater[i],surface=f.surfaceWater[i];
 const elevation=f.bedrockElevation[i]+f.sedimentMass[i]/(f.solidDensity[i]*(1-f.porosity[i])*area);
 check(Number.isFinite(elevation)&&nn(area)&&area>0&&nn(soil)&&nn(surface)&&unit(cover),'NATIVE_FIELDS');
 return Object.freeze({schema:'mvp-environment-v1',cellId,ticks:String(earth.clock.ticks),areaM2:area,elevationM:elevation,soilWaterM3:soil,surfaceWaterM3:surface,soilDepthM:soil/area,vegetationCover:cover,...proxy(earth.clock.ticks),nativeSource:'native-earth-state',coupling:'read-only'});
}
// Immutable scalar reservoir transfer. Exact source and destination,
// independent units and availability. Requests beyond stock fail closed.
export function transferStock(stocks,{from,to,amount,unit:requestedUnit},stockUnit){
 check(typeof stockUnit==='string'&&requestedUnit===stockUnit,'UNIT');
 check(from!==to&&Object.hasOwn(stocks,from)&&Object.hasOwn(stocks,to),'POOL');
 check(Object.values(stocks).every(nn)&&nn(amount)&&amount<=stocks[from],'AVAILABILITY');
 const next={...stocks,[from]:stocks[from]-amount,[to]:stocks[to]+amount};
 check(Object.values(next).every(nn),'STOCK');
 const a=sum(Object.values(stocks)),b=sum(Object.values(next));
 check(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(b-a)<=tolerance(a,b,amount),'BALANCE');
 return next;
}
export function createLandFeedback({areaM2=100,soilWaterM3=1,atmosphereWaterM3=1,plantCarbonKg=.1,atmosphereCarbonKg=10}={}){
 check(nn(areaM2)&&areaM2>0&&[soilWaterM3,atmosphereWaterM3,plantCarbonKg,atmosphereCarbonKg].every(nn),'INITIAL');
 return {schema:'mvp-synthetic-land-feedback-v1',ticks:0n,areaM2,water:{soil:soilWaterM3,atmosphere:atmosphereWaterM3},carbon:{plant:plantCarbonKg,atmosphere:atmosphereCarbonKg},last:null,productionApproved:false};
}
export function advanceLandFeedback(state,{rainFraction=.01,lightFraction=1,maxGrowthKg=null}={}){
 check(state?.schema==='mvp-synthetic-land-feedback-v1'&&typeof state.ticks==='bigint'&&state.ticks>=0n&&state.ticks%60000000n===0n,'STATE');
 check(nn(state.areaM2)&&state.areaM2>0&&unit(rainFraction)&&unit(lightFraction)&&(maxGrowthKg===null||nn(maxGrowthKg)),'CONFIG');
 const w=state.water,c=state.carbon;
 check(Object.keys(w).sort().join('|')==='atmosphere|soil'&&Object.keys(c).sort().join('|')==='atmosphere|plant'&&[...Object.values(w),...Object.values(c)].every(nn),'POOLS');
 const rain=w.atmosphere*rainFraction;
 let water=transferStock(w,{from:'atmosphere',to:'soil',amount:rain,unit:'m3'},'m3');
 const moisture=Math.min(1,water.soil/(state.areaM2*.01));
 const cover=Math.min(1,c.plant/(state.areaM2*.005));
 // Growth drives water demand; available water constrains accepted growth.
 // 0.01 m3 water per kg_C is an illustrative coupling coefficient.
 const potentialKg=state.areaM2*1e-5*60*lightFraction*moisture*cover;
 const growthKg=Math.min(potentialKg,c.atmosphere,water.soil/.01,maxGrowthKg??Infinity);
 const demandM3=potentialKg*.01;
 const transpirationM3=Math.min(water.soil,growthKg*.01);
 const carbon=transferStock(c,{from:'atmosphere',to:'plant',amount:growthKg,unit:'kg_C'},'kg_C');
 water=transferStock(water,{from:'soil',to:'atmosphere',amount:transpirationM3,unit:'m3'},'m3');
 return {...state,ticks:state.ticks+60000000n,water,carbon,last:{rainM3:rain,transpirationM3,demandM3,growthKg,moisture,cover,lightFraction,waterResidualM3:sum(Object.values(water))-sum(Object.values(w)),carbonResidualKg:sum(Object.values(carbon))-sum(Object.values(c)),scope:'synthetic two-way feedback, no native withdrawals'},productionApproved:false};
}
