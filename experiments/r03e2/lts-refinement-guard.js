// R03F2-B: bounded retry from identical 60-second initial stocks.
// A whole-minute global fallback, not asynchronous local time integration.
import {solveSurfaceTrial} from './lts-surface.js';
import {depthError} from './lts-convergence.js';
import {validateSimulationGrid} from '../../preview/engine/simulation-grid.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('LTS_REFINE_'+c);};
const QUANTA=Object.freeze([15,7.5,3.75,1.875,.9375,.46875,.234375,.1171875,.05859375]);
// Gross directional exchange must be compared separately: net flux can hide
// reversals, while total water stock can hide large relative flux errors.
export function grossFluxError(a,b){
  check(a instanceof Float64Array&&b instanceof Float64Array&&a.length===b.length,'FLUX_SHAPE');
  const diff=new Float64Array(a.length);let maxAbsoluteM3=0;
  for(let i=0;i<a.length;i++){
    check(Number.isFinite(a[i])&&Number.isFinite(b[i])&&a[i]>=0&&b[i]>=0,'FLUX_VALUE');
    diff[i]=Math.abs(a[i]-b[i]);maxAbsoluteM3=Math.max(maxAbsoluteM3,diff[i]);
  }
  const absoluteL1M3=sum(diff),referenceM3=sum(b);
  check(Number.isFinite(absoluteL1M3)&&Number.isFinite(referenceM3),'FLUX_SUM');
  return {absoluteL1M3,referenceM3,maxAbsoluteM3,relativeL1:referenceM3===0?(absoluteL1M3===0?0:null):absoluteL1M3/referenceM3};
}
// Old stock-only experiments retain their explicit historical meaning.
// New callers use refineWaterIntervalWithFlux; neither path authorizes production.
export function refineWaterInterval(grid,input,{maxEdgeEvaluations=4000000,maxDepthM=1e-4,relativeVolumeL1=1e-4,relativeEdgeL1=null}={}){
  validateSimulationGrid(grid);
  check(input.soil&&input.period?.length===grid.cellCount&&Array.from(input.period).every(v=>[15,30,60].includes(v)),'PROFILE');
  check(Number.isSafeInteger(maxEdgeEvaluations)&&maxEdgeEvaluations>=1&&maxEdgeEvaluations<=8000000,'BUDGET');
  for(const v of [maxDepthM,relativeVolumeL1])check(Number.isFinite(v)&&v>=0,'THRESHOLD');
  check(relativeEdgeL1===null||Number.isFinite(relativeEdgeL1)&&relativeEdgeL1>=0,'EDGE_THRESHOLD');
  const thresholds={maxDepthM,relativeVolumeL1,relativeEdgeL1},attempts=[];
  let mixedCost=0;
  for(let e=0;e<grid.edgeCount;e++)mixedCost+=60/Math.min(input.period[grid.edgeCells[2*e]],input.period[grid.edgeCells[2*e+1]]);
  const modes=[{name:'mixed',quantum:15,work:mixedCost},...QUANTA.map(q=>({name:'uniform',quantum:q,work:grid.edgeCount*(60/q)}))];
  let used=0,previous=null;
  const report=(reason,result=null,selected=null,comparison=null)=>({schema:relativeEdgeL1===null?'r03f2b-refinement-guard-v1':'r03f3b2-flux-refinement-v1',accepted:result!==null,reason,selected,comparison,result,attempts,edgeEvaluations:used,maxEdgeEvaluations,thresholds,productionApproved:false});
  const within=e=>e.maxDepthM<=maxDepthM&&e.relativeVolumeL1!==null&&e.relativeVolumeL1<=relativeVolumeL1;
  for(const m of modes){
    if(used+m.work>maxEdgeEvaluations)return report('WORK_BUDGET_EXHAUSTED');
    const period=m.name==='mixed'?input.period:new Float64Array(grid.cellCount).fill(m.quantum);
    const r=solveSurfaceTrial(grid,{...input,period,quantum:m.quantum});
    used+=m.work;
    check(r.summary.events===m.work&&r.summary.maxLocalToleranceRatio<=1,'AUDIT');
    const item={mode:m.name,quantum:m.quantum,events:r.summary.events,active:r.summary.active,limited:r.summary.limited,residualM3:r.summary.residualM3,maxLocalToleranceRatio:r.summary.maxLocalToleranceRatio,comparison:null};
    if(previous){
      const errors={surface:depthError(grid,previous.result.water,r.water),soil:depthError(grid,previous.result.soilWater,r.soilWater)};
      const forward=grossFluxError(previous.result.forward,r.forward),reverse=grossFluxError(previous.result.reverse,r.reverse);
      const stocksPassed=within(errors.surface)&&within(errors.soil);
      const limiterPassed=previous.result.summary.limited===0&&r.summary.limited===0;
      const edgeWithin=e=>e.relativeL1!==null&&e.relativeL1<=relativeEdgeL1;
      const fluxPassed=relativeEdgeL1===null?null:edgeWithin(forward)&&edgeWithin(reverse);
      const eligible=stocksPassed&&limiterPassed&&(fluxPassed===null||fluxPassed);
      item.comparison={against:previous.index,...errors,forward,reverse,stocksPassed,limiterPassed,fluxPassed,eligible};
      attempts.push(item);
      if(eligible)return report('PROVISIONAL_PAIR_PASSED',previous.result,{index:previous.index,mode:previous.mode,quantum:previous.quantum},item.comparison);
    }else attempts.push(item);
    previous={result:r,index:attempts.length-1,mode:m.name,quantum:m.quantum};
  }
  return report('REFINEMENT_FLOOR_REACHED');
}

// The new entry point cannot accidentally disable its directional flux gate.
export function refineWaterIntervalWithFlux(grid,input,options={}){
  const relativeEdgeL1=options.relativeEdgeL1===undefined?1e-4:options.relativeEdgeL1;
  check(Number.isFinite(relativeEdgeL1)&&relativeEdgeL1>=0,'EDGE_THRESHOLD');
  return refineWaterInterval(grid,input,{...options,relativeEdgeL1});
}
