/** Fractional projected cover, distinct from biomass/carbon and material mass. */
import { secondsToTicks, conservationTolerance } from './simulation-contract.js';

export const DEFAULT_VEGETATION_CONFIG = Object.freeze({
  schemaVersion: 1, model: 'fractional-cover-test-v1', enabled: false,
  growthRatePerS: 2 / 31557600, mortalityRatePerS: 1 / 31557600,
  moistureLow: 0.1, moistureHigh: 0.6, rootDepthM: 0.5,
});
export const VEGETATION_RUN_FIELDS = Object.freeze([
  'seconds', 'substeps', 'coverAreaGainedM2', 'coverAreaLostM2', 'erosionCoverAreaLostM2', 'processingMs',
]);
const keys = value => Object.keys(value).sort().join('|');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateVegetationConfig(input = DEFAULT_VEGETATION_CONFIG) {
  if (!object(input) || Object.keys(input).some(key => !Object.hasOwn(DEFAULT_VEGETATION_CONFIG, key))) throw new TypeError('지원하지 않는 식생 설정입니다.');
  const config = { ...DEFAULT_VEGETATION_CONFIG, ...input };
  if (config.schemaVersion !== 1 || config.model !== DEFAULT_VEGETATION_CONFIG.model || typeof config.enabled !== 'boolean') throw new RangeError('지원하지 않는 식생 모형입니다.');
  for (const key of ['growthRatePerS', 'mortalityRatePerS']) if (typeof config[key] !== 'number' || !Number.isFinite(config[key]) || config[key] < 0 || config[key] > 1e-4) throw new RangeError(`${key} must be between 0 and 0.0001.`);
  if (typeof config.moistureLow !== 'number' || !Number.isFinite(config.moistureLow) || config.moistureLow < 0 || config.moistureLow >= 1 || typeof config.moistureHigh !== 'number' || !Number.isFinite(config.moistureHigh) || config.moistureHigh <= config.moistureLow || config.moistureHigh > 1) throw new RangeError('식생 수분 범위는 0 ≤ low < high ≤ 1이어야 합니다.');
  if (typeof config.rootDepthM !== 'number' || !Number.isFinite(config.rootDepthM) || config.rootDepthM < 1e-6 || config.rootDepthM > 1e4) throw new RangeError('rootDepthM must be between 0.000001 and 10000.');
  return Object.freeze(config);
}

export function createVegetationMetadata() {
  return Object.freeze({ schemaVersion: 1, config: validateVegetationConfig(), lastRun: null });
}

export function validateVegetationMetadata(value) {
  if (!object(value) || value.schemaVersion !== 1 || keys(value) !== 'config|lastRun|schemaVersion') throw new RangeError('식생 상태가 올바르지 않습니다.');
  if (!object(value.config) || keys(value.config) !== keys(DEFAULT_VEGETATION_CONFIG)) throw new RangeError('식생 조건이 누락되었습니다.');
  const config = validateVegetationConfig(value.config);
  if (value.lastRun === null) return true;
  const run = value.lastRun;
  if (!config.enabled || !object(run) || keys(run) !== [...VEGETATION_RUN_FIELDS].sort().join('|')) throw new RangeError('식생 진단 기록이 올바르지 않습니다.');
  for (const key of VEGETATION_RUN_FIELDS) if (typeof run[key] !== 'number' || !Number.isFinite(run[key]) || run[key] < 0) throw new RangeError(`Invalid vegetation diagnostic: ${key}`);
  if (run.seconds <= 0 || run.seconds > 86400 || !Number.isSafeInteger(run.substeps) || run.substeps < 1) throw new RangeError('식생 세부 단계 기록이 올바르지 않습니다.');
  secondsToTicks(run.seconds);
  if (run.erosionCoverAreaLostM2 > run.coverAreaLostM2 + conservationTolerance(run.erosionCoverAreaLostM2, run.coverAreaLostM2)) throw new RangeError('침식 피복 손실은 전체 피복 손실의 일부여야 합니다.');
  return true;
}

export function freezeVegetationMetadata(value) {
  if (value) { Object.freeze(value.config); if (value.lastRun) Object.freeze(value.lastRun); Object.freeze(value); }
  return value;
}
