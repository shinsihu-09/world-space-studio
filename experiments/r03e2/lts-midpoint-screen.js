// R03F3-B4: assess the equal-work experiment without declaring its
// finest available finite solution to be exact. Never authorizes deployment.
const check=(v,c)=>{if(!v)throw Error('LTS_MIDSCREEN_'+c);};
const nn=v=>Number.isFinite(v)&&v>=0;
export function assessMidpointReport(report,{maxDepthM=1e-4,relativeVolumeL1=1e-4,relativeEdgeL1=1e-4}={}){
 const thresholds={maxDepthM,relativeVolumeL1,relativeEdgeL1};
 check(Object.values(thresholds).every(nn),'THRESHOLD');
 const result={schema:'r03f3b4-midpoint-screen-v1',thresholds,referenceResolved:false,rows:[],screeningPassed:false,productionApproved:false,reasons:[]};
 if(report?.accepted!==true){result.reasons.push('TRIAL_UNAVAILABLE');return result;}
 check(report.schema==='r03f3b3-midpoint-v1'&&report.rows?.length===3&&nn(report.referenceQuantum)&&report.referenceQuantum>0,'REPORT');
 const validRatio=v=>v===null||nn(v);
 function errors(e){
   for(const k of ['surface','soil'])check(nn(e[k]?.maxDepthM)&&nn(e[k]?.meanAbsoluteDepthM)&&validRatio(e[k]?.relativeVolumeL1),'STOCK_METRIC');
   for(const k of ['forward','reverse'])check(nn(e[k]?.absoluteL1M3)&&validRatio(e[k]?.relativeL1),'FLUX_METRIC');
   return {stocks:['surface','soil'].every(k=>e[k].maxDepthM<=maxDepthM&&e[k].relativeVolumeL1!==null&&e[k].relativeVolumeL1<=relativeVolumeL1),
      flux:['forward','reverse'].every(k=>e[k].relativeL1!==null&&e[k].relativeL1<=relativeEdgeL1)};
 }
 const noWorse=(a,b)=>a!==null&&b!==null&&a<=b;
 let previous=Infinity;
 for(const row of report.rows){
   check(nn(row.quantum)&&row.quantum>report.referenceQuantum&&row.quantum<previous,'ORDER');previous=row.quantum;
   check(Number.isSafeInteger(row.edgeEvaluations)&&row.edgeEvaluations>0&&row.edgeEvaluations===row.euler?.events&&row.edgeEvaluations===row.midpoint?.edgeEvaluations,'WORK');
   check(row.euler.limited===0&&nn(row.euler.maxLocalToleranceRatio)&&row.euler.maxLocalToleranceRatio<=1&&nn(row.midpoint.maxLocalToleranceRatio)&&row.midpoint.maxLocalToleranceRatio<=1,'CONSERVATION');
   const m=row.midpointError,e=row.eulerError,midpoint=errors(m),euler=errors(e);
   const directionNoWorse=['forward','reverse'].every(k=>noWorse(m[k].relativeL1,e[k].relativeL1));
   const directionImproved=directionNoWorse&&['forward','reverse'].some(k=>m[k].relativeL1<e[k].relativeL1);
   result.rows.push({quantum:row.quantum,edgeEvaluations:row.edgeEvaluations,midpoint,euler,directionNoWorse,directionImproved});
 }
 // Only use the finest comparison as a resolution screen when it is an
 // adjacent factor-two refinement. A nonadjacent pair is not equivalent.
 const last=report.rows.at(-1),adjacent=last.quantum===2*report.referenceQuantum;
 const finest=result.rows.at(-1).midpoint;
 result.referenceResolved=adjacent&&finest.stocks&&finest.flux;
 if(!adjacent)result.reasons.push('REFERENCE_PAIR_NOT_ADJACENT');
 if(!result.referenceResolved)result.reasons.push('REFERENCE_NOT_RESOLVED');
 if(!result.rows.some(r=>r.directionImproved))result.reasons.push('NO_EQUAL_WORK_DIRECTIONAL_IMPROVEMENT');
 if(!result.rows.some(r=>r.midpoint.stocks&&r.midpoint.flux&&r.directionNoWorse))result.reasons.push('NO_ELIGIBLE_EQUAL_WORK_PAIR');
 result.screeningPassed=result.reasons.length===0;
 return result;
}
