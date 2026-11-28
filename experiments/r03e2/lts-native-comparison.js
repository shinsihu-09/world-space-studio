// R03F3-A: read-only comparison against the actual accepted native transition.
// A numerical match is necessary but not sufficient for replacement.
import {stepEarth} from '../../preview/earth-model.js';
import {buildIntervalLedger} from '../../preview/engine/w2-interval-ledger.js';
import {createMaterialResponse} from '../../preview/engine/material-properties.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
import {earthSoilInput} from './lts-soil.js';
import {refineWaterInterval} from './lts-refinement-guard.js';
import {depthError} from './lts-convergence.js';
const check=(v,c)=>{if(!v)throw Error('LTS_NATIVE_'+c);};
function difference(a,b){
 check(a instanceof Float64Array&&b instanceof Float64Array&&a.length===b.length,'SHAPE');
 let maxAbsolute=0,changed=0;const diff=new Float64Array(a.length);
 for(let i=0;i<a.length;i++){check(Number.isFinite(a[i])&&Number.isFinite(b[i]),'VALUE');const d=Math.abs(a[i]-b[i]);diff[i]=d;maxAbsolute=Math.max(maxAbsolute,d);if(d!==0)changed++;}
 return {changed,maxAbsolute,absoluteL1:sum(diff)};
}
function fluxError(a,b){
 const d=difference(a,b),reference=sum(b);
 return {...d,reference,relativeL1:reference===0?(d.absoluteL1===0?0:null):d.absoluteL1/reference};
}
export function compareNativeWaterInterval(state){
 const input=earthSoilInput(state),g=state.grid;
 const guard=refineWaterInterval(g,input);
 if(!guard.accepted)return {schema:'r03f3a-native-shadow-v1',candidateAccepted:false,guardReason:guard.reason,productionApproved:false,reasons:['CANDIDATE_REJECTED']};
 const native=stepEarth(state),ledger=buildIntervalLedger(state,native),history=native.drainage.lastFlow,r=guard.result;
 check(native.clock.ticks-state.clock.ticks===60000000n&&native.grid.cellCount===g.cellCount&&native.grid.edgeCount===g.edgeCount&&native.grid.cellIds.every((id,i)=>id===g.cellIds[i])&&native.grid.edgeCells.every((v,i)=>v===g.edgeCells[i]),'INTERVAL_GRID');
 const surface=depthError(g,r.water,native.fields.surfaceWater),soil=depthError(g,r.soilWater,native.fields.soilWater);
 const rain=fluxError(r.postings.rain,history.rainByCell),forward=fluxError(r.forward,history.edgeForward),reverse=fluxError(r.reverse,history.edgeReverse);
 const candidateEvap=Float64Array.from(r.postings.surfaceEvap,(v,i)=>v+r.postings.soilEvap[i]);
 const evaporation=fluxError(candidateEvap,history.evaporationByCell);
 const changedFields={};
 for(const k of ['bedrockElevation','sedimentMass','suspendedSedimentMass','porosity','vegetationCover'])changedFields[k]=difference(state.fields[k],native.fields[k]);
 const response=createMaterialResponse(state),roughness=response?response.roughnessFactor:null;
 let minRoughness=1,maxRoughness=1,nonUnitRoughnessCells=0;
 if(roughness){minRoughness=Infinity;maxRoughness=0;for(const v of roughness){check(Number.isFinite(v)&&v>0,'ROUGHNESS');minRoughness=Math.min(minRoughness,v);maxRoughness=Math.max(maxRoughness,v);if(v!==1)nonUnitRoughnessCells++;}}
 const thresholds={maxDepthM:1e-4,relativeVolumeL1:1e-4,relativeEdgeL1:1e-4};
 const within=e=>e.maxDepthM<=thresholds.maxDepthM&&e.relativeVolumeL1!==null&&e.relativeVolumeL1<=thresholds.relativeVolumeL1;
 const edgeWithin=e=>e.relativeL1!==null&&e.relativeL1<=thresholds.relativeEdgeL1;
 const reasons=['NATIVE_COUPLING_NOT_REPRODUCED','NATIVE_ADAPTIVE_TIMESTEP_NOT_REPRODUCED'];
 if(nonUnitRoughnessCells)reasons.push('SPATIAL_ROUGHNESS_NOT_REPRODUCED');
 if(Object.values(changedFields).some(x=>x.changed>0))reasons.push('NATIVE_NONWATER_FIELDS_CHANGED');
 if(!within(surface)||!within(soil))reasons.push('STOCK_ERROR');
 if(!edgeWithin(forward)||!edgeWithin(reverse))reasons.push('EDGE_FLUX_ERROR');
 if(!edgeWithin(rain)||!edgeWithin(evaporation))reasons.push('EXTERNAL_SOURCE_ERROR');
 return {schema:'r03f3a-native-shadow-v1',candidateAccepted:true,productionApproved:false,reasons,thresholds,startTicks:String(state.clock.ticks),endTicks:String(native.clock.ticks),cells:g.cellCount,edges:g.edgeCount,selected:guard.selected,candidate:r.summary,native:{rainM3:native.hydrology.lastRun.rainInput,evaporationM3:native.hydrology.lastRun.evaporated,infiltrationM3:native.hydrology.lastRun.infiltrated,waterResidualKg:ledger.checks.water.residual,processIds:native.lastStep.processIds,diagnostics:ledger.diagnostics},errors:{surface,soil,rain,evaporation,forward,reverse},changedFields,roughness:{min:minRoughness,max:maxRoughness,nonUnitCells:nonUnitRoughnessCells},numericScreenPassed:within(surface)&&within(soil)&&[rain,evaporation,forward,reverse].every(edgeWithin)};
}
