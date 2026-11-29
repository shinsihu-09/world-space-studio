// MVP-04: illustrative lumped equinox radiation and heat/ice coupling.
// Fixed effective heat capacities; no atmospheric/ocean dynamics, sensible
// heat advection, salinity or calibrated temperature prediction.
import {createPlanetWater,advancePlanetWater} from './planet-water.js';
import {transferStock} from './environment.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('MVP_HEAT_'+c);};
const nn=v=>Number.isFinite(v)&&v>=0;
const DT=60,DAY=86400000000n,FREEZE=273.15;
// Liquid-equivalent m3; approximate fixed latent heats at 1000 kg/m3.
export const LATENT_VAPOR_J_M3=2.45e9,LATENT_FUSION_J_M3=3.34e8;
const keys=['land','air','ocean'];
const close=(a,b,scale=0)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b),Math.abs(scale));
const waterTotal=s=>sum([...Object.values(s.planet.water),s.iceM3]);
const energyTotal=s=>sum([...keys.map(k=>s.heatJ[k]),s.planet.water.atmosphere*LATENT_VAPOR_J_M3,-s.iceM3*LATENT_FUSION_J_M3]);
function validate(s){
 check(s?.schema==='mvp-synthetic-planet-heat-v1'&&s.planet?.schema==='mvp-synthetic-planet-water-v1'&&s.ticks===s.planet.ticks&&typeof s.ticks==='bigint'&&s.ticks>=0n,'STATE');
 check(Number.isFinite(s.latitudeDeg)&&Math.abs(s.latitudeDeg)<=90&&Number.isFinite(s.longitudeDeg)&&Math.abs(s.longitudeDeg)<=180,'LOCATION');
 check(nn(s.iceM3)&&Object.keys(s.heatJ).sort().join('|')==='air|land|ocean'&&Object.keys(s.capacityJPerK).sort().join('|')==='air|land|ocean','POOLS');
 for(const k of keys)check(nn(s.heatJ[k])&&Number.isFinite(s.capacityJPerK[k])&&s.capacityJPerK[k]>0&&Number.isFinite(s.heatJ[k]/s.capacityJPerK[k]),'HEAT');
 check(Number.isFinite(waterTotal(s))&&Number.isFinite(energyTotal(s)),'TOTAL');
}
export function solarFraction(ticks,latitudeDeg,longitudeDeg=0){
 check(typeof ticks==='bigint'&&ticks>=0n&&Number.isFinite(latitudeDeg)&&Math.abs(latitudeDeg)<=90&&Number.isFinite(longitudeDeg)&&Math.abs(longitudeDeg)<=180,'SOLAR');
 const phase=Number(ticks%DAY)/Number(DAY),rad=Math.PI/180;
 return Math.max(0,Math.cos(latitudeDeg*rad)*Math.cos(2*Math.PI*(phase-.5)+longitudeDeg*rad));
}
export function createPlanetHeat({planet=createPlanetWater(),latitudeDeg=0,longitudeDeg=0,landK=285,airK=283,oceanK=285,iceM3=0}={}){
 const a=planet.areaM2;
 const capacityJPerK={land:a*2e6,air:a*1e6,ocean:a*4e6};
 check([landK,airK,oceanK].every(nn),'TEMPERATURE');
 const state={schema:'mvp-synthetic-planet-heat-v1',mode:'synthetic-closed-loop',planet,ticks:planet.ticks,latitudeDeg,longitudeDeg,iceM3,capacityJPerK,heatJ:{land:landK*capacityJPerK.land,air:airK*capacityJPerK.air,ocean:oceanK*capacityJPerK.ocean},last:null,productionApproved:false};
 validate(state);return state;
}
export function advancePlanetHeat(state,{maxGrowthKg=null,rainFraction=.001}={}){
 check(maxGrowthKg===null||nn(maxGrowthKg),'GROWTH_CAP');
 validate(state);
 const a=state.planet.areaM2,cap=state.capacityJPerK,h={...state.heatJ};
 const temperature=k=>h[k]/cap[k],light=solarFraction(state.ticks+30000000n,state.latitudeDeg,state.longitudeDeg);
 const postings=[];
 const add=(kind,pool,j)=>{check(nn(j),'ENERGY_INPUT');h[pool]+=j;postings.push({kind,pool,amountJ:j});};
 const remove=(kind,pool,j)=>{check(nn(j)&&j<=h[pool],'ENERGY_AVAILABILITY');h[pool]-=j;postings.push({kind,pool,amountJ:j===0?0:-j});};
 let solarJ=0,outgoingJ=0;
 for(const [k,absorption] of [['land',.65],['ocean',.7]]){
   const j=1361*light*a*absorption*DT;add('solar',k,j);solarJ+=j;
 }
 // Effective longwave escape to an external sink; simplified grey-body loss.
 for(const [k,emissivity] of [['land',.35],['air',.5],['ocean',.35]]){
   const j=Math.min(h[k],emissivity*5.670374419e-8*temperature(k)**4*a*DT);
   remove('longwave',k,j);outgoingJ+=j;
 }
 const exchange=(a,b)=>{
   const d=temperature(a)-temperature(b),from=d>=0?a:b,to=d>=0?b:a;
   const j=Math.min(Math.abs(d)*state.planet.areaM2*5*DT,Math.abs(d)/(1/cap[a]+1/cap[b]),h[from]);
   remove('sensibleExchange',from,j);add('sensibleExchange',to,j);
 };
 exchange('land','air');exchange('ocean','air');
 const evaporationFactor=k=>Math.min(2,Math.max(0,(temperature(k)-FREEZE)/20));
 // The existing water-cycle owner posts rain and evaporation once.
 // Temperature-dependent fractions are deliberately illustrative.
 const planet=advancePlanetWater(state.planet,{rainFraction,surfaceEvapFraction:.0001*evaporationFactor('land'),oceanEvapFraction:.0002*evaporationFactor('ocean'),lightFraction:light,maxGrowthKg});
 for(const p of planet.last.postings){
   const j=p.amountM3*LATENT_VAPOR_J_M3;
   if(p.kind==='landRain')add('condensation','land',j);
   if(p.kind==='oceanRain')add('condensation','ocean',j);
   if(p.kind==='surfaceEvaporation'||p.kind==='transpiration')remove('vaporization','land',j);
   if(p.kind==='oceanEvaporation')remove('vaporization','ocean',j);
 }
 // Liquid/ice phase change is limited by surface stock, available energy
 // and the distance to the freezing temperature. Ice retains no separate
 // sensible capacity in this deliberately coarse substrate model.
 let water={...planet.water,ice:state.iceM3},frozenM3=0,meltedM3=0;
 const differenceJ=h.land-FREEZE*cap.land;
 if(differenceJ<0){
   frozenM3=Math.min(water.surface,-differenceJ/LATENT_FUSION_J_M3);
   water=transferStock(water,{from:'surface',to:'ice',amount:frozenM3,unit:'m3'},'m3');
   add('freezing','land',frozenM3*LATENT_FUSION_J_M3);
 }else if(differenceJ>0){
   meltedM3=Math.min(water.ice,differenceJ/LATENT_FUSION_J_M3);
   water=transferStock(water,{from:'ice',to:'surface',amount:meltedM3,unit:'m3'},'m3');
   remove('melting','land',meltedM3*LATENT_FUSION_J_M3);
 }
 const {ice,...liquid}=water;
 const next={...state,planet:{...planet,water:liquid},ticks:planet.ticks,iceM3:ice,heatJ:h,last:null,productionApproved:false};
 validate(next);
 for(const k of keys)check(close(h[k],sum([state.heatJ[k],...postings.filter(p=>p.pool===k).map(p=>p.amountJ)])),'POOL_ENERGY');
 const beforeJ=energyTotal(state),afterJ=energyTotal(next),waterResidualM3=waterTotal(next)-waterTotal(state),energyResidualJ=afterJ-sum([beforeJ,solarJ,-outgoingJ]);
 check(close(waterTotal(next),waterTotal(state))&&close(afterJ,sum([beforeJ,solarJ,-outgoingJ]),Math.max(Math.abs(beforeJ),Math.abs(afterJ))),'BALANCE');
 next.last={seconds:DT,lightFraction:light,temperatureK:Object.fromEntries(keys.map(k=>[k,temperature(k)])),solarJ,outgoingJ,energyJ:afterJ,energyResidualJ,waterM3:waterTotal(next),waterResidualM3,frozenM3,meltedM3,postings,waterPostings:planet.last.postings,scope:'synthetic equinox, fixed capacities, latent energy ledger; no native climate prediction'};
 return next;
}

export {validate as validatePlanetHeat};
