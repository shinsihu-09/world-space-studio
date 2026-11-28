/** Conservative changes of the authoritative spherical leaf partition. */
import { getTileChildren, getTileParent } from './world-core.js';
import { freezeSubsurface } from './subsurface-contract.js';
import { freezeSubsurfaceFlow } from './subsurface-flow-contract.js';
import { freezeSubsurfaceStructure } from './subsurface-structure-contract.js';
import { freezeSubsurfaceHydraulics, cloneSubsurfaceHydraulics, sameSubsurfaceHydraulics } from './subsurface-hydraulics-contract.js';
import { freezeSubsurfaceFractureHydraulics, cloneSubsurfaceFractureHydraulics, sameSubsurfaceFractureHydraulics, readSubsurfaceFractureHydraulicSourceComponent } from './subsurface-fracture-hydraulics-contract.js';
import { freezeSubsurfaceCavityStorage, cloneSubsurfaceCavityStorage, sameSubsurfaceCavityStorage, readSubsurfaceCavitySourceComponent } from './subsurface-cavity-storage-contract.js';
import { createRefinedSimulationGrid } from './simulation-grid.js';
import { STATE_FIELD_NAMES } from './simulation-contract.js';
import { freezeSimulationProvenance } from './geographic-contract.js';
import { compensatedSum, validateSimulationState } from './simulation-state.js';
import { createDrainageMetadata } from './drainage-contract.js';
import { freezeErosionMetadata } from './erosion-contract.js';
import { freezeMaterialsMetadata } from './materials-contract.js';
import { freezeVegetationMetadata } from './vegetation-contract.js';
import { resetSpatialAdaptationMetadata, freezeSpatialAdaptationMetadata } from './spatial-adaptation-contract.js';
import { freezeTimeIntegrationMetadata } from './time-integration-contract.js';
import { reconstructSimulationChildren } from './spatial-reconstruction.js';

const EXTENSIVE_FIELDS = Object.freeze(['bedrockErodedMass', 'sedimentMass', 'suspendedSedimentMass', 'surfaceWater', 'soilWater']);
const SAME_MATERIAL_FIELDS = Object.freeze(['materialId', 'rockTypeId', 'soilTypeId', 'solidDensity', 'bedrockDensity', 'porosity']);
const now = () => globalThis.performance?.now?.() ?? Date.now();
const preparedPlans = new WeakMap();
const SOURCE_HEADERS = Object.freeze(['grid', 'fields', 'clock', 'ledger', 'world', 'provenance', 'randomState', 'hydrology', 'drainage', 'erosion', 'materials', 'vegetation', 'timeIntegration', 'spatialAdaptation', 'lastStep', 'subsurface', 'subsurfaceFlow', 'subsurfaceStructure', 'subsurfaceHydraulics', 'subsurfaceFractureHydraulics', 'subsurfaceCavityStorage']);

function versionAfter(value) {
  if (value === 0xffffffff) throw new RangeError('셀 버전 한도 때문에 격자를 바꿀 수 없습니다.');
  return value + 1;
}
function splitQuantity(total, weights) {
  if (total === 0) return new Float64Array(weights.length);
  const parts = new Float64Array(weights.length);
  for (let k = 0; k < parts.length - 1; k++) parts[k] = total * weights[k];
  parts[parts.length - 1] = total - compensatedSum(parts.subarray(0, -1));
  for (let attempt = 0; attempt < 2; attempt++) {
    const residual = total - compensatedSum(parts);
    if (residual === 0) break;
    parts[parts.length - 1] += residual;
  }
  // Preserve the supplied quantity without silently changing a positive child
  // to zero when the requested split is below representable Float64 storage.
  if (parts.some((value, k) => !Number.isFinite(value) || value < 0 || (weights[k] > 0 && value === 0))) throw new RangeError('이 양은 현재 정밀도로 모든 하위 셀에 분할할 수 없습니다.');
  const tolerance = 32 * Number.EPSILON * Math.abs(total) + 8 * Number.MIN_VALUE;
  if (Math.abs(compensatedSum(parts) - total) > tolerance) throw new RangeError('격자 분할의 보존 잔차가 허용 범위를 넘었습니다.');
  return parts;
}
function areaWeights(indices, areas) {
  const sum = compensatedSum(indices.map(i => areas[i]));
  if (!Number.isFinite(sum) || sum <= 0) throw new RangeError('하위 셀 면적을 합할 수 없습니다.');
  const weights = indices.map(i => areas[i] / sum);
  // The final weight closes the normalized partition. It is used only for
  // intensive means; extensive quantities close their own residual separately.
  weights[weights.length - 1] = 1 - compensatedSum(weights.slice(0, -1));
  if (weights.some(x => !Number.isFinite(x) || x <= 0)) throw new RangeError('격자 면적 비율을 표현할 수 없습니다.');
  return weights;
}
function weightedMean(values, indices, weights) {
  const reference = values[indices[0]];
  // Reference subtraction preserves a constant field exactly and avoids large
  // absolute elevation × spherical area products.
  const mean = reference + compensatedSum(indices.map((i, k) => (values[i] - reference) * weights[k]));
  if (!Number.isFinite(mean)) throw new RangeError('격자 평균 값이 유한 범위를 벗어났습니다.');
  return mean;
}
function freezeRegriddedState(state) {
  for (const key of ['world', 'fields', 'clock', 'ledger', 'randomState']) Object.freeze(state[key]);
  freezeSimulationProvenance(state.provenance);
  if (Object.hasOwn(state, 'subsurface')) freezeSubsurface(state.subsurface);
  // This history is per fixed column, independent of the remapped leaf grid.
  // The dependent per-leaf drainage history is discarded below as before.
  if (Object.hasOwn(state, 'subsurfaceFlow')) freezeSubsurfaceFlow(state.subsurfaceFlow);
  if (Object.hasOwn(state, 'subsurfaceStructure')) freezeSubsurfaceStructure(state.subsurfaceStructure);
  if (Object.hasOwn(state, 'subsurfaceHydraulics')) freezeSubsurfaceHydraulics(state.subsurfaceHydraulics);
  if (Object.hasOwn(state, 'subsurfaceFractureHydraulics')) freezeSubsurfaceFractureHydraulics(state.subsurfaceFractureHydraulics);
  if (Object.hasOwn(state, 'subsurfaceCavityStorage')) freezeSubsurfaceCavityStorage(state.subsurfaceCavityStorage);
  Object.freeze(state.hydrology.config); Object.freeze(state.hydrology);
  freezeErosionMetadata(state.erosion); freezeMaterialsMetadata(state.materials); freezeVegetationMetadata(state.vegetation); freezeTimeIntegrationMetadata(state.timeIntegration); freezeSpatialAdaptationMetadata(state.spatialAdaptation);
  Object.freeze(state.lastStep.processIds); Object.freeze(state.lastStep);
  return Object.freeze(state);
}

/**
 * Change the partition, not the physical time or material inventory. The grid
 * constructor may add deterministic refinements to retain a 2:1 interface.
 * No source field is resampled from the procedural terrain generator.
 */
export function prepareSimulationRegrid(state, options = {}) {
  validateSimulationState(state);
  if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some(key => !['refineIds', 'coarsenIds'].includes(key))) throw new TypeError('격자 변경 조건이 올바르지 않습니다.');
  let { refineIds = [], coarsenIds = [] } = options;
  if (!Array.isArray(refineIds) || !Array.isArray(coarsenIds) || (!refineIds.length && !coarsenIds.length) || [...refineIds, ...coarsenIds].some(id => typeof id !== 'string')) throw new RangeError('분할할 셀 또는 병합할 부모 구역을 지정해야 합니다.');
  if (new Set(refineIds).size !== refineIds.length || new Set(coarsenIds).size !== coarsenIds.length) throw new RangeError('같은 격자 변경을 중복 지정할 수 없습니다.');
  refineIds = Object.freeze(refineIds.slice()); coarsenIds = Object.freeze(coarsenIds.slice());
  const revision = state.revision + 1;
  if (!Number.isSafeInteger(revision)) throw new RangeError('상태 버전 한도 때문에 격자를 바꿀 수 없습니다.');
  const grid = createRefinedSimulationGrid(state.grid, { refineIds, coarsenIds });
  if (coarsenIds.some(id => !grid.cellIndex.has(id))) throw new RangeError('요청한 병합이 2:1 경계 균형과 맞지 않습니다. 인접 구역의 분할을 먼저 줄이세요.');
  if (grid.cellCount === state.grid.cellCount && grid.cellIds.every(id => state.grid.cellIndex.has(id))) throw new RangeError('경계 균형을 유지하면 실제 격자 변화가 없습니다.');
  const forcing = state.hydrology.config;
  if (forcing.rainfallScope === 'cell' && !grid.cellIndex.has(forcing.rainfallCell)) throw new RangeError('고정 강수 셀의 면적을 바꿀 수 없습니다. 먼저 전 지구 강수로 변경하세요.');

  if (state.spatialAdaptation.config.enabled && grid.cellCount > state.spatialAdaptation.config.maxCells) throw new RangeError('자동 격자의 셀 한도가 현재 셀 수보다 작습니다. 셀 한도를 높이거나 자동 조절을 끄세요.');
  const plan = Object.freeze({ grid });
  preparedPlans.set(plan, Object.freeze({ state, revision: state.revision, nextRevision: revision,
    headers: Object.freeze(SOURCE_HEADERS.map(key => state[key])),
    ...(Object.hasOwn(state, 'subsurfaceHydraulics') ? { hydraulicsSnapshot: cloneSubsurfaceHydraulics(state.subsurfaceHydraulics) } : {}),
    ...(Object.hasOwn(state, 'subsurfaceFractureHydraulics') ? { fractureHydraulicsSnapshot: cloneSubsurfaceFractureHydraulics(state.subsurfaceFractureHydraulics) } : {}),
    ...(Object.hasOwn(state, 'subsurfaceCavityStorage') ? { cavityStorageSnapshot: cloneSubsurfaceCavityStorage(state.subsurfaceCavityStorage) } : {}),
    ticks: state.clock.ticks, step: state.clock.step, dtTicks: state.clock.dtTicks, refineIds, coarsenIds }));
  return plan;
}

/**
 * Apply a previously proved target to its exact accepted source. Accepted arrays
 * and geometry remain read-only by contract; no second input scan or geometry
 * construction is needed. Field mapping and output conservation are validated.
 */
export function applyPreparedSimulationRegrid(state, plan) {
  const started = now(), proof = preparedPlans.get(plan);
  const fractureHydraulics = readSubsurfaceFractureHydraulicSourceComponent(state, 'subsurfaceFractureHydraulics');
  const cavityStorage = readSubsurfaceCavitySourceComponent(state, 'subsurfaceCavityStorage');
  // Fracture bindings depend on both other optional records. Inspect their
  // descriptors before the generic identity loop can evaluate an accessor.
  const hydraulicHeaders = fractureHydraulics === undefined && cavityStorage === undefined ? null : {
    subsurfaceStructure: readSubsurfaceFractureHydraulicSourceComponent(state, 'subsurfaceStructure'),
    subsurfaceHydraulics: readSubsurfaceFractureHydraulicSourceComponent(state, 'subsurfaceHydraulics'),
  };
  if (!proof || proof.state !== state || proof.revision !== state.revision
    || SOURCE_HEADERS.some((key, i) => (key === 'subsurfaceFractureHydraulics' ? fractureHydraulics : key === 'subsurfaceCavityStorage' ? cavityStorage : hydraulicHeaders && Object.hasOwn(hydraulicHeaders, key) ? hydraulicHeaders[key] : state[key]) !== proof.headers[i])
    || (Object.hasOwn(proof, 'hydraulicsSnapshot') && !sameSubsurfaceHydraulics(state.subsurfaceHydraulics, proof.hydraulicsSnapshot))
    || (Object.hasOwn(proof, 'fractureHydraulicsSnapshot') && !sameSubsurfaceFractureHydraulics(fractureHydraulics, proof.fractureHydraulicsSnapshot))
    || (Object.hasOwn(proof, 'cavityStorageSnapshot') && !sameSubsurfaceCavityStorage(cavityStorage, proof.cavityStorageSnapshot))
    || state.clock.ticks !== proof.ticks || state.clock.step !== proof.step || state.clock.dtTicks !== proof.dtTicks) throw new RangeError('격자 변경 계획이 다른 상태에 속하거나 이후 상태 편집으로 오래되었습니다. 새 계획을 만드세요.');
  const grid = plan.grid, revision = proof.nextRevision;
  const forcing = state.hydrology.config;
  if (forcing.rainfallScope === 'cell' && !grid.cellIndex.has(forcing.rainfallCell)) throw new RangeError('고정 강수 셀의 면적을 바꿀 수 없습니다. 먼저 전 지구 강수로 변경하세요.');
  const fields = Object.fromEntries(STATE_FIELD_NAMES.map(key => [key, new state.fields[key].constructor(grid.cellCount)]));
  const refinements = new Map(), restrictions = [];
  const accounted = new Uint8Array(state.grid.cellCount);
  let changedCells = 0;
  for (let i = 0; i < grid.cellCount; i++) {
    const id = grid.cellIds[i], oldIndex = state.grid.cellIndex.get(id);
    if (oldIndex !== undefined) {
      for (const key of STATE_FIELD_NAMES) fields[key][i] = state.fields[key][oldIndex];
      accounted[oldIndex] = 1;
      continue;
    }
    let ancestor = getTileParent(id), parentIndex;
    while (ancestor !== null) {
      parentIndex = state.grid.cellIndex.get(ancestor);
      if (parentIndex !== undefined) break;
      ancestor = getTileParent(ancestor);
    }
    if (parentIndex !== undefined) {
      if (!refinements.has(parentIndex)) refinements.set(parentIndex, []);
      refinements.get(parentIndex).push(i); accounted[parentIndex] = 1;
      continue;
    }
    const children = getTileChildren(id).map(child => state.grid.cellIndex.get(child));
    if (children.some(index => index === undefined)) throw new RangeError('기존 셀과 새 격자의 보존 대응을 만들 수 없습니다.');
    children.forEach(index => { accounted[index] = 1; });
    restrictions.push({ target: i, children });
  }
  if (accounted.some(value => value !== 1)) throw new RangeError('새 격자가 기존 세계의 일부를 누락했습니다.');
  for (const [parentIndex, children] of refinements) {
    const weights = areaWeights(children, grid.areas), version = versionAfter(state.fields.cellVersion[parentIndex]);
    for (const i of children) for (const key of STATE_FIELD_NAMES) fields[key][i] = key === 'cellVersion' ? version : state.fields[key][parentIndex];
    if (state.spatialAdaptation.config.reconstruction === 'limited-linear-v1') {
      const reconstructed = reconstructSimulationChildren(state, parentIndex, grid, children, weights);
      for (const [key, values] of Object.entries(reconstructed)) for (let k = 0; k < children.length; k++) fields[key][children[k]] = values[k];
    } else {
      for (const key of EXTENSIVE_FIELDS) {
        const parts = splitQuantity(state.fields[key][parentIndex], weights);
        for (let k = 0; k < children.length; k++) fields[key][children[k]] = parts[k];
      }
    }
    changedCells += children.length;
  }
  for (const { target, children } of restrictions) {
    const first = children[0];
    for (const key of SAME_MATERIAL_FIELDS) if (children.some(i => state.fields[key][i] !== state.fields[key][first])) throw new RangeError('서로 다른 재질·밀도·공극률의 셀은 혼합 모형 없이 병합할 수 없습니다.');
    for (const key of STATE_FIELD_NAMES) fields[key][target] = state.fields[key][first];
    for (const key of EXTENSIVE_FIELDS) {
      const value = compensatedSum(children.map(i => state.fields[key][i]));
      if (!Number.isFinite(value) || value < 0) throw new RangeError('병합할 양의 합이 유한 범위를 벗어났습니다.');
      fields[key][target] = value;
    }
    const weights = areaWeights(children, state.grid.areas);
    fields.bedrockElevation[target] = weightedMean(state.fields.bedrockElevation, children, weights);
    fields.vegetationCover[target] = weightedMean(state.fields.vegetationCover, children, weights);
    fields.cellVersion[target] = versionAfter(Math.max(...children.map(i => state.fields.cellVersion[i])));
    changedCells++;
  }
  const spatialAdaptation = resetSpatialAdaptationMetadata(state.spatialAdaptation, { grid, step: state.clock.step, cooldownIds: grid.cellIds.filter(id => !state.grid.cellIndex.has(id)) });
  const next = { ...state, grid, fields, spatialAdaptation, clock: { ...state.clock }, ledger: { ...state.ledger }, revision,
    world: { ...state.world }, provenance: { ...state.provenance }, randomState: { ...state.randomState },
    hydrology: { ...state.hydrology, lastRun: null }, drainage: createDrainageMetadata(),
    erosion: { ...state.erosion, lastRun: null }, materials: { ...state.materials, lastRun: null }, vegetation: { ...state.vegetation, lastRun: null }, timeIntegration: { ...state.timeIntegration, lastRun: null },
    lastStep: { label: '계산 격자 보존 분할·병합', processIds: ['space.conservative-regrid'], processingMs: now() - started, changedCells } };
  validateSimulationState(next);
  next.lastStep.processingMs = now() - started;
  return freezeRegriddedState(next);
}

/** Public one-shot operation uses the same immutable prepared proof. */
export function regridSimulationState(state, options = {}) {
  const started = now(), plan = prepareSimulationRegrid(state, options);
  const next = applyPreparedSimulationRegrid(state, plan);
  return Object.freeze({ ...next, lastStep: Object.freeze({ ...next.lastStep, processingMs: now() - started }) });
}

export function refineSimulationRegion(state, cellId) { return regridSimulationState(state, { refineIds: [cellId] }); }
export function coarsenSimulationRegion(state, parentId) { return regridSimulationState(state, { coarsenIds: [parentId] }); }
