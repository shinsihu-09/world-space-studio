/** Original stage-5 storage-cell water model contract. Rates exposed in mm/h. */
export const DEFAULT_HYDROLOGY_CONFIG = Object.freeze({
  schemaVersion: 1, model: 'manning-storage-graph-v1', edgeSlope: 'centerline-v1',
  rainfallMmPerHour: 10, evaporationMmPerHour: 0, infiltrationMmPerHour: 2,
  manningN: 0.035, maxSubstepSeconds: 60, safetyFactor: 0.25,
  slopeFloor: 1e-8, maxSubsteps: 4096,
  rainfallScope: 'global', rainfallCell: null,
});
const RANGES = Object.freeze({ rainfallMmPerHour: [0, 1000], evaporationMmPerHour: [0, 100], infiltrationMmPerHour: [0, 10000], manningN: [0.005, 1], maxSubstepSeconds: [0.001, 3600], safetyFactor: [0.05, 0.5], slopeFloor: [1e-12, 1e-3] });
export const HYDROLOGY_RUN_FIELDS = Object.freeze(['seconds', 'substeps', 'retries', 'rainInput', 'evaporated', 'infiltrated', 'transferredVolume', 'maxDischarge', 'maxDepth', 'minSubstepSeconds', 'processingMs']);

export function validateHydrologyConfig(input = DEFAULT_HYDROLOGY_CONFIG, grid) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !Object.hasOwn(DEFAULT_HYDROLOGY_CONFIG, key))) throw new TypeError('지원하지 않는 물 계산 설정입니다.');
  const config = { ...DEFAULT_HYDROLOGY_CONFIG, ...input };
  if (config.schemaVersion !== 1 || config.model !== DEFAULT_HYDROLOGY_CONFIG.model) throw new RangeError('지원하지 않는 물 계산 모형 버전입니다.');
  if (!['centerline-v1', 'limited-normal-v1', 'cell-limited-quadratic-v1', 'cell-integrated-quadratic-v1'].includes(config.edgeSlope)) throw new RangeError('지원하지 않는 물 경계 기울기 방식입니다.');
  for (const [key, [min, max]] of Object.entries(RANGES)) if (typeof config[key] !== 'number' || !Number.isFinite(config[key]) || config[key] < min || config[key] > max) throw new RangeError(`${key} must be between ${min} and ${max}.`);
  if (!Number.isInteger(config.maxSubsteps) || config.maxSubsteps < 1 || config.maxSubsteps > 100000) throw new RangeError('물 계산 세부 단계 한도는 1~100,000입니다.');
  if (!['global', 'cell'].includes(config.rainfallScope)) throw new RangeError('강수 적용 범위가 올바르지 않습니다.');
  if (config.rainfallScope === 'global' && config.rainfallCell !== null) throw new RangeError('전 지구 강수에는 특정 셀을 지정할 수 없습니다.');
  if (config.rainfallScope === 'cell' && (typeof config.rainfallCell !== 'string' || !grid?.cellIndex?.has(config.rainfallCell))) throw new RangeError('강수 적용 셀이 계산 격자에 없습니다.');
  return Object.freeze(config);
}

export function createHydrologyMetadata(grid) {
  return Object.freeze({ schemaVersion: 1, config: validateHydrologyConfig(DEFAULT_HYDROLOGY_CONFIG, grid), lastRun: null });
}

export function validateHydrologyMetadata(value, grid) {
  if (!value || value.schemaVersion !== 1 || Object.keys(value).some(key => !['schemaVersion', 'config', 'lastRun'].includes(key))) throw new RangeError('물 계산 상태의 형식이 올바르지 않습니다.');
  if (!value.config || typeof value.config !== 'object' || Array.isArray(value.config) || Object.keys(value.config).sort().join('|') !== Object.keys(DEFAULT_HYDROLOGY_CONFIG).sort().join('|')) throw new RangeError('물 계산 조건이 누락되었습니다.');
  validateHydrologyConfig(value.config, grid);
  if (value.lastRun === null) return true;
  const run = value.lastRun;
  if (!run || typeof run !== 'object' || Array.isArray(run) || Object.keys(run).sort().join('|') !== [...HYDROLOGY_RUN_FIELDS].sort().join('|')) throw new RangeError('물 계산 진단 기록의 형식이 올바르지 않습니다.');
  for (const key of HYDROLOGY_RUN_FIELDS) if (typeof run[key] !== 'number' || !Number.isFinite(run[key]) || run[key] < 0) throw new RangeError(`Invalid water diagnostic: ${key}`);
  if (!Number.isSafeInteger(run.substeps) || !Number.isSafeInteger(run.retries) || run.seconds <= 0 || run.seconds > 86400) throw new RangeError('물 계산 세부 단계 기록이 올바르지 않습니다.');
  // A multirate scheduler may prove the entire fast operator is the identity.
  // Keep this as a genuine zero-work history rather than fabricating a step.
  if (run.substeps === 0) {
    if (run.minSubstepSeconds !== 0 || ['retries', 'rainInput', 'evaporated', 'infiltrated', 'transferredVolume', 'maxDischarge', 'maxDepth'].some(key => run[key] !== 0)) throw new RangeError('생략한 물 과정의 진단은 모두 0이어야 합니다.');
    return true;
  }
  if (run.minSubstepSeconds <= 0 || run.minSubstepSeconds > run.seconds) throw new RangeError('물 계산 세부 단계 기록이 올바르지 않습니다.');
  return true;
}
