import {startAdaptiveCapsule,replayAdaptiveCapsule,extendAdaptiveCapsule} from './engine/w3-adaptive-replay.js';
import {readAdaptiveRecord,commitAdaptiveRecord} from './engine/w3-adaptive-store.js';
import {trialRemesh} from './engine/w3-remesh-trial.js';
import {stockSummary,buildIntervalLedger} from './engine/w2-interval-ledger.js';
import {observeEarth} from './earth-observe.js';
import {EARTH_INPUTS,createEarth,stepEarth} from './earth-model.js';
import {getSimulationDiagnostics,validateSimulationState} from './engine/simulation-state.js';
import {encodeEarth,replayImport,recoverEarthRecord,readEarthRecord,commitEarthRecord} from './earth-persistence.js';
import {calculationLayerValue,recordCalculationInterval} from './engine/calculation-observation.js';
let state=null,busy=false,booted=false,writable=false,token=null,previous=null,intervalLedger=null;
async function persist(){if(!writable)return '기기 저장 비활성화 · CP36을 내보내세요.';try{const text=await encodeEarth(state);token=await commitEarthRecord(token,text,previous);previous=text;return '실제 지구 기기에 자동 저장됨';}catch(e){writable=false;return `실제 지구 저장 실패: ${e.message||e}. 기존 기록 보존 · CP36 내보내기 필요`;}}
function sendFrame(result,storage){const remainingSeconds=432000-result.time,canStep=writable&&remainingSeconds>=60&&result.conserved===true;const auto={canStep,remainingSeconds,reason:!writable?'기기 저장 불가 · 자동 계산 정지':remainingSeconds<60?'5일 기상 자료 범위 종료':!result.conserved?'물질 보존 실패':'자동 계산 가능'};self.postMessage({frame:result,storage,auto},[result.terrain.buffer,result.depth.buffer,result.rain.buffer,result.soil.buffer,result.change.buffer]);}
// A separate session: never opens or modifies the synthetic IndexedDB.
function frame(s,ledger=intervalLedger){const d=getSimulationDiagnostics(s),f=s.fields;const terrain=new Float64Array(s.grid.cellCount),depth=new Float64Array(s.grid.cellCount),rain=new Float64Array(s.grid.cellCount),soil=new Float64Array(s.grid.cellCount),change=new Float64Array(s.grid.cellCount);for(let i=0;i<terrain.length;i++){terrain[i]=f.bedrockElevation[i]+(f.sedimentMass[i]/(f.solidDensity[i]*(1-f.porosity[i])))/s.grid.areas[i];depth[i]=f.surfaceWater[i]/s.grid.areas[i];rain[i]=calculationLayerValue(s,"rainfall-interval",i)??NaN;soil[i]=calculationLayerValue(s,"soil-moisture",i)??NaN;change[i]=calculationLayerValue(s,"surface-change",i)??NaN;}return {stock:stockSummary(s),ledger,cells:d.cells,edges:s.grid.edgeCount,time:d.timeSeconds,water:d.water,waterResidual:d.waterResidual,conserved:d.conserved,ids:s.grid.cellIds,terrain,depth,rain,soil,change};}
self.onmessage=async({data})=>{if(busy){self.postMessage({error:'이미 계산 중입니다.'});return;}busy=true;try{
 if(data?.type==='boot'){
   if(booted||state)throw Error('이미 초기화되었습니다.');booted=true;try{const r=await recoverEarthRecord(await readEarthRecord());state=r.state;token=r.token;previous=r.previous;writable=true;const storage=r.recovered?'실제 지구 이전 정상 저장본 복원됨':state?'실제 지구 기기 저장본 복원됨':'실제 지구 저장소 준비됨';if(state)sendFrame(frame(state),storage);else {try{self.postMessage({loadingPublic:true,storage});const {publicEarthInputs}=await import('./earth-public-inputs.js');const inputs=await publicEarthInputs();const candidate=await createEarth(new Map(inputs.map(f=>[f.name,new Uint8Array(f.bytes)])));const result=frame(candidate,null);state=candidate;sendFrame(result,await persist());}catch(e){self.postMessage({empty:true,storage,publicError:String(e.message||e)});}}}catch(e){writable=false;self.postMessage({empty:true,storage:`실제 지구 저장소 복원 실패: ${e.message||e}. 기존 기록 보존`});}
 }else if(data?.type==='publicInitialize'||data?.type==='publicRestore'){
   const {publicEarthInputs}=await import('./earth-public-inputs.js');const list=await publicEarthInputs();let candidate=await createEarth(new Map(list.map(f=>[f.name,new Uint8Array(f.bytes)])));if(data.type==='publicRestore')candidate=await replayImport(data.text,candidate);const result=frame(candidate,null);intervalLedger=null;state=candidate;sendFrame(result,await persist());
 }else if(data?.type==='initialize'||data?.type==='restore'){
   const list=data.files;if(!Array.isArray(list)||list.length!==EARTH_INPUTS.length)throw Error('원본 입력 파일 5개를 선택하세요.');
   const files=new Map();for(const f of list){const spec=EARTH_INPUTS.find(a=>a.name===f.name);if(!spec||files.has(f.name)||!(f.bytes instanceof ArrayBuffer)||f.bytes.byteLength!==spec.bytes)throw Error('입력 파일 이름 또는 크기가 일치하지 않습니다.');files.set(f.name,new Uint8Array(f.bytes));}
   let candidate=await createEarth(files);if(data.type==='restore')candidate=await replayImport(data.text,candidate);const result=frame(candidate,null);intervalLedger=null;state=candidate;sendFrame(result,await persist());
 }else if(data?.type==='step'||data?.type==='autoStep'){
   if(!state)throw Error('실제 지구를 먼저 초기화하세요.');
   if(data.type==='autoStep'&&!writable)throw Error('기기 저장 불가 · 자동 계산 정지');
   // Fail closed at the verified five-day forcing horizon; never silently repeat or extrapolate.
   if(state.clock.ticks+60000000n>432000000000n)throw Error('기존 5일 강제력 자료 범위를 초과할 수 없습니다.');
   const candidate=stepEarth(state);if(!validateSimulationState(candidate).conserved)throw Error('물질 보존 검사 실패');const nextLedger=buildIntervalLedger(state,candidate);recordCalculationInterval(state,candidate);const result=frame(candidate,nextLedger);intervalLedger=nextLedger;state=candidate;sendFrame(result,await persist());
 }else if(data?.type==='remeshTrial'){
   if(!state)throw Error('실제 지구를 먼저 초기화하세요.');self.postMessage({remesh:trialRemesh(state,data.id)});
 }else if(['adaptiveStart','adaptiveReplay','adaptiveExtend'].includes(data?.type)){
   if(!state)throw Error('실제 지구를 먼저 초기화하세요.');
   const old=await readAdaptiveRecord();let r;
   if(data.type==='adaptiveStart'){
     if(old){if(data.replace!==true)throw Error('기존 실험 기록이 있습니다. 복원하거나 교체를 승인하세요.');await replayAdaptiveCapsule(old.capsule);}
     r=await startAdaptiveCapsule(state,data.id);
   }else{if(!old)throw Error('저장된 적응 격자 실험이 없습니다.');r=data.type==='adaptiveReplay'?await replayAdaptiveCapsule(old.capsule):await extendAdaptiveCapsule(old.capsule);}
   if(data.type!=='adaptiveReplay')await commitAdaptiveRecord(old?.token??null,r.capsule);
   self.postMessage({adaptive:r.summary});
 }else if(data?.type==='observe'){
   if(!state)throw Error('실제 지구를 먼저 초기화하세요.');self.postMessage({observation:observeEarth(state,data.id,data.kind)});
 }else if(data?.type==='export'){
   if(!state)throw Error('실제 지구를 먼저 초기화하세요.');const text=await encodeEarth(state);self.postMessage({checkpoint:text});
 }else throw Error('지원하지 않는 요청입니다.');
}catch(e){self.postMessage({error:String(e.message||e)});}finally{busy=false;}};
