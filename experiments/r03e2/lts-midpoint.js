// R03F3-B3: source half-step / explicit midpoint transport / source half-step.
// Fixed terrain, scalar roughness, two pools; no coupled landscape acceptance.
// Unsafe trials return no state, never silently reduce physical flux.
import {validateSimulationGrid} from '../../preview/engine/simulation-grid.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
import {solveSurfaceTrial} from './lts-surface.js';
import {depthError} from './lts-convergence.js';
import {grossFluxError} from './lts-refinement-guard.js';
const check=(v,c)=>{if(!v)throw Error('LTS_MIDPOINT_'+c);};
const nn=v=>Number.isFinite(v)&&v>=0;
const tol=(...a)=>1e-8+1e-12*Math.max(1,...a.map(Math.abs));
const QUANTA=[15,7.5,3.75,1.875,.9375];
export function solveMidpointTrial(grid,{initial,bed,rainRate,soil,manningN=.035,safety=.25,slopeFloor=1e-8,quantum=15},{maxEdgeEvaluations=8000000,scheme='midpoint'}={}){
 check(['midpoint','ssprk2'].includes(scheme),'SCHEME');
 validateSimulationGrid(grid);
 const n=grid.cellCount,m=grid.edgeCount;
 check(QUANTA.includes(quantum),'QUANTUM');
 check(Number.isSafeInteger(maxEdgeEvaluations)&&maxEdgeEvaluations>=1&&maxEdgeEvaluations<=8000000,'BUDGET');
 check(Number.isFinite(manningN)&&manningN>=.005&&manningN<=1&&Number.isFinite(safety)&&safety>0&&safety<=.5&&Number.isFinite(slopeFloor)&&slopeFloor>=1e-12&&slopeFloor<=1e-3,'CONFIG');
 check(soil&&Object.keys(soil).sort().join('|')==='capacity|evaporationRate|infiltrationRate|initial','SOIL');
 for(const [arr,pred] of [[initial,nn],[bed,Number.isFinite],[rainRate,nn],...Object.values(soil).map(v=>[v,nn])])check(arr instanceof Float64Array&&arr.length===n&&arr.every(pred),'INPUT');
 for(let i=0;i<n;i++)check(soil.initial[i]<=soil.capacity[i],'CAPACITY');
 const ticks=60/quantum,planned=2*m*ticks;
 let edgeEvaluations=0,completed=0,stability=null;
 const reject=reason=>({accepted:false,reason,scheme,stability,edgeEvaluations,completed,plannedEdgeEvaluations:planned,result:null,productionApproved:false});
 if(planned>maxEdgeEvaluations)return reject('WORK_BUDGET_EXHAUSTED');
 const water=initial.slice(),soilWater=soil.initial.slice(),mid=new Float64Array(n),stage2=new Float64Array(n);
 const rain=new Float64Array(n),infiltrated=new Float64Array(n),surfaceEvap=new Float64Array(n),soilEvap=new Float64Array(n);
 const fw=new Float64Array(m),rv=new Float64Array(m),rates=new Float64Array(m),head=new Float64Array(n),out=new Float64Array(n),inc=new Float64Array(n),conductance=new Float64Array(n);
 const source=dt=>{
   for(let i=0;i<n;i++){
     const a=grid.areas[i],r=rainRate[i]*a*dt,d=soil.evaporationRate[i]*a*dt,inf=soil.infiltrationRate[i]*a*dt;
     check(nn(r)&&nn(d)&&nn(inf),'SOURCE_RATE');
     water[i]+=r;rain[i]+=r;
     const se=Math.min(water[i],d),te=Math.min(soilWater[i],d-se);
     water[i]-=se;soilWater[i]-=te;surfaceEvap[i]+=se;soilEvap[i]+=te;
     const v=Math.min(water[i],inf,soil.capacity[i]-soilWater[i]);
     check(nn(v),'INFILTRATION');water[i]-=v;soilWater[i]+=v;infiltrated[i]+=v;
     check(nn(water[i])&&nn(soilWater[i])&&soilWater[i]<=soil.capacity[i],'SOURCE_STOCK');
   }
 };
 // Evaluate the same graph law at a trial stock; audit both endpoint
 // conductivity and original donor budget before any accepted posting.
 const transport=(at,base,dt,target,weight)=>{
   out.fill(0);inc.fill(0);conductance.fill(0);
   for(let i=0;i<n;i++){head[i]=bed[i]+at[i]/grid.areas[i];check(Number.isFinite(head[i]),'HEAD');}
   for(let e=0;e<m;e++){
     const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1],d=head[a]-head[b],dist=grid.centerDistances[e],depth=Math.max(0,Math.max(head[a],head[b])-Math.max(bed[a],bed[b]));
     const c=d===0||depth===0?0:grid.edgeLengths[e]*depth**(5/3)/(manningN*dist*Math.sqrt(Math.max(Math.abs(d)/dist,slopeFloor)));
     const v=d*c*dt;check(nn(c)&&Number.isFinite(v),'FLUX');rates[e]=v;conductance[a]+=c*dt;conductance[b]+=c*dt;
     if(v>=0){out[a]+=v;inc[b]+=v;}else{out[b]-=v;inc[a]-=v;}
   }
   edgeEvaluations+=m;
   for(let i=0;i<n;i++){
     if(!nn(out[i])||!nn(inc[i])||!nn(conductance[i])||out[i]>safety*base[i]||conductance[i]>safety*grid.areas[i]){
       stability={cell:i,baseM3:base[i],stageM3:at[i],outM3:out[i],incomingM3:inc[i],weightedConductance:conductance[i],areaM2:grid.areas[i],donorExceeded:out[i]>safety*base[i],conductanceExceeded:conductance[i]>safety*grid.areas[i]};
       return false;
     }
   }
   for(let i=0;i<n;i++){target[i]=(base[i]-out[i])+inc[i];check(nn(target[i]),'TRANSPORT_STOCK');}
   if(weight>0)for(let e=0;e<m;e++){const v=rates[e]*weight;if(v>=0)fw[e]+=v;else rv[e]-=v;}
   return true;
 };
 for(let k=0;k<ticks;k++){
   source(quantum/2);
   if(scheme==='midpoint'){
     if(!transport(water,water,quantum/2,mid,0))return reject('PREDICTOR_STABILITY');
     if(!transport(mid,water,quantum,water,1))return reject('CORRECTOR_STABILITY');
   }else{
     // SSPRK(2,2): two independently admissible forward Euler stages,
     // then convex combination with the original stock. Half-weight gross
     // postings for each stage give exactly the same algebraic net transfer.
     if(!transport(water,water,quantum,mid,.5))return reject('SSP_STAGE1_STABILITY');
     if(!transport(mid,mid,quantum,stage2,.5))return reject('SSP_STAGE2_STABILITY');
     for(let i=0;i<n;i++){water[i]=.5*water[i]+.5*stage2[i];check(nn(water[i]),'SSP_STOCK');}
   }
   source(quantum/2);completed++;
 }
 const net=new Float64Array(n),gross=new Float64Array(n);
 for(let e=0;e<m;e++){const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1],v=fw[e]-rv[e],g=fw[e]+rv[e];net[a]-=v;net[b]+=v;gross[a]+=g;gross[b]+=g;}
 let maxLocalToleranceRatio=0;
 for(let i=0;i<n;i++){
   const sr=water[i]-sum([initial[i],rain[i],net[i],-surfaceEvap[i],-infiltrated[i]]),st=tol(water[i],initial[i],rain[i],gross[i],surfaceEvap[i],infiltrated[i]);
   const tr=soilWater[i]-sum([soil.initial[i],infiltrated[i],-soilEvap[i]]),tt=tol(soilWater[i],soil.initial[i],infiltrated[i],soilEvap[i]);
   check(Math.abs(sr)<=st&&Math.abs(tr)<=tt,'CELL_BALANCE');
   check(Math.abs(rain[i]-rainRate[i]*grid.areas[i]*60)<=tol(rain[i]),'RAIN');
   maxLocalToleranceRatio=Math.max(maxLocalToleranceRatio,Math.abs(sr)/st,Math.abs(tr)/tt);
 }
 const start=sum([sum(initial),sum(soil.initial)]),end=sum([sum(water),sum(soilWater)]),rainM3=sum(rain),evapM3=sum([sum(surfaceEvap),sum(soilEvap)]);
 const residualM3=end-sum([start,rainM3,-evapM3]);
 check(Math.abs(residualM3)<=tol(start,end,rainM3,evapM3)&&edgeEvaluations===planned,'GLOBAL');
 return {accepted:true,reason:'CONSERVATIVE_TRIAL',scheme,completed,edgeEvaluations,plannedEdgeEvaluations:planned,productionApproved:false,result:{water,soilWater,forward:fw,reverse:rv,postings:{rain,infiltrated,surfaceEvap,soilEvap},summary:{seconds:60,quantum,cells:n,edges:m,edgeEvaluations,rainM3,evapM3,residualM3,maxLocalToleranceRatio}}};
}
export function compareMidpointRefinement(grid,input,{scheme='midpoint'}={}){
 const compare=(a,b)=>({surface:depthError(grid,a.water,b.water),soil:depthError(grid,a.soilWater,b.soilWater),forward:grossFluxError(a.forward,b.forward),reverse:grossFluxError(a.reverse,b.reverse)});
 // Equal-work comparisons: midpoint uses two edge evaluations per step,
 // so compare midpoint dt with original Euler dt/2.
 const rows=[];
 for(const quantum of [15,7.5,3.75]){
   const mid=solveMidpointTrial(grid,{...input,quantum},{scheme});
   if(!mid.accepted)return {schema:'r03f3b3-midpoint-v1',scheme,accepted:false,reason:mid.reason,failedQuantum:quantum,stability:mid.stability,rows:rows.map(x=>({quantum:x.quantum,edgeEvaluations:x.mid.edgeEvaluations})),productionApproved:false};
   const euler=solveSurfaceTrial(grid,{...input,quantum:quantum/2,period:new Float64Array(grid.cellCount).fill(quantum/2)});
   check(mid.edgeEvaluations===euler.summary.events,'EQUAL_WORK');
   rows.push({quantum,mid,euler});
 }
 const reference=solveMidpointTrial(grid,{...input,quantum:.9375},{maxEdgeEvaluations:8000000,scheme});
 // For the full Earth grid the fine reference would exceed the per-call
 // budget; use 1.875 seconds, explicitly recording the actual reference.
 const ref=reference.accepted?reference:reference.reason==='WORK_BUDGET_EXHAUSTED'?solveMidpointTrial(grid,{...input,quantum:1.875},{scheme}):reference;
 if(!ref.accepted)return {schema:'r03f3b3-midpoint-v1',scheme,accepted:false,reason:ref.reason,stability:ref.stability,rows:[],productionApproved:false};
 const summary=rows.map(({quantum,mid,euler})=>({quantum,edgeEvaluations:mid.edgeEvaluations,midpoint:mid.result.summary,euler:euler.summary,midpointError:compare(mid.result,ref.result),eulerError:compare(euler,ref.result)}));
 return {schema:'r03f3b3-midpoint-v1',scheme,accepted:true,referenceQuantum:ref.result.summary.quantum,reference:ref.result.summary,rows:summary,productionApproved:false,scope:'finite self-reference, not exact solution; no general order proof'};
}
