// U02: one authoritative native Earth state, no parallel synthetic stock.
import {EARTH_INPUTS,createEarth,stepEarth} from './earth-model.js';
import {getSimulationDiagnostics,validateSimulationState} from './engine/simulation-state.js';
import {stockSummary,buildIntervalLedger} from './engine/w2-interval-ledger.js';
import {recordCalculationInterval,calculationLayerValue} from './engine/calculation-observation.js';
import {observeEarth} from './earth-observe.js';
export const STEP=60000000n,END=432000000000n;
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
function snapshot(s,worldId,revision,ledger,computeMs){
 const d=getSimulationDiagnostics(s);
 return {schema:'ws-unified-snapshot-v1',worldId,revision,tick:String(s.clock.ticks),timeSeconds:d.timeSeconds,cells:d.cells,edges:s.grid.edgeCount,remainingSeconds:Number(END-s.clock.ticks)/1e6,conserved:d.conserved,waterM3:d.water,waterResidual:d.waterResidual,stocks:stockSummary(s),ledger:ledger?structuredClone(ledger):null,computeMs,provenance:{native:s.provenance.forcingVersion,scope:'pinned external forcing; not autonomous global climate'},regions:null,ecology:null,agents:null,economy:null,history:null};
}
function frame(s){
 const n=s.grid.cellCount,f=s.fields,terrain=new Float64Array(n),depth=new Float64Array(n),rain=new Float64Array(n),soil=new Float64Array(n),change=new Float64Array(n);
 for(let i=0;i<n;i++){
  terrain[i]=f.bedrockElevation[i]+f.sedimentMass[i]/(f.solidDensity[i]*(1-f.porosity[i])*s.grid.areas[i]);
  depth[i]=f.surfaceWater[i]/s.grid.areas[i];rain[i]=calculationLayerValue(s,'rainfall-interval',i)??NaN;soil[i]=calculationLayerValue(s,'soil-moisture',i)??NaN;change[i]=calculationLayerValue(s,'surface-change',i)??NaN;
 }
 return {ids:Array.from(s.grid.cellIds),terrain,depth,rain,soil,change,time:Number(s.clock.ticks)/1e6};
}
export function createUnifiedManager({publicLoader=loadPublicEarth}={}){
 let state=null,worldId=null,revision=0,ledger=null,computeMs=null,busy=false,lastRequest=0,cancelled=false;
 const status=()=>({worldId,revision,tick:state?String(state.clock.ticks):null,busy});
 async function dispatch(q){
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
    const out={snapshot:snapshot(candidate,id,1,null,ms),frame:frame(candidate)};
    state=candidate;worldId=id;revision=1;computeMs=ms;return out;
   }
   check(state!==null,'NOT_INITIALIZED');
   if(q.kind==='observe'){
    if(q.cellId!==undefined)return {status:status(),observation:observeEarth(state,q.cellId,q.observationKind??'section')};
    return {snapshot:snapshot(state,worldId,revision,ledger,computeMs)};
   }
   check(q.kind==='step','UNSUPPORTED_COMMAND');check(state.clock.ticks+STEP<=END,'DATA_END');
   const start=performance.now(),candidate=stepEarth(state);
   check(candidate.clock.ticks===state.clock.ticks+STEP&&validateSimulationState(candidate).conserved,'INTERVAL_AUDIT');
   const nextLedger=buildIntervalLedger(state,candidate);recordCalculationInterval(state,candidate);
   const ms=performance.now()-start,out={snapshot:snapshot(candidate,worldId,revision+1,nextLedger,ms),frame:frame(candidate)};
   state=candidate;revision++;ledger=nextLedger;computeMs=ms;return out;
  }finally{busy=false;}
 }
 return Object.freeze({dispatch,status});
}
