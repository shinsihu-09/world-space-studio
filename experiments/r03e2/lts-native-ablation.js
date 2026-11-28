// R03F3-B1: controlled same-state comparison, not an accepted state writer.
// Native hydrology alone freezes sediment; the coupled step remains authoritative.
import {advanceHydrology} from '../../preview/engine/hydrology.js';
import {stepEarth,assertEarthTransition} from '../../preview/earth-model.js';
import {earthSoilInput} from './lts-soil.js';
import {solveSurfaceTrial} from './lts-surface.js';
import {depthError} from './lts-convergence.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('LTS_ABLATION_'+c);};
function flux(a,b){
 check(a instanceof Float64Array&&b instanceof Float64Array&&a.length===b.length,'SHAPE');
 let maxAbsoluteM3=0;const d=new Float64Array(a.length);
 for(let i=0;i<a.length;i++){check(Number.isFinite(a[i])&&Number.isFinite(b[i])&&a[i]>=0&&b[i]>=0,'FLUX');d[i]=Math.abs(a[i]-b[i]);maxAbsoluteM3=Math.max(maxAbsoluteM3,d[i]);}
 const absoluteL1M3=sum(d),referenceM3=sum(b);
 return {absoluteL1M3,referenceM3,maxAbsoluteM3,relativeL1:referenceM3===0?(absoluteL1M3===0?0:null):absoluteL1M3/referenceM3};
}
const view=s=>({water:s.fields.surfaceWater,soil:s.fields.soilWater,forward:s.drainage.lastFlow.edgeForward,reverse:s.drainage.lastFlow.edgeReverse,rain:s.drainage.lastFlow.rainByCell,evap:s.drainage.lastFlow.evaporationByCell});
const candidateView=r=>({water:r.water,soil:r.soilWater,forward:r.forward,reverse:r.reverse,rain:r.postings.rain,evap:Float64Array.from(r.postings.surfaceEvap,(v,i)=>v+r.postings.soilEvap[i])});
function compare(g,a,b){return {surface:depthError(g,a.water,b.water),soil:depthError(g,a.soil,b.soil),forward:flux(a.forward,b.forward),reverse:flux(a.reverse,b.reverse),rain:flux(a.rain,b.rain),evaporation:flux(a.evap,b.evap)};}
function nativeRun(state,secondsCap,coupled=false){
 const s=coupled?stepEarth(state):advanceHydrology(state,{seconds:60,config:{...state.hydrology.config,maxSubstepSeconds:secondsCap}});
 const audit=assertEarthTransition(state,s);
 check(s.clock.ticks-state.clock.ticks===60000000n&&audit.localWater.status==='checked','INTERVAL');
 const {processingMs,...stats}=s.hydrology.lastRun;
 if(!coupled)for(const k of ['sedimentMass','bedrockElevation','suspendedSedimentMass','porosity','vegetationCover'])check(s.fields[k].every((v,i)=>Object.is(v,state.fields[k][i])),'FIXED_FIELD_'+k);
 return {state:s,summary:{...stats,processIds:s.lastStep.processIds,localToleranceRatio:audit.localWater.maxToleranceRatio}};
}
export function compareNativeAblation(state){
 const g=state.grid,input=earthSoilInput(state),config=state.hydrology.config;
 check(config.edgeSlope==='centerline-v1'&&!state.materials.config.enabled,'PROFILE');
 const coupled=nativeRun(state,config.maxSubstepSeconds,true),uncoupled=nativeRun(state,config.maxSubstepSeconds);
 const mixed=solveSurfaceTrial(g,input),rows=[];
 for(const quantum of [15,7.5,3.75]){
   const native=nativeRun(state,quantum),trial=solveSurfaceTrial(g,{...input,quantum,period:new Float64Array(g.cellCount).fill(quantum)});
   const sameCadence=native.summary.retries===0&&native.summary.substeps===60/quantum&&native.summary.minSubstepSeconds===quantum;
   rows.push({quantum,sameCadence,native:native.summary,trial:trial.summary,trialVsNative:compare(g,candidateView(trial),view(native.state)),nativeVsDefault:compare(g,view(native.state),view(uncoupled.state))});
 }
 return {schema:'r03f3b1-native-ablation-v1',cells:g.cellCount,edges:g.edgeCount,startTicks:String(state.clock.ticks),endTicks:String(coupled.state.clock.ticks),nativeConfig:{...config},coupled:coupled.summary,uncoupled:uncoupled.summary,couplingEffect:compare(g,view(uncoupled.state),view(coupled.state)),mixedVsUncoupled:compare(g,candidateView(mixed),view(uncoupled.state)),rows,productionApproved:false,scope:'centerline scalar roughness only; effects not additive; native is not exact truth'};
}
