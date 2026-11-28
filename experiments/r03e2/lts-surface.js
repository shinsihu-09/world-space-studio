// R03E2-A: isolated nonlinear surface-water graph experiment.
// Fixed terrain, scalar Manning roughness, externally forced rain; optional two-pool hydrology.
// NOT the coupled native solver; does not write state, CP36, or public assets.
import {validateSimulationGrid} from '../../preview/engine/simulation-grid.js';
import {compensatedSum} from '../../preview/engine/simulation-state.js';
import {prepareGlobalRainfallContext} from '../../preview/engine/global-climate-forcing.js';
import {GLOBAL_CLIMATE_DAY_TICKS} from '../../preview/engine/global-climate-contract.js';

const check=(v,c)=>{if(!v)throw Error('LTS_SURFACE_'+c);};
const nonnegative=x=>Number.isFinite(x)&&x>=0;
const tolerance=(...xs)=>1e-8+1e-12*Math.max(1,...xs.map(Math.abs));
const MARGIN=1-64*Number.EPSILON;
// R03E3-B benchmark: caching candidate was slower on the measured runner.
export const DEFAULT_SURFACE_OPTIMIZED=false;
export function solveSurfaceTrial(grid,{initial,bed,rainRate,period,manningN=.035,safety=.25,slopeFloor=1e-8,quantum=15,soil=null},{optimized=DEFAULT_SURFACE_OPTIMIZED}={}){
  check(typeof optimized==='boolean','OPTIMIZATION_MODE');
  validateSimulationGrid(grid);
  const n=grid.cellCount,m=grid.edgeCount;
  for(const [v,key,pred] of [[initial,'INITIAL',nonnegative],[bed,'BED',Number.isFinite],[rainRate,'RAIN',nonnegative]])
    check(v instanceof Float64Array&&v.length===n&&v.every(pred),key);
  // R03F2-B: exact dyadic subdivision, bounded to 1024 ticks per minute.
  check([15,7.5,3.75,1.875,.9375,.46875,.234375,.1171875,.05859375].includes(quantum),'QUANTUM');
  const ticks=60/quantum;
  check((period instanceof Uint8Array||period instanceof Float64Array)&&period.length===n&&period.every(x=>Number.isFinite(x)&&x>=quantum&&x<=60&&Number.isInteger(x/quantum)&&ticks%(x/quantum)===0),'PERIOD');
  check(Number.isFinite(manningN)&&manningN>=.005&&manningN<=1&&Number.isFinite(safety)&&safety>0&&safety<=.5&&Number.isFinite(slopeFloor)&&slopeFloor>=1e-12&&slopeFloor<=1e-3,'CONFIG');
  if(soil!==null){
    check(soil&&Object.keys(soil).sort().join('|')==='capacity|evaporationRate|infiltrationRate|initial','SOIL_SCHEMA');
    for(const k of ['capacity','evaporationRate','infiltrationRate','initial'])check(soil[k] instanceof Float64Array&&soil[k].length===n&&soil[k].every(nonnegative),'SOIL_'+k);
    for(let i=0;i<n;i++)check(soil.initial[i]<=soil.capacity[i],'SOIL_CAPACITY');
  }
  const soilWater=soil===null?null:soil.initial.slice(),infiltrated=new Float64Array(n),surfaceEvap=new Float64Array(n),soilEvap=new Float64Array(n);
  const water=initial.slice(),rain=new Float64Array(n),head=new Float64Array(n),fw=new Float64Array(m),rv=new Float64Array(m);
  const demand=new Float64Array(n),conductance=new Float64Array(n),ratio=new Float64Array(n),out=new Float64Array(n),incoming=new Float64Array(n);
  const q=new Float64Array(m),cadence=new Float64Array(m),groups=new Map();
  let events=0,limited=0,active=0,mixedEdges=0;
  for(let e=0;e<m;e++){
    const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1];
    cadence[e]=Math.min(period[a],period[b]);const every=cadence[e]/quantum;
    if(!groups.has(every))groups.set(every,[]);groups.get(every).push(e);if(period[a]!==period[b])mixedEdges++;
  }
  // Common source quadrature; integer counters prevent floating scheduling drift.
  const schedule=[...groups.entries()].sort((a,b)=>a[0]-b[0]);
  // Preserve exact arithmetic and traversal order. Cache only invocation-local
  // immutable-by-convention source products; no cross-call geometry/state cache.
  const rainStep=optimized?Float64Array.from(rainRate,(v,i)=>v*grid.areas[i]*quantum):null;
  const evapStep=optimized&&soil!==null?Float64Array.from(soil.evaporationRate,(v,i)=>v*grid.areas[i]*quantum):null;
  const infiltrationStep=optimized&&soil!==null?Float64Array.from(soil.infiltrationRate,(v,i)=>v*grid.areas[i]*quantum):null;
  for(let tick=1;tick<=ticks;tick++){
    demand.fill(0);conductance.fill(0);out.fill(0);incoming.fill(0);
    for(let i=0;i<n;i++){
      const v=optimized?rainStep[i]:rainRate[i]*grid.areas[i]*quantum;rain[i]+=v;water[i]+=v;
      if(soil!==null){
        // Same source ordering as native hydrology: rain, surface evaporation,
        // soil evaporation, then infiltration. Rates are m/s and capacity m3.
        const demand=optimized?evapStep[i]:soil.evaporationRate[i]*grid.areas[i]*quantum,inf=optimized?infiltrationStep[i]:soil.infiltrationRate[i]*grid.areas[i]*quantum;
        check(nonnegative(demand)&&nonnegative(inf),'SOIL_RATE');
        const se=Math.min(water[i],demand),te=Math.min(soilWater[i],demand-se);
        water[i]-=se;soilWater[i]-=te;surfaceEvap[i]+=se;soilEvap[i]+=te;
        const moved=Math.min(water[i],inf,soil.capacity[i]-soilWater[i]);
        check(nonnegative(moved),'INFILTRATION');water[i]-=moved;soilWater[i]+=moved;infiltrated[i]+=moved;
        check(nonnegative(soilWater[i])&&soilWater[i]<=soil.capacity[i],'SOIL_CAPACITY');
      }
      head[i]=bed[i]+water[i]/grid.areas[i];check(nonnegative(water[i])&&Number.isFinite(head[i]),'SOURCE');
    }
    // Retain the reference flattening path for exact A/B regression. The
    // optimized path traverses the same ordered group arrays without copying edges.
    const due=[];
    if(optimized){for(const [every,group] of schedule)if(tick%every===0)due.push(group);}
    else{const edges=[];for(const [every,group] of schedule)if(tick%every===0)for(const e of group)edges.push(e);due.push(edges);}
    for(const group of due)for(const e of group){
      const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1],d=head[a]-head[b],dist=grid.centerDistances[e];
      const depth=Math.max(0,Math.max(head[a],head[b])-Math.max(bed[a],bed[b]));
      const c=d===0||depth===0?0:grid.edgeLengths[e]*depth**(5/3)/(manningN*dist*Math.sqrt(Math.max(Math.abs(d)/dist,slopeFloor)));
      const weighted=c*cadence[e],v=d*weighted;
      check(nonnegative(weighted)&&Number.isFinite(v),'FLUX');
      q[e]=v;conductance[a]+=weighted;conductance[b]+=weighted;
      if(v>0)demand[a]+=v;else demand[b]-=v;
    }
    // Simultaneous donor budget AND both endpoint storage-CFL limiter. Applying
    // min(endpoint ratio) gives one equal/opposite posting per canonical edge.
    for(let i=0;i<n;i++){
      check(nonnegative(demand[i])&&nonnegative(conductance[i]),'BUDGET');
      const mass=demand[i]===0?1:safety*water[i]/demand[i];
      const cfl=conductance[i]===0?1:safety*grid.areas[i]/conductance[i];
      ratio[i]=Math.min(1,mass,cfl)*MARGIN;
    }
    for(const group of due)for(const e of group){
      const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1],r=Math.min(ratio[a],ratio[b]),v=q[e]*r;
      if(q[e]!==0){active++;if(r<MARGIN)limited++;}
      if(v>=0){fw[e]+=v;out[a]+=v;incoming[b]+=v;}else{rv[e]-=v;out[b]-=v;incoming[a]-=v;}
      events++;
    }
    for(let i=0;i<n;i++){
      check(out[i]<=water[i]&&nonnegative(incoming[i]),'OVERDRAW');
      water[i]=(water[i]-out[i])+incoming[i];check(nonnegative(water[i]),'STOCK');
    }
  }
  const net=new Float64Array(n),gross=new Float64Array(n);
  for(let e=0;e<m;e++){
    const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1],v=fw[e]-rv[e],g=fw[e]+rv[e];
    net[a]-=v;net[b]+=v;gross[a]+=g;gross[b]+=g;
  }
  let maxLocalResidualM3=0,maxLocalToleranceRatio=0,maxSoilResidualM3=0;
  for(let i=0;i<n;i++){
    const res=water[i]-compensatedSum([initial[i],rain[i],net[i],-surfaceEvap[i],-infiltrated[i]]),t=tolerance(initial[i],water[i],rain[i],gross[i],surfaceEvap[i],infiltrated[i]);
    if(soil!==null){
      const sres=soilWater[i]-compensatedSum([soil.initial[i],infiltrated[i],-soilEvap[i]]),st=tolerance(soil.initial[i],soilWater[i],infiltrated[i],soilEvap[i]);
      check(Math.abs(sres)<=st,'SOIL_BALANCE');
      check(surfaceEvap[i]+soilEvap[i]<=soil.evaporationRate[i]*grid.areas[i]*60+tolerance(surfaceEvap[i],soilEvap[i]),'EVAP_BOUND');
      check(infiltrated[i]<=soil.infiltrationRate[i]*grid.areas[i]*60+tolerance(infiltrated[i]),'INFILTRATION_BOUND');
      maxSoilResidualM3=Math.max(maxSoilResidualM3,Math.abs(sres));maxLocalToleranceRatio=Math.max(maxLocalToleranceRatio,Math.abs(sres)/st);
    }
    check(Math.abs(res)<=t&&Math.abs(rain[i]-rainRate[i]*grid.areas[i]*60)<=tolerance(rain[i]),'CELL_BALANCE');
    maxLocalResidualM3=Math.max(maxLocalResidualM3,Math.abs(res));maxLocalToleranceRatio=Math.max(maxLocalToleranceRatio,Math.abs(res)/t);
  }
  const start=compensatedSum(initial),end=compensatedSum(water),rainM3=compensatedSum(rain),surfaceEvapM3=compensatedSum(surfaceEvap),soilEvapM3=compensatedSum(soilEvap),infiltrationM3=compensatedSum(infiltrated);
  const soilStart=soil===null?0:compensatedSum(soil.initial),soilEnd=soil===null?0:compensatedSum(soilWater);
  const surfaceResidualM3=end-compensatedSum([start,rainM3,-surfaceEvapM3,-infiltrationM3]),soilResidualM3=soilEnd-compensatedSum([soilStart,infiltrationM3,-soilEvapM3]);
  const residualM3=compensatedSum([end,soilEnd])-compensatedSum([start,soilStart,rainM3,-surfaceEvapM3,-soilEvapM3]);
  check(Math.abs(surfaceResidualM3)<=tolerance(start,end,rainM3,infiltrationM3,surfaceEvapM3)&&Math.abs(soilResidualM3)<=tolerance(soilStart,soilEnd,infiltrationM3,soilEvapM3),'POOL_BALANCE');
  check(Math.abs(residualM3)<=tolerance(start,end,soilStart,soilEnd,rainM3,surfaceEvapM3,soilEvapM3),'GLOBAL_BALANCE');
  check(events===schedule.reduce((s,[every,edges])=>s+ticks/every*edges.length,0),'EVENT_COVERAGE');
  return {water,soilWater,forward:fw,reverse:rv,postings:{rain,infiltrated,surfaceEvap,soilEvap},summary:{seconds:60,quantum,cells:n,edges:m,mixedEdges,events,active,limited,rainM3,residualM3,maxLocalResidualM3,maxLocalToleranceRatio,...(soil===null?{}:{surfaceStartM3:start,surfaceEndM3:end,soilStartM3:soilStart,soilEndM3:soilEnd,infiltrationM3,surfaceEvapM3,soilEvapM3,surfaceResidualM3,soilResidualM3,maxSoilResidualM3})}};
}
export function earthSurfaceInput(state){
  const g=state.grid,n=g.cellCount,f=state.fields,start=state.clock.ticks,end=start+60000000n;
  check(g.cellCount===49152&&state.provenance.forcingVersion==='noaa-r2-global-daily-prate-v1'&&start/GLOBAL_CLIMATE_DAY_TICKS===(end-1n)/GLOBAL_CLIMATE_DAY_TICKS,'PROFILE');
  const ctx=prepareGlobalRainfallContext(g,state.provenance.rainfallInput,start,end);
  const bed=Float64Array.from(f.bedrockElevation,(v,i)=>v+f.sedimentMass[i]/(f.solidDensity[i]*(1-f.porosity[i])*g.areas[i]));
  const rainRate=Float64Array.from(g.areas,(_,i)=>ctx.rateByCellAt(start,i));
  const period=Uint8Array.from(g.cellIds,id=>Number(id.split('/')[1])===g.level?30:60);
  return {initial:f.surfaceWater,bed,rainRate,period,manningN:state.hydrology.config.manningN};
}
export function compareEarthSurfaceTrial(state){
  const g=state.grid,n=g.cellCount,input=earthSurfaceInput(state);
  const mixed=solveSurfaceTrial(g,input),reference=solveSurfaceTrial(g,{...input,period:new Uint8Array(n).fill(15)});
  let maxDepthDifferenceM=0;const differences=new Float64Array(n);
  for(let i=0;i<n;i++){differences[i]=Math.abs(mixed.water[i]-reference.water[i]);maxDepthDifferenceM=Math.max(maxDepthDifferenceM,differences[i]/g.areas[i]);}
  return {mode:'isolated-nonlinear-surface-rain-only',mixed:mixed.summary,uniform15:reference.summary,maxDepthDifferenceM,absoluteDifferenceM3:compensatedSum(differences),productionApproved:false};
}
