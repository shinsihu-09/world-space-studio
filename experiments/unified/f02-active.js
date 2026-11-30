import {refineSimulationRegion,coarsenSimulationRegion} from './spatial-regrid.js';
import {auditTrialTransition} from './w3-remesh-trial.js';
import {splitRainRows} from './w3-adaptive-candidate.js';
import {auditNativeGrid} from './w1-grid-audit.js';
import {auditNativeTransition} from './w1-conservation-audit.js';
import {prepareExperimentalConservativeContext} from './global-climate-forcing.js';
import {advanceReferenceLandscape} from './erosion.js';
import {getTileChildren} from './world-core.js';
const check=(v,c)=>{if(!v)throw Error('F02_'+c);};
export function activateDetail(base,parent){
 check(base.grid.cellCount===49152&&typeof parent==='string'&&/^[PN][XYZ]\/6\/\d+\/\d+$/.test(parent)&&base.grid.cellIndex.has(parent),'SELECT_LEVEL_6');
 check(!base.spatialAdaptation.config.enabled&&!base.subsurface?.columnIds?.length&&!base.subsurfaceCavityStorage?.profiles?.some(p=>p.cavities.length),'PROFILE');
 const state=refineSimulationRegion(base,parent);check(state.grid.cellCount===49155,'CELL_BUDGET');
 auditTrialTransition(base,state,parent,true);auditNativeGrid(state.grid);
 const {rows,daily}=splitRainRows(base,state,parent);
 check(rows.length===base.provenance.rainfallInput.series.intervalStartTicks.length&&rows.length*state.grid.cellCount*8<=3*1024*1024,'RATE_BUDGET');
 return {state,detail:{parent,rows,daily}};
}
export function stepDetail(state,detail){
 check(state.grid.cellCount===49155&&detail&&getTileChildren(detail.parent).every(id=>state.grid.cellIndex.has(id)),'ACTIVE_PROFILE');
 const start=state.clock.ticks,end=start+60000000n;
 const context=prepareExperimentalConservativeContext(state.grid,state.provenance.rainfallInput,start,end,detail.rows);
 const next=advanceReferenceLandscape(state,{seconds:60},{rainfallContext:context});
 const audit=auditNativeTransition(state,next);check(audit.ok&&audit.localWater.status==='checked','NATIVE_AUDIT');
 return next;
}
export function deactivateDetail(state,detail){
 check(detail&&state.grid.cellCount===49155,'NO_DETAIL');
 const next=coarsenSimulationRegion(state,detail.parent);auditTrialTransition(state,next,detail.parent,false);auditNativeGrid(next.grid);check(next.grid.cellCount===49152,'MERGE_COUNT');return next;
}
export function detailView(detail,state){return detail?{parent:detail.parent,children:getTileChildren(detail.parent).map(id=>({id,areaM2:state.grid.areas[state.grid.cellIndex.get(id)]})),cells:state.grid.cellCount,rateNumericBytes:detail.rows.length*state.grid.cellCount*8,mode:'conservative-single-parent-v1'}:null;}
