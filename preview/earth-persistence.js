// Device-local fixed Earth profile, distinct from the synthetic database.
import {parseCheckpoint} from './engine/simulation-checkpoint.js';
import {validateSimulationState} from './engine/simulation-state.js';
import {exportState} from './model.js';
import {stepEarth,assertEarthGrid} from './earth-model.js';
import {nextRecord} from './persistence.js';
export const EARTH_MAX_BYTES=32*1024*1024, EARTH_MAX_REPLAY_STEPS=10;
const DB='world-space-studio:earth-fixed-v1', STORE='worlds', KEY='accepted';
const configKeys=['hydrology','erosion','materials','vegetation','timeIntegration','spatialAdaptation'];
export function immutableProfile(cp){const s=cp.simulation;return {world:cp.world,grid:s.grid,units:s.units,provenance:s.provenance,configs:configKeys.map(k=>s[k].config)};}
async function digest(v){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v)))),x=>x.toString(16).padStart(2,'0')).join('');}
// Generated from the actual pinned original input world; fixed partition, forcing bank and all solver configurations.
const PROFILE_SHA='1457f8975567d8b1b27724507dae46921915af065157974fcc56803e763e1964';
function bounded(text){if(typeof text!=='string'||text.length>EARTH_MAX_BYTES||new TextEncoder().encode(text).byteLength>EARTH_MAX_BYTES)throw Error('실제 지구 CP36 용량 제한(32 MiB) 초과');let depth=0,quoted=false,escape=false;for(const c of text){if(quoted){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')quoted=false;}else if(c==='"')quoted=true;else if(c==='{'||c==='['){if(++depth>48)throw Error('CP36 구조 깊이 초과');}else if(c==='}'||c===']')depth--;}}
export async function validateEarthText(text){bounded(text);const cp=JSON.parse(text),s=cp?.simulation,g=s?.grid;
 if(cp?.format!=='world-space-studio'||cp.version!==36||cp.dataKind!=='accepted-simulation-state'||g?.cellCount!==49152||g.level!==7||g.minLevel!==6||g.topology!=='cube-sphere-leaf-fv-v1'||!Array.isArray(g.cellIds)||g.cellIds.length!==49152)throw Error('고정 전구 CP36 프로필 불일치');
 if(!/^(0|[1-9]\d{0,12})$/.test(s.clock?.ticks??'')||!Number.isSafeInteger(s.clock?.step)||s.clock.step<0||s.clock.step>7200||BigInt(s.clock.ticks)!==BigInt(s.clock.step)*60000000n||s.revision!==s.clock.step)throw Error('고정 60초 계산 시계 불일치');
 const p=await parseCheckpoint(cp);if(!validateSimulationState(p.simulation).conserved||p.simulation.grid.edgeCount!==99406)throw Error('전구 물질/경계 검증 실패');const normalized=await exportState(p.simulation);if(normalized.integrity.value!==cp.integrity.value)throw Error('CP36 정규화 불일치');
 if(await digest(immutableProfile(normalized))!==PROFILE_SHA)throw Error('전구 원본 격자·강제력·설정 불일치');assertEarthGrid(p.simulation);return p.simulation;
}
export async function encodeEarth(state){const text=JSON.stringify(await exportState(state));bounded(text);return text;}
function physical(cp){delete cp.integrity;for(const obj of [cp.simulation.hydrology.lastRun,cp.simulation.erosion.lastRun,cp.simulation.lastStep])if(obj)delete obj.processingMs;return cp;}
// Arbitrary CP36 cannot authenticate its history. Require deterministic replay for external imports.
export async function replayImport(text,initial){const target=await validateEarthText(text);const count=target.clock.step;if(count>EARTH_MAX_REPLAY_STEPS)throw Error('외부 CP36 재현 검증은 현재 10단계(600초)까지 지원합니다. 기기 자동 저장본은 별도입니다.');let candidate=initial;for(let i=0;i<count;i++)candidate=stepEarth(candidate);const a=physical(await exportState(candidate)),b=physical(await exportState(target));if(await digest(a)!==await digest(b))throw Error('원본 입력 재실행과 물리 상태가 일치하지 않습니다.');return target;}
export async function recoverEarthRecord(record){if(record===null)return {state:null,token:null,previous:null,recovered:false};if(record?.schema!==1||typeof record.token!=='string'||! /^[a-f0-9-]{36}$/.test(record.token))throw Error('전구 저장소 메타데이터 손상');for(const k of ['current','previous']){try{return {state:await validateEarthText(record[k]),token:record.token,previous:record[k],recovered:k==='previous'};}catch{}}throw Error('전구 저장본 두 세대 모두 복원 불가. 기존 기록 보존.');}
function open(){return new Promise((resolve,reject)=>{if(!globalThis.indexedDB)return reject(Error('기기 저장소 사용 불가'));const r=indexedDB.open(DB,1);let done=false;r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE);};r.onerror=()=>{done=true;reject(r.error??Error('저장소 열기 실패'));};r.onblocked=()=>{done=true;reject(Error('저장소 잠김'));};r.onsuccess=()=>{if(done){r.result.close();return;}r.result.onversionchange=()=>r.result.close();resolve(r.result);};});}
export async function readEarthRecord(){const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readonly'),r=tx.objectStore(STORE).get(KEY);let value=null;r.onsuccess=()=>{value=r.result??null;};tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(tx.error??Error('전구 저장 읽기 실패'));});}finally{db.close();}}
export async function commitEarthRecord(expected,checkpoint,previous){const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),r=store.get(KEY);let result,error;r.onsuccess=()=>{try{result=nextRecord(r.result??null,expected,checkpoint,previous,crypto.randomUUID());store.put(result,KEY);}catch(e){error=e;tx.abort();}};tx.oncomplete=()=>resolve(result.token);tx.onabort=()=>reject(error??tx.error??Error('전구 저장 실패'));});}finally{db.close();}}
