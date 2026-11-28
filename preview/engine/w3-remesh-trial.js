// Browser-safe diagnostic transaction adapted from W3-07 and MERGE-02.
// No change to accepted state, solver, checkpoints or forcing. One level-6 parent only.
import {refineSimulationRegion,coarsenSimulationRegion} from './spatial-regrid.js';
import {getTileChildren} from './world-core.js';
import {compensatedSum,validateSimulationState} from './simulation-state.js';
import {auditNativeGrid} from './w1-grid-audit.js';
import {prepareGlobalRainfallContext} from './global-climate-forcing.js';
import {GLOBAL_CLIMATE_DAY_TICKS,GLOBAL_CLIMATE_END_TICKS} from './global-climate-contract.js';
const stocks=['surfaceWater','soilWater','sedimentMass','suspendedSedimentMass','bedrockErodedMass'];
const materials=['materialId','rockTypeId','soilTypeId','solidDensity','bedrockDensity','porosity'];
const fail=m=>{throw Error('REMESH_TRIAL_'+m);};
const equal=(a,b)=>JSON.stringify(a,(_,v)=>typeof v==='bigint'?String(v):v)===JSON.stringify(b,(_,v)=>typeof v==='bigint'?String(v):v);
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(a),Math.abs(b));
export function auditTrialTransition(before,after,parent,split){
 const children=getTileChildren(parent),src=split?[parent]:children,dst=split?children:[parent];
 const ix=src.map(id=>before.grid.cellIndex.get(id)),jx=dst.map(id=>after.grid.cellIndex.get(id));
 if(ix.some(i=>i===undefined)||jx.some(i=>i===undefined)||after.grid.cellCount-before.grid.cellCount!==(split?3:-3))fail('LINEAGE');
 for(const k of ['clock','ledger','randomState','provenance','world'])if(!equal(before[k],after[k]))fail('HEADER_'+k);
 if(after.revision!==before.revision+1||after.grid.radius!==before.grid.radius||after.drainage.lastFlow!==null)fail('REVISION');
 if(!near(compensatedSum(ix.map(i=>before.grid.areas[i])),compensatedSum(jx.map(i=>after.grid.areas[i]))))fail('AREA');
 for(const k of materials)if(!ix.every(i=>jx.every(j=>before.fields[k][i]===after.fields[k][j])))fail('MATERIAL_'+k);
 const changed=new Set(src),targets=new Set(dst);let unchanged=0;
 for(let i=0;i<before.grid.cellCount;i++){const id=before.grid.cellIds[i];if(changed.has(id))continue;const j=after.grid.cellIndex.get(id);if(j===undefined||targets.has(id)||before.grid.areas[i]!==after.grid.areas[j])fail('UNCHANGED_GRID');for(const k of Object.keys(before.fields))if(before.fields[k][i]!==after.fields[k][j])fail('UNCHANGED_FIELD_'+k);unchanged++;}
 if(unchanged+dst.length!==after.grid.cellCount)fail('COVERAGE');
 const local={},global={};for(const k of stocks){const a=compensatedSum(ix.map(i=>before.fields[k][i])),b=compensatedSum(jx.map(i=>after.fields[k][i])),c=compensatedSum(before.fields[k]),d=compensatedSum(after.fields[k]);if(!near(a,b)||!near(c,d))fail('STOCK_'+k);local[k]=b-a;global[k]=d-c;}
 if(!validateSimulationState(after).conserved)fail('NATIVE_CONSERVATION');return {local,global,unchanged};
}
function rainDays(before,split,parent){const input=before.provenance.rainfallInput;const a=prepareGlobalRainfallContext(before.grid,input,0n,GLOBAL_CLIMATE_END_TICKS),b=prepareGlobalRainfallContext(split.grid,input,0n,GLOBAL_CLIMATE_END_TICKS),i=before.grid.cellIndex.get(parent),children=getTileChildren(parent).map(x=>split.grid.cellIndex.get(x));const area=before.grid.areas[i],childArea=compensatedSum(children.map(j=>split.grid.areas[j]));const rows=[];for(let day=0;day<5;day++){const t=BigInt(day)*GLOBAL_CLIMATE_DAY_TICKS,original=a.rateByCellAt(t,i)*area*86400*1000;const shadow=compensatedSum(children.map(j=>original*split.grid.areas[j]/childArea)),native=compensatedSum(children.map(j=>b.rateByCellAt(t,j)*split.grid.areas[j]*86400*1000));if(!near(original,shadow))fail('RAIN_SHADOW');rows.push({day:day+1,originalKg:original,shadowKg:shadow,shadowResidualKg:shadow-original,nativeKg:native,nativeDeltaKg:native-original});}return rows;}
export function trialRemesh(state,parent){if(state.grid.cellCount!==49152||state.grid.level!==7||state.spatialAdaptation.config.enabled||state.provenance?.forcingVersion!=='noaa-r2-global-daily-prate-v1'||state.subsurface?.columnIds?.length||state.subsurfaceCavityStorage?.profiles?.some(p=>p.cavities.length))fail('PROFILE');if(typeof parent!=='string'||! /^(PX|NX|PY|NY|PZ|NZ)\/6\/\d+\/\d+$/.test(parent)||!state.grid.cellIndex.has(parent))fail('SELECT_LEVEL_6');const start=performance.now(),split=refineSimulationRegion(state,parent),splitAudit=auditTrialTransition(state,split,parent,true),g1=auditNativeGrid(split.grid);const rain=rainDays(state,split,parent);const merged=coarsenSimulationRegion(split,parent),mergeAudit=auditTrialTransition(split,merged,parent,false),g2=auditNativeGrid(merged.grid);if(!state.grid.cellIds.every((id,i)=>id===merged.grid.cellIds[i]))fail('ROUNDTRIP_GRID');return {parent,ticks:String(state.clock.ticks),beforeCells:state.grid.cellCount,splitCells:split.grid.cellCount,mergedCells:merged.grid.cellCount,splitEdges:g1.edges,mergedEdges:g2.edges,splitAudit,mergeAudit,rain,elapsedMs:performance.now()-start,mode:'diagnostic-only',activated:false};}
