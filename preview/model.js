import { DEFAULT_WORLD } from './engine/world-core.js';
import { createSimulationState, getSimulationDiagnostics } from './engine/simulation-state.js';
import { advanceLandscape } from './engine/erosion.js';
import { serializeCheckpoint } from './engine/simulation-checkpoint.js';
import { DEFAULT_VIEW } from './engine/project-state.js';
export function start(level=3) {
  if (![2,3,4,5].includes(level)) throw new RangeError('지원하지 않는 해상도');
  return createSimulationState(DEFAULT_WORLD,{level});
}
export function step(state,rain=10) {
  if (!Number.isFinite(rain)||rain<0||rain>100) throw new RangeError('강수량 범위: 0–100 mm/h');
  return advanceLandscape(state,{seconds:60,hydrologyConfig:{...state.hydrology.config,rainfallMmPerHour:rain}});
}
export function snapshot(state) {
  const d=getSimulationDiagnostics(state), f=state.fields;
  return {cells:d.cells,level:d.level,time:d.timeSeconds,conserved:d.conserved,water:d.water,terrain:Array.from(f.bedrockElevation),depth:Array.from(f.surfaceWater,(v,i)=>v/state.grid.areas[i]),ids:state.grid.cellIds};
}
export async function exportState(state){return serializeCheckpoint(state.world,DEFAULT_VIEW,state);}
