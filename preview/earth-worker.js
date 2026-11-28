import {EARTH_INPUTS,createEarth,stepEarth} from './earth-model.js';
import {getSimulationDiagnostics,validateSimulationState} from './engine/simulation-state.js';
import {exportState} from './model.js';
let state=null,busy=false;
// A separate session: never opens or modifies the synthetic IndexedDB.
function frame(s){const d=getSimulationDiagnostics(s),f=s.fields;const terrain=new Float64Array(s.grid.cellCount),depth=new Float64Array(s.grid.cellCount);for(let i=0;i<terrain.length;i++){terrain[i]=f.bedrockElevation[i]+(f.sedimentMass[i]/(f.solidDensity[i]*(1-f.porosity[i])))/s.grid.areas[i];depth[i]=f.surfaceWater[i]/s.grid.areas[i];}return {cells:d.cells,edges:s.grid.edgeCount,time:d.timeSeconds,water:d.water,waterResidual:d.waterResidual,conserved:d.conserved,ids:s.grid.cellIds,terrain,depth};}
self.onmessage=async({data})=>{if(busy){self.postMessage({error:'이미 계산 중입니다.'});return;}busy=true;try{
 if(data?.type==='initialize'){
   const list=data.files;if(!Array.isArray(list)||list.length!==EARTH_INPUTS.length)throw Error('원본 입력 파일 5개를 선택하세요.');
   const files=new Map();for(const f of list){const spec=EARTH_INPUTS.find(a=>a.name===f.name);if(!spec||files.has(f.name)||!(f.bytes instanceof ArrayBuffer)||f.bytes.byteLength!==spec.bytes)throw Error('입력 파일 이름 또는 크기가 일치하지 않습니다.');files.set(f.name,new Uint8Array(f.bytes));}
   const candidate=await createEarth(files);const result=frame(candidate);state=candidate;self.postMessage({frame:result},[result.terrain.buffer,result.depth.buffer]);
 }else if(data?.type==='step'){
   if(!state)throw Error('실제 지구를 먼저 초기화하세요.');
   // Fail closed at the verified five-day forcing horizon; never silently repeat or extrapolate.
   if(state.clock.ticks+60000000n>432000000000n)throw Error('기존 5일 강제력 자료 범위를 초과할 수 없습니다.');
   const candidate=stepEarth(state);if(!validateSimulationState(candidate).conserved)throw Error('물질 보존 검사 실패');const result=frame(candidate);state=candidate;self.postMessage({frame:result},[result.terrain.buffer,result.depth.buffer]);
 }else if(data?.type==='export'){
   if(!state)throw Error('실제 지구를 먼저 초기화하세요.');const text=JSON.stringify(await exportState(state));if(new TextEncoder().encode(text).byteLength>32*1024*1024)throw Error('내보내기 용량 제한 초과');self.postMessage({checkpoint:text});
 }else throw Error('지원하지 않는 요청입니다.');
}catch(e){self.postMessage({error:String(e.message||e)});}finally{busy=false;}};
