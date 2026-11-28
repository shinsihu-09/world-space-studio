// Only the currently deployed synthetic, uniform CP36 profile may be restored.
import { parseCheckpoint, serializeCheckpoint } from './engine/simulation-checkpoint.js';
import { exportState } from './model.js';
import { DEFAULT_WORLD } from './engine/world-core.js';
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_INSPECT_BYTES = 32 * 1024 * 1024;
const DB = 'world-space-studio:pages-preview:v1';
const STORE = 'worlds', KEY = 'accepted';
const provenance = {modelVersion:'world-state-test-v1',solverVersion:'ordered-transaction-v1',forcingVersion:'none-v1',initialTerrainVersion:'synthetic-test-field-v1'};
function sameRecord(a,b){return a && Object.keys(a).length===Object.keys(b).length && Object.entries(b).every(([k,v])=>a[k]===v);}
function preflight(text,limit=MAX_FILE_BYTES){
  if(typeof text!=='string'||text.length>limit||new TextEncoder().encode(text).length>limit)throw Error(`저장 파일 크기 제한(${limit/1024/1024} MiB)을 초과했습니다.`);
  // Bound recursion before native canonical hash, without confusing quoted braces.
  let depth=0,inString=false,escape=false;
  for(const c of text){if(inString){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')inString=false;}else if(c==='"')inString=true;else if(c==='{'||c==='['){if(++depth>48)throw Error('저장 파일 구조가 너무 깊습니다.');}else if(c==='}'||c===']')depth--;}
}
export async function restoreText(text){
  preflight(text);
  const cp=JSON.parse(text), s=cp?.simulation, g=s?.grid;
  if(cp?.format!=='world-space-studio'||cp.version!==36||cp.dataKind!=='accepted-simulation-state')throw Error('현재는 CP36 합성 지형 저장본만 지원합니다.');
  if(!g||![2,3,4,5].includes(g.level)||g.minLevel!==g.level||g.cellCount!==6*4**g.level||g.topology!=='cube-sphere-fv-v1')throw Error('현재 미리보기의 균일 격자 범위를 벗어났습니다.');
  if(!sameRecord(cp.world,DEFAULT_WORLD)||!sameRecord(s.provenance,provenance)||Object.keys(s).some(k=>k.startsWith('subsurface')))throw Error('현재 미리보기와 다른 세계 또는 입력 출처입니다.');
  const parsed=await parseCheckpoint(cp);
  // Reject fields, geometry, metadata, or view that would be dropped/normalized.
  const normalized=await exportState(parsed.simulation);
  if(normalized.integrity.value!==cp.integrity.value)throw Error('현재 실행 프로필과 정확히 호환되지 않는 저장본입니다.');
  return parsed.simulation;
}
// Inspection is deliberately read-only. Even an intact CP36 cannot prove solver history or authorization.
export async function inspectText(text){
  preflight(text,MAX_INSPECT_BYTES);
  const cp=JSON.parse(text),g=cp?.simulation?.grid;
  if(cp?.format!=='world-space-studio'||cp.version!==36||cp.dataKind!=='accepted-simulation-state')throw Error('CP36 형식만 검사할 수 있습니다.');
  if(!g||!Number.isSafeInteger(g.cellCount)||g.cellCount<6||g.cellCount>49170||!Number.isInteger(g.level)||g.level<0||g.level>7)throw Error('검사 지원 격자 범위를 벗어났습니다.');
  const parsed=await parseCheckpoint(cp);
  const canonical=await serializeCheckpoint(parsed.world,parsed.view,parsed.simulation);
  if(canonical.integrity.value!==cp.integrity.value)throw Error('원본 상태가 정규화 과정에서 변경됩니다. 검사 실패.');
  const s=parsed.simulation;
  let previewCompatible=false;
  // Reuse strict preview import contract; no active state or IndexedDB write.
  if(g.cellCount<=6144 && text.length<=MAX_FILE_BYTES){try{await restoreText(text);previewCompatible=true;}catch{}}
  return {version:36,cells:g.cellCount,level:g.level,minLevel:g.minLevel,ticks:s.clock.ticks.toString(),topology:g.topology,previewCompatible,forcingVersion:s.provenance.forcingVersion,terrainVersion:s.provenance.initialTerrainVersion,integrity:canonical.integrity.value};
}
export async function encodeState(state){const text=JSON.stringify(await exportState(state));preflight(text);return text;}
function validToken(t){return typeof t==='string'&&/^[a-f0-9-]{36}$/.test(t);}
export function nextRecord(old,expected,checkpoint,previous,token){
  if(old!==null&&!validToken(old?.token))throw Error('저장소 메타데이터 손상: 파일 백업을 사용하세요.');
  if((old?.token??null)!==expected)throw Error('다른 탭에서 저장되었습니다. 새로고침 후 다시 시도하세요.');
  if(!validToken(token)||typeof checkpoint!=='string'||(previous!==null&&typeof previous!=='string'))throw Error('잘못된 저장 요청');
  // Only the previously validated generation is retained, never known-corrupt data.
  return {schema:1,token,current:checkpoint,previous};
}
export async function recoverRecord(record){
  if(record===null)return {state:null,token:null,previous:null,recovered:false};
  if(record?.schema!==1||!validToken(record.token))throw Error('저장소 메타데이터가 손상되었습니다.');
  for(const key of ['current','previous']){
    if(typeof record[key]!=='string')continue;
    try{return {state:await restoreText(record[key]),token:record.token,previous:record[key],recovered:key==='previous'};}catch{}
  }
  throw Error('최근 두 저장본 모두 복원할 수 없습니다. 원본은 유지됩니다.');
}
function openDB(){return new Promise((resolve,reject)=>{
  if(!globalThis.indexedDB){reject(Error('기기 저장소를 사용할 수 없습니다.'));return;}
  const req=indexedDB.open(DB,1);let done=false;
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE);};
  req.onerror=()=>{done=true;reject(req.error??Error('저장소 열기 실패'));};
  req.onblocked=()=>{done=true;reject(Error('다른 탭이 저장소를 잠그고 있습니다.'));};
  req.onsuccess=()=>{const db=req.result;if(done){db.close();return;}db.onversionchange=()=>db.close();resolve(db);};
});}
export async function readRecord(){const db=await openDB();try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readonly'), req=tx.objectStore(STORE).get(KEY);let record=null;
  req.onsuccess=()=>{record=req.result??null;};tx.oncomplete=()=>resolve(record);tx.onabort=()=>reject(tx.error??Error('저장소 읽기 실패'));
});}finally{db.close();}}
export async function commitRecord(expected,checkpoint,previous){const db=await openDB();try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite'), store=tx.objectStore(STORE), req=store.get(KEY);let result,error;
  req.onsuccess=()=>{try{result=nextRecord(req.result??null,expected,checkpoint,previous,crypto.randomUUID());store.put(result,KEY);}catch(e){error=e;tx.abort();}};
  tx.oncomplete=()=>resolve(result.token);tx.onabort=()=>reject(error??tx.error??Error('기기 저장 실패'));
});}finally{db.close();}}
