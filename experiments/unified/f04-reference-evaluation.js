// Fixed-date evaluation against mapped historical reanalysis, not forecast certification.
import {createWeather,advanceWeather,weatherView} from './f04-spatial-weather.js';
import {prepareGlobalRainfallContext} from './global-climate-forcing.js';
import {GLOBAL_CLIMATE_END_TICKS,GLOBAL_CLIMATE_MAPPING,GLOBAL_CLIMATE_METADATA} from './global-climate-contract.js';
const DAY=86400,DAY_TICKS=86400000000n,L=2.45e6;
const check=(v,c)=>{if(!v)throw Error('F04_COMPARE_'+c);};
export function compareWeatherReference(grid,input,cellId,preset){
 check(grid.cellCount===49152&&input?.dataset?.assetSha256===GLOBAL_CLIMATE_METADATA.assetSha256&&GLOBAL_CLIMATE_END_TICKS===7n*DAY_TICKS,'PROFILE');
 // July 1 in the model's non-leap seasonal convention. UTC labels use true source dates.
 let state=createWeather(grid,cellId,preset,182);
 const context=prepareGlobalRainfallContext(grid,input,0n,GLOBAL_CLIMATE_END_TICKS);
 const rows=[];
 for(let d=0;d<7;d++){
  const totals=state.cells.map(()=>({rain:0,evap:0}));
  for(let h=0;h<24;h++)state=advanceWeather(state,{onInterval:interval=>interval.cells.forEach((c,i)=>{totals[i].rain+=c.rainKgM2;totals[i].evap+=c.evapKgM2;})});
  const t=BigInt(d)*DAY_TICKS;
  state.cells.forEach((c,i)=>{
   const k=grid.cellIndex.get(c.id),cov=context.coverageByCellAt(t,k),lcov=context.latentHeatCoverageByCellAt(t,k);
   const rain=cov>=1-1e-12?context.rateByCellAt(t,k)*1000*DAY:null;
   const latent=lcov>=1-1e-12?context.latentHeatByCellAt(t,k):null;
   rows.push({day:d+1,dateUtc:new Date(Date.parse(GLOBAL_CLIMATE_MAPPING.modelEpochUtc)+d*DAY*1000).toISOString().slice(0,10),cellId:c.id,
    syntheticRainMm:totals[i].rain,referenceRainMm:rain,rainCoverage:cov,
    syntheticUpwardEvapLatentWm2:totals[i].evap*L/DAY,referenceSignedLatentWm2:latent,latentCoverage:lcov});
  });
 }
 check(state.seconds===7*DAY,'END');
 let rejected=false;try{advanceWeather(state);}catch(e){rejected=String(e.message).includes('LIMIT');}check(rejected,'LIMIT');
 const paired=rows.filter(r=>r.referenceRainMm!==null),errors=paired.map(r=>r.syntheticRainMm-r.referenceRainMm);
 const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
 const report={schema:'f04-reanalysis-comparison-v1',preset,cellId,sourceId:GLOBAL_CLIMATE_METADATA.id,sourceSha256:GLOBAL_CLIMATE_METADATA.assetSha256,rows,
  pairedRainCount:paired.length,rainMaeMm:mean(errors.map(Math.abs)),rainBiasMm:mean(errors),zeroRainMaeMm:mean(paired.map(r=>Math.abs(r.referenceRainMm))),
  state:weatherView(state),limitRejected:true,forecastValidated:false,scope:'uncalibrated synthetic initial temperature and moisture, 7 days and two cells; reference is mapped daily reanalysis, not direct observations; no forecast skill certification; upward evaporation-only latent diagnostic differs from signed reference'};
 check(rows.length===14&&rows.every(r=>Number.isFinite(r.syntheticRainMm)&&r.syntheticRainMm>=0&&Number.isFinite(r.syntheticUpwardEvapLatentWm2)),'ROWS');
 return report;
}
