/** Accepted flux history; topology and lake summaries are disposable analyses. */
import { conservationTolerance } from './simulation-contract.js';
import { subsurfaceTransferTolerance } from './subsurface-contract.js';

export const DRAINAGE_MODEL = 'terrain-connectivity-v1';
export const DRAINAGE_FLOW_ARRAYS = Object.freeze(['edgeForward', 'edgeReverse', 'rainByCell', 'evaporationByCell', 'initialWaterByCell']);
const FLOW_KEYS = Object.freeze(['schemaVersion', 'startTicks', 'endTicks', 'baseRevision', 'revision', ...DRAINAGE_FLOW_ARRAYS]);
const DOWN_FLOW_ARRAYS = Object.freeze([...DRAINAGE_FLOW_ARRAYS, 'subsurfaceDownByCell']);
const HEAD_FLOW_ARRAYS = Object.freeze([...DOWN_FLOW_ARRAYS, 'subsurfaceUpByCell']);
/** Preserve the legacy exported array list and its exact inactive encoding. */
export function drainageFlowArrayNames(flow) { return Object.hasOwn(flow ?? {}, 'subsurfaceUpByCell') ? HEAD_FLOW_ARRAYS : Object.hasOwn(flow ?? {}, 'subsurfaceDownByCell') ? DOWN_FLOW_ARRAYS : DRAINAGE_FLOW_ARRAYS; }
export function createDrainageMetadata() { return Object.freeze({ schemaVersion: 1, model: DRAINAGE_MODEL, lastFlow: null }); }

// A metadata-only adaptive observation is one later revision of the same
// accepted physical interval. Keep the original physical provenance untouched.
function samePhysicalRevision(flow, state) {
  if (flow.revision === state.revision) return true;
  const run = state.spatialAdaptation?.lastRun;
  return Boolean(run && state.lastStep.processIds.includes('space.adaptive-control')
    && run.sourceRevision === flow.revision && run.revision === state.revision
    && run.sourceRevision + 1 === run.revision && run.step === state.clock.step
    && run.cellsBefore === state.grid.cellCount && run.cellsAfter === state.grid.cellCount
    && run.acceptedRefinements === 0 && run.acceptedCoarsenings === 0 && run.balanceRefinements === 0);
}

export function validateDrainageMetadata(value, state) {
  if (!value || value.schemaVersion !== 1 || value.model !== DRAINAGE_MODEL || Object.keys(value).sort().join('|') !== 'lastFlow|model|schemaVersion') throw new RangeError('유역 연결 상태의 형식이 올바르지 않습니다.');
  const flow = value.lastFlow;
  if (flow === null) return true;
  const hasDown = Object.hasOwn(flow ?? {}, 'subsurfaceDownByCell'), hasUp = Object.hasOwn(flow ?? {}, 'subsurfaceUpByCell');
  const expectedKeys = [...FLOW_KEYS, ...(hasDown ? ['subsurfaceDownByCell'] : []), ...(hasUp ? ['subsurfaceUpByCell'] : [])];
  if (!flow || Object.keys(flow).sort().join('|') !== [...expectedKeys].sort().join('|') || flow.schemaVersion !== (hasUp ? 3 : hasDown ? 2 : 1) || (hasUp && !hasDown)) throw new RangeError('경계 유량 기록의 형식이 올바르지 않습니다.');
  if (hasUp !== Boolean([2, 3].includes(state.subsurfaceFlow?.schemaVersion) && state.subsurfaceFlow?.config.enabled && state.subsurfaceFlow.lastRun)) throw new RangeError('양방향 지하 계산의 셀별 상향 기록이 일치하지 않습니다.');
  if (hasDown && (!state.subsurfaceFlow?.config.enabled || !state.subsurfaceFlow.lastRun)) throw new RangeError('지하 유입 기록이 자동 지하 계산과 연결되지 않았습니다.');
  if (!hasDown && state.subsurfaceFlow?.config.enabled && state.subsurfaceFlow.lastRun) throw new RangeError('자동 지하 계산의 셀별 지표 출수 기록이 없습니다.');
  if (typeof flow.startTicks !== 'bigint' || flow.startTicks < 0n || typeof flow.endTicks !== 'bigint' || flow.endTicks !== state.clock.ticks || flow.endTicks - flow.startTicks !== state.clock.dtTicks || flow.endTicks <= flow.startTicks || !Number.isSafeInteger(flow.baseRevision) || flow.baseRevision < 0 || (!samePhysicalRevision(flow, state)) || flow.baseRevision + 1 !== flow.revision) throw new RangeError('경계 유량 기록의 시각 또는 버전이 일치하지 않습니다.');
  if (!state.hydrology.lastRun || !state.lastStep.processIds.includes('hydrology.graph-manning')) throw new RangeError('물 계산과 연결되지 않은 경계 기록입니다.');
  const { cellCount: n, edgeCount: e, edgeCells } = state.grid;
  for (const key of drainageFlowArrayNames(flow)) {
    const values = flow[key], count = key.startsWith('edge') ? e : n;
    if (!(values instanceof Float64Array) || values.length !== count) throw new RangeError(`Invalid drainage array: ${key}`);
    for (const v of values) if (!Number.isFinite(v) || v < 0 || (key.startsWith('subsurface') && Object.is(v, -0))) throw new RangeError(`Invalid integrated drainage volume: ${key}`);
  }
  const net = new Float64Array(n), gross = new Float64Array(n);
  for (let k = 0; k < e; k++) {
    const a = edgeCells[2 * k], b = edgeCells[2 * k + 1];
    const signed = flow.edgeForward[k] - flow.edgeReverse[k], volume = flow.edgeForward[k] + flow.edgeReverse[k];
    net[a] -= signed; net[b] += signed; gross[a] += volume; gross[b] += volume;
  }
  let rainSum = 0, evapSum = 0, rainCorrection = 0, evapCorrection = 0, downSum = 0, downCorrection = 0, upSum = 0, upCorrection = 0;
  for (let i = 0; i < n; i++) {
    const current = state.fields.surfaceWater[i] + state.fields.soilWater[i];
    const down = hasDown ? flow.subsurfaceDownByCell[i] : 0, up = hasUp ? flow.subsurfaceUpByCell[i] : 0;
    const expected = flow.initialWaterByCell[i] + flow.rainByCell[i] - flow.evaporationByCell[i] - down + up + net[i];
    const tolerance = conservationTolerance(current, flow.initialWaterByCell[i], flow.rainByCell[i], flow.evaporationByCell[i], gross[i], down, up);
    if (!Number.isFinite(expected) || !Number.isFinite(gross[i]) || Math.abs(current - expected) > tolerance) throw new RangeError(`유역 경계 기록의 물 수지가 맞지 않습니다: ${i}`);
    const rainY = flow.rainByCell[i] - rainCorrection, rainNext = rainSum + rainY;
    rainCorrection = (rainNext - rainSum) - rainY; rainSum = rainNext;
    const evapY = flow.evaporationByCell[i] - evapCorrection, evapNext = evapSum + evapY;
    evapCorrection = (evapNext - evapSum) - evapY; evapSum = evapNext;
    if (hasDown) { const downY = down - downCorrection, downNext = downSum + downY; downCorrection = (downNext - downSum) - downY; downSum = downNext; }
    if (hasUp) { const upY = up - upCorrection, upNext = upSum + upY; upCorrection = (upNext - upSum) - upY; upSum = upNext; }
  }
  if (Math.abs(rainSum - state.hydrology.lastRun.rainInput) > conservationTolerance(rainSum, state.hydrology.lastRun.rainInput) || Math.abs(evapSum - state.hydrology.lastRun.evaporated) > conservationTolerance(evapSum, state.hydrology.lastRun.evaporated)) throw new RangeError('강수·증발 기록과 유역 수지가 일치하지 않습니다.');
  for (const [present, key, cellSum] of [[hasDown, 'surfaceToUpperM3', downSum], [hasUp, 'upperToSurfaceM3', upSum]]) {
    if (!present) continue;
    const byColumn = state.subsurfaceFlow.lastRun[key];
    if (!Array.isArray(byColumn) || byColumn.length !== state.subsurface?.columnIds.length || byColumn.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) throw new RangeError('자동 지하 유입의 열별 기록이 올바르지 않습니다.');
    let sum = 0, correction = 0;
    for (const value of byColumn) { const next = sum + value; correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum; sum = next; }
    const prescribed = sum + correction;
    if (!Number.isFinite(cellSum) || !Number.isFinite(prescribed) || Math.abs(cellSum - prescribed) > subsurfaceTransferTolerance(cellSum, prescribed)) throw new RangeError(`셀별 지표–지하 교환과 열별 기록이 일치하지 않습니다: ${key}`);
  }
  return true;
}

export function freezeDrainageMetadata(value) {
  if (value.lastFlow) Object.freeze(value.lastFlow);
  return Object.freeze(value);
}
