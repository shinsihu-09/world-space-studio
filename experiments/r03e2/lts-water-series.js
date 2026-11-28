// R03E2-C2: bounded sequential two-pool shadow experiment. No production writes.
// Prescribed evaporation is a sensitivity assumption, not observed latent heat.
import {solveSurfaceTrial,DEFAULT_SURFACE_OPTIMIZED} from './lts-surface.js';
import {earthSoilInput} from './lts-soil.js';
import {depthError} from './lts-convergence.js';
import {compensatedSum} from '../../preview/engine/simulation-state.js';
import {validateSimulationGrid} from '../../preview/engine/simulation-grid.js';
import {prepareGlobalRainfallContext} from '../../preview/engine/global-climate-forcing.js';
import {GLOBAL_CLIMATE_DAY_TICKS,GLOBAL_CLIMATE_END_TICKS} from '../../preview/engine/global-climate-contract.js';

const check=(v,c)=>{if(!v)throw Error('LTS_SERIES_'+c);};
const tolerance=(...v)=>1e-8+1e-12*Math.max(1,...v.map(Math.abs));
const MAX_INTERVALS=60;
const STEP=60000000n;
const sum=compensatedSum;
export function runWaterSeries(grid,input,forcing,{optimized=DEFAULT_SURFACE_OPTIMIZED}={}){
  check(typeof optimized==='boolean','OPTIMIZATION_MODE');
  validateSimulationGrid(grid);
  check(input.soil&&Array.isArray(forcing)&&forcing.length>0&&forcing.length<=MAX_INTERVALS,'INTERVALS');
  const n=grid.cellCount,m=grid.edgeCount;
  const arrays=()=>new Float64Array(n);
  const initial=input.initial.slice(),initialSoil=input.soil.initial.slice();
  let water=initial,soil=initialSoil;
  const rain=arrays(),infiltrated=arrays(),surfaceEvap=arrays(),soilEvap=arrays(),fw=new Float64Array(m),rv=new Float64Array(m),intervals=[];
  const add=(a,b)=>{check(a.length===b.length,'SHAPE');for(let i=0;i<a.length;i++){a[i]+=b[i];check(Number.isFinite(a[i])&&a[i]>=0,'ACCUMULATOR');}};
  for(let k=0;k<forcing.length;k++){
    const row=forcing[k];
    check(row&&Object.keys(row).sort().join('|')==='evaporationRate|rainRate','FORCING');
    const r=solveSurfaceTrial(grid,{...input,initial:water,rainRate:row.rainRate,soil:{...input.soil,initial:soil,evaporationRate:row.evaporationRate}},{optimized});
    if(k){const p=intervals[k-1];check(p.surfaceEndM3===r.summary.surfaceStartM3&&p.soilEndM3===r.summary.soilStartM3,'CHAIN');}
    for(const [a,b] of [[rain,r.postings.rain],[infiltrated,r.postings.infiltrated],[surfaceEvap,r.postings.surfaceEvap],[soilEvap,r.postings.soilEvap],[fw,r.forward],[rv,r.reverse]])add(a,b);
    water=r.water;soil=r.soilWater;intervals.push({index:k,startSeconds:k*60,endSeconds:(k+1)*60,...r.summary});
  }
  const net=arrays(),gross=arrays();
  for(let e=0;e<m;e++){const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1],v=fw[e]-rv[e],g=fw[e]+rv[e];net[a]-=v;net[b]+=v;gross[a]+=g;gross[b]+=g;}
  let maxLocalToleranceRatio=0,maxSurfaceResidualM3=0,maxSoilResidualM3=0;
  for(let i=0;i<n;i++){
    const sr=water[i]-sum([initial[i],rain[i],net[i],-infiltrated[i],-surfaceEvap[i]]),tr=soil[i]-sum([initialSoil[i],infiltrated[i],-soilEvap[i]]);
    const st=tolerance(initial[i],water[i],rain[i],gross[i],infiltrated[i],surfaceEvap[i]),tt=tolerance(initialSoil[i],soil[i],infiltrated[i],soilEvap[i]);
    check(Math.abs(sr)<=st&&Math.abs(tr)<=tt&&soil[i]<=input.soil.capacity[i]&&soil[i]>=0&&water[i]>=0,'CUMULATIVE_CELL');
    maxLocalToleranceRatio=Math.max(maxLocalToleranceRatio,Math.abs(sr)/st,Math.abs(tr)/tt);
    maxSurfaceResidualM3=Math.max(maxSurfaceResidualM3,Math.abs(sr));maxSoilResidualM3=Math.max(maxSoilResidualM3,Math.abs(tr));
  }
  const surfaceStartM3=sum(initial),soilStartM3=sum(initialSoil),surfaceEndM3=sum(water),soilEndM3=sum(soil),rainM3=sum(rain),infiltrationM3=sum(infiltrated),surfaceEvapM3=sum(surfaceEvap),soilEvapM3=sum(soilEvap);
  const residualM3=sum([surfaceEndM3,soilEndM3])-sum([surfaceStartM3,soilStartM3,rainM3,-surfaceEvapM3,-soilEvapM3]);
  check(Math.abs(residualM3)<=tolerance(surfaceStartM3,soilStartM3,surfaceEndM3,soilEndM3,rainM3,surfaceEvapM3,soilEvapM3),'CUMULATIVE_GLOBAL');
  return {water,soil,intervals,postings:{rain,infiltrated,surfaceEvap,soilEvap,forward:fw,reverse:rv},summary:{seconds:forcing.length*60,intervalCount:forcing.length,cells:n,edges:m,edgeEvents:intervals.reduce((a,b)=>a+b.events,0),surfaceStartM3,soilStartM3,surfaceEndM3,soilEndM3,rainM3,infiltrationM3,surfaceEvapM3,soilEvapM3,residualM3,maxLocalToleranceRatio,maxSurfaceResidualM3,maxSoilResidualM3}};
}
export function compareEarthWaterSeries(state,{intervalCount=10,evaporationMmPerHour=null}={}){
  check(Number.isInteger(intervalCount)&&intervalCount>0&&intervalCount<=MAX_INTERVALS,'INTERVALS');
  check(evaporationMmPerHour===null||Number.isFinite(evaporationMmPerHour)&&evaporationMmPerHour>=0&&evaporationMmPerHour<=100,'EVAPORATION');
  const g=state.grid,input=earthSoilInput(state),start=state.clock.ticks,end=start+BigInt(intervalCount)*STEP;
  check(end<=GLOBAL_CLIMATE_END_TICKS,'HORIZON');
  const ctx=prepareGlobalRainfallContext(g,state.provenance.rainfallInput,start,end);
  const evap=evaporationMmPerHour===null?input.soil.evaporationRate:new Float64Array(g.cellCount).fill(evaporationMmPerHour/3600000);
  const forcing=[],daily=new Map();
  for(let k=0;k<intervalCount;k++){
    const t=start+BigInt(k)*STEP,day=t/GLOBAL_CLIMATE_DAY_TICKS;
    check(day===(t+STEP-1n)/GLOBAL_CLIMATE_DAY_TICKS,'DAY_BOUNDARY');
    if(!daily.has(day))daily.set(day,Float64Array.from(g.areas,(_,i)=>ctx.rateByCellAt(t,i)));
    forcing.push({rainRate:daily.get(day),evaporationRate:evap});
  }
  const mixed=runWaterSeries(g,input,forcing),reference=runWaterSeries(g,{...input,quantum:7.5,period:new Float64Array(g.cellCount).fill(7.5)},forcing);
  return {mode:'isolated-sequential-two-pool',startTicks:String(start),endTicks:String(end),evaporationMode:evaporationMmPerHour===null?'native-config':'prescribed-sensitivity-not-observed',evaporationMmPerHour,mixed:mixed.summary,uniform75:reference.summary,surfaceError:depthError(g,mixed.water,reference.water),soilError:depthError(g,mixed.soil,reference.soil),productionApproved:false};
}
