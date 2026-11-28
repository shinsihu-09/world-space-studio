import { GLOBAL_RAINFALL_FORCING_VERSION } from './global-climate-contract.js';
import { RAINFALL_WEEK_FORCING_VERSION, EVAPORATION_WEEK_FORCING_VERSION } from './week-climate-contract.js';
/** Full accepted-state checkpoints, independent of disposable render caches. */
import { validateWorldConfig } from './world-core.js';
import { validateSubsurface, cloneSubsurface, freezeSubsurface, MAX_SUBSURFACE_COLUMNS } from './subsurface-contract.js';
import { cloneSubsurfaceFlow, freezeSubsurfaceFlow } from './subsurface-flow-contract.js';
import { cloneSubsurfaceStructure, freezeSubsurfaceStructure } from './subsurface-structure-contract.js';
import { cloneSubsurfaceHydraulics, freezeSubsurfaceHydraulics } from './subsurface-hydraulics-contract.js';
import { cloneSubsurfaceFractureHydraulics, freezeSubsurfaceFractureHydraulics } from './subsurface-fracture-hydraulics-contract.js';
import { cloneSubsurfaceCavityStorage, freezeSubsurfaceCavityStorage } from './subsurface-cavity-storage-contract.js';
import { freezeSimulationProvenance, GEOGRAPHIC_INITIAL_TERRAIN_VERSION } from './geographic-contract.js';
import { DEFAULT_VIEW, normalizeView, validTile, parseProject } from './project-state.js';
import { createSimulationGrid, createLeafSimulationGrid, validateSimulationGrid, SIMULATION_GRID_VERSION, SIMULATION_GRID_TOPOLOGY, SIMULATION_LEAF_GRID_TOPOLOGY, SIMULATION_LEAF_GRID_ORDERING, MAX_SIMULATION_LEVEL } from './simulation-grid.js';
import { captureCheckpointGridGeometry, restoreCheckpointGridGeometry, validateCheckpointGridGeometryInput } from './checkpoint-grid-geometry.js';
import { createSimulationState, validateSimulationState } from './simulation-state.js';
import { FIELD_SPECS } from './simulation-contract.js';
import { DEFAULT_HYDROLOGY_CONFIG, createHydrologyMetadata } from './hydrology-contract.js';
import { createDrainageMetadata, freezeDrainageMetadata, drainageFlowArrayNames } from './drainage-contract.js';
import { createErosionMetadata, freezeErosionMetadata } from './erosion-contract.js';
import { createMaterialsMetadata, freezeMaterialsMetadata } from './materials-contract.js';
import { DEFAULT_SPATIAL_ADAPTATION_CONFIG, createSpatialAdaptationMetadata, freezeSpatialAdaptationMetadata } from './spatial-adaptation-contract.js';
import { createVegetationMetadata, freezeVegetationMetadata } from './vegetation-contract.js';
import { DEFAULT_TIME_INTEGRATION_CONFIG, createTimeIntegrationMetadata, freezeTimeIntegrationMetadata } from './time-integration-contract.js';
import { RAINFALL_FORCING_VERSION, verifyRainfallSeriesIntegrity } from './rainfall-input-contract.js';
import { EVAPORATION_FORCING_VERSION, verifyEvaporationSeriesIntegrity } from './evaporation-input-contract.js';

export const CHECKPOINT_VERSION = 36;
const CONSTRUCTORS = { Float64Array, Uint16Array, Uint32Array };
const FIELD_TYPES = Object.freeze(Object.fromEntries(Object.entries(FIELD_SPECS).map(([name, spec]) => [name, CONSTRUCTORS[spec.type]])));
const UNITS = Object.freeze({ ...Object.fromEntries(Object.entries(FIELD_SPECS).map(([name, spec]) => [name, spec.unit])), time: 'microsecond' });
const MATERIAL_FIELDS = Object.freeze(['bedrockDensity', 'rockTypeId', 'soilTypeId']);
const V5_FIELD_TYPES = Object.freeze(Object.fromEntries(Object.entries(FIELD_TYPES).filter(([name]) => !MATERIAL_FIELDS.includes(name))));
const V5_UNITS = Object.freeze(Object.fromEntries(Object.entries(UNITS).filter(([name]) => !MATERIAL_FIELDS.includes(name))));
const LEGACY_FIELD_TYPES = Object.freeze(Object.fromEntries(Object.entries(V5_FIELD_TYPES).filter(([name]) => name !== 'bedrockErodedMass')));
const LEGACY_UNITS = Object.freeze(Object.fromEntries(Object.entries(V5_UNITS).filter(([name]) => name !== 'bedrockErodedMass')));
const DB_NAME = 'world-space-studio:accepted-state';
const STORE_NAME = 'checkpoints';

function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function sameWorld(a, b) { return ['schemaVersion', 'radius', 'seed', 'heightScale'].every(key => a[key] === b[key]); }
function futureSubsurfaceFlow(source) {
  return Object.hasOwn(source ?? {}, 'subsurfaceFlow')
    || Object.hasOwn(source?.drainage?.lastFlow ?? {}, 'subsurfaceDownByCell')
    || source?.drainage?.lastFlow?.schemaVersion >= 2 || source?.drainage?.schemaVersion >= 2;
}
function futureSubsurfaceHeadFlow(source) {
  const flow = source?.subsurfaceFlow, config = flow?.config, run = flow?.lastRun, drainage = source?.drainage;
  return flow?.schemaVersion >= 2 || flow?.modelVersion === 'fixed-column-head-exchange-test-v1'
    || ['surfaceConductivityMmPerHour', 'interlayerConductivityMmPerHour', 'upperStorativity', 'lowerStorativity'].some(key => Object.hasOwn(config ?? {}, key))
    || ['upperToSurfaceM3', 'lowerToUpperM3'].some(key => Object.hasOwn(run ?? {}, key))
    || Object.hasOwn(drainage?.lastFlow ?? {}, 'subsurfaceUpByCell')
    || drainage?.lastFlow?.schemaVersion >= 3 || drainage?.schemaVersion >= 3;
}
function futureSubsurfaceStructure(source) { return Object.hasOwn(source ?? {}, 'subsurfaceStructure'); }
function futureSubsurfaceNetworkFlow(source) {
  const flow = source?.subsurfaceFlow, config = flow?.config, run = flow?.lastRun;
  return flow?.schemaVersion >= 3 || flow?.modelVersion === 'fixed-column-network-head-test-v1'
    || Object.hasOwn(config ?? {}, 'lateralConductivityMmPerHour')
    || ['lateralLinkIds', 'lateralForwardM3', 'lateralReverseM3'].some(key => Object.hasOwn(run ?? {}, key));
}
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (object(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('저장할 수 없는 숫자가 있습니다.');
  if (!['number', 'string', 'boolean'].includes(typeof value) && value !== null) throw new Error('지원하지 않는 체크포인트 값입니다.');
  return JSON.stringify(value);
}
async function digest(value) {
  if (!globalThis.crypto?.subtle) throw new Error('이 환경에서는 체크포인트 무결성 검사를 사용할 수 없습니다.');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(value)));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

/** Arrays and all numerical/model metadata are included in the checksum. */
export function serializeCheckpoint(worldInput, view, simulation) {
  return serializeCheckpointForVersion(worldInput, view, simulation, CHECKPOINT_VERSION);
}

/** Historical audit encoding only: normal application saves always use CP36. */
export async function serializeCheckpointForVersion(worldInput, view, simulation, version) {
  if (![32, 33, 34, 35, CHECKPOINT_VERSION].includes(version)) throw new Error('지원하지 않는 체크포인트 저장 버전입니다.');
  if (version < 36 && Object.hasOwn(simulation ?? {}, 'subsurfaceCavityStorage')) throw new Error('이전 체크포인트 형식에 공동 물 저장을 저장할 수 없습니다.');
  if (version < 35 && Object.hasOwn(simulation ?? {}, 'subsurfaceFractureHydraulics')) throw new Error('이전 체크포인트 형식에 균열 수리 연결을 저장할 수 없습니다.');
  if (version < 34 && Object.hasOwn(simulation ?? {}, 'subsurfaceHydraulics')) throw new Error('이전 체크포인트 형식에 지층 수리 연결을 저장할 수 없습니다.');
  const world = validateWorldConfig(worldInput);
  validateSimulationState(simulation);
  // CP33 capture performs this complete check once, before any async yield.
  if (version === 32) validateSimulationGrid(simulation.grid, { force: true, checkPartition: true });
  if (!sameWorld(world, simulation.world)) throw new Error('세계 설정과 계산 상태가 일치하지 않습니다.');
  const fields = {};
  for (const key of Object.keys(FIELD_TYPES)) fields[key] = Array.from(simulation.fields[key]);
  const payload = {
    format: 'world-space-studio', version, dataKind: 'accepted-simulation-state',
    world, view: { ...normalizeView(view), focus: false },
    simulation: {
      schemaVersion: simulation.schemaVersion,
      grid: { schemaVersion: simulation.grid.schemaVersion, topology: simulation.grid.topology, level: simulation.grid.level, minLevel: simulation.grid.minLevel ?? simulation.grid.level, radius: simulation.grid.radius, cellCount: simulation.grid.cellCount, ordering: simulation.grid.topology === SIMULATION_LEAF_GRID_TOPOLOGY ? SIMULATION_LEAF_GRID_ORDERING : 'face-list-y-x-v1', cellIds: Array.from(simulation.grid.cellIds) },
      units: { ...UNITS }, fields,
      clock: { ticks: simulation.clock.ticks.toString(), dtTicks: simulation.clock.dtTicks.toString(), step: simulation.clock.step }, ledger: { ...simulation.ledger }, revision: simulation.revision,
      provenance: structuredClone(simulation.provenance),
      randomState: { ...simulation.randomState },
      hydrology: structuredClone(simulation.hydrology),
      erosion: structuredClone(simulation.erosion),
      materials: structuredClone(simulation.materials),
      vegetation: structuredClone(simulation.vegetation),
      timeIntegration: structuredClone(simulation.timeIntegration),
      spatialAdaptation: structuredClone(simulation.spatialAdaptation),
      drainage: { schemaVersion: simulation.drainage.schemaVersion, model: simulation.drainage.model, lastFlow: simulation.drainage.lastFlow === null ? null : {
        ...simulation.drainage.lastFlow,
        startTicks: simulation.drainage.lastFlow.startTicks.toString(), endTicks: simulation.drainage.lastFlow.endTicks.toString(),
        ...Object.fromEntries(drainageFlowArrayNames(simulation.drainage.lastFlow).map(key => [key, Array.from(simulation.drainage.lastFlow[key])])),
      } },
      lastStep: simulation.lastStep == null ? null : structuredClone(simulation.lastStep),
    },
  };
  if (version >= 33) payload.simulation.grid.geometry = captureCheckpointGridGeometry(simulation.grid);
  if (Object.hasOwn(simulation, 'subsurface')) {
    const bank = cloneSubsurface(simulation.subsurface);
    payload.simulation.subsurface = { ...bank, topElevationM: Array.from(bank.topElevationM), waterM3: Array.from(bank.waterM3) };
  }
  if (Object.hasOwn(simulation, 'subsurfaceFlow')) payload.simulation.subsurfaceFlow = cloneSubsurfaceFlow(simulation.subsurfaceFlow);
  if (Object.hasOwn(simulation, 'subsurfaceStructure')) payload.simulation.subsurfaceStructure = cloneSubsurfaceStructure(simulation.subsurfaceStructure);
  if (Object.hasOwn(simulation, 'subsurfaceHydraulics')) payload.simulation.subsurfaceHydraulics = cloneSubsurfaceHydraulics(simulation.subsurfaceHydraulics);
  if (Object.hasOwn(simulation, 'subsurfaceFractureHydraulics')) payload.simulation.subsurfaceFractureHydraulics = cloneSubsurfaceFractureHydraulics(simulation.subsurfaceFractureHydraulics);
  if (Object.hasOwn(simulation, 'subsurfaceCavityStorage')) payload.simulation.subsurfaceCavityStorage = cloneSubsurfaceCavityStorage(simulation.subsurfaceCavityStorage);
  // The payload owns all nested source data before either asynchronous digest.
  // A caller-owned mutable clone cannot change what is verified or exported.
  if (payload.simulation.provenance.rainfallInput) await verifyRainfallSeriesIntegrity(payload.simulation.provenance.rainfallInput);
  if (payload.simulation.provenance.evaporationInput) await verifyEvaporationSeriesIntegrity(payload.simulation.provenance.evaporationInput);
  return { ...payload, integrity: { algorithm: 'SHA-256', value: await digest(payload) } };
}

/** Validate completely before returning a replacement for the current world. */
export async function parseCheckpoint(data) {
  // Inspect the geometry branch before cloning. Accessors and decorated arrays
  // must not become apparently plain JSON after structuredClone normalizes it.
  validateCheckpointGeometryEnvelope(data);
  validateCheckpointHydraulicsEnvelope(data);
  validateCheckpointFractureHydraulicsEnvelope(data);
  validateCheckpointCavityStorageEnvelope(data);
  if (data?.version === 1) {
    if (futureSubsurfaceStructure(data.simulation)) throw new Error('이전 체크포인트에 미래 명시적 지하 구조가 포함되었습니다.');
    if (futureSubsurfaceNetworkFlow(data.simulation)) throw new Error('이전 체크포인트에 미래 지하 측방 연결·유동 상태가 포함되었습니다.');
    if (futureSubsurfaceHeadFlow(data.simulation)) throw new Error('이전 체크포인트에 미래 수두·양방향 지하 유동 상태가 포함되었습니다.');
    if (futureSubsurfaceFlow(data.simulation)) throw new Error('이전 체크포인트에 미래 자동 지하 유동 상태가 포함되었습니다.');
    const provenance = data.simulation?.provenance;
    if (Object.hasOwn(provenance ?? {}, 'globalInput') || provenance?.rainfallInput?.schemaVersion === 3
      || provenance?.rainfallInput?.dataset?.schemaVersion === 3 || provenance?.forcingVersion === GLOBAL_RAINFALL_FORCING_VERSION) throw new Error('이전 체크포인트에 미래 전 지구 입력 자료가 포함되었습니다.');
    if (Object.hasOwn(data.simulation ?? {}, 'subsurface')) throw new Error('이전 체크포인트에 미래 지하 저장 상태가 포함되었습니다.');
    const legacy = parseProject(data);
    return { ...legacy, simulation: createSimulationState(legacy.world), legacy: true };
  }
  if (!object(data) || data.format !== 'world-space-studio' || ![2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, CHECKPOINT_VERSION].includes(data.version) || data.dataKind !== 'accepted-simulation-state') throw new Error('지원하지 않는 세계 상태 파일입니다.');
  // Hash, reconstruct and freeze one owned snapshot. The original input may be
  // edited while WebCrypto yields, including between the file and series hashes.
  data = structuredClone(data);
  if (!object(data.integrity) || data.integrity.algorithm !== 'SHA-256' || !/^[a-f0-9]{64}$/.test(data.integrity.value)) throw new Error('체크포인트의 무결성 정보가 없습니다.');
  const { integrity, ...payload } = data;
  if (await digest(payload) !== integrity.value) throw new Error('체크포인트가 손상되었거나 내용이 변경되었습니다.');
  const world = validateWorldConfig(data.world);
  if (!validTile(data.view?.selected)) throw new Error('관찰 구역 주소가 올바르지 않습니다.');
  const source = data.simulation;
  if (!object(source) || !object(source.grid) || !object(source.fields)) throw new Error('계산 상태가 없습니다.');
  if (data.version < 32 && futureSubsurfaceStructure(source)) throw new Error('이전 체크포인트에 미래 명시적 지하 구조가 포함되었습니다.');
  if (data.version < 31 && futureSubsurfaceNetworkFlow(source)) throw new Error('이전 체크포인트에 미래 지하 측방 연결·유동 상태가 포함되었습니다.');
  if (data.version < 30 && futureSubsurfaceHeadFlow(source)) throw new Error('이전 체크포인트에 미래 수두·양방향 지하 유동 상태가 포함되었습니다.');
  if (data.version < 29 && futureSubsurfaceFlow(source)) throw new Error('이전 체크포인트에 미래 자동 지하 유동 상태가 포함되었습니다.');
  if (data.version < 28 && (Object.hasOwn(source.provenance ?? {}, 'globalInput') || source.provenance?.rainfallInput?.schemaVersion === 3
    || source.provenance?.rainfallInput?.dataset?.schemaVersion === 3 || source.provenance?.forcingVersion === GLOBAL_RAINFALL_FORCING_VERSION)) throw new Error('이전 체크포인트에 미래 전 지구 입력 자료가 포함되었습니다.');
  if (data.version < 27 && Object.hasOwn(source, 'subsurface')) throw new Error('이전 체크포인트에 미래 지하 저장 상태가 포함되었습니다.');
  if (data.version < 26 && (Object.hasOwn(source.provenance ?? {}, 'commonInput')
    || (Object.hasOwn(source.provenance ?? {}, 'lithologyDensityInput')
      && (source.provenance?.rainfallInput?.schemaVersion === 2 || source.provenance?.evaporationInput?.schemaVersion === 2
        || source.provenance?.rainfallInput?.dataset?.schemaVersion === 2 || source.provenance?.evaporationInput?.dataset?.schemaVersion === 2
        || [RAINFALL_WEEK_FORCING_VERSION, EVAPORATION_WEEK_FORCING_VERSION].includes(source.provenance?.forcingVersion))))) throw new Error('이전 체크포인트에 미래 공통 입력 조합이 포함되었습니다.');
  if (data.version < 25 && (source.provenance?.rainfallInput?.schemaVersion === 2 || source.provenance?.evaporationInput?.schemaVersion === 2
    || source.provenance?.rainfallInput?.dataset?.schemaVersion === 2 || source.provenance?.evaporationInput?.dataset?.schemaVersion === 2
    || [RAINFALL_WEEK_FORCING_VERSION, EVAPORATION_WEEK_FORCING_VERSION].includes(source.provenance?.forcingVersion))) throw new Error('이전 체크포인트에 미래 5일 기후 자료 출처가 포함되었습니다.');
  if (data.version < 24 && Object.hasOwn(source.provenance ?? {}, 'lithologyDensityInput')) throw new Error('이전 체크포인트에 미래 암질 밀도 출처가 포함되었습니다.');
  if (data.version < 23 && (Object.hasOwn(source.provenance ?? {}, 'evaporationInput') || source.provenance?.forcingVersion === EVAPORATION_FORCING_VERSION)) throw new Error('이전 체크포인트에 미래 증발 자료 출처가 포함되었습니다.');
  if (data.version < 22 && (source.provenance?.compositeInput?.schemaVersion === 2 || Object.hasOwn(source.provenance?.compositeInput ?? {}, 'soilProfileInput'))) throw new Error('이전 체크포인트에 미래 토양 프로필 자료 출처가 포함되었습니다.');
  if (data.version < 21 && (Object.hasOwn(source.provenance ?? {}, 'rainfallInput') || source.provenance?.forcingVersion === RAINFALL_FORCING_VERSION)) throw new Error('이전 체크포인트에 미래 강수 자료 출처가 포함되었습니다.');
  const g = source.grid;
  if (g.schemaVersion !== SIMULATION_GRID_VERSION || !Number.isInteger(g.level) || g.level < 0 || g.level > MAX_SIMULATION_LEVEL || g.radius !== world.radius || !Number.isSafeInteger(g.cellCount) || g.cellCount < 6 || g.cellCount > 6 * 4 ** MAX_SIMULATION_LEVEL) throw new Error('지원하지 않는 계산 격자입니다.');
  let grid;
  if (data.version < 8) {
    if (g.topology !== SIMULATION_GRID_TOPOLOGY || g.ordering !== 'face-list-y-x-v1' || g.cellCount !== 6 * 4 ** g.level) throw new Error('지원하지 않는 이전 계산 격자입니다.');
    grid = createSimulationGrid({ level: g.level, radius: g.radius });
  } else {
    if (!Array.isArray(g.cellIds) || g.cellIds.length !== g.cellCount || g.cellIds.some(id => typeof id !== 'string') || !Number.isInteger(g.minLevel) || g.minLevel < 0 || g.minLevel > g.level) throw new Error('저장된 리프 셀 목록이 올바르지 않습니다.');
    if (g.topology === SIMULATION_GRID_TOPOLOGY) {
      if (g.ordering !== 'face-list-y-x-v1' || g.minLevel !== g.level || g.cellCount !== 6 * 4 ** g.level) throw new Error('균일 계산 격자의 순서가 올바르지 않습니다.');
      grid = createSimulationGrid({ level: g.level, radius: g.radius });
    } else if (g.topology === SIMULATION_LEAF_GRID_TOPOLOGY) {
      if (g.ordering !== SIMULATION_LEAF_GRID_ORDERING) throw new Error('리프 계산 격자의 순서가 올바르지 않습니다.');
      grid = createLeafSimulationGrid({ cellIds: g.cellIds, radius: g.radius });
    } else throw new Error('지원하지 않는 계산 격자 위상입니다.');
    if (grid.cellCount !== g.cellCount || grid.level !== g.level || (grid.minLevel ?? grid.level) !== g.minLevel || grid.cellIds.some((id, i) => id !== g.cellIds[i])) throw new Error('저장된 리프 목록과 상태 배열 순서가 일치하지 않습니다.');
  }
  if (data.version >= 33) grid = restoreCheckpointGridGeometry(grid, g.geometry);
  const sourceTypes = data.version < 5 ? LEGACY_FIELD_TYPES : data.version === 5 ? V5_FIELD_TYPES : FIELD_TYPES;
  const sourceUnits = data.version < 5 ? LEGACY_UNITS : data.version === 5 ? V5_UNITS : UNITS;
  if (canonical(source.units) !== canonical(sourceUnits)) throw new Error('계산 단위가 일치하지 않습니다.');
  if (Object.keys(source.fields).sort().join('|') !== Object.keys(sourceTypes).sort().join('|')) throw new Error('상태 필드 구성이 일치하지 않습니다.');
  const fields = {};
  for (const [key, ArrayType] of Object.entries(sourceTypes)) {
    const values = source.fields[key];
    if (!Array.isArray(values) || values.length !== g.cellCount) throw new Error(`상태 배열 길이가 올바르지 않습니다: ${key}`);
    for (const value of values) {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`유효하지 않은 상태 값입니다: ${key}`);
      if (ArrayType !== Float64Array && (!Number.isInteger(value) || value < 0 || value > (ArrayType === Uint16Array ? 65535 : 4294967295))) throw new Error(`정수 상태 범위를 벗어났습니다: ${key}`);
    }
    fields[key] = ArrayType.from(values);
  }
  if (data.version < 5) fields.bedrockErodedMass = new Float64Array(g.cellCount);
  if (data.version < 6) {
    // Legacy rock conversion used the soil solid density. Preserve that exact
    // value in an independent array rather than silently resetting it.
    fields.bedrockDensity = fields.solidDensity.slice();
    fields.rockTypeId = new Uint16Array(g.cellCount); fields.soilTypeId = new Uint16Array(g.cellCount);
  }
  if (!object(source.clock) || !['ticks', 'dtTicks'].every(key => typeof source.clock[key] === 'string' && /^(0|[1-9]\d{0,79})$/.test(source.clock[key]))) throw new Error('내부 시간 형식이 올바르지 않습니다.');
  if (data.version < 15 && (Object.hasOwn(source.provenance ?? {}, 'terrainInput') || source.provenance?.initialTerrainVersion === GEOGRAPHIC_INITIAL_TERRAIN_VERSION)) throw new Error('이전 체크포인트에 미래 실제 자료 출처가 포함되었습니다.');
  if (data.version === 15 && source.provenance?.terrainInput && source.provenance.terrainInput.schemaVersion !== 1) throw new Error('v15 체크포인트에 미래 지역 자료 출처가 포함되었습니다.');
  if (data.version < 17 && Object.hasOwn(source.provenance ?? {}, 'soilInput')) throw new Error('이전 체크포인트에 미래 토양수분 자료 출처가 포함되었습니다.');
  if (data.version < 18 && Object.hasOwn(source.provenance ?? {}, 'soilMaterialInput')) throw new Error('이전 체크포인트에 미래 토양밀도 자료 출처가 포함되었습니다.');
  if (data.version < 19 && Object.hasOwn(source.provenance ?? {}, 'vegetationInput')) throw new Error('이전 체크포인트에 미래 식생피복 자료 출처가 포함되었습니다.');
  if (data.version < 20 && Object.hasOwn(source.provenance ?? {}, 'compositeInput')) throw new Error('이전 체크포인트에 미래 통합초기 자료 출처가 포함되었습니다.');
  const simulation = {
    schemaVersion: source.schemaVersion, world, grid, fields,
    clock: { ticks: BigInt(source.clock.ticks), dtTicks: BigInt(source.clock.dtTicks), step: source.clock.step },
    ledger: object(source.ledger) ? { ...source.ledger, ...(data.version < 5 ? { bedrockConverted: 0 } : {}) } : null,
    revision: source.revision,
    provenance: object(source.provenance) ? { ...source.provenance } : null,
    randomState: object(source.randomState) ? { ...source.randomState } : null,
    lastStep: source.lastStep == null ? null : structuredClone(source.lastStep),
  };
  if (Object.hasOwn(source, 'subsurface')) simulation.subsurface = restoreSubsurface(source.subsurface, world);
  if (Object.hasOwn(source, 'subsurfaceFlow')) simulation.subsurfaceFlow = cloneSubsurfaceFlow(source.subsurfaceFlow);
  if (Object.hasOwn(source, 'subsurfaceStructure')) simulation.subsurfaceStructure = cloneSubsurfaceStructure(source.subsurfaceStructure);
  if (Object.hasOwn(source, 'subsurfaceHydraulics')) simulation.subsurfaceHydraulics = cloneSubsurfaceHydraulics(source.subsurfaceHydraulics);
  if (Object.hasOwn(source, 'subsurfaceFractureHydraulics')) simulation.subsurfaceFractureHydraulics = cloneSubsurfaceFractureHydraulics(source.subsurfaceFractureHydraulics);
  if (Object.hasOwn(source, 'subsurfaceCavityStorage')) simulation.subsurfaceCavityStorage = cloneSubsurfaceCavityStorage(source.subsurfaceCavityStorage);
  // v2 predates water-process parameters; migrate without recreating any field,
  // clock or ledger. A new v3 snapshot must include its future forcing settings.
  simulation.hydrology = data.version === 2 ? createHydrologyMetadata(simulation.grid) : structuredClone(source.hydrology);
  if (data.version >= 3 && data.version < 11) {
    // Keep the actual old forcing and run history. Only the newly introduced
    // edge operator starts at its exact legacy reference; do not normalize a
    // forged future key hidden under an old checkpoint version.
    const oldConfig = simulation.hydrology?.config;
    const oldKeys = Object.keys(DEFAULT_HYDROLOGY_CONFIG).filter(key => key !== 'edgeSlope').sort().join('|');
    if (!object(oldConfig) || Object.keys(oldConfig).sort().join('|') !== oldKeys) throw new Error('이전 물 경계 조건의 형식이 올바르지 않습니다.');
    oldConfig.edgeSlope = 'centerline-v1';
  }
  // v11 already stored either original edge operator. Preserve that exact
  // choice; the cell-limited quadratic method first appears in v12.
  if (data.version === 11 && !['centerline-v1', 'limited-normal-v1'].includes(simulation.hydrology?.config?.edgeSlope)) throw new Error('이전 물 경계 기울기 방식이 올바르지 않습니다.');
  // v12 also stored the midpoint cell-limited method. Preserve all three
  // actual operators; great-circle face integration is a new v13 choice.
  if (data.version === 12 && !['centerline-v1', 'limited-normal-v1', 'cell-limited-quadratic-v1'].includes(simulation.hydrology?.config?.edgeSlope)) throw new Error('이전 물 경계 기울기 방식이 올바르지 않습니다.');
  simulation.drainage = data.version < 4 ? createDrainageMetadata() : restoreDrainage(source.drainage, simulation.grid);
  // Previous accepted states contain no rock conversion history. Their fields
  // and clocks survive unchanged; only genuinely new metadata starts at zero.
  simulation.erosion = data.version < 5 ? createErosionMetadata() : structuredClone(source.erosion);
  simulation.materials = data.version < 6 ? createMaterialsMetadata() : structuredClone(source.materials);
  if (data.version < 14 && Object.hasOwn(source, 'vegetation')) throw new Error('이전 체크포인트에 미래 식생 상태가 포함되었습니다.');
  simulation.vegetation = data.version < 14 ? createVegetationMetadata() : structuredClone(source.vegetation);
  if (data.version < 14 && object(source.timeIntegration?.config) && Object.hasOwn(source.timeIntegration.config, 'absoluteVegetationCoverTolerance')) throw new Error('이전 체크포인트에 미래 피복 허용량이 포함되었습니다.');
  simulation.timeIntegration = data.version < 7 ? createTimeIntegrationMetadata() : structuredClone(source.timeIntegration);
  if (data.version >= 7 && data.version < 14) {
    const oldConfig = simulation.timeIntegration?.config;
    const oldKeys = Object.keys(DEFAULT_TIME_INTEGRATION_CONFIG).filter(key => key !== 'absoluteVegetationCoverTolerance').sort().join('|');
    if (!object(oldConfig) || Object.keys(oldConfig).sort().join('|') !== oldKeys) throw new Error('이전 시간 적분 조건의 형식이 올바르지 않습니다.');
    oldConfig.absoluteVegetationCoverTolerance = DEFAULT_TIME_INTEGRATION_CONFIG.absoluteVegetationCoverTolerance;
  }
  simulation.spatialAdaptation = data.version < 9 ? createSpatialAdaptationMetadata() : structuredClone(source.spatialAdaptation);
  if (data.version === 9) {
    // The actual v9 controls and observation history are retained. Its exact
    // old config shape is required before adding the new constant reference
    // mode, so migration cannot silently normalize a forged future field.
    const oldConfig = simulation.spatialAdaptation?.config;
    const oldKeys = Object.keys(DEFAULT_SPATIAL_ADAPTATION_CONFIG).filter(key => key !== 'reconstruction').sort().join('|');
    if (!object(oldConfig) || Object.keys(oldConfig).sort().join('|') !== oldKeys) throw new Error('이전 자동 격자 조건의 형식이 올바르지 않습니다.');
    oldConfig.reconstruction = 'constant-v1';
  }
  validateSimulationState(simulation);
  if (simulation.provenance.rainfallInput) await verifyRainfallSeriesIntegrity(simulation.provenance.rainfallInput);
  if (simulation.provenance.evaporationInput) await verifyEvaporationSeriesIntegrity(simulation.provenance.evaporationInput);
  for (const key of ['world', 'fields', 'clock', 'ledger', 'randomState']) Object.freeze(simulation[key]);
  freezeSimulationProvenance(simulation.provenance);
  if (Object.hasOwn(simulation, 'subsurface')) freezeSubsurface(simulation.subsurface);
  if (Object.hasOwn(simulation, 'subsurfaceFlow')) freezeSubsurfaceFlow(simulation.subsurfaceFlow);
  if (Object.hasOwn(simulation, 'subsurfaceStructure')) freezeSubsurfaceStructure(simulation.subsurfaceStructure);
  if (Object.hasOwn(simulation, 'subsurfaceHydraulics')) freezeSubsurfaceHydraulics(simulation.subsurfaceHydraulics);
  if (Object.hasOwn(simulation, 'subsurfaceFractureHydraulics')) freezeSubsurfaceFractureHydraulics(simulation.subsurfaceFractureHydraulics);
  if (Object.hasOwn(simulation, 'subsurfaceCavityStorage')) freezeSubsurfaceCavityStorage(simulation.subsurfaceCavityStorage);
  if (simulation.lastStep?.processIds) Object.freeze(simulation.lastStep.processIds);
  if (simulation.lastStep) Object.freeze(simulation.lastStep);
  Object.freeze(simulation.hydrology.config);
  if (simulation.hydrology.lastRun) Object.freeze(simulation.hydrology.lastRun);
  Object.freeze(simulation.hydrology);
  freezeDrainageMetadata(simulation.drainage);
  freezeErosionMetadata(simulation.erosion);
  freezeMaterialsMetadata(simulation.materials);
  freezeVegetationMetadata(simulation.vegetation);
  freezeTimeIntegrationMetadata(simulation.timeIntegration);
  freezeSpatialAdaptationMetadata(simulation.spatialAdaptation);
  Object.freeze(simulation);
  return { world, view: { ...normalizeView(data.view, DEFAULT_VIEW), focus: false }, simulation, legacy: false, migrated: data.version < CHECKPOINT_VERSION };
}

/** Never let old formats silently discard future physical metadata, or let
 * structuredClone turn an accessor into apparently owned checkpoint data. */
function validateCheckpointHydraulicsEnvelope(data) {
  if (!data || typeof data !== 'object') return;
  const version = Object.getOwnPropertyDescriptor(data, 'version');
  const simulation = Object.getOwnPropertyDescriptor(data, 'simulation');
  const source = simulation?.value;
  if (!source || typeof source !== 'object') return;
  const descriptor = Object.getOwnPropertyDescriptor(source, 'subsurfaceHydraulics');
  if ('subsurfaceHydraulics' in source && !descriptor) throw new Error('지층 수리 연결은 직접 소유한 항목이어야 합니다.');
  if (descriptor && version?.value < 34) throw new Error('이전 체크포인트에 미래 지층 수리 연결이 포함되었습니다.');
  if (descriptor && (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value'))) throw new Error('지층 수리 연결 접근자는 지원하지 않습니다.');
  if (descriptor) cloneSubsurfaceHydraulics(descriptor.value); // Strict shape inspection before the enclosing clone can invoke getters.
}

function validateCheckpointFractureHydraulicsEnvelope(data) {
  if (!data || typeof data !== 'object') return;
  const version = Object.getOwnPropertyDescriptor(data, 'version');
  const simulation = Object.getOwnPropertyDescriptor(data, 'simulation');
  const source = simulation?.value;
  if (!source || typeof source !== 'object') return;
  const descriptor = Object.getOwnPropertyDescriptor(source, 'subsurfaceFractureHydraulics');
  if ('subsurfaceFractureHydraulics' in source && !descriptor) throw new Error('균열 수리 연결은 직접 소유한 항목이어야 합니다.');
  if (descriptor && version?.value < 35) throw new Error('이전 체크포인트에 미래 균열 수리 연결이 포함되었습니다.');
  if (descriptor && (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value'))) throw new Error('균열 수리 연결 접근자는 지원하지 않습니다.');
  if (descriptor) cloneSubsurfaceFractureHydraulics(descriptor.value);
}

function validateCheckpointCavityStorageEnvelope(data) {
  if (!data || typeof data !== 'object') return;
  const version = Object.getOwnPropertyDescriptor(data, 'version');
  const simulation = Object.getOwnPropertyDescriptor(data, 'simulation');
  const source = simulation?.value;
  if (!source || typeof source !== 'object') return;
  const descriptor = Object.getOwnPropertyDescriptor(source, 'subsurfaceCavityStorage');
  if ('subsurfaceCavityStorage' in source && !descriptor) throw new Error('공동 물 저장은 직접 소유한 항목이어야 합니다.');
  if (descriptor && version?.value < 36) throw new Error('이전 체크포인트에 미래 공동 물 저장이 포함되었습니다.');
  if (descriptor && (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value'))) throw new Error('공동 물 저장 접근자는 지원하지 않습니다.');
  if (descriptor) cloneSubsurfaceCavityStorage(descriptor.value);
}

function validateCheckpointGeometryEnvelope(data) {
  if (!data || typeof data !== 'object') return;
  const version = Object.getOwnPropertyDescriptor(data, 'version');
  const simulation = Object.getOwnPropertyDescriptor(data, 'simulation');
  if (version && !Object.hasOwn(version, 'value')) throw new Error('체크포인트 버전 접근자는 지원하지 않습니다.');
  if (simulation && !Object.hasOwn(simulation, 'value')) throw new Error('계산 상태 접근자는 지원하지 않습니다.');
  const source = simulation?.value;
  const grid = source && typeof source === 'object' ? Object.getOwnPropertyDescriptor(source, 'grid') : null;
  if (grid && !Object.hasOwn(grid, 'value')) throw new Error('계산 격자 접근자는 지원하지 않습니다.');
  const header = grid?.value;
  const geometry = header && typeof header === 'object' ? Object.getOwnPropertyDescriptor(header, 'geometry') : null;
  if (version?.value < 33 && geometry) throw new Error('이전 체크포인트에 미래 계산 격자 기하가 포함되었습니다.');
  if ([33, 34, 35, 36].includes(version?.value)) {
    if (!geometry || !geometry.enumerable || !Object.hasOwn(geometry, 'value')) throw new Error('계산 격자 기하가 없거나 접근자 형식입니다.');
    validateCheckpointGridGeometryInput(geometry.value, header);
  }
}

function restoreSubsurface(source, world) {
  if (!object(source)) throw new Error('지하 저장 상태가 없습니다.');
  const arrays = {};
  for (const name of ['topElevationM', 'waterM3']) {
    const values = source[name], maximum = name === 'topElevationM' ? MAX_SUBSURFACE_COLUMNS : 2 * MAX_SUBSURFACE_COLUMNS;
    if (!Array.isArray(values) || values.length === 0 || values.length > maximum
      || Object.keys(values).length !== values.length || Reflect.ownKeys(values).length !== values.length + 1
      || Object.values(Object.getOwnPropertyDescriptors(values)).some((descriptor, index) => index < values.length && (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')))
      || values.some(value => typeof value !== 'number' || !Number.isFinite(value))) throw new Error(`지하 저장 배열이 올바르지 않습니다: ${name}`);
    arrays[name] = Float64Array.from(values);
  }
  const bank = { ...source, ...arrays };
  validateSubsurface(bank, world);
  return bank;
}

function restoreDrainage(source, grid) {
  if (!object(source)) throw new Error('유역 연결 상태가 없습니다.');
  const value = { ...source };
  if (value.lastFlow === null) return value;
  const flow = value.lastFlow;
  if (!object(flow) || !['startTicks', 'endTicks'].every(key => typeof flow[key] === 'string' && /^(0|[1-9]\d{0,79})$/.test(flow[key]))) throw new Error('유역 유량의 내부 시간 형식이 올바르지 않습니다.');
  const restored = { ...flow, startTicks: BigInt(flow.startTicks), endTicks: BigInt(flow.endTicks) };
  for (const key of drainageFlowArrayNames(flow)) {
    const array = flow[key], count = key.startsWith('edge') ? grid.edgeCount : grid.cellCount;
    if (!Array.isArray(array) || array.length !== count || array.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) throw new Error(`유역 유량 배열이 올바르지 않습니다: ${key}`);
    restored[key] = Float64Array.from(array);
  }
  value.lastFlow = restored;
  return value;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('이 환경에서는 브라우저 상태 저장을 사용할 수 없습니다.')); return; }
    const request = indexedDB.open(DB_NAME, 1);
    let settled = false;
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME); };
    request.onerror = () => { settled = true; reject(request.error || new Error('상태 저장소를 열지 못했습니다.')); };
    request.onblocked = () => { settled = true; reject(new Error('다른 탭이 상태 저장소 갱신을 막고 있습니다.')); };
    request.onsuccess = () => {
      if (settled) { request.result.close(); return; }
      settled = true;
      const db = request.result; db.onversionchange = () => db.close(); resolve(db);
    };
  });
}

/** One IDB transaction atomically replaces the previous accepted snapshot. */
export async function saveBrowserCheckpoint(project) {
  if (project?.version !== CHECKPOINT_VERSION || project?.format !== 'world-space-studio' || !project.integrity) throw new Error('전체 세계 상태만 보관할 수 있습니다.');
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('브라우저에 상태를 저장하지 못했습니다. 파일 내보내기를 사용하세요.'));
      tx.onerror = () => { /* onabort reports transaction failure once. */ };
      tx.objectStore(STORE_NAME).put(project, 'latest');
    });
  } finally { db.close(); }
}

export async function loadBrowserCheckpoint() {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).get('latest');
      let result = null;
      request.onsuccess = () => { result = request.result ?? null; };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('저장된 세계 상태를 읽지 못했습니다.'));
      tx.onerror = () => {};
    });
  } finally { db.close(); }
}
