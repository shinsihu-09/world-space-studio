// U02: one authoritative native Earth state, no parallel synthetic stock.
import {EARTH_INPUTS,createEarth,stepEarth} from './earth-model.js';
import {getSimulationDiagnostics,validateSimulationState} from './engine/simulation-state.js';
import {stockSummary,buildIntervalLedger} from './engine/w2-interval-ledger.js';
import {recordCalculationInterval,calculationLayerValue,calculationInterval} from './engine/calculation-observation.js';
import {exportState} from './model.js';
import {observeEarth} from './earth-observe.js';
import {createBridge,observeRegions,transferWater} from './unified-region.js';
import {compensatedSum} from './engine/simulation-state.js';
import {createRegionalEcology,advanceRegionalEcology,observeEcology} from './unified-ecology.js';
import {createVillage,advanceNativeVillage,observeVillage} from './unified-village.js';
import {emptyHistory,appendHistory,sampleSnapshot,historyView} from './unified-history.js';
import {GLOBAL_CLIMATE_END_TICKS,GLOBAL_CLIMATE_MAPPING,GLOBAL_CLIMATE_METADATA,validateGlobalClimateRange} from './engine/global-climate-contract.js';
export const STEP=60000000n,END=GLOBAL_CLIMATE_END_TICKS;
// F01: the clock is a source-bounded historical replay, never a forecast.
export function describeTimeWindow(ticks){
 validateGlobalClimateRange(ticks,ticks);
 if(ticks%STEP!==0n)throw RangeError('F01_CLOCK_ALIGNMENT');
 const remaining=END-ticks,epoch=GLOBAL_CLIMATE_MAPPING.modelEpochUtc;
 return Object.freeze({mode:'historical-reanalysis',datasetId:GLOBAL_CLIMATE_METADATA.id,assetSha256:GLOBAL_CLIMATE_METADATA.assetSha256,
  startUtc:epoch,endUtcExclusive:GLOBAL_CLIMATE_METADATA.source.periodEndExclusive,currentUtc:new Date(Date.parse(epoch)+Number(ticks/1000n)).toISOString(),
  elapsedSeconds:Number(ticks)/1e6,remainingSeconds:Number(remaining)/1e6,stepSeconds:Number(STEP)/1e6,remainingSteps:Number(remaining/STEP),ended:remaining===0n,
  missingPolicy:GLOBAL_CLIMATE_MAPPING.missingPolicy,extensionPolicy:'reject-unrepresented-time',supportedModes:['historical-reanalysis']});
}
const check=(v,c)=>{if(!v)throw Error('UNIFIED_'+c);};
export function inputMap(list){
 check(Array.isArray(list)&&list.length===EARTH_INPUTS.length,'INPUT_COUNT');
 const map=new Map();
 for(const item of list){
  const spec=EARTH_INPUTS.find(x=>x.name===item?.name);
  check(spec&&!map.has(item.name)&&item.bytes instanceof ArrayBuffer&&item.bytes.byteLength===spec.bytes,'INPUT_FILE');
  map.set(item.name,new Uint8Array(item.bytes));
 }
 return map;
}
export async function loadPublicEarth(){
 const {publicEarthInputs}=await import('./earth-public-inputs.js');
 return createEarth(inputMap(await publicEarthInputs()));
}
function snapshot(s,worldId,revision,ledger,computeMs,bridge=null,physical=s,boundary={inputM3:0,outputM3:0},transfer=null,ecology=null,village=null){
 const d=getSimulationDiagnostics(s),regions=bridge?observeRegions(s,bridge,physical):null;
 const inventoryM3=regions?compensatedSum(regions.map(r=>r.inventoryWaterM3)):0;
 const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
 check(close(inventoryM3,boundary.outputM3-boundary.inputM3),'REGIONAL_INVENTORY_BALANCE');
 const externalInputM3=s.ledger.waterInput-boundary.inputM3,externalOutputM3=s.ledger.waterOutput-boundary.outputM3;
 check(Number.isFinite(externalInputM3)&&Number.isFinite(externalOutputM3)&&externalInputM3>=0&&externalOutputM3>=0,'EXTERNAL_BOUNDARY');
 const totalWaterM3=compensatedSum([d.water,inventoryM3]),expected=compensatedSum([s.ledger.initialWater,externalInputM3,-externalOutputM3]);
 check(close(totalWaterM3,expected),'COMBINED_WATER_BALANCE');
 const villageView=village?observeVillage(village,ecology,bridge.inventory[village.regionId]):null;
 const timeWindow=describeTimeWindow(s.clock.ticks);
 const coupling={inventoryM3,totalWaterM3,externalInputM3,externalOutputM3,boundary:{...boundary},residualM3:totalWaterM3-expected,latestTransfer:transfer?structuredClone(transfer):null};
 return {schema:'ws-unified-snapshot-v1',worldId,revision,tick:String(s.clock.ticks),timeSeconds:d.timeSeconds,cells:d.cells,edges:s.grid.edgeCount,remainingSeconds:timeWindow.remainingSeconds,timeWindow,conserved:d.conserved,waterM3:d.water,waterResidual:d.waterResidual,stocks:stockSummary(s),ledger:ledger?structuredClone(ledger):null,computeMs,provenance:{native:s.provenance.forcingVersion,scope:'pinned external forcing; not autonomous global climate'},regions,coupling,ecology:ecology?observeEcology(ecology):null,agents:villageView?{tick:villageView.tick,people:villageView.people,outcomes:villageView.last?.outcomes??[]}:null,economy:villageView,history:null};
}
function frame(s,physical=s){
 const n=s.grid.cellCount,f=s.fields,terrain=new Float64Array(n),depth=new Float64Array(n),rain=new Float64Array(n),soil=new Float64Array(n),change=new Float64Array(n);
 for(let i=0;i<n;i++){
  terrain[i]=f.bedrockElevation[i]+f.sedimentMass[i]/(f.solidDensity[i]*(1-f.porosity[i])*s.grid.areas[i]);
  depth[i]=f.surfaceWater[i]/s.grid.areas[i];rain[i]=calculationLayerValue(physical,'rainfall-interval',i)??NaN;soil[i]=calculationLayerValue(s,'soil-moisture',i)??NaN;change[i]=calculationLayerValue(physical,'surface-change',i)??NaN;
 }
 return {ids:Array.from(s.grid.cellIds),terrain,depth,rain,soil,change,time:Number(s.clock.ticks)/1e6};
}
export function createUnifiedManager({publicLoader=loadPublicEarth}={}){
 let state=null,worldId=null,revision=0,ledger=null,computeMs=null,busy=false,lastRequest=0,cancelled=false;
 let bridge=null,physical=null,boundary={inputM3:0,outputM3:0},latestTransfer=null,ecology=null,village=null,history=emptyHistory();
 const view=out=>{if(out.snapshot)out.snapshot.history=historyView(history);return out;};
 const status=()=>({worldId,revision,tick:state?String(state.clock.ticks):null,busy});
 async function dispatch(q,{renderFrame=true}={}){
  check(q&&Number.isSafeInteger(q.requestId)&&q.requestId>lastRequest,'DUPLICATE_OR_ORDER');
  check(q.worldId===worldId&&q.expectedRevision===revision,'STALE');
  lastRequest=q.requestId;
  if(q.kind==='pause'){cancelled=true;return {status:status(),paused:true};}
  check(!busy,'BUSY');busy=true;cancelled=false;
  try{
   if(q.kind==='initialize'){
    check(state===null&&worldId===null,'ALREADY_INITIALIZED');
    check(q.source==='public'||q.source==='bundle','SOURCE');
    const start=performance.now(),candidate=q.source==='public'?await publicLoader():await createEarth(inputMap(q.files));
    check(!cancelled,'CANCELLED');
    check(candidate.clock.ticks===0n&&candidate.grid.cellCount===49152&&validateSimulationState(candidate).conserved,'INITIAL_AUDIT');
    const id=crypto.randomUUID(),ms=performance.now()-start;
    const out={snapshot:snapshot(candidate,id,1,null,ms),frame:renderFrame?frame(candidate):undefined};
    state=candidate;physical=candidate;worldId=id;revision=1;computeMs=ms;return view(out);
   }
   check(state!==null,'NOT_INITIALIZED');
   if(q.kind==='observe'){
    if(q.cellId!==undefined)return {status:status(),observation:observeEarth(state,q.cellId,q.observationKind??'section')};
    return view({snapshot:snapshot(state,worldId,revision,ledger,computeMs,bridge,physical,boundary,latestTransfer,ecology,village)});
   }
   if(q.kind==='defineRegions'){
    check(!bridge,'REGIONS_ALREADY_DEFINED');
    const next=createBridge(state,q.regions);
    const out={snapshot:snapshot(state,worldId,revision+1,ledger,computeMs,next,physical,boundary,latestTransfer)};
    bridge=next;revision++;return view(out);
   }
   if(q.kind==='enableEcology'){
    check(bridge&&!ecology,'ECOLOGY_REQUIRES_REGION');
    const next=createRegionalEcology(observeRegions(state,bridge,physical),String(state.clock.ticks));
    const out={snapshot:snapshot(state,worldId,revision+1,ledger,computeMs,bridge,physical,boundary,latestTransfer,next)};
    ecology=next;revision++;return view(out);
   }
   if(q.kind==='enableVillage'){
    check(bridge&&ecology&&!village,'VILLAGE_REQUIRES_ECOLOGY');
    const r=observeRegions(state,bridge,physical).find(r=>r.id===q.regionId);
    const next=createVillage(ecology,r,{foodCellId:q.foodCellId,waterCellId:q.waterCellId});
    const i=state.grid.cellIndex.get(q.foodCellId),f=state.fields;
    check(f.bedrockElevation[i]+f.sedimentMass[i]/(f.solidDensity[i]*(1-f.porosity[i])*state.grid.areas[i])>0&&f.sedimentMass[i]*f.porosity[i]>0,'VILLAGE_FOOD_LAND');
    const out={snapshot:snapshot(state,worldId,revision+1,ledger,computeMs,bridge,physical,boundary,latestTransfer,ecology,next)};
    village=next;revision++;return view(out);
   }
   if(q.kind==='transferWater'){
    check(bridge&&!village,'REGIONS_REQUIRED_OR_VILLAGE_OWNS_WATER');
    const start=performance.now(),next=transferWater(state,bridge,q.requests);
    const counters={inputM3:boundary.inputM3+next.ledger.nativeBoundary.inputM3,outputM3:boundary.outputM3+next.ledger.nativeBoundary.outputM3};
    const ms=performance.now()-start,out={snapshot:snapshot(next.earth,worldId,revision+1,ledger,ms,next.bridge,physical,counters,next.ledger,ecology),frame:renderFrame?frame(next.earth,physical):undefined};
    state=next.earth;bridge=next.bridge;boundary=counters;latestTransfer=next.ledger;revision++;computeMs=ms;return view(out);
   }
   check(q.kind==='step','UNSUPPORTED_COMMAND');check(state.clock.ticks+STEP<=END,'DATA_END');
   const start=performance.now(),candidate=stepEarth(state);
   check(candidate.clock.ticks===state.clock.ticks+STEP&&validateSimulationState(candidate).conserved,'INTERVAL_AUDIT');
   const nextLedger=buildIntervalLedger(state,candidate);recordCalculationInterval(state,candidate);
   let nextEcology=ecology?advanceRegionalEcology(ecology,observeRegions(candidate,bridge,candidate),String(candidate.clock.ticks)):null;
   let accepted=candidate,nextBridge=bridge,nextVillage=village,counters=boundary,transfer=latestTransfer;
   if(village){
    const v=advanceNativeVillage(candidate,bridge,ecology,nextEcology,village);
    accepted=v.earth;nextBridge=v.bridge;nextEcology=v.ecology;nextVillage=v.village;
    if(v.waterLedger){transfer=v.waterLedger;counters={inputM3:boundary.inputM3+transfer.nativeBoundary.inputM3,outputM3:boundary.outputM3+transfer.nativeBoundary.outputM3};}
   }
   const ms=performance.now()-start,out={snapshot:snapshot(accepted,worldId,revision+1,nextLedger,ms,nextBridge,candidate,counters,transfer,nextEcology,nextVillage),frame:renderFrame?frame(accepted,candidate):undefined};
   const nextHistory=appendHistory(history,sampleSnapshot(out.snapshot));
   state=accepted;physical=candidate;bridge=nextBridge;ecology=nextEcology;village=nextVillage;boundary=counters;latestTransfer=transfer;revision++;ledger=nextLedger;computeMs=ms;history=nextHistory;return view(out);
  }finally{busy=false;}
 }
 // Checkpoint identity excludes only nondeterministic execution timing and
 // runtime session ID. The entire native state, last physical candidate,
 // observation change array, coupling, ecology and economy remain covered.
 async function fingerprint(){
  check(state&&!busy,'CHECKPOINT_BUSY_OR_EMPTY');busy=true;
  try{
   const strip=(k,v)=>k==='processingMs'||k==='integrity'?undefined:v;
   const native=JSON.stringify(await exportState(state),strip);
   const prior=physical===state?null:JSON.stringify(await exportState(physical),strip);
   const obs=calculationInterval(physical),payload=JSON.stringify({native,prior,observation:obs?{durationSeconds:obs.durationSeconds,elevationChangeM:obs.elevationChangeM?Array.from(obs.elevationChangeM):null}:null,revision,ledger,bridge,boundary,latestTransfer,ecology,village},strip);
   return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload))),v=>v.toString(16).padStart(2,'0')).join('');
  }finally{busy=false;}
 }
 function currentFrame(){check(state&&!busy,'FRAME_BUSY_OR_EMPTY');return frame(state,physical);}
 return Object.freeze({dispatch,status,fingerprint,currentFrame,history:()=>historyView(history)});
}
