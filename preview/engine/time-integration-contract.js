/** Temporal splitting controls; tolerances measure local branch differences. */
import { secondsToTicks } from './simulation-contract.js';

export const DEFAULT_TIME_INTEGRATION_CONFIG = Object.freeze({
  schemaVersion: 1, model: 'macro-micro-split-v1',
  maxMacroSeconds: 600, minMacroSeconds: 0.001,
  relativeTolerance: 1e-3, absoluteHeightToleranceM: 1e-6,
  absoluteWaterDepthToleranceM: 1e-6, absoluteSedimentToleranceKgPerM2: 1e-4, absoluteVegetationCoverTolerance: 1e-6,
  maxMacroSteps: 256, maxTrials: 512,
});

const RANGES = Object.freeze({
  maxMacroSeconds: [0.000002, 86400], minMacroSeconds: [0.000002, 86400],
  relativeTolerance: [0, 1], absoluteHeightToleranceM: [1e-12, 1e3],
  absoluteWaterDepthToleranceM: [1e-12, 1e3], absoluteSedimentToleranceKgPerM2: [1e-12, 1e9], absoluteVegetationCoverTolerance: [1e-12, 1],
});
export const TIME_INTEGRATION_RUN_FIELDS = Object.freeze([
  'seconds', 'macroSteps', 'rejectedTrials', 'evaluatedFastSubsteps', 'acceptedFastSubsteps',
  'evaluatedSlowSubsteps', 'acceptedSlowSubsteps', 'skippedFastSeconds',
  'minMacroSeconds', 'maxMacroSeconds', 'maxAcceptedErrorRatio', 'referenceFallbacks', 'processingMs',
]);
const COUNTERS = Object.freeze(['macroSteps', 'rejectedTrials', 'evaluatedFastSubsteps', 'acceptedFastSubsteps', 'evaluatedSlowSubsteps', 'acceptedSlowSubsteps', 'referenceFallbacks']);

export function validateTimeIntegrationConfig(input = DEFAULT_TIME_INTEGRATION_CONFIG) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !Object.hasOwn(DEFAULT_TIME_INTEGRATION_CONFIG, key))) throw new TypeError('지원하지 않는 시간 적분 조건입니다.');
  const config = { ...DEFAULT_TIME_INTEGRATION_CONFIG, ...input };
  if (config.schemaVersion !== 1 || config.model !== DEFAULT_TIME_INTEGRATION_CONFIG.model) throw new RangeError('지원하지 않는 시간 적분 모형입니다.');
  for (const [key, [min, max]] of Object.entries(RANGES)) if (typeof config[key] !== 'number' || !Number.isFinite(config[key]) || config[key] < min || config[key] > max) throw new RangeError(`${key} must be between ${min} and ${max}.`);
  for (const key of ['maxMacroSteps', 'maxTrials']) if (!Number.isSafeInteger(config[key]) || config[key] < 1 || config[key] > 100000) throw new RangeError(`${key} must be an integer between 1 and 100,000.`);
  secondsToTicks(config.maxMacroSeconds); secondsToTicks(config.minMacroSeconds);
  if (config.minMacroSeconds > config.maxMacroSeconds) throw new RangeError('최소 거시 간격은 최대 거시 간격을 넘을 수 없습니다.');
  return Object.freeze(config);
}

export function createTimeIntegrationMetadata() {
  return Object.freeze({ schemaVersion: 1, config: validateTimeIntegrationConfig(), lastRun: null });
}

export function validateTimeIntegrationMetadata(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.schemaVersion !== 1 || Object.keys(value).sort().join('|') !== 'config|lastRun|schemaVersion') throw new RangeError('시간 적분 상태가 올바르지 않습니다.');
  if (!value.config || typeof value.config !== 'object' || Array.isArray(value.config) || Object.keys(value.config).sort().join('|') !== Object.keys(DEFAULT_TIME_INTEGRATION_CONFIG).sort().join('|')) throw new RangeError('시간 적분 조건이 누락되었습니다.');
  const config = validateTimeIntegrationConfig(value.config);
  if (value.lastRun === null) return true;
  const run = value.lastRun;
  if (!run || typeof run !== 'object' || Array.isArray(run) || Object.keys(run).sort().join('|') !== [...TIME_INTEGRATION_RUN_FIELDS].sort().join('|')) throw new RangeError('시간 적분 진단 기록이 올바르지 않습니다.');
  for (const key of TIME_INTEGRATION_RUN_FIELDS) if (typeof run[key] !== 'number' || !Number.isFinite(run[key]) || run[key] < 0) throw new RangeError(`Invalid time-integration diagnostic: ${key}`);
  for (const key of COUNTERS) if (!Number.isSafeInteger(run[key])) throw new RangeError(`Invalid time-integration counter: ${key}`);
  if (run.seconds <= 0 || run.seconds > 86400 || run.macroSteps < 1 || run.macroSteps > config.maxMacroSteps || run.macroSteps + run.rejectedTrials > config.maxTrials) throw new RangeError('시간 적분 단계 기록이 계산 한도와 맞지 않습니다.');
  secondsToTicks(run.seconds);
  if (run.acceptedFastSubsteps > run.evaluatedFastSubsteps || run.acceptedSlowSubsteps > run.evaluatedSlowSubsteps || run.referenceFallbacks > run.macroSteps) throw new RangeError('평가한 과정 수보다 승인한 과정 수가 많습니다.');
  if (run.skippedFastSeconds > run.seconds || run.maxAcceptedErrorRatio > 1 || run.minMacroSeconds <= 0 || run.maxMacroSeconds < run.minMacroSeconds || run.maxMacroSeconds > run.seconds || run.maxMacroSeconds > config.maxMacroSeconds) throw new RangeError('시간 적분 간격 또는 오차 기록이 올바르지 않습니다.');
  secondsToTicks(run.minMacroSeconds); secondsToTicks(run.maxMacroSeconds);
  return true;
}

export function freezeTimeIntegrationMetadata(value) {
  if (value) { Object.freeze(value.config); if (value.lastRun) Object.freeze(value.lastRun); Object.freeze(value); }
  return value;
}
