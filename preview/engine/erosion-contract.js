/** Original stage-7 transient sediment graph model. All values use SI units. */
export const DEFAULT_EROSION_CONFIG = Object.freeze({
  schemaVersion: 1, model: 'water-coupled-sediment-v1',
  bedrockErodibilityPerM: 1e-6, sedimentErodibilityPerM: 1e-4,
  criticalStreamPowerM2PerS: 0, coverDepthM: 0.5,
  effectiveSettlingVelocityMPerS: 0.001, hillslopeDiffusivityM2PerS: 1e-7,
  maxTerrainChangeM: 0.01,
});

// Parameter admissibility bounds, not calibrated Earth material properties.
const RANGES = Object.freeze({
  bedrockErodibilityPerM: [0, 1], sedimentErodibilityPerM: [0, 1],
  criticalStreamPowerM2PerS: [0, 1e6], coverDepthM: [1e-6, 1e4],
  effectiveSettlingVelocityMPerS: [0, 10], hillslopeDiffusivityM2PerS: [0, 1e6],
  maxTerrainChangeM: [1e-6, 10],
});
export const EROSION_RUN_FIELDS = Object.freeze(['seconds', 'substeps', 'bedrockConverted', 'soilEntrained', 'deposited', 'advectedMass', 'hillslopeTransferred', 'exfiltratedWater', 'maxAbsTerrainChange', 'minSubstepSeconds', 'processingMs']);

export function validateErosionConfig(input = DEFAULT_EROSION_CONFIG) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !Object.hasOwn(DEFAULT_EROSION_CONFIG, key))) throw new TypeError('지원하지 않는 지형 계산 설정입니다.');
  const config = { ...DEFAULT_EROSION_CONFIG, ...input };
  if (config.schemaVersion !== 1 || config.model !== DEFAULT_EROSION_CONFIG.model) throw new RangeError('지원하지 않는 지형 계산 모형 버전입니다.');
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    if (typeof config[key] !== 'number' || !Number.isFinite(config[key]) || config[key] < min || config[key] > max) throw new RangeError(`${key} must be between ${min} and ${max}.`);
  }
  return Object.freeze(config);
}

export function createErosionMetadata() {
  return Object.freeze({ schemaVersion: 1, config: validateErosionConfig(), lastRun: null });
}

export function validateErosionMetadata(value) {
  if (!value || value.schemaVersion !== 1 || Object.keys(value).sort().join('|') !== 'config|lastRun|schemaVersion') throw new RangeError('지형 계산 상태의 형식이 올바르지 않습니다.');
  if (!value.config || typeof value.config !== 'object' || Array.isArray(value.config) || Object.keys(value.config).sort().join('|') !== Object.keys(DEFAULT_EROSION_CONFIG).sort().join('|')) throw new RangeError('지형 계산 조건이 누락되었습니다.');
  validateErosionConfig(value.config);
  if (value.lastRun === null) return true;
  const run = value.lastRun;
  if (!run || typeof run !== 'object' || Array.isArray(run) || Object.keys(run).sort().join('|') !== [...EROSION_RUN_FIELDS].sort().join('|')) throw new RangeError('지형 계산 진단 기록의 형식이 올바르지 않습니다.');
  for (const key of EROSION_RUN_FIELDS) if (typeof run[key] !== 'number' || !Number.isFinite(run[key]) || run[key] < 0) throw new RangeError(`Invalid erosion diagnostic: ${key}`);
  if (!Number.isSafeInteger(run.substeps) || run.substeps < 1 || run.seconds <= 0 || run.seconds > 86400 || run.minSubstepSeconds <= 0 || run.minSubstepSeconds > run.seconds) throw new RangeError('지형 계산 세부 단계 기록이 올바르지 않습니다.');
  return true;
}

export function freezeErosionMetadata(value) {
  if (value) {
    Object.freeze(value.config);
    if (value.lastRun) Object.freeze(value.lastRun);
    Object.freeze(value);
  }
  return value;
}
