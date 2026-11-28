// R03E2-B: bounded self-convergence study, not an exact solution or production gate.
import {solveSurfaceTrial} from './lts-surface.js';
import {compensatedSum} from '../../preview/engine/simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('LTS_CONVERGENCE_'+c);};
export function depthError(grid,a,b){
  const n=grid.cellCount;
  check(a instanceof Float64Array&&b instanceof Float64Array&&a.length===n&&b.length===n,'SHAPE');
  const diff=new Float64Array(n);let maxDepthM=0;
  for(let i=0;i<n;i++){
    check(Number.isFinite(a[i])&&Number.isFinite(b[i])&&a[i]>=0&&b[i]>=0,'STOCK');
    diff[i]=Math.abs(a[i]-b[i]);maxDepthM=Math.max(maxDepthM,diff[i]/grid.areas[i]);
  }
  const absoluteVolumeM3=compensatedSum(diff),areaM2=compensatedSum(grid.areas),referenceM3=compensatedSum(b);
  return {maxDepthM,meanAbsoluteDepthM:absoluteVolumeM3/areaM2,absoluteVolumeM3,relativeVolumeL1:referenceM3===0?(absoluteVolumeM3===0?0:null):absoluteVolumeM3/referenceM3};
}
// Explicit provisional screening thresholds (not measured physical uncertainty).
export function assessSurfaceConvergence(grid,input,{maxDepthM=1e-4,relativeVolumeL1=1e-4,refinementSlackM=1e-12}={}){
  for(const x of [maxDepthM,relativeVolumeL1,refinementSlackM])check(Number.isFinite(x)&&x>=0,'THRESHOLD');
  const mixed=solveSurfaceTrial(grid,{...input,quantum:15});
  const levels=[15,7.5,3.75,1.875].map(dt=>solveSurfaceTrial(grid,{...input,quantum:dt,period:new Float64Array(grid.cellCount).fill(dt)}));
  const pairwise=levels.slice(1).map((r,i)=>({coarse:levels[i].summary.quantum,fine:r.summary.quantum,...depthError(grid,levels[i].water,r.water)}));
  const finest=levels.at(-1),candidate=depthError(grid,mixed.water,finest.water),last=pairwise.at(-1);
  const contracting=pairwise.slice(1).every((r,i)=>r.maxDepthM<=pairwise[i].maxDepthM+refinementSlackM&&r.meanAbsoluteDepthM<=pairwise[i].meanAbsoluteDepthM+refinementSlackM);
  const within=e=>e.maxDepthM<=maxDepthM&&e.relativeVolumeL1!==null&&e.relativeVolumeL1<=relativeVolumeL1;
  const reasons=[];if(!contracting)reasons.push('NONCONTRACTING_REFINEMENT');if(!within(last))reasons.push('REFERENCE_NOT_RESOLVED');if(!within(candidate))reasons.push('CANDIDATE_ERROR');
  return {schema:'r03e2b-self-convergence-v1',thresholds:{maxDepthM,relativeVolumeL1,refinementSlackM},mixed:mixed.summary,uniform:levels.map(r=>r.summary),pairwise,candidate,contracting,screeningPassed:reasons.length===0,reasons,productionApproved:false};
}
