// E-only vertical soil-column experiment, no mutation of the accepted native world.
// Stocks and interval flows are millimetres of water over the actual selected cell area.
// Depth fractions and hydraulic coefficients are explicitly illustrative, not calibrated.
import {getCellState,compensatedSum as sum} from './simulation-state.js';
import {prepareGlobalRainfallContext} from './global-climate-forcing.js';
import {GLOBAL_CLIMATE_END_TICKS,GLOBAL_CLIMATE_METADATA} from './global-climate-contract.js';
import {evolveVegetationCover} from './vegetation.js';
import {DEFAULT_VEGETATION_CONFIG} from './vegetation-contract.js';
const DT=60,STEPS=1440,STEP=60000000n,L=2.45e6;
const check=(v,c)=>{if(!v)throw Error('E_F05_SOIL_'+c);};
const near=(a,b)=>Math.abs(a-b)<=1e-9+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const fractions=[.3,.3,.4],root=[.6,.3,.1];
const coeff=Object.freeze({infiltrationMmPerHour:4,interlayerMmPerHour:[2,1],drainMmPerHour:.4,baseflowPerHour:.05,surfaceRetentionMm:1,coverInfiltrationGain:.8});
export function simulateSoil({capacityMm,initialSoilMm,initialSurfaceMm,depthM,cover,forcing}){
 check([capacityMm,initialSoilMm,initialSurfaceMm,depthM,cover].every(Number.isFinite)&&capacityMm>0&&depthM>0&&initialSoilMm>=0&&initialSoilMm<=capacityMm&&initialSurfaceMm>=0&&cover>=0&&cover<=1&&Array.isArray(forcing)&&forcing.length===STEPS,'INPUT');
 const caps=fractions.map(f=>capacityMm*f),w=fractions.map(f=>initialSoilMm*f);
 let surface=initialSurfaceMm,ground=0,initial=sum([surface,...w,ground]),maxResidual=0;
 const totals={rainMm:0,evaporationMm:0,transpirationMm:0,runoffMm:0,baseflowMm:0,infiltrationMm:0,drainageMm:0,vertical12Mm:0,vertical23Mm:0};
 const series=[],initialCover=cover,stock=()=>sum([surface,...w,ground]);
 const sample=i=>({seconds:i*DT,surfaceMm:surface,layerWaterMm:[...w],layerSaturation:w.map((v,k)=>v/caps[k]),groundwaterMm:ground,cover,storageMm:stock()});
 series.push(sample(0));
 for(let i=0;i<STEPS;i++){
  const {rainMm,evapDemandMm}=forcing[i];check(Number.isFinite(rainMm)&&rainMm>=0&&Number.isFinite(evapDemandMm)&&evapDemandMm>=0,'FORCING');
  const before=stock();surface+=rainMm;
  const inf=Math.min(surface,Math.max(0,caps[0]-w[0]),coeff.infiltrationMmPerHour*(1+coeff.coverInfiltrationGain*cover)*(1-.8*w[0]/caps[0])*DT/3600);surface-=inf;w[0]+=inf;
  const flow=[];
  for(let k=0;k<2;k++){const q=Math.min(w[k],Math.max(0,caps[k+1]-w[k+1]),coeff.interlayerMmPerHour[k]*w[k]/caps[k]*DT/3600);w[k]-=q;w[k+1]+=q;flow.push(q);}
  const drain=Math.min(w[2],coeff.drainMmPerHour*w[2]/caps[2]*DT/3600);w[2]-=drain;ground+=drain;
  // Divide the same evaporative forcing between soil/surface evaporation and plant transpiration.
  // No extra withdrawal above that forcing, and no negative storage.
  let demand=evapDemandMm*(1-cover),e=Math.min(surface,demand);surface-=e;demand-=e;
  const top=Math.min(w[0],demand);w[0]-=top;e+=top;
  let tr=0;for(let k=0;k<3;k++){const take=Math.min(w[k],evapDemandMm*cover*root[k]);w[k]-=take;tr+=take;}
  const runoff=Math.max(0,surface-coeff.surfaceRetentionMm);surface-=runoff;
  const baseflow=ground*(-Math.expm1(-coeff.baseflowPerHour*DT/3600));ground-=baseflow;
  const rootSaturation=sum(w.map((v,k)=>root[k]*v/caps[k]));
  cover=evolveVegetationCover(cover,depthM,rootSaturation,DT,DEFAULT_VEGETATION_CONFIG);
  const out=sum([e,tr,runoff,baseflow]),res=stock()-sum([before,rainMm,-out]);
  check(near(stock(),sum([before,rainMm,-out]))&&surface>=0&&ground>=0&&w.every((v,k)=>v>=0&&v<=caps[k]+1e-10)&&e+tr<=evapDemandMm+1e-10,'BALANCE');
  maxResidual=Math.max(maxResidual,Math.abs(res));
  for(const [k,v] of Object.entries({rainMm,evaporationMm:e,transpirationMm:tr,runoffMm:runoff,baseflowMm:baseflow,infiltrationMm:inf,drainageMm:drain,vertical12Mm:flow[0],vertical23Mm:flow[1]}))totals[k]+=v;
  if((i+1)%60===0)series.push(sample(i+1));
 }
 const final=stock(),expected=sum([initial,totals.rainMm,-totals.evaporationMm,-totals.transpirationMm,-totals.runoffMm,-totals.baseflowMm]);
 check(near(final,expected),'DAY_BALANCE');
 return {initialCover,layerCapacityMm:caps,series,totals,initialStorageMm:initial,finalStorageMm:final,residualMm:final-expected,maxStepResidualMm:maxResidual};
}
export function runSoilTrial(base,cellId){
 const i=base.grid.cellIndex.get(cellId),t=base.clock.ticks,end=t+BigInt(STEPS)*STEP;
 check(base.grid.cellCount===49152&&Number.isInteger(i)&&end<=GLOBAL_CLIMATE_END_TICKS,'PROFILE_OR_PERIOD');
 const c=getCellState(base,i);
 check(c.elevation>0&&c.soilThickness>0&&c.soilWaterCapacity>0,'NO_LAND_SOIL');
 const ctx=prepareGlobalRainfallContext(base.grid,base.provenance.rainfallInput,t,end),forcing=[];
 let ignoredNegativeLatent=0;
 for(let k=0;k<STEPS;k++){
  const tick=t+BigInt(k)*STEP;
  check(ctx.coverageByCellAt(tick,i)>=1-1e-12&&ctx.latentHeatCoverageByCellAt(tick,i)>=1-1e-12,'MISSING_SOURCE');
  const l=ctx.latentHeatByCellAt(tick,i);if(l<0)ignoredNegativeLatent++;
  forcing.push({rainMm:ctx.rateByCellAt(tick,i)*1000*DT,evapDemandMm:Math.max(0,l)*DT/L});
 }
 const args={capacityMm:c.soilWaterCapacity/c.area*1000,initialSoilMm:c.soilWater/c.area*1000,initialSurfaceMm:c.surfaceWater/c.area*1000,depthM:c.soilThickness,forcing};
 const bare=simulateSoil({...args,cover:0}),vegetated=simulateSoil({...args,cover:.65});
 return {schema:'e-f05-three-layer-column-v1',cellId,sourceTick:String(t),areaM2:c.area,nativeDepthM:c.soilThickness,nativePorosity:c.porosity,nativeCover:c.vegetationCover,depthFractions:fractions,coefficients:coeff,sourceId:GLOBAL_CLIMATE_METADATA.id,sourceSha256:GLOBAL_CLIMATE_METADATA.assetSha256,ignoredNegativeLatentSteps:ignoredNegativeLatent,steps:STEPS,seconds:STEPS*DT,bare,vegetated,activeWorldChanged:false,scope:'independent synthetic vertical column initialized from native aggregate stock, 3 assumed fractions, identical historical reanalysis forcing; positive signed latent flux is only an assumed evaporation demand, negative ignored; synthetic 0/0.65 cover, not actual vegetation or observed soil layers, no river routing or coupled native state mutation'};
}
