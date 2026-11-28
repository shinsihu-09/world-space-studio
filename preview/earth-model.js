// Explicit local input only; no automatic network fetch or private data.
import { parseGeographicRaster } from './engine/geographic-input.js';
import { parseGlobalSoilRaster,parseGlobalCoverRaster } from './engine/global-input.js';
import { parseGlobalClimateDataset } from './engine/global-climate-forcing.js';
import { parseLithologyReference } from './engine/lithology-reference.js';
import { createGlobalMacroSimulation } from './engine/global-macro-world.js';
import { GLOBAL_SOIL_ASSET,GLOBAL_COVER_ASSET,GLOBAL_CLIMATE_ASSET } from './engine/global-input-contract.js';
import { advanceLandscape } from './engine/erosion.js';
import { auditNativeGrid } from './engine/w1-grid-audit.js';
import { auditNativeTransition } from './engine/w1-conservation-audit.js';
import { validateSimulationState } from './engine/simulation-state.js';
export const EARTH_INPUTS=Object.freeze([
  Object.freeze({name:'etopo2022-1deg.json',bytes:865373,sha256:'4233b6ebdeb63eae8c81c07bde3474b31c8cd71d7153d79fb9547d904ace5772',parse:parseGeographicRaster}),
  ...[[GLOBAL_SOIL_ASSET,parseGlobalSoilRaster],[GLOBAL_COVER_ASSET,parseGlobalCoverRaster],[GLOBAL_CLIMATE_ASSET,parseGlobalClimateDataset]].map(([a,parse])=>Object.freeze({name:a.path.split('/').at(-1),bytes:a.bytes,sha256:a.sha256,parse})),
  Object.freeze({name:'glim-v1-0p5-lithology-reference.json',bytes:183762,sha256:'1634fead7ec7332413b4e1a832ae0bb2534624bc932ac211b9fbf82ad359e65c',parse:parseLithologyReference})
]);
export async function loadEarthInputs(files){
  if(!(files instanceof Map)||files.size!==EARTH_INPUTS.length||EARTH_INPUTS.some(a=>!files.has(a.name)))throw Error('Exactly five pinned original Earth input files are required.');
  const result=[];
  for(const a of EARTH_INPUTS){const bytes=files.get(a.name);if(!(bytes instanceof Uint8Array)||bytes.byteLength!==a.bytes)throw Error(`Invalid input size: ${a.name}`);const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');if(digest!==a.sha256)throw Error(`Invalid input digest: ${a.name}`);result.push(await a.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes),{expectedSha256:a.sha256}));}
  return result;
}
export async function createEarth(files){const s=await createGlobalMacroSimulation(...await loadEarthInputs(files));if(s.grid.cellCount!==49152||s.grid.edgeCount!==99406||s.clock.ticks!==0n||!validateSimulationState(s).conserved)throw Error('Earth initial state mismatch');assertEarthGrid(s);return s;}
export function assertEarthGrid(state){return auditNativeGrid(state.grid);}
export function assertEarthTransition(before,candidate){const audit=auditNativeTransition(before,candidate);if(!audit.ok||audit.localWater?.status!=='checked')throw Error('독립 물질 수지 검사 거절: '+(audit.issues?.[0]?.code??'FLOW_HISTORY_REQUIRED'));return audit;}
// Fixed partition and original forcing; no experimental LTS or manual rain override.
export function stepEarth(state){if(state?.provenance?.forcingVersion!=='noaa-r2-global-daily-prate-v1'||state?.grid?.cellCount!==49152||state.spatialAdaptation.config.enabled)throw Error('Unsupported Earth execution profile');const candidate=advanceLandscape(state,{seconds:60});assertEarthTransition(state,candidate);return candidate;}
