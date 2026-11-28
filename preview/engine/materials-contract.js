/** Stage-8 parameterized material response, original SI implementation. */
export const DEFAULT_MATERIAL_CONFIG = Object.freeze({
  schemaVersion: 1, model: 'material-response-test-v1', enabled: false,
  weatheringRateMPerS: 1e-11, weatheringDecayDepthM: 0.5, vegetationRoughnessGain: 2,
});

// These are deliberate system-test contrasts, not sampled Earth lithologies.
export const ROCK_PROFILES = Object.freeze([
  Object.freeze({ id: 0, label: '중립 시험 기반암', density: 2650, erodibilityFactor: 1, weatheringFactor: 1 }),
  Object.freeze({ id: 1, label: '치밀 시험 기반암', density: 2700, erodibilityFactor: 0.35, weatheringFactor: 0.25 }),
  Object.freeze({ id: 2, label: '중간 시험 기반암', density: 2600, erodibilityFactor: 1, weatheringFactor: 1 }),
  Object.freeze({ id: 3, label: '취약 시험 기반암', density: 2400, erodibilityFactor: 3, weatheringFactor: 2 }),
]);
export const SOIL_PROFILES = Object.freeze([
  Object.freeze({ id: 0, label: '중립 시험 토양', density: 2650, porosity: 0.4, infiltrationFactor: 1, erodibilityFactor: 1, settlingFactor: 1, hillslopeFactor: 1 }),
  Object.freeze({ id: 1, label: '조립 시험 토양', density: 2650, porosity: 0.35, infiltrationFactor: 3, erodibilityFactor: 1.3, settlingFactor: 3, hillslopeFactor: 1 }),
  Object.freeze({ id: 2, label: '중립질 시험 토양', density: 2650, porosity: 0.45, infiltrationFactor: 1, erodibilityFactor: 1, settlingFactor: 1, hillslopeFactor: 1 }),
  Object.freeze({ id: 3, label: '세립 시험 토양', density: 2650, porosity: 0.5, infiltrationFactor: 0.3, erodibilityFactor: 0.5, settlingFactor: 0.25, hillslopeFactor: 0.6 }),
]);
export const MATERIAL_RUN_FIELDS = Object.freeze(['seconds', 'substeps', 'weatheredMass', 'weatheredCells', 'maxProducedSoilThickness', 'minSubstepSeconds', 'processingMs']);
const RANGES = Object.freeze({ weatheringRateMPerS: [0, 1e-4], weatheringDecayDepthM: [1e-6, 1e4], vegetationRoughnessGain: [0, 100] });

export function validateMaterialConfig(input = DEFAULT_MATERIAL_CONFIG) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !Object.hasOwn(DEFAULT_MATERIAL_CONFIG, key))) throw new TypeError('지원하지 않는 재료 반응 설정입니다.');
  const config = { ...DEFAULT_MATERIAL_CONFIG, ...input };
  if (config.schemaVersion !== 1 || config.model !== DEFAULT_MATERIAL_CONFIG.model || typeof config.enabled !== 'boolean') throw new RangeError('지원하지 않는 재료 반응 모형입니다.');
  for (const [key, [min, max]] of Object.entries(RANGES)) if (typeof config[key] !== 'number' || !Number.isFinite(config[key]) || config[key] < min || config[key] > max) throw new RangeError(`${key} must be between ${min} and ${max}.`);
  return Object.freeze(config);
}
export function createMaterialsMetadata() { return Object.freeze({ schemaVersion: 1, config: validateMaterialConfig(), lastRun: null }); }

export function validateMaterialsMetadata(value, grid) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.schemaVersion !== 1 || Object.keys(value).sort().join('|') !== 'config|lastRun|schemaVersion') throw new RangeError('재료 반응 상태가 올바르지 않습니다.');
  if (!value.config || typeof value.config !== 'object' || Array.isArray(value.config) || Object.keys(value.config).sort().join('|') !== Object.keys(DEFAULT_MATERIAL_CONFIG).sort().join('|')) throw new RangeError('재료 반응 조건이 누락되었습니다.');
  validateMaterialConfig(value.config);
  if (value.lastRun === null) return true;
  const run = value.lastRun;
  if (!run || typeof run !== 'object' || Array.isArray(run) || Object.keys(run).sort().join('|') !== [...MATERIAL_RUN_FIELDS].sort().join('|')) throw new RangeError('재료 반응 진단 기록이 올바르지 않습니다.');
  for (const key of MATERIAL_RUN_FIELDS) if (typeof run[key] !== 'number' || !Number.isFinite(run[key]) || run[key] < 0) throw new RangeError(`Invalid material diagnostic: ${key}`);
  if (!Number.isSafeInteger(run.substeps) || run.substeps < 1 || !Number.isSafeInteger(run.weatheredCells) || run.weatheredCells > grid.cellCount || run.seconds <= 0 || run.seconds > 86400 || run.minSubstepSeconds <= 0 || run.minSubstepSeconds > run.seconds) throw new RangeError('재료 반응 세부 단계 기록이 올바르지 않습니다.');
  if ((run.weatheredMass === 0) !== (run.weatheredCells === 0) || (run.weatheredMass === 0) !== (run.maxProducedSoilThickness === 0)) throw new RangeError('풍화 질량과 셀 진단이 일치하지 않습니다.');
  return true;
}
export function freezeMaterialsMetadata(value) {
  if (value) { Object.freeze(value.config); if (value.lastRun) Object.freeze(value.lastRun); Object.freeze(value); }
  return value;
}
