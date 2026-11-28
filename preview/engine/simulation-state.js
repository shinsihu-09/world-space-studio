/**
 * Authoritative finite-volume state and atomic accepted-time transactions.
 * Physical process solvers live in separate modules and commit through this contract.
 * Accepted arrays are read-only by contract; only draft.fields may be updated.
 */
import { validateWorldConfig, sampleTerrain } from './world-core.js';
import { validateSubsurface, freezeSubsurface, subsurfaceWater, subsurfaceBytes, resolveSubsurfacePlan } from './subsurface-contract.js';
import { validateSimulationProvenance, freezeSimulationProvenance } from './geographic-contract.js';
import { GLOBAL_CLIMATE_MAX_MODEL_CELLS } from './global-climate-contract.js';
import { validateSubsurfaceFlow, freezeSubsurfaceFlow, resolveSubsurfaceFlowPlan } from './subsurface-flow-contract.js';
import { validateSubsurfaceStructure, freezeSubsurfaceStructure, resolveSubsurfaceStructurePlan } from './subsurface-structure-contract.js';
import { validateSubsurfaceHydraulics, freezeSubsurfaceHydraulics, resolveSubsurfaceHydraulicsPlan } from './subsurface-hydraulics-contract.js';
import { validateSubsurfaceFractureHydraulics, freezeSubsurfaceFractureHydraulics, resolveSubsurfaceFractureHydraulicsPlan } from './subsurface-fracture-hydraulics-contract.js';
import { validateSubsurfaceCavityStorage, freezeSubsurfaceCavityStorage, subsurfaceCavityWater, resolveSubsurfaceCavityStoragePlan } from './subsurface-cavity-storage-contract.js';
import { validateRainfallHydrologyConfig, rainfallRangeIsZero } from './rainfall-input-contract.js';
import { validateEvaporationHydrologyConfig } from './evaporation-input-contract.js';
import { createSimulationGrid, validateSimulationGrid, getSimulationTileArea } from './simulation-grid.js';
import { createHydrologyMetadata, validateHydrologyConfig, validateHydrologyMetadata } from './hydrology-contract.js';
import { createDrainageMetadata, validateDrainageMetadata, freezeDrainageMetadata } from './drainage-contract.js';
import { createErosionMetadata, validateErosionConfig, validateErosionMetadata, freezeErosionMetadata } from './erosion-contract.js';
import { ROCK_PROFILES, SOIL_PROFILES, createMaterialsMetadata, validateMaterialConfig, validateMaterialsMetadata, freezeMaterialsMetadata } from './materials-contract.js';
import { createSpatialAdaptationMetadata, validateSpatialAdaptationConfig, validateSpatialAdaptationMetadata, freezeSpatialAdaptationMetadata, resetSpatialAdaptationMetadata } from './spatial-adaptation-contract.js';
import { createVegetationMetadata, validateVegetationConfig, validateVegetationMetadata, freezeVegetationMetadata } from './vegetation-contract.js';
import { createTimeIntegrationMetadata, validateTimeIntegrationConfig, validateTimeIntegrationMetadata, freezeTimeIntegrationMetadata } from './time-integration-contract.js';
import {
  SIMULATION_SCHEMA_VERSION, SIMULATION_PROVENANCE, FIELD_SPECS, STATE_FIELD_NAMES,
  EXTERNAL_FLOW_KEYS, TICKS_PER_SECOND, GRID_AREA_RELATIVE_TOLERANCE,
  conservationTolerance, secondsToTicks,
} from './simulation-contract.js';

const fieldConstructors = { Float64Array, Uint16Array, Uint32Array };
const now = () => globalThis.performance?.now?.() ?? Date.now();
const finiteNonnegative = (value, name) => {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be finite and nonnegative.`);
  return value;
};
const timeCounter = (value, name) => {
  if (typeof value !== 'bigint' || value < 0n) throw new RangeError(`${name} must be a nonnegative BigInt microsecond count.`);
  return value;
};
const safeCounter = (value, name) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a safe nonnegative integer.`);
  return value;
};

/** Neumaier summation reduces cancellation error in global diagnostics. */
export function compensatedSum(values) {
  let sum = 0, correction = 0;
  for (let i = 0; i < values.length; i++) {
    const value = values[i], next = sum + value;
    correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;
    sum = next;
  }
  return sum + correction;
}

function sumFields(first, second) {
  // Sum separately: do not allocate an interleaved temporary array per step.
  return compensatedSum(first) + compensatedSum(second);
}
function totals(fields, subsurface, cavityStorage) {
  const surfaceAndSoilWater = sumFields(fields.surfaceWater, fields.soilWater);
  const undergroundWater = subsurface === undefined ? 0 : subsurfaceWater(subsurface);
  const bankAndSurfaceWater = subsurface === undefined ? surfaceAndSoilWater : surfaceAndSoilWater + undergroundWater;
  const cavityWater = cavityStorage === undefined ? 0 : subsurfaceCavityWater(cavityStorage);
  const water = cavityStorage === undefined ? bankAndSurfaceWater : bankAndSurfaceWater + cavityWater;
  const depositedSediment = compensatedSum(fields.sedimentMass);
  const suspendedSediment = compensatedSum(fields.suspendedSedimentMass);
  const sediment = depositedSediment + suspendedSediment;
  const bedrockConverted = compensatedSum(fields.bedrockErodedMass);
  if (![water, sediment, bedrockConverted].every(Number.isFinite)) throw new RangeError('World totals overflowed.');
  return { water, sediment, depositedSediment, suspendedSediment, bedrockConverted,
    ...(subsurface === undefined ? {} : { surfaceAndSoilWater, subsurfaceWater: undergroundWater }),
    ...(cavityStorage === undefined ? {} : { subsurfaceCavityWater: cavityWater }) };
}
function budget(ledger, values) {
  const expectedWater = ledger.initialWater + ledger.waterInput - ledger.waterOutput;
  const expectedSediment = ledger.initialSediment + ledger.sedimentInput - ledger.sedimentOutput + ledger.bedrockConverted;
  if (!Number.isFinite(expectedWater) || !Number.isFinite(expectedSediment)) throw new RangeError('Conservation ledger overflowed.');
  const waterResidual = values.water - expectedWater;
  const sedimentResidual = values.sediment - expectedSediment;
  const waterTolerance = conservationTolerance(values.water, expectedWater, ledger.initialWater, ledger.waterInput, ledger.waterOutput);
  const sedimentTolerance = conservationTolerance(values.sediment, expectedSediment, ledger.initialSediment, ledger.sedimentInput, ledger.sedimentOutput, ledger.bedrockConverted);
  const bedrockConversionResidual = values.bedrockConverted - ledger.bedrockConverted;
  const bedrockConversionTolerance = conservationTolerance(values.bedrockConverted, ledger.bedrockConverted);
  return { ...values, expectedWater, expectedSediment, waterResidual, sedimentResidual, waterTolerance, sedimentTolerance, bedrockConversionResidual, bedrockConversionTolerance,
    waterRelativeResidual: Math.abs(waterResidual) / Math.max(1, Math.abs(expectedWater)),
    sedimentRelativeResidual: Math.abs(sedimentResidual) / Math.max(1, Math.abs(expectedSediment)),
    conserved: Math.abs(waterResidual) <= waterTolerance && Math.abs(sedimentResidual) <= sedimentTolerance && Math.abs(bedrockConversionResidual) <= bedrockConversionTolerance };
}
function freezeState(state) {
  Object.freeze(state.world); Object.freeze(state.fields); Object.freeze(state.clock);
  Object.freeze(state.ledger); freezeSimulationProvenance(state.provenance); Object.freeze(state.randomState);
  if (Object.hasOwn(state, 'subsurface')) freezeSubsurface(state.subsurface);
  if (Object.hasOwn(state, 'subsurfaceFlow')) freezeSubsurfaceFlow(state.subsurfaceFlow);
  if (Object.hasOwn(state, 'subsurfaceStructure')) freezeSubsurfaceStructure(state.subsurfaceStructure);
  if (Object.hasOwn(state, 'subsurfaceHydraulics')) freezeSubsurfaceHydraulics(state.subsurfaceHydraulics);
  if (Object.hasOwn(state, 'subsurfaceFractureHydraulics')) freezeSubsurfaceFractureHydraulics(state.subsurfaceFractureHydraulics);
  if (Object.hasOwn(state, 'subsurfaceCavityStorage')) freezeSubsurfaceCavityStorage(state.subsurfaceCavityStorage);
  freezeDrainageMetadata(state.drainage);
  freezeErosionMetadata(state.erosion);
  freezeMaterialsMetadata(state.materials);
  freezeVegetationMetadata(state.vegetation);
  freezeTimeIntegrationMetadata(state.timeIntegration);
  freezeSpatialAdaptationMetadata(state.spatialAdaptation);
  if (state.hydrology) {
    Object.freeze(state.hydrology.config);
    if (state.hydrology.lastRun) Object.freeze(state.hydrology.lastRun);
    Object.freeze(state.hydrology);
  }
  if (state.lastStep?.processIds) Object.freeze(state.lastStep.processIds);
  if (state.lastStep) Object.freeze(state.lastStep);
  return Object.freeze(state);
}

export function createSimulationState(input, { level = 4 } = {}) {
  const world = validateWorldConfig(input);
  const grid = createSimulationGrid({ level, radius: world.radius });
  const fields = {};
  for (const [name, spec] of Object.entries(FIELD_SPECS)) fields[name] = new fieldConstructors[spec.type](grid.cellCount);
  for (let i = 0; i < grid.cellCount; i++) {
    const terrain = sampleTerrain(grid.centers.subarray(i * 3, i * 3 + 3), world);
    fields.bedrockElevation[i] = terrain.height;
    fields.materialId[i] = terrain.material;
    fields.solidDensity[i] = 2650;
    fields.bedrockDensity[i] = 2650;
    fields.porosity[i] = 0.4;
  }
  const state = {
    schemaVersion: SIMULATION_SCHEMA_VERSION, world, grid, fields,
    clock: { ticks: 0n, step: 0, dtTicks: 0n }, revision: 0,
    ledger: { initialWater: 0, initialSediment: 0, waterInput: 0, waterOutput: 0, sedimentInput: 0, sedimentOutput: 0, bedrockConverted: 0 },
    provenance: { ...SIMULATION_PROVENANCE }, randomState: { seed: world.seed, counter: 0 },
    hydrology: createHydrologyMetadata(grid),
    drainage: createDrainageMetadata(),
    erosion: createErosionMetadata(),
    materials: createMaterialsMetadata(),
    vegetation: createVegetationMetadata(),
    timeIntegration: createTimeIntegrationMetadata(),
    spatialAdaptation: createSpatialAdaptationMetadata(),
    lastStep: { label: '초기 상태', processIds: [], processingMs: 0, changedCells: 0 },
  };
  validateSimulationState(state);
  return freezeState(state);
}

export function validateSimulationState(state) {
  if (!state || state.schemaVersion !== SIMULATION_SCHEMA_VERSION) throw new RangeError('Unsupported simulation schema.');
  const world = validateWorldConfig(state.world);
  const grid = state.grid, count = grid?.cellCount;
  if (!grid || !Number.isSafeInteger(count) || count < 6 || grid.radius !== world.radius || grid.cellIds?.length !== count || !(grid.areas instanceof Float64Array) || grid.areas.length !== count) throw new RangeError('Simulation grid does not match the world.');
  validateSimulationGrid(grid);
  if ((state.provenance?.globalInput || state.provenance?.rainfallInput?.schemaVersion === 3) && count > GLOBAL_CLIMATE_MAX_MODEL_CELLS) throw new RangeError('Global climate spatial stencil exceeds its bounded model-cell budget.');
  for (let i = 0; i < count; i++) if (!Number.isFinite(grid.areas[i]) || grid.areas[i] <= 0) throw new RangeError('Cell areas must be finite and positive.');
  const expectedArea = 4 * Math.PI * world.radius ** 2;
  if (Math.abs(compensatedSum(grid.areas) - expectedArea) / expectedArea > GRID_AREA_RELATIVE_TOLERANCE) throw new RangeError('Simulation grid does not cover one sphere.');
  if (!state.fields || Object.keys(state.fields).some(name => !Object.hasOwn(FIELD_SPECS, name))) throw new RangeError('Unknown simulation field.');
  for (const [name, spec] of Object.entries(FIELD_SPECS)) {
    const values = state.fields[name];
    if (!(values instanceof fieldConstructors[spec.type]) || values.length !== count) throw new RangeError(`Invalid ${name} array.`);
    for (let i = 0; i < count; i++) {
      const value = values[i];
      if (!Number.isFinite(value) || (spec.min !== undefined && value < spec.min) || (spec.max !== undefined && value > spec.max) || (spec.minExclusive !== undefined && value <= spec.minExclusive) || (spec.maxExclusive !== undefined && value >= spec.maxExclusive)) throw new RangeError(`Invalid ${name} at cell ${i}.`);
    }
  }
  for (let i = 0; i < count; i++) {
    const f = state.fields;
    const bulkDensity = f.solidDensity[i] * (1 - f.porosity[i]);
    const soilVolume = f.sedimentMass[i] / bulkDensity;
    const soilThickness = soilVolume / grid.areas[i];
    const elevation = f.bedrockElevation[i] + soilThickness;
    const surfaceRadius = world.radius + elevation;
    const waterSurfaceRadius = surfaceRadius + f.surfaceWater[i] / grid.areas[i];
    if (!Number.isFinite(bulkDensity) || bulkDensity <= 0 || !Number.isFinite(soilVolume) || !Number.isFinite(soilThickness) || !Number.isFinite(elevation) || !Number.isFinite(surfaceRadius) || surfaceRadius <= 0 || !Number.isFinite(waterSurfaceRadius)) throw new RangeError(`Derived surface geometry is invalid at cell ${i}.`);
    const capacity = f.porosity[i] * soilVolume;
    if (!Number.isFinite(capacity) || f.soilWater[i] > capacity + conservationTolerance(capacity)) throw new RangeError(`Soil water exceeds pore capacity at cell ${i}.`);
  }
  if (!state.clock) throw new RangeError('Missing physical clock.');
  timeCounter(state.clock.ticks, 'clock.ticks');
  timeCounter(state.clock.dtTicks, 'clock.dtTicks');
  safeCounter(state.clock.step, 'clock.step');
  if (state.clock.dtTicks > state.clock.ticks || (state.clock.step === 0 && (state.clock.ticks !== 0n || state.clock.dtTicks !== 0n))) throw new RangeError('Physical clock is inconsistent.');
  safeCounter(state.revision, 'revision');
  if (state.revision < state.clock.step) throw new RangeError('State revision precedes the clock step.');
  if (!state.ledger) throw new RangeError('Missing conservation ledger.');
  for (const key of ['initialWater', 'initialSediment', ...EXTERNAL_FLOW_KEYS, 'bedrockConverted']) finiteNonnegative(state.ledger[key], `ledger.${key}`);
  validateSimulationProvenance(state.provenance);
  if (state.provenance.rainfallInput && state.clock.ticks > BigInt(state.provenance.rainfallInput.mapping.periodEndExclusiveTicks)) throw new RangeError('Physical clock is outside the rainfall source period.');
  if (state.provenance.terrainInput && (world.radius !== state.provenance.terrainInput.initialGrid.radius || world.heightScale !== 0)) throw new RangeError('Geographic input must retain its Earth sphere and zero synthetic height scale.');
  if (state.randomState?.seed !== world.seed) throw new RangeError('Random seed does not match the world.');
  safeCounter(state.randomState?.counter, 'randomState.counter');
  validateHydrologyMetadata(state.hydrology, grid);
  validateRainfallHydrologyConfig(state.provenance.rainfallInput, state.hydrology.config);
  validateEvaporationHydrologyConfig(state.provenance.evaporationInput, state.hydrology.config);
  validateErosionMetadata(state.erosion);
  validateMaterialsMetadata(state.materials, grid);
  validateVegetationMetadata(state.vegetation);
  validateTimeIntegrationMetadata(state.timeIntegration);
  validateSpatialAdaptationMetadata(state.spatialAdaptation, state);
  const last = state.lastStep;
  if (!last || typeof last.label !== 'string' || last.label.length > 160 || !Array.isArray(last.processIds) || last.processIds.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,80}$/.test(id)) || new Set(last.processIds).size !== last.processIds.length) throw new RangeError('Invalid accepted step metadata.');
  finiteNonnegative(last.processingMs, 'lastStep.processingMs');
  safeCounter(last.changedCells, 'lastStep.changedCells');
  if (last.changedCells > count) throw new RangeError('Changed cell count exceeds the grid.');
  if (state.spatialAdaptation.lastRun && !last.processIds.includes('space.adaptive-control')) throw new RangeError('자동 격자 진단에 제어 과정이 없습니다.');
  if (state.timeIntegration.lastRun && (secondsToTicks(state.timeIntegration.lastRun.seconds) !== state.clock.dtTicks || !last.processIds.includes('time.macro-micro-split'))) throw new RangeError('시간 적분 기록의 구간 또는 계산 과정이 일치하지 않습니다.');
  if (state.vegetation.lastRun && (secondsToTicks(state.vegetation.lastRun.seconds) !== state.clock.dtTicks || !last.processIds.includes('vegetation.cover-dynamics'))) throw new RangeError('식생 기록의 구간 또는 계산 과정이 일치하지 않습니다.');
  validateDrainageMetadata(state.drainage, state);
  if (state.drainage.lastFlow && state.hydrology.lastRun?.substeps === 0) {
    const run = state.timeIntegration.lastRun, water = state.hydrology.lastRun;
    if (!run || run.acceptedFastSubsteps !== 0 || run.skippedFastSeconds !== run.seconds || run.seconds !== water.seconds || state.hydrology.config.rainfallMmPerHour !== 0) throw new RangeError('물 과정 생략 기록이 거시·미시 적분과 연결되지 않았습니다.');
    if (!rainfallRangeIsZero(state.provenance.rainfallInput, state.clock.ticks - secondsToTicks(run.seconds), state.clock.ticks)) throw new RangeError('강수 자료가 있는 구간의 물 과정을 생략할 수 없습니다.');
    for (let i = 0; i < count; i++) if (state.fields.surfaceWater[i] !== 0 || state.fields.soilWater[i] !== 0 || state.fields.suspendedSedimentMass[i] !== 0) throw new RangeError('물이 남아 있는 상태에서 물 과정을 생략할 수 없습니다.');
  }
  if ('subsurface' in state && !Object.hasOwn(state, 'subsurface')) throw new RangeError('Subsurface state must be owned by its accepted state.');
  if (Object.hasOwn(state, 'subsurface')) {
    const descriptor = Object.getOwnPropertyDescriptor(state, 'subsurface');
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw new RangeError('Subsurface state must be an own data property.');
    validateSubsurface(state.subsurface, world);
    const transfer = state.subsurface.lastTransfer;
    if (transfer && (transfer.revision > state.revision || BigInt(transfer.sourceTicks) > state.clock.ticks)) throw new RangeError('Subsurface transfer history precedes its accepted state.');
  }
  if ('subsurfaceHydraulics' in state && !Object.hasOwn(state, 'subsurfaceHydraulics')) throw new RangeError('Authored subsurface hydraulics must be an owned data property.');
  if (Object.hasOwn(state, 'subsurfaceHydraulics')) {
    const descriptor = Object.getOwnPropertyDescriptor(state, 'subsurfaceHydraulics');
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value') || descriptor.value === undefined) throw new RangeError('Authored subsurface hydraulics must be an owned data property.');
    validateSubsurfaceHydraulics(descriptor.value, state);
  }
  if ('subsurfaceFractureHydraulics' in state && !Object.hasOwn(state, 'subsurfaceFractureHydraulics')) throw new RangeError('Authored subsurface fracture hydraulics must be an owned data property.');
  if (Object.hasOwn(state, 'subsurfaceFractureHydraulics')) {
    const descriptor = Object.getOwnPropertyDescriptor(state, 'subsurfaceFractureHydraulics');
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value') || descriptor.value === undefined) throw new RangeError('Authored subsurface fracture hydraulics must be an owned data property.');
    validateSubsurfaceFractureHydraulics(descriptor.value, state);
  }
  if ('subsurfaceCavityStorage' in state && !Object.hasOwn(state, 'subsurfaceCavityStorage')) throw new RangeError('Authored subsurface cavity storage must be an owned data property.');
  if (Object.hasOwn(state, 'subsurfaceCavityStorage')) {
    const descriptor = Object.getOwnPropertyDescriptor(state, 'subsurfaceCavityStorage');
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value') || descriptor.value === undefined) throw new RangeError('Authored subsurface cavity storage must be an owned data property.');
    validateSubsurfaceCavityStorage(descriptor.value, state);
  }
  if ('subsurfaceFlow' in state && !Object.hasOwn(state, 'subsurfaceFlow')) throw new RangeError('Subsurface flow must be an owned data property.');
  if (Object.hasOwn(state, 'subsurfaceFlow')) {
    const descriptor = Object.getOwnPropertyDescriptor(state, 'subsurfaceFlow');
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw new RangeError('Subsurface flow must be an owned data property.');
    validateSubsurfaceFlow(state.subsurfaceFlow, state);
    if (state.subsurfaceFlow.config.enabled && (state.subsurfaceFlow.schemaVersion === 2 || state.subsurfaceFlow.schemaVersion === 3) && state.timeIntegration.lastRun?.skippedFastSeconds > 0
      && state.subsurface.waterM3.some(value => value > 0)) throw new RangeError('Active subsurface head storage cannot be omitted by a dry fast-process skip.');
    if (state.subsurfaceFlow.config.enabled && (state.subsurfaceFlow.schemaVersion === 2 || state.subsurfaceFlow.schemaVersion === 3) && state.timeIntegration.lastRun?.skippedFastSeconds > 0
      && state.subsurfaceCavityStorage?.profiles.some(profile => profile.cavities.some(cavity => cavity.waterM3 > 0))) throw new RangeError('Active cavity storage cannot be omitted by a dry fast-process skip.');
    if (state.subsurfaceFlow.config.enabled && state.subsurfaceFlow.config.upperDrainagePerSecond > 0 && state.timeIntegration.lastRun?.skippedFastSeconds > 0) {
      for (let i = 0; i < state.subsurface.columnIds.length; i++) {
        const lowerCapacity = getSimulationTileArea(state.subsurface.columnIds[i], world.radius) * state.subsurface.layers[1].thicknessM * state.subsurface.layers[1].porosity;
        if (state.subsurface.waterM3[2 * i] > 0 && state.subsurface.waterM3[2 * i + 1] < lowerCapacity) throw new RangeError('Active subsurface drainage cannot be omitted by a dry fast-process skip.');
      }
    }
  }
  if ('subsurfaceStructure' in state && !Object.hasOwn(state, 'subsurfaceStructure')) throw new RangeError('Authored subsurface structure must be an owned data property.');
  if (Object.hasOwn(state, 'subsurfaceStructure')) {
    const descriptor = Object.getOwnPropertyDescriptor(state, 'subsurfaceStructure');
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value') || descriptor.value === undefined) throw new RangeError('Authored subsurface structure must be an owned data property.');
    validateSubsurfaceStructure(state.subsurfaceStructure, state);
  }
  const values = budget(state.ledger, totals(state.fields, state.subsurface, state.subsurfaceCavityStorage));
  if (!values.conserved) throw new RangeError('Water or sediment conservation check failed.');
  return values;
}

export function getCellState(state, index) {
  if (!Number.isInteger(index) || index < 0 || index >= state.grid.cellCount) throw new RangeError('Cell index is outside the grid.');
  const cell = { index, id: state.grid.cellIds[index], area: state.grid.areas[index] };
  for (const name of STATE_FIELD_NAMES) cell[name] = state.fields[name][index];
  const soilVolume = cell.sedimentMass / (cell.solidDensity * (1 - cell.porosity));
  cell.soilThickness = soilVolume / cell.area;
  cell.elevation = cell.bedrockElevation + cell.soilThickness;
  cell.surfaceWaterDepth = cell.surfaceWater / cell.area;
  cell.soilWaterCapacity = cell.porosity * soilVolume;
  return cell;
}

export function getSimulationDiagnostics(state) {
  const values = validateSimulationState(state);
  let stateBytes = 0, geometryBytes = 0;
  for (const field of Object.values(state.fields)) stateBytes += field.byteLength;
  const undergroundBytes = Object.hasOwn(state, 'subsurface') ? subsurfaceBytes(state.subsurface) : 0;
  stateBytes += undergroundBytes;
  for (const value of Object.values(state.grid)) if (ArrayBuffer.isView(value)) geometryBytes += value.byteLength;
  return { ...values, cells: state.grid.cellCount, edges: state.grid.edgeCount, level: state.grid.level,
    ticks: state.clock.ticks, timeSeconds: Number(state.clock.ticks) / TICKS_PER_SECOND, steps: state.clock.step,
    revision: state.revision, stateBytes, geometryBytes, arrayBytes: stateBytes + geometryBytes,
    ...(Object.hasOwn(state, 'subsurface') ? { subsurfaceBytes: undergroundBytes } : {}),
    areaRelativeError: Math.abs(compensatedSum(state.grid.areas) - 4 * Math.PI * state.world.radius ** 2) / (4 * Math.PI * state.world.radius ** 2),
    lastStepMs: state.lastStep?.processingMs ?? 0, changedCells: state.lastStep?.changedCells ?? 0,
    processCount: state.lastStep?.processIds?.length ?? 0 };
}

function parseFlows(value, name = 'external flows') {
  if (value === undefined) value = {};
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.then === 'function') throw new TypeError(`${name} must be a synchronous flow record.`);
  if (Object.keys(value).some(key => !EXTERNAL_FLOW_KEYS.includes(key))) throw new RangeError(`${name} contains an unsupported quantity.`);
  const flows = {};
  for (const key of EXTERNAL_FLOW_KEYS) flows[key] = finiteNonnegative(value[key] ?? 0, key);
  return flows;
}

/** Explicit authoring changes only the optional geometry component. Its edit
 * sequence is independent of physical revision, time and accepted histories. */
export function applySubsurfaceStructureTransaction(state, opaquePlan) {
  validateSimulationState(state);
  const subsurfaceStructure = resolveSubsurfaceStructurePlan(opaquePlan, state);
  const next = { ...state, subsurfaceStructure };
  validateSimulationState(next);
  return freezeState(next);
}

/** Explicit hydraulic parameters are a physical zero-time edit: exactly one
 * public revision and cleared dependent run history, with all stores preserved. */
export function applySubsurfaceHydraulicsTransaction(state, opaquePlan) {
  validateSimulationState(state);
  const subsurfaceHydraulics = resolveSubsurfaceHydraulicsPlan(opaquePlan, state);
  const next = { ...applySimulationTransaction(state, { seconds: 0, label: '명시 지층의 연직 수리 계수 연결 변경' }), subsurfaceHydraulics };
  validateSimulationState(next);
  return freezeState(next);
}

/** Explicit fracture conductance is an independent physical zero-time edit. */
export function applySubsurfaceFractureHydraulicsTransaction(state, opaquePlan) {
  validateSimulationState(state);
  const subsurfaceFractureHydraulics = resolveSubsurfaceFractureHydraulicsPlan(opaquePlan, state);
  const next = { ...applySimulationTransaction(state, { seconds: 0, label: '명시 균열의 연직 전도계수 연결 변경' }), subsurfaceFractureHydraulics };
  validateSimulationState(next);
  return freezeState(next);
}

/** Dry authoring or a conservative drain changes cavity and bank atomically. */
export function applySubsurfaceCavityStorageTransaction(state, opaquePlan) {
  validateSimulationState(state);
  const resolved = resolveSubsurfaceCavityStoragePlan(opaquePlan, state);
  const next = { ...applySimulationTransaction(state, { seconds: 0, label: resolved.kind === 'drain' ? '공동 저장수의 보존 배출' : '명시 공동의 저장·교환 조건 변경' }),
    subsurfaceCavityStorage: resolved.cavityStorage, subsurface: resolved.bank };
  validateSimulationState(next);
  return freezeState(next);
}

export function applySimulationTransaction(state, options = {}) {
  const started = now();
  validateSimulationState(state);
  const { seconds = 0, update, label = '상태 갱신', processIds = [] } = options;
  const dtTicks = secondsToTicks(seconds);
  const hasSubsurfacePlan = Object.hasOwn(options, 'subsurfacePlan');
  const hasSubsurfaceFlowPlan = Object.hasOwn(options, 'subsurfaceFlowPlan');
  if (hasSubsurfacePlan && hasSubsurfaceFlowPlan) throw new RangeError('Manual and timed subsurface plans are mutually exclusive.');
  if (hasSubsurfaceFlowPlan && dtTicks <= 0n) throw new RangeError('Automatic subsurface flow must advance physical time.');
  if (hasSubsurfacePlan && dtTicks !== 0n) throw new RangeError('Explicit subsurface state changes must not advance physical time.');
  let subsurface = hasSubsurfacePlan ? resolveSubsurfacePlan(options.subsurfacePlan, state) : state.subsurface;
  let subsurfaceFlow = Object.hasOwn(state, 'subsurfaceFlow') ? {...state.subsurfaceFlow, lastRun: null} : undefined;
  let cavityStorage = Object.hasOwn(state, 'subsurfaceCavityStorage') ? { ...state.subsurfaceCavityStorage, lastRun: null } : undefined;
  const ticks = state.clock.ticks + dtTicks;
  if (state.provenance.rainfallInput && ticks > BigInt(state.provenance.rainfallInput.mapping.periodEndExclusiveTicks)) throw new RangeError('Rainfall request is outside the represented source period.');
  const step = safeCounter(state.clock.step + (dtTicks > 0n ? 1 : 0), 'next clock.step');
  const revision = safeCounter(state.revision + 1, 'next revision');
  if (typeof label !== 'string' || label.length > 160 || !Array.isArray(processIds) || processIds.some(id => typeof id !== 'string')) throw new TypeError('Invalid transaction metadata.');
  if (update !== undefined && typeof update !== 'function') throw new TypeError('Transaction updater must be a function.');
  const declared = {};
  for (const key of EXTERNAL_FLOW_KEYS) declared[key] = options[key] ?? 0;
  const flows = parseFlows(declared);
  let fields = state.fields;
  let changedCells = 0;
  let convertedSum = 0, convertedCorrection = 0;
  if (options.internalBedrockConversion !== undefined && options.internalBedrockConversion !== true && options.internalBedrockConversion !== false) throw new TypeError('internalBedrockConversion must be a boolean.');
  if (update) {
    fields = {};
    for (const name of STATE_FIELD_NAMES) fields[name] = state.fields[name].slice();
    Object.freeze(fields);
    const result = parseFlows(update(Object.freeze({ fields })), 'Updater result');
    for (const key of EXTERNAL_FLOW_KEYS) flows[key] += result[key];
    for (let i = 0; i < state.grid.cellCount; i++) {
      if (fields.cellVersion[i] !== state.fields.cellVersion[i]) throw new RangeError('Cell versions are managed by the transaction runtime.');
      const oldBedrock = state.fields.bedrockElevation[i], newBedrock = fields.bedrockElevation[i];
      const oldConverted = state.fields.bedrockErodedMass[i], newConverted = fields.bedrockErodedMass[i];
      if (oldBedrock !== newBedrock || oldConverted !== newConverted) {
        if (options.internalBedrockConversion !== true) throw new RangeError('Bedrock changes require an explicit internal mass-conversion transaction.');
        if (!Number.isFinite(newBedrock) || !Number.isFinite(newConverted) || newBedrock > oldBedrock || newConverted < oldConverted) throw new RangeError('Bedrock conversion may only lower rock and increase its cumulative eroded mass.');
        if (oldBedrock === newBedrock) throw new RangeError('Unchanged bedrock cannot produce additional eroded mass.');
        if (oldConverted === newConverted) throw new RangeError('Bedrock conversion is too small for its cumulative mass counter; the transaction cannot be accounted for.');
        if (fields.bedrockDensity[i] !== state.fields.bedrockDensity[i]) throw new RangeError('Bedrock density cannot change during mass conversion.');
        const actualMass = (oldBedrock - newBedrock) * state.fields.bedrockDensity[i] * state.grid.areas[i];
        const recordedMass = newConverted - oldConverted;
        // Cumulative counters have their own floating-point subtraction error;
        // do not mistake that representational spacing for a missing mass flux.
        const counterRoundoff = 8 * Number.EPSILON * Math.max(Math.abs(oldConverted), Math.abs(newConverted));
        if (!Number.isFinite(actualMass) || Math.abs(actualMass - recordedMass) > conservationTolerance(actualMass, recordedMass) + counterRoundoff) throw new RangeError('Bedrock lowering does not match its explicit eroded mass.');
        const nextSum = convertedSum + recordedMass;
        convertedCorrection += Math.abs(convertedSum) >= Math.abs(recordedMass) ? (convertedSum - nextSum) + recordedMass : (recordedMass - nextSum) + convertedSum;
        convertedSum = nextSum;
      }
      let changed = false;
      for (const name of STATE_FIELD_NAMES) if (name !== 'cellVersion' && fields[name][i] !== state.fields[name][i]) { changed = true; break; }
      if (changed) {
        if (fields.cellVersion[i] === 0xffffffff) throw new RangeError('Cell version overflow.');
        fields.cellVersion[i]++;
        changedCells++;
      }
    }
  }
  if (hasSubsurfaceFlowPlan) {
    const resolved = resolveSubsurfaceFlowPlan(options.subsurfaceFlowPlan, state, {fields, seconds});
    subsurface = resolved.subsurface; subsurfaceFlow = resolved.subsurfaceFlow;
    if (Object.hasOwn(state, 'subsurfaceCavityStorage')) cavityStorage = resolved.cavityStorage;
  }
  if (hasSubsurfacePlan && EXTERNAL_FLOW_KEYS.some(key => flows[key] !== 0)) throw new RangeError('Subsurface exchange is an internal transfer, not an external input or output.');
  const ledger = { ...state.ledger };
  ledger.bedrockConverted = finiteNonnegative(ledger.bedrockConverted + (convertedSum + convertedCorrection), 'next ledger.bedrockConverted');
  for (const key of EXTERNAL_FLOW_KEYS) ledger[key] = finiteNonnegative(ledger[key] + flows[key], `next ledger.${key}`);
  const spatialAdaptation = dtTicks > 0n ? { ...state.spatialAdaptation, lastRun: null } : resetSpatialAdaptationMetadata(state.spatialAdaptation, { grid: state.grid, step });
  const next = { ...state, ...(hasSubsurfaceFlowPlan ? {subsurface, subsurfaceFlow} : Object.hasOwn(state, 'subsurfaceFlow') ? {subsurfaceFlow} : {}), ...(Object.hasOwn(state, 'subsurfaceCavityStorage') ? { subsurfaceCavityStorage: cavityStorage } : {}), ...(hasSubsurfacePlan ? { subsurface, hydrology: { ...state.hydrology, lastRun: null } } : {}), fields, clock: { ticks, step, dtTicks }, ledger, revision, spatialAdaptation, drainage: createDrainageMetadata(), erosion: { ...state.erosion, lastRun: null }, materials: { ...state.materials, lastRun: null }, vegetation: { ...state.vegetation, lastRun: null }, timeIntegration: { ...state.timeIntegration, lastRun: null },
    lastStep: { label, processIds: [...processIds], processingMs: now() - started, changedCells } };
  validateSimulationState(next);
  next.lastStep.processingMs = now() - started;
  return freezeState(next);
}

/** Synchronous reference scheduler: order by explicit order, then unique ID. */
export function advanceSimulation(state, { seconds = 60, processes = [] } = {}) {
  if (secondsToTicks(seconds) <= 0n) throw new RangeError('An advancement must have positive duration.');
  if (!Array.isArray(processes)) throw new TypeError('Processes must be an array.');
  if (state.provenance.rainfallInput && processes.length === 0) throw new RangeError('강수 자료 세계에서는 물리 계산 없이 시계만 진행할 수 없습니다.');
  const ids = new Set();
  const sorted = processes.map(process => {
    if (!process || typeof process.id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,80}$/.test(process.id) || typeof process.update !== 'function' || !Number.isSafeInteger(process.order ?? 0) || ids.has(process.id)) throw new TypeError('Processes require unique IDs, integer order and synchronous update functions.');
    ids.add(process.id);
    return { ...process, order: process.order ?? 0 };
  }).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const context = Object.freeze({ startTicks: state.clock.ticks, endTicks: state.clock.ticks + secondsToTicks(seconds), dtSeconds: seconds, cellCount: state.grid.cellCount, world: Object.freeze({ ...state.world }) });
  return applySimulationTransaction(state, {
    seconds, label: sorted.length ? '과정 계산 승인' : '시간 진행 · 연결된 물리 과정 없음', processIds: sorted.map(p => p.id),
    update: sorted.length ? draft => {
      const flows = Object.fromEntries(EXTERNAL_FLOW_KEYS.map(key => [key, 0]));
      for (const process of sorted) {
        const result = parseFlows(process.update(draft, context), `Process ${process.id}`);
        for (const key of EXTERNAL_FLOW_KEYS) flows[key] += result[key];
      }
      return flows;
    } : undefined,
  });
}

/**
 * Apply one integrated transfer per canonical edge, without a flow solver.
 * Positive amount leaves edgeCells[2*edge] and enters edgeCells[2*edge+1].
 * Deposited sediment stays in place; this moves only suspended sediment.
 */
export function applyEdgeTransfers(state, transfers, { seconds = 0, label = '공통 경계 전달 승인' } = {}) {
  if (!Array.isArray(transfers)) throw new TypeError('Edge transfers must be an array.');
  const seen = new Set();
  const accepted = transfers.map(transfer => {
    const edge = transfer?.edge;
    if (!Number.isInteger(edge) || edge < 0 || edge >= state.grid.edgeCount || seen.has(edge)) throw new RangeError('Edge transfers require unique valid canonical edges.');
    seen.add(edge);
    const water = transfer.water ?? 0, sediment = transfer.sediment ?? 0;
    if (!Number.isFinite(water) || !Number.isFinite(sediment)) throw new RangeError('Integrated edge transfers must be finite.');
    return { edge, water, sediment };
  }).sort((a, b) => a.edge - b.edge);
  return applySimulationTransaction(state, { seconds, label, update: accepted.length ? ({ fields }) => {
    for (const { edge, water, sediment } of accepted) {
      const from = state.grid.edgeCells[edge * 2], to = state.grid.edgeCells[edge * 2 + 1];
      fields.surfaceWater[from] -= water; fields.surfaceWater[to] += water;
      fields.suspendedSedimentMass[from] -= sediment; fields.suspendedSedimentMass[to] += sediment;
    }
  } : undefined });
}

/** A settings edit preserves physical history and invalidates old run diagnostics. */
export function configureHydrology(state, input) {
  const config = validateHydrologyConfig(input, state.grid);
  validateRainfallHydrologyConfig(state.provenance.rainfallInput, config);
  validateEvaporationHydrologyConfig(state.provenance.evaporationInput, config);
  const next = applySimulationTransaction(state, { label: '물 계산 조건 적용' });
  const result = { ...next, hydrology: { schemaVersion: 1, config, lastRun: null } };
  validateSimulationState(result);
  return freezeState(result);
}

/** A material-process settings edit preserves all physical fields and time. */
export function configureErosion(state, input) {
  const config = validateErosionConfig(input);
  const next = applySimulationTransaction(state, { label: '침식·운반·퇴적 조건 적용' });
  const result = { ...next, erosion: { schemaVersion: 1, config, lastRun: null } };
  validateSimulationState(result);
  return freezeState(result);
}

/** Temporal settings edit preserves physical arrays and accepted world time. */
export function configureTimeIntegration(state, input) {
  const config = validateTimeIntegrationConfig(input);
  const next = applySimulationTransaction(state, { label: '거시·미시 시간 적분 조건 적용' });
  const result = { ...next, timeIntegration: { schemaVersion: 1, config, lastRun: null } };
  validateSimulationState(result);
  return freezeState(result);
}

/** Control settings reset stale spatial evidence without advancing physical time. */
export function configureSpatialAdaptation(state, input) {
  const config = validateSpatialAdaptationConfig(input);
  const next = applySimulationTransaction(state, { label: '자동 계산 격자 조건 적용' });
  const spatialAdaptation = resetSpatialAdaptationMetadata({ ...state.spatialAdaptation, config }, { grid: state.grid, step: state.clock.step });
  const result = { ...next, spatialAdaptation };
  validateSimulationState(result);
  return freezeState(result);
}

/** Vegetation controls are future conditions; editing preserves physical time and cover. */
export function setVegetationConfig(state, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new TypeError('식생 설정 변경이 올바르지 않습니다.');
  const config = validateVegetationConfig({ ...state.vegetation.config, ...patch });
  const next = applySimulationTransaction(state, { label: '식생 변화 조건 적용' });
  const result = { ...next, vegetation: { schemaVersion: 1, config, lastRun: null } };
  validateSimulationState(result);
  return freezeState(result);
}

/** Parameter editing is distinct from geological evolution or material input. */
export function configureMaterials(state, input) {
  const config = validateMaterialConfig(input);
  const next = applySimulationTransaction(state, { label: '재료 반응 조건 적용' });
  const result = { ...next, materials: { schemaVersion: 1, config, lastRun: null }, hydrology: { ...next.hydrology, lastRun: null } };
  validateSimulationState(result);
  return freezeState(result);
}

function setCellMaterialFields(fields, index, input) {
  if (input.rockTypeId !== undefined) {
    fields.rockTypeId[index] = input.rockTypeId;
    fields.bedrockDensity[index] = ROCK_PROFILES[input.rockTypeId].density;
  }
  if (input.soilTypeId !== undefined) {
    const soil = SOIL_PROFILES[input.soilTypeId];
    fields.soilTypeId[index] = input.soilTypeId;
    fields.solidDensity[index] = soil.density; fields.porosity[index] = soil.porosity;
  }
  if (input.vegetationCover !== undefined) fields.vegetationCover[index] = input.vegetationCover;
  const capacity = fields.porosity[index] * (fields.sedimentMass[index] / (fields.solidDensity[index] * (1 - fields.porosity[index])));
  const excess = Math.max(0, fields.soilWater[index] - capacity);
  if (excess > 0) { fields.soilWater[index] = capacity; fields.surfaceWater[index] += excess; }
}

/** Apply a prospective material condition to one real calculation cell. */
export function applyCellMaterials(state, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['index', 'rockTypeId', 'soilTypeId', 'vegetationCover'].includes(key))) throw new TypeError('재료 편집 조건이 올바르지 않습니다.');
  const { index, rockTypeId, soilTypeId, vegetationCover } = input;
  if (!Number.isInteger(index) || index < 0 || index >= state.grid.cellCount) throw new RangeError('재료 편집 셀이 격자 밖에 있습니다.');
  if (rockTypeId !== undefined && (!Number.isInteger(rockTypeId) || !ROCK_PROFILES[rockTypeId])) throw new RangeError('지원하지 않는 기반암 분류입니다.');
  if (soilTypeId !== undefined && (!Number.isInteger(soilTypeId) || !SOIL_PROFILES[soilTypeId])) throw new RangeError('지원하지 않는 토양 분류입니다.');
  if (vegetationCover !== undefined && (!Number.isFinite(vegetationCover) || vegetationCover < 0 || vegetationCover > 1)) throw new RangeError('식생 피복은 0~1이어야 합니다.');
  if (rockTypeId === undefined && soilTypeId === undefined && vegetationCover === undefined) throw new RangeError('적용할 재료 조건이 없습니다.');
  const next = applySimulationTransaction(state, { label: '선택 셀 시험 재료 조건 적용', update({ fields }) { setCellMaterialFields(fields, index, input); } });
  const result = { ...next, hydrology: { ...next.hydrology, lastRun: null } };
  validateSimulationState(result);
  return freezeState(result);
}

/** Deterministic continuous 3D bands sampled at cell centres, not observed geology. */
export function applyMaterialScenario(state) {
  const config = validateMaterialConfig({ ...state.materials.config, enabled: true });
  const phase = state.world.seed / 0xffffffff * 2 * Math.PI;
  const next = applySimulationTransaction(state, { label: '전 지구 시험 지질·토양·피복 분포 적용', update({ fields }) {
    for (let i = 0; i < state.grid.cellCount; i++) {
      const x = state.grid.centers[3 * i], y = state.grid.centers[3 * i + 1], z = state.grid.centers[3 * i + 2];
      const rockBand = Math.sin(3 * x + 5 * y - 2 * z + phase);
      const soilBand = Math.sin(-4 * x + y + 3 * z - phase);
      const cover = 0.375 * (1 + Math.sin(2 * x - 3 * y + 4 * z + phase));
      setCellMaterialFields(fields, i, { rockTypeId: rockBand < -1 / 3 ? 1 : rockBand > 1 / 3 ? 3 : 2,
        soilTypeId: soilBand < -1 / 3 ? 1 : soilBand > 1 / 3 ? 3 : 2, vegetationCover: cover });
    }
  } });
  const result = { ...next, materials: { schemaVersion: 1, config, lastRun: null }, hydrology: { ...next.hydrology, lastRun: null } };
  validateSimulationState(result);
  return freezeState(result);
}

/** Explicit system-test material input, not geological soil formation. */
export function addTestSoilLayer(state, { thickness = 1 } = {}) {
  if (!Number.isFinite(thickness) || thickness <= 0 || thickness > 10) throw new RangeError('시험 토양 두께는 0 초과 10m 이하입니다.');
  const input = new Float64Array(state.grid.cellCount);
  for (let i = 0; i < input.length; i++) input[i] = state.fields.solidDensity[i] * (1 - state.fields.porosity[i]) * state.grid.areas[i] * thickness;
  const next = applySimulationTransaction(state, { label: '시험 토양층 추가', sedimentInput: compensatedSum(input), update({ fields }) {
    for (let i = 0; i < input.length; i++) fields.sedimentMass[i] += input[i];
  } });
  const result = { ...next, hydrology: { ...next.hydrology, lastRun: null } };
  validateSimulationState(result);
  return freezeState(result);
}

// Repartitioning is an explicit conservative operation, distinct from physical processes.
export { prepareSimulationRegrid, applyPreparedSimulationRegrid, regridSimulationState, refineSimulationRegion, coarsenSimulationRegion } from './spatial-regrid.js';
