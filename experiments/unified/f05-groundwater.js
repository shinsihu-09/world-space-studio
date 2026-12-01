// E-F05: isolated native fixed-column experiment, no new shared resource owner.
// Existing historical surface forcing is retained. Added saturation water is an explicitly
// declared synthetic external input and belongs ONLY to the disposable trial.
import {stepEarth} from '../earth-model.js';
import {SUBSURFACE_LAYERS,SUBSURFACE_MODEL_VERSION,SUBSURFACE_GEOMETRY,prepareSubsurfacePlan} from './subsurface-contract.js';
import {applySimulationTransaction,validateSimulationState,compensatedSum as sum} from './simulation-state.js';
import {configureSubsurfaceNetworkFlow} from './subsurface-network.js';
import {getSubsurfaceHeadDiagnostics} from './subsurface-head-flow.js';
import {auditNativeTransition} from './w1-conservation-audit.js';
const check=(v,c)=>{if(!v)throw Error('E_F05_GROUND_'+c);};
const cfg={enabled:true,surfaceConductivityMmPerHour:1,interlayerConductivityMmPerHour:1,lateralConductivityMmPerHour:1,upperStorativity:.01,lowerStorativity:.01};
const close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
export function runGroundwaterTrial(base,cellId,scenario='native-water'){
 const i=base.grid.cellIndex.get(cellId),g=base.grid;
 check(g.cellCount===49152&&!base.subsurface&&!base.spatialAdaptation.config.enabled&&Number.isInteger(i)&&cellId.split('/')[1]==='7'&&base.fields.bedrockElevation[i]>0,'PROFILE');
 check(['native-water','synthetic-wet'].includes(scenario),'SCENARIO');
 const area=g.areas[i],external=scenario==='synthetic-wet'?area*.15:0;
 // Stage external water into the surface using the existing approved transaction.
 // The next transaction transfers, rather than copies, water into the upper layer.
 let s=external?applySimulationTransaction(base,{waterInput:external,update:({fields})=>{fields.surfaceWater[i]+=external;return {};},label:'E isolated synthetic initial water'}):base;
 const seed=scenario==='synthetic-wet'?external:s.fields.surfaceWater[i]*.25;
 const bank={schemaVersion:1,modelVersion:SUBSURFACE_MODEL_VERSION,geometry:SUBSURFACE_GEOMETRY,layers:SUBSURFACE_LAYERS.map(x=>({...x})),columnIds:[cellId],topElevationM:Float64Array.of(s.fields.bedrockElevation[i]),waterM3:Float64Array.of(seed,0),lastTransfer:null};
 s=applySimulationTransaction(s,{subsurfacePlan:prepareSubsurfacePlan(s,bank),update:({fields})=>{fields.surfaceWater[i]-=seed;return {};},label:'E isolated conservative column initialization'});
 s=configureSubsurfaceNetworkFlow(s,cfg);check(validateSimulationState(s).conserved,'INIT');
 const initial={surfaceM3:s.fields.surfaceWater[i],soilM3:s.fields.soilWater[i],upperM3:s.subsurface.waterM3[0],lowerM3:s.subsurface.waterM3[1]};
 const rows=[];
 for(let k=0;k<3;k++){
  const next=stepEarth(s),a=auditNativeTransition(s,next),h=next.subsurfaceFlow.lastRun;
  check(a.ok&&a.localWater.status==='checked'&&h?.columnIds[0]===cellId,'AUDIT');
  const upper=next.subsurface.waterM3[0],lower=next.subsurface.waterM3[1],down=h.surfaceToUpperM3[0],up=h.upperToSurfaceM3[0],percolate=h.upperToLowerM3[0],reverse=h.lowerToUpperM3[0];
  const expectedUpper=sum([s.subsurface.waterM3[0],down,-up,-percolate,reverse]),expectedLower=sum([s.subsurface.waterM3[1],percolate,-reverse]);
  check(close(upper,expectedUpper)&&close(lower,expectedLower)&&upper>=0&&lower>=0,'COLUMN_BALANCE');
  rows.push({tick:String(next.clock.ticks),surfaceM3:next.fields.surfaceWater[i],soilM3:next.fields.soilWater[i],upperM3:upper,lowerM3:lower,infiltrationM3:down,returnToSurfaceM3:up,percolationM3:percolate,reverseM3:reverse,upperResidualM3:upper-expectedUpper,lowerResidualM3:lower-expectedLower,globalResidualM3:a.water.residual});
  s=next;
 }
 return {schema:'e-f05-native-column-trial-v1',cellId,scenario,sourceTick:String(base.clock.ticks),areaM2:area,externalSyntheticWaterM3:external,seedTransferM3:seed,initial,rows,heads:getSubsurfaceHeadDiagnostics(s).columns[0],layers:SUBSURFACE_LAYERS.map(x=>({...x})),activeWorldChanged:false,scope:'actual native 60-second solver on an isolated trial; fixed 10m/40m trial porous columns, not calibrated soil stratigraphy; native lumped soil separate; return flow is a model diagnostic, not observed river baseflow'};
}
