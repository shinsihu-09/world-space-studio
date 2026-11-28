// R03F2-B: bounded retry from identical 60-second initial stocks.
// A whole-minute global fallback, not asynchronous local time integration.
import {solveSurfaceTrial} from './lts-surface.js';
import {depthError} from './lts-convergence.js';
import {validateSimulationGrid} from '../../preview/engine/simulation-grid.js';
const check=(v,c)=>{if(!v)throw Error('LTS_REFINE_'+c);};
const QUANTA=Object.freeze([15,7.5,3.75,1.875,.9375,.46875,.234375,.1171875,.05859375]);
export function refineWaterInterval(grid,input,{maxEdgeEvaluations=4000000,maxDepthM=1e-4,relativeVolumeL1=1e-4}={}){
  validateSimulationGrid(grid);
  check(input.soil&&input.period?.length===grid.cellCount&&Array.from(input.period).every(v=>[15,30,60].includes(v)),'PROFILE');
  check(Number.isSafeInteger(maxEdgeEvaluations)&&maxEdgeEvaluations>=1&&maxEdgeEvaluations<=8000000,'BUDGET');
  for(const v of [maxDepthM,relativeVolumeL1])check(Number.isFinite(v)&&v>=0,'THRESHOLD');
  const thresholds={maxDepthM,relativeVolumeL1},attempts=[];
  let mixedCost=0;
  for(let e=0;e<grid.edgeCount;e++)mixedCost+=60/Math.min(input.period[grid.edgeCells[2*e]],input.period[grid.edgeCells[2*e+1]]);
  const modes=[{name:'mixed',quantum:15,work:mixedCost},...QUANTA.map(q=>({name:'uniform',quantum:q,work:grid.edgeCount*(60/q)}))];
  let used=0,previous=null;
  const report=(reason,result=null,selected=null,comparison=null)=>({schema:'r03f2b-refinement-guard-v1',accepted:result!==null,reason,selected,comparison,result,attempts,edgeEvaluations:used,maxEdgeEvaluations,thresholds,productionApproved:false});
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
      const eligible=previous.result.summary.limited===0&&r.summary.limited===0&&within(errors.surface)&&within(errors.soil);
      item.comparison={against:previous.index,...errors,eligible};
      attempts.push(item);
      if(eligible)return report('PROVISIONAL_PAIR_PASSED',previous.result,{index:previous.index,mode:previous.mode,quantum:previous.quantum},item.comparison);
    }else attempts.push(item);
    previous={result:r,index:attempts.length-1,mode:m.name,quantum:m.quantum};
  }
  return report('REFINEMENT_FLOOR_REACHED');
}
