// F02 bounded, non-committing comparison on the native physical state.
// Reuses the audited remesh and finite-volume solver, not a second stock owner.
import {getTileChildren} from './world-core.js';
import {refineSimulationRegion,coarsenSimulationRegion} from './spatial-regrid.js';
import {auditTrialTransition} from './w3-remesh-trial.js';
import {splitRainRows} from './w3-adaptive-candidate.js';
import {auditNativeGrid} from './w1-grid-audit.js';
import {auditNativeTransition} from './w1-conservation-audit.js';
import {prepareExperimentalConservativeContext} from './global-climate-forcing.js';
import {GLOBAL_CLIMATE_END_TICKS} from './global-climate-contract.js';
import {advanceReferenceLandscape} from './erosion.js';
import {stepEarth} from '../earth-model.js';
import {compensatedSum as sum} from './simulation-state.js';
const DT=60000000n,MAX_CELLS=49155,MAX_RATE_BYTES=3*1024*1024;
const check=(v,c)=>{if(!v)throw Error('F02_'+c);};
const near=(a,b,scale=0)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b),Math.abs(scale));
const stocks=['surfaceWater','soilWater','sedimentMass','suspendedSedimentMass','bedrockErodedMass'];
function summary(s,parent){const ids=s.grid.cellIndex.has(parent)?[parent]:getTileChildren(parent),ix=ids.map(id=>s.grid.cellIndex.get(id));check(ix.every(Number.isInteger),'REGION');return {cells:s.grid.cellCount,edges:s.grid.edgeCount,tick:String(s.clock.ticks),local:Object.fromEntries(stocks.map(k=>[k,sum(ix.map(i=>s.fields[k][i]))])),global:Object.fromEntries(stocks.map(k=>[k,sum(s.fields[k])])),areaM2:sum(ix.map(i=>s.grid.areas[i]))};}
function interval(a,b,parent){
 const audit=auditNativeTransition(a,b);check(audit.ok&&audit.localWater.status==='checked','NATIVE_AUDIT');
 const g=a.grid,h=b.drainage.lastFlow,ids=g.cellIndex.has(parent)?[parent]:getTileChildren(parent),ix=new Set(ids.map(id=>g.cellIndex.get(id)));let incoming=0,outgoing=0,interfaces=0;
 for(let e=0;e<g.edgeCount;e++){const l=ix.has(g.edgeCells[e*2]),r=ix.has(g.edgeCells[e*2+1]);if(l===r)continue;interfaces++;incoming+=l?h.edgeReverse[e]:h.edgeForward[e];outgoing+=l?h.edgeForward[e]:h.edgeReverse[e];}
 const water=s=>sum([...ix].flatMap(i=>[s.fields.surfaceWater[i],s.fields.soilWater[i]])),rain=sum([...ix].map(i=>h.rainByCell[i])),evap=sum([...ix].map(i=>h.evaporationByCell[i])),before=water(a),after=water(b),expected=sum([before,rain,-evap,incoming,-outgoing]);
 check(near(after,expected,before),'REGIONAL_BOUNDARY_WATER');
 return {tick:String(b.clock.ticks),rainM3:audit.localWater.rainM3,localRainM3:rain,localEvapM3:evap,incomingM3:incoming,outgoingM3:outgoing,interfaces,localResidualM3:after-expected,waterResidualM3:audit.water.residual,sedimentResidualKg:audit.sediment.residual,maxCellResidualM3:audit.localWater.maxResidualM3};
}
export function compareSpatialProfiles(base,parent){
 check(base?.grid?.cellCount===49152&&!base.spatialAdaptation.config.enabled&&base.provenance.forcingVersion==='noaa-r2-global-daily-prate-v1','PROFILE');
 check(typeof parent==='string'&&/^(PX|NX|PY|NY|PZ|NZ)\/6\/\d+\/\d+$/.test(parent)&&base.grid.cellIndex.has(parent),'SELECT_LEVEL_6');
 check(base.clock.ticks+2n*DT<=GLOBAL_CLIMATE_END_TICKS,'DATA_END');
 check(!base.subsurface?.columnIds?.length&&!base.subsurfaceCavityStorage?.profiles?.some(p=>p.cavities.length),'SUBSURFACE');
 const days=base.provenance.rainfallInput.series.intervalStartTicks.length;check(days*MAX_CELLS*8<=MAX_RATE_BYTES,'RATE_BUDGET');
 const start=summary(base,parent),coarse=[],fixed=[],dynamic=[];
 let c=base;for(let i=0;i<2;i++){const n=stepEarth(c);coarse.push(interval(c,n,parent));c=n;}const coarseEnd=summary(c,parent);c=null;
 const split=refineSimulationRegion(base,parent);check(split.grid.cellCount===MAX_CELLS,'CELL_BUDGET');
 const splitAudit=auditTrialTransition(base,split,parent,true),grid=auditNativeGrid(split.grid);
 const {rows,daily}=splitRainRows(base,split,parent);check(rows.length===days,'DAY_COUNT');
 const detailedStep=s=>{const ctx=prepareExperimentalConservativeContext(s.grid,s.provenance.rainfallInput,s.clock.ticks,s.clock.ticks+DT,rows);return advanceReferenceLandscape(s,{seconds:60},{rainfallContext:ctx});};
 let f=split;for(let i=0;i<2;i++){const n=detailedStep(f);fixed.push(interval(f,n,parent));f=n;}const fixedEnd=summary(f,parent);f=null;
 let d=detailedStep(split);dynamic.push(interval(split,d,parent));const merged=coarsenSimulationRegion(d,parent),mergeAudit=auditTrialTransition(d,merged,parent,false);auditNativeGrid(merged.grid);d=null;
 check(merged.grid.cellIds.every((id,i)=>id===base.grid.cellIds[i]),'ROUNDTRIP_GRID');
 const end=stepEarth(merged);dynamic.push(interval(merged,end,parent));const dynamicEnd=summary(end,parent);
 for(let i=0;i<2;i++){check(near(coarse[i].rainM3,fixed[i].rainM3)&&near(coarse[i].rainM3,dynamic[i].rainM3),'GLOBAL_RAIN');check(near(coarse[i].localRainM3,fixed[i].localRainM3)&&near(coarse[i].localRainM3,dynamic[i].localRainM3),'LOCAL_RAIN');}
 return {schema:'f02-spatial-comparison-v1',mode:'isolated-no-commit',parent,start,children:getTileChildren(parent).map(id=>({id,areaM2:split.grid.areas[split.grid.cellIndex.get(id)]})),splitCells:grid.cells,splitEdges:grid.edges,mixedInterfaces:grid.mixedInterfaces,splitAudit,mergeAudit,daily,
  profiles:[{mode:'coarse',intervals:coarse,end:coarseEnd},{mode:'fixed-refined',intervals:fixed,end:fixedEnd},{mode:'split-then-merge',intervals:dynamic,end:dynamicEnd}],
  limits:{maxCells:MAX_CELLS,maxRateNumericBytes:MAX_RATE_BYTES,rateNumericBytes:days*MAX_CELLS*8,stepsPerProfile:2},source:{terrain:'ETOPO 2022 derived 1 degree',climate:'NOAA R2 94x192 Gaussian daily',detail:'area-conservative synthetic subcells; no new observations'},acceptedWorldChanged:false};
}
