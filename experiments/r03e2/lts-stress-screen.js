// R03F2-A: fail-closed strong-flow screening, not a native solver or acceptance.
// A positivity limiter can preserve mass while suppressing physically important
// flux. Report limiter use separately from convergence and conservation.
import {runWaterSeries} from './lts-water-series.js';
import {depthError} from './lts-convergence.js';
const check=(v,c)=>{if(!v)throw Error('LTS_STRESS_'+c);};
export function screenStrongFlow(grid,input,forcing,{maxDepthM=1e-4,relativeVolumeL1=1e-4,refinementSlackM=1e-12}={}){
  for(const v of [maxDepthM,relativeVolumeL1,refinementSlackM])check(Number.isFinite(v)&&v>=0,'THRESHOLD');
  check(Array.isArray(forcing)&&forcing.length>0&&forcing.length<=10,'HORIZON');
  const thresholds={maxDepthM,relativeVolumeL1,refinementSlackM};
  const run=(configuration)=>runWaterSeries(grid,configuration,forcing);
  const mixed=run({...input,quantum:15}),levels=[15,7.5,3.75,1.875].map(quantum=>run({...input,quantum,period:new Float64Array(grid.cellCount).fill(quantum)}));
  const errors=(a,b)=>({surface:depthError(grid,a.water,b.water),soil:depthError(grid,a.soil,b.soil)});
  const candidate=errors(mixed,levels.at(-1)),pairwise=levels.slice(1).map((r,i)=>errors(levels[i],r));
  const summarize=r=>{
    const active=r.intervals.reduce((n,x)=>n+x.active,0),limited=r.intervals.reduce((n,x)=>n+x.limited,0);
    check(Number.isSafeInteger(active)&&Number.isSafeInteger(limited)&&limited>=0&&limited<=active&&active<=r.summary.edgeEvents,'COUNTS');
    return {...r.summary,active,limited,limitedFraction:active?limited/active:0};
  };
  const mixedSummary=summarize(mixed),uniform=levels.map((r,i)=>({...summarize(r),quantum:[15,7.5,3.75,1.875][i]}));
  const within=e=>e.maxDepthM<=maxDepthM&&e.relativeVolumeL1!==null&&e.relativeVolumeL1<=relativeVolumeL1;
  const withinBoth=e=>within(e.surface)&&within(e.soil);
  const contracting=pairwise.slice(1).every((e,i)=>['surface','soil'].every(k=>e[k].maxDepthM<=pairwise[i][k].maxDepthM+refinementSlackM&&e[k].meanAbsoluteDepthM<=pairwise[i][k].meanAbsoluteDepthM+refinementSlackM));
  // Zero limiter use is a deliberately conservative provisional eligibility
  // criterion. No automatic solver substitution or clipping is performed.
  const reasons=[];
  if(mixedSummary.limited>0)reasons.push('CANDIDATE_LIMITED');
  if(uniform.at(-1).limited>0)reasons.push('REFERENCE_LIMITED');
  if(!contracting)reasons.push('NONCONTRACTING_REFINEMENT');
  if(!withinBoth(pairwise.at(-1)))reasons.push('REFERENCE_NOT_RESOLVED');
  if(!withinBoth(candidate))reasons.push('CANDIDATE_ERROR');
  return {schema:'r03f2a-stress-screen-v1',thresholds,mixed:mixedSummary,uniform,pairwise,candidate,contracting,reasons,screeningPassed:reasons.length===0,productionApproved:false};
}
