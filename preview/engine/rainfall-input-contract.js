import { validateGlobalRainfallDatasetMetadata, validateGlobalRainfallInputMetadata, verifyGlobalRainfallSeriesIntegrity, globalRainfallRangeIsZero } from './global-climate-contract.js';
import { validateWeekRainfallDatasetMetadata, validateWeekRainfallInputMetadata, WEEK_HOURS } from './week-climate-contract.js';
/** Bounded NASA POWER source records and one explicit fixed model-patch forcing.
 * Shape validation is synchronous; source-series integrity is checked at import.
 */
export const RAINFALL_FORCING_VERSION = 'power-hourly-patch-v1';
export const RAINFALL_SERIES_SHA256 = '7ad4385be55055514f728c31d647e135b9fb90d775284575dc53d8e647b35f43';
const DATASET_ID = 'nasa-power-yangsan-precip-hourly-20200701-v1';
const INPUT_ID = 'power-yangsan-hourly-patch-initial-v1';
const HOUR_TICKS = 3600000000n;
const validatedFrozenInputs = new WeakSet();
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const ownValue = (value, key) => value !== null && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
const invalid = name => { throw new RangeError(`Invalid rainfall-input source metadata: ${name}.`); };
function keys(value, expected, name) {
  if (!plain(value) || Reflect.ownKeys(value).some(key => typeof key !== 'string')
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))
    || Object.keys(value).sort().join('|') !== [...expected].sort().join('|')) invalid(name);
}
function text(value, name, maximum = 1024) {
  if (typeof value !== 'string' || !value.length || value.length > maximum || value.trim() !== value || /[\u0000-\u001f\u007f]/u.test(value)) invalid(name);
}
function hash(value, name) { if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) invalid(name); }
function exact(value, expected, name) { if (!Object.is(value, expected)) invalid(name); }
function iso(value, name) {
  text(value, name, 40);
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) invalid(name);
  const normalized = new Date(value).toISOString();
  if (normalized.slice(0, 19) !== match[1] || normalized.slice(20, 23) !== (match[2] ?? '').padEnd(3, '0').slice(0, 3)) invalid(name);
}
function officialUrl(value, name, hostname, path, query = {}) {
  text(value, name, 4096);
  let url; try { url = new URL(value); } catch { invalid(name); }
  if (url.protocol !== 'https:' || url.hostname !== hostname || url.username || url.password || url.port || url.hash || url.pathname !== path) invalid(name);
  const entries = [...url.searchParams];
  if (entries.length !== Object.keys(query).length || entries.some(([key, v]) => !Object.hasOwn(query, key) || v !== query[key])
    || Object.keys(query).some(key => url.searchParams.getAll(key).length !== 1)) invalid(`${name} query`);
}
function fixedObject(value, expected, name) {
  keys(value, Object.keys(expected), `${name} keys`);
  for (const [key, v] of Object.entries(expected)) exact(value[key], v, `${name}.${key}`);
}
function denseArray(value, name, count = 24) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length !== count
    || Reflect.ownKeys(value).length !== count + 1 || Reflect.ownKeys(value).some(key => typeof key !== 'string')) invalid(name);
  for (let i = 0; i < count; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) invalid(name);
  }
}
function validateSeries(series, count = 24) {
  if (![24, WEEK_HOURS].includes(count)) invalid('series sample count');
  keys(series, ['layout', 'intervalStartTicks', 'intervalEndTicks', 'ratesMmPerHour'], 'series keys');
  exact(series.layout, 'hour-index-ascending-v1', 'series layout');
  for (const key of ['intervalStartTicks', 'intervalEndTicks', 'ratesMmPerHour']) denseArray(series[key], key, count);
  for (let i = 0; i < count; i++) {
    exact(series.intervalStartTicks[i], (BigInt(i) * HOUR_TICKS).toString(), `interval start ${i}`);
    exact(series.intervalEndTicks[i], (BigInt(i + 1) * HOUR_TICKS).toString(), `interval end ${i}`);
    const rate = series.ratesMmPerHour[i];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 1000 || Object.is(rate, -0)) invalid(`rain rate ${i}`);
  }
  return series;
}
function deeplyFrozen(value) {
  return value === null || typeof value !== 'object' || (Object.isFrozen(value) && Object.values(value).every(deeplyFrozen));
}

/** The original response hash identifies cached bytes, not a stable online response. */
export function validateRainfallDatasetMetadata(value) {
  if (ownValue(value, 'schemaVersion') === 3) return validateGlobalRainfallDatasetMetadata(value);
  if (ownValue(value, 'schemaVersion') === 2) return validateWeekRainfallDatasetMetadata(value);
  keys(value, ['schemaVersion', 'id', 'title', 'provider', 'source', 'point', 'variable', 'seriesSha256', 'assetSha256'], 'dataset keys');
  exact(value.schemaVersion, 1, 'dataset schemaVersion'); exact(value.id, DATASET_ID, 'dataset id');
  text(value.title, 'title', 160); text(value.provider, 'provider', 160); hash(value.assetSha256, 'asset SHA-256');
  exact(value.seriesSha256, RAINFALL_SERIES_SHA256, 'pinned series SHA-256');
  const source = value.source;
  keys(source, ['apiVersion', 'model', 'requestUrl', 'documentationUrl', 'timeMeaningUrl', 'methodologyUrl', 'license', 'licenseUrl',
    'citation', 'retrievedAt', 'responseSha256', 'responseBytes', 'manifestSha256', 'periodStart', 'periodEndExclusive', 'timeStandard', 'temporalMeaning'], 'source keys');
  exact(source.apiVersion, 'v2.10.3', 'API version'); exact(source.model, 'MERRA2', 'source model');
  officialUrl(source.requestUrl, 'requestUrl', 'power.larc.nasa.gov', '/api/temporal/hourly/point', {
    parameters: 'PRECTOTCORR', community: 'RE', longitude: '129', latitude: '35.3', start: '20200701', end: '20200701', format: 'JSON', 'time-standard': 'UTC' });
  officialUrl(source.documentationUrl, 'documentationUrl', 'power.larc.nasa.gov', '/docs/services/api/temporal/hourly/');
  officialUrl(source.timeMeaningUrl, 'timeMeaningUrl', 'power.larc.nasa.gov', '/docs/faqs/other/');
  officialUrl(source.methodologyUrl, 'methodologyUrl', 'power.larc.nasa.gov', '/docs/methodology/meteorology/');
  exact(source.license, 'CC-BY-4.0', 'license');
  officialUrl(source.licenseUrl, 'licenseUrl', 'creativecommons.org', '/licenses/by/4.0/');
  text(source.citation, 'citation', 1536); iso(source.retrievedAt, 'retrievedAt');
  exact(source.responseSha256, '7d9a17158abb0a45414021aa8f0fb00c87a094827c90e119b60997ec2459ad5d', 'response SHA-256');
  exact(source.responseBytes, 903, 'response bytes'); hash(source.manifestSha256, 'manifest SHA-256');
  exact(source.periodStart, '2020-07-01T00:00:00Z', 'period start');
  exact(source.periodEndExclusive, '2020-07-02T00:00:00Z', 'period end');
  exact(source.timeStandard, 'UTC', 'time standard'); exact(source.temporalMeaning, 'hour-start-hourly-mean-v1', 'time meaning');
  fixedObject(value.point, { type: 'point-query-of-gridded-average-v1', latitude: 35.3, longitude: 129, reportedElevationM: 188.48,
    nativeLatitudeSpacingDegrees: 0.5, nativeLongitudeSpacingDegrees: 0.625 }, 'point');
  fixedObject(value.variable, { name: 'PRECTOTCORR', unit: 'mm/hour', quantity: 'corrected-total-precipitation-v1',
    sourceFillValue: -999, phase: 'undifferentiated-total-precipitation-v1' }, 'variable');
  return value;
}

/** Shape validation does not certify the embedded table's cryptographic digest. */
export function validateRainfallInputMetadata(value) {
  if (ownValue(value, 'schemaVersion') === 3) return validateGlobalRainfallInputMetadata(value);
  if (validatedFrozenInputs.has(value)) return value;
  if (ownValue(value, 'schemaVersion') === 2) {
    validateWeekRainfallInputMetadata(value);
    if (deeplyFrozen(value)) validatedFrozenInputs.add(value);
    return value;
  }
  keys(value, ['schemaVersion', 'id', 'dataset', 'series', 'mapping'], 'rainfallInput keys');
  exact(value.schemaVersion, 1, 'rainfallInput schemaVersion'); exact(value.id, INPUT_ID, 'rainfallInput id');
  exact(ownValue(value.dataset, 'schemaVersion'), 1, 'rainfallInput dataset schemaVersion');
  validateRainfallDatasetMetadata(value.dataset); validateSeries(value.series);
  fixedObject(value.mapping, { method: 'point-series-uniform-fixed-tile-v1', patchTile: 'PZ/7/12/122', radiusM: 6371000,
    temporalMethod: 'piecewise-constant-hourly-mean-v1', modelEpochUtc: '2020-07-01T00:00:00Z', clockOriginTicks: '0',
    periodEndExclusiveTicks: '86400000000', outsidePatch: 'zero-imposed-not-observed-v1', outsideTime: 'reject-positive-request-v1',
    missingPolicy: 'reject-missing-source-v1', phase: 'all-precipitation-as-liquid-water-v1',
    initialFieldAlignment: 'unmatched-composite-initial-fields-v1' }, 'mapping');
  if (deeplyFrozen(value)) validatedFrozenInputs.add(value);
  return value;
}

/** Fixed ordered array encoding, independent of object property insertion order. */
export function serializeRainfallSeries(series) {
  keys(series, ['layout', 'intervalStartTicks', 'intervalEndTicks', 'ratesMmPerHour'], 'series keys');
  validateSeries(series, Array.isArray(series.ratesMmPerHour) ? series.ratesMmPerHour.length : 0);
  return JSON.stringify([series.layout, series.intervalStartTicks, series.intervalEndTicks, series.ratesMmPerHour]);
}
export async function verifyRainfallSeriesIntegrity(rainfallInput) {
  if (ownValue(rainfallInput, 'schemaVersion') === 3) return verifyGlobalRainfallSeriesIntegrity(rainfallInput);
  validateRainfallInputMetadata(rainfallInput);
  if (!globalThis.crypto?.subtle) throw new Error('Rainfall source-series integrity verification is unavailable.');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serializeRainfallSeries(rainfallInput.series)));
  const actual = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  if (actual !== rainfallInput.dataset.seriesSha256) throw new Error('Rainfall source-series SHA-256 does not match the pinned source.');
  return rainfallInput;
}

/** Keep the legacy config schema while preventing a second rainfall source. */
export function validateRainfallHydrologyConfig(rainfallInput, config) {
  if (rainfallInput && (!config || config.rainfallMmPerHour !== 0 || config.rainfallScope !== 'global' || config.rainfallCell !== null)) {
    throw new RangeError('Rainfall input requires manual rainfall 0, global scope and no selected cell.');
  }
  return config;
}

/** Exact half-open interval proof; positive requests outside the source reject. */
export function rainfallRangeIsZero(rainfallInput, startTicks, endTicks) {
  if (!rainfallInput) return true;
  if (ownValue(rainfallInput, 'schemaVersion') === 3) return globalRainfallRangeIsZero(rainfallInput, startTicks, endTicks);
  validateRainfallInputMetadata(rainfallInput);
  const endLimit = BigInt(rainfallInput.mapping.periodEndExclusiveTicks);
  if (typeof startTicks !== 'bigint' || typeof endTicks !== 'bigint' || startTicks < 0n || endTicks < startTicks || endTicks > endLimit) {
    throw new RangeError('Rainfall request is outside the represented source period.');
  }
  if (startTicks === endTicks) return true;
  for (let i = 0; i < rainfallInput.series.ratesMmPerHour.length; i++) if (startTicks < BigInt(i + 1) * HOUR_TICKS && endTicks > BigInt(i) * HOUR_TICKS
    && rainfallInput.series.ratesMmPerHour[i] !== 0) return false;
  return true;
}
