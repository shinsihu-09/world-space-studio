/** Persisted, deterministic controls for heuristic spatial resolution. */
import { getTileChildren, parseTileId } from './world-core.js';
import { MAX_SIMULATION_LEVEL } from './simulation-grid.js';

export const DEFAULT_SPATIAL_ADAPTATION_CONFIG = Object.freeze({
  schemaVersion: 1, model: 'gradient-hysteresis-v1', enabled: false, reconstruction: 'constant-v1',
  intervalSteps: 1, minLevel: 4, maxLevel: 7, maxCells: 6144,
  maxRefinements: 16, maxCoarsenings: 16, coarsenDelay: 3, cooldownSteps: 3, coarsenFactor: 0.25,
  heightToleranceM: 100, waterDepthToleranceM: 0.01, soilThicknessToleranceM: 0.05,
  suspendedMassToleranceKgPerM2: 0.01, vegetationTolerance: 0.05,
});
export const SPATIAL_ADAPTATION_RUN_FIELDS = Object.freeze([
  'sourceRevision', 'revision', 'step', 'cellsBefore', 'cellsAfter', 'evaluatedCells', 'evaluatedEdges',
  'refinementCandidates', 'coarseningCandidates', 'requestedRefinements', 'requestedCoarsenings',
  'acceptedRefinements', 'acceptedCoarsenings', 'balanceRefinements', 'unresolvedRefinements',
  'maxIndicator', 'maxRestrictionLoss', 'budgetLimited', 'skippedMaterial', 'skippedForcing',
  'skippedCooldown', 'skippedBalance', 'skippedRepresentability', 'skippedLevel', 'indicatorMs', 'planningMs', 'regridMs', 'processingMs',
]);
const TOLERANCES = Object.freeze(['heightToleranceM', 'waterDepthToleranceM', 'soilThicknessToleranceM', 'suspendedMassToleranceKgPerM2', 'vegetationTolerance']);
const sameKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join('|') === [...keys].sort().join('|');
const integer = (value, min, max, name) => { if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`Invalid spatial-adaptation ${name}.`); };

export function validateSpatialAdaptationConfig(input = DEFAULT_SPATIAL_ADAPTATION_CONFIG) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !Object.hasOwn(DEFAULT_SPATIAL_ADAPTATION_CONFIG, key))) throw new TypeError('지원하지 않는 자동 격자 조건입니다.');
  const config = { ...DEFAULT_SPATIAL_ADAPTATION_CONFIG, ...input };
  if (config.schemaVersion !== 1 || config.model !== DEFAULT_SPATIAL_ADAPTATION_CONFIG.model || typeof config.enabled !== 'boolean') throw new RangeError('자동 격자 모형 또는 사용 조건이 올바르지 않습니다.');
  if (!['constant-v1', 'limited-linear-v1'].includes(config.reconstruction)) throw new RangeError('지원하지 않는 보존 세분 재구성 방식입니다.');
  for (const key of ['minLevel', 'maxLevel']) integer(config[key], 0, MAX_SIMULATION_LEVEL, key);
  if (config.minLevel > config.maxLevel) throw new RangeError('최소 격자 단계는 최대 단계를 넘을 수 없습니다.');
  integer(config.maxCells, 6, 6 * 4 ** MAX_SIMULATION_LEVEL, 'maxCells');
  for (const key of ['maxRefinements', 'maxCoarsenings']) integer(config[key], 0, 4096, key);
  for (const key of ['intervalSteps', 'coarsenDelay']) integer(config[key], 1, 1000000, key);
  integer(config.cooldownSteps, 0, 1000000, 'cooldownSteps');
  if (typeof config.coarsenFactor !== 'number' || !Number.isFinite(config.coarsenFactor) || config.coarsenFactor <= 0 || config.coarsenFactor >= 1) throw new RangeError('병합 기준 비율은 0보다 크고 1보다 작아야 합니다.');
  for (const key of TOLERANCES) if (typeof config[key] !== 'number' || !Number.isFinite(config[key]) || config[key] <= 0) throw new RangeError(`Invalid spatial-adaptation ${key}.`);
  return Object.freeze(config);
}

export function createSpatialAdaptationMetadata(config = DEFAULT_SPATIAL_ADAPTATION_CONFIG) {
  return freezeSpatialAdaptationMetadata({ schemaVersion: 1, config: validateSpatialAdaptationConfig(config), lastEvaluatedStep: null, quietParents: [], cooldowns: [], lastRun: null });
}

/** Reset stale evidence after an edit; newly remapped leaves receive a cooldown. */
export function resetSpatialAdaptationMetadata(value, { grid, step, cooldownIds = [] } = {}) {
  const config = value.config;
  const ids = config.cooldownSteps > 0 ? [...new Set(cooldownIds)].sort() : [];
  const untilStep = ids.length ? step + config.cooldownSteps : step;
  if (ids.length) integer(untilStep, 0, Number.MAX_SAFE_INTEGER, 'cooldown untilStep');
  if (ids.some(id => !grid?.cellIndex.has(id))) throw new RangeError('휴지 기간을 적용할 리프 셀이 없습니다.');
  const retainedLimit = step + Math.min(config.cooldownSteps, Number.MAX_SAFE_INTEGER - step);
  const kept = new Map(value.cooldowns.filter(record => config.cooldownSteps > 0 && grid.cellIndex.has(record.id) && record.untilStep > step).map(record => [record.id, Math.min(record.untilStep, retainedLimit)]));
  for (const id of ids) kept.set(id, untilStep);
  const cooldowns = [...kept].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([id, untilStep]) => ({ id, untilStep }));
  return freezeSpatialAdaptationMetadata({ schemaVersion: 1, config, lastEvaluatedStep: value.lastEvaluatedStep, quietParents: [], cooldowns, lastRun: null });
}

export function validateSpatialAdaptationMetadata(value, state) {
  if (!sameKeys(value, ['schemaVersion', 'config', 'lastEvaluatedStep', 'quietParents', 'cooldowns', 'lastRun']) || value.schemaVersion !== 1 || !sameKeys(value.config, Object.keys(DEFAULT_SPATIAL_ADAPTATION_CONFIG))) throw new RangeError('자동 격자 상태의 형식이 올바르지 않습니다.');
  const config = validateSpatialAdaptationConfig(value.config), { grid, clock } = state;
  if (config.enabled && grid.cellCount > config.maxCells) throw new RangeError('자동 격자의 셀 한도가 현재 셀 수보다 작습니다. 셀 한도를 높이거나 자동 조절을 끄세요.');
  if (value.lastEvaluatedStep !== null) integer(value.lastEvaluatedStep, 0, clock.step, 'lastEvaluatedStep');
  if (!Array.isArray(value.quietParents) || !Array.isArray(value.cooldowns) || value.quietParents.length > Math.floor(grid.cellCount / 4) || value.cooldowns.length > grid.cellCount) throw new RangeError('자동 격자 판단 이력의 길이가 올바르지 않습니다.');
  let previous = '';
  for (const record of value.quietParents) {
    if (!sameKeys(record, ['id', 'count']) || typeof record.id !== 'string' || record.id <= previous) throw new RangeError('조용한 부모 구역 이력은 중복 없이 정렬되어야 합니다.');
    const tile = parseTileId(record.id), children = getTileChildren(record.id);
    if (tile.level >= MAX_SIMULATION_LEVEL || children.length !== 4 || children.some(id => !grid.cellIndex.has(id))) throw new RangeError('병합 후보 부모의 네 자식이 모두 현재 리프여야 합니다.');
    integer(record.count, 1, config.coarsenDelay, 'quiet count'); previous = record.id;
  }
  if (value.quietParents.length && value.lastEvaluatedStep === null) throw new RangeError('관찰 시점 없는 병합 이력입니다.');
  previous = '';
  for (const record of value.cooldowns) {
    if (!sameKeys(record, ['id', 'untilStep']) || typeof record.id !== 'string' || record.id <= previous || !grid.cellIndex.has(record.id)) throw new RangeError('휴지 구역은 현재 리프를 중복 없이 정렬해야 합니다.');
    integer(record.untilStep, 0, Number.MAX_SAFE_INTEGER, 'cooldown untilStep');
    if (record.untilStep - clock.step > config.cooldownSteps) throw new RangeError('휴지 기간이 설정 범위를 넘었습니다.');
    previous = record.id;
  }
  if (value.lastRun === null) return true;
  const run = value.lastRun;
  if (!sameKeys(run, SPATIAL_ADAPTATION_RUN_FIELDS) || typeof run.budgetLimited !== 'boolean') throw new RangeError('자동 격자 진단 기록의 형식이 올바르지 않습니다.');
  for (const key of SPATIAL_ADAPTATION_RUN_FIELDS) {
    if (key === 'budgetLimited') continue;
    if (typeof run[key] !== 'number' || !Number.isFinite(run[key]) || run[key] < 0) throw new RangeError(`Invalid spatial-adaptation diagnostic: ${key}`);
    if (!['maxIndicator', 'maxRestrictionLoss', 'indicatorMs', 'planningMs', 'regridMs', 'processingMs'].includes(key)) integer(run[key], 0, Number.MAX_SAFE_INTEGER, key);
  }
  if (run.sourceRevision + 1 !== run.revision || run.revision !== state.revision || run.step !== value.lastEvaluatedStep || run.step !== clock.step || run.cellsAfter !== grid.cellCount || run.cellsBefore < 6 || run.cellsBefore > 6 * 4 ** MAX_SIMULATION_LEVEL || run.evaluatedCells !== run.cellsBefore) throw new RangeError('자동 격자 진단의 상태·시각·버전이 일치하지 않습니다.');
  if (run.acceptedRefinements > config.maxRefinements || run.balanceRefinements > run.acceptedRefinements || run.acceptedCoarsenings > run.requestedCoarsenings || run.requestedRefinements > config.maxRefinements || run.requestedCoarsenings > config.maxCoarsenings || run.requestedRefinements > run.refinementCandidates || run.requestedCoarsenings > run.coarseningCandidates) throw new RangeError('자동 격자 후보와 승인 개수가 일치하지 않습니다.');
  if (run.refinementCandidates > run.cellsBefore || run.coarseningCandidates > Math.floor(run.cellsBefore / 4) || run.unresolvedRefinements > run.refinementCandidates || run.evaluatedEdges < 1 || run.evaluatedEdges > 4 * run.cellsBefore) throw new RangeError('자동 격자 평가 개수가 원본 격자 범위를 넘었습니다.');
  if (run.cellsAfter - run.cellsBefore !== 3 * (run.acceptedRefinements - run.acceptedCoarsenings)) throw new RangeError('자동 격자 분할·병합 개수와 셀 수가 일치하지 않습니다.');
  return true;
}

export function freezeSpatialAdaptationMetadata(value) {
  Object.freeze(value.config);
  for (const records of [value.quietParents, value.cooldowns]) { records.forEach(Object.freeze); Object.freeze(records); }
  if (value.lastRun) Object.freeze(value.lastRun);
  return Object.freeze(value);
}
