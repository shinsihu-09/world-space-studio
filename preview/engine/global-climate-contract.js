/** Pinned NOAA R2 daily global precipitation, with signed energy diagnostics.
 * PRATE alone supplies water. LHTFL is preserved in its energy units.
 */
export const GLOBAL_RAINFALL_FORCING_VERSION = 'noaa-r2-global-daily-prate-v1';
export const GLOBAL_CLIMATE_DATASET = Object.freeze({ id: 'noaa-ncep-r2-global-daily-20200701-05-v1', path: './data/global-climate-noaa-r2-20200701-05.json', bytes: 2864383,
  sha256: '7f6256a7d304cb1a82699903e1aff0ae326999a6eeacd8f0656ff607f1a007dc' });
export const GLOBAL_CLIMATE_SERIES_SHA256 = '2a61500c1b21c93866f068be815342ece8e81748f0d2466456ef07f17c9146fd';
export const GLOBAL_CLIMATE_MAX_STENCIL_ENTRIES = 1048576;
export const GLOBAL_CLIMATE_MAX_MODEL_CELLS = GLOBAL_CLIMATE_MAX_STENCIL_ENTRIES / 16;
export const GLOBAL_CLIMATE_DAY_TICKS = 86400000000n;
export const GLOBAL_CLIMATE_END_TICKS = 432000000000n;
export const GLOBAL_CLIMATE_MAPPING = Object.freeze({ method: 'nearest-gaussian-spherical-midpoint-v1', samplesPerAxis: 4, radiusM: 6371000,
  temporalMethod: 'piecewise-constant-daily-mean-v1', modelEpochUtc: '2020-07-01T00:00:00Z', clockOriginTicks: '0', periodEndExclusiveTicks: '432000000000',
  outsideTime: 'reject-positive-request-v1', missingPolicy: 'zero-imposed-full-cell-area-not-observed-v1', waterDensityKgM3: 1000, phase: 'all-precipitation-as-liquid-water-v1',
  latentHeatPolicy: 'signed-energy-diagnostic-only-no-water-conversion-v1', initialFieldAlignment: 'unmatched-heterogeneous-initial-fields-v1' });
export const GLOBAL_CLIMATE_METADATA = Object.freeze({ schemaVersion: 3, id: GLOBAL_CLIMATE_DATASET.id,
  title: 'NOAA NCEP-DOE R2 global daily PRATE and signed LHTFL · 2020-07-01–05', provider: 'NOAA NCEP / Physical Sciences Laboratory (PSL)',
  assetSha256: GLOBAL_CLIMATE_DATASET.sha256, seriesSha256: GLOBAL_CLIMATE_SERIES_SHA256,
  source: Object.freeze({ version: 'NCEP-DOE-R2', productUrl: 'https://psl.noaa.gov/data/gridded/data.ncep.reanalysis2.html',
    license: 'US-government-public-domain-unless-otherwise-annotated', licenseUrl: 'https://psl.noaa.gov/data/help/index.html',
    acknowledgment: 'Data provided by NOAA Physical Sciences Laboratory, Boulder, Colorado, USA, https://psl.noaa.gov/.',
    temporalMeaning: 'historical-daily-mean-reanalysis-not-live-v1', periodStart: '2020-07-01T00:00:00Z', periodEndExclusive: '2020-07-06T00:00:00Z',
    precipitationVariable: 'prate', precipitationUnit: 'Kg/m^2/s', precipitationResponseSha256: 'b5334bb514fc661b658effe5c83d9d7e806a9bea60cd8a63d0b7a64de6f03a4f',
    latentHeatVariable: 'lhtfl', latentHeatUnit: 'W/m^2', latentHeatResponseSha256: '16ec95f8a9df0e8f0c06d5bdee5a871893a95b74b8ebe6cc92d682d552d59ad5',
    nativeWidth: 192, nativeHeight: 94, intervalCount: 5, intervalHours: 24, registration: 'native-gaussian-points' }) });
const frozen = new WeakSet();
const fail = name => { throw new RangeError(`Invalid global rainfall input: ${name}.`); };
function keys(value, expected, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(k => typeof k !== 'string') || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))
    || Object.keys(value).sort().join('|') !== [...expected].sort().join('|')) fail(name);
}
function fixed(value, expected, name) {
  keys(value, Object.keys(expected), name);
  for (const key of Object.keys(expected)) {
    if (expected[key] && typeof expected[key] === 'object') fixed(value[key], expected[key], `${name}.${key}`);
    else if (!Object.is(value[key], expected[key])) fail(`${name}.${key}`);
  }
}
function array(value, count, name) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length !== count || Reflect.ownKeys(value).length !== count + 1
    || Reflect.ownKeys(value).some(k => typeof k !== 'string')) fail(name);
  for (let i = 0; i < count; i++) { const d = Object.getOwnPropertyDescriptor(value, String(i)); if (!d?.enumerable || !Object.hasOwn(d, 'value')) fail(name); }
}
function deepFrozen(value) { return value === null || typeof value !== 'object' || (Object.isFrozen(value) && Object.values(value).every(deepFrozen)); }
export function validateGlobalRainfallDatasetMetadata(value) { fixed(value, GLOBAL_CLIMATE_METADATA, 'dataset'); return value; }
export function validateGlobalClimateSeries(series) {
  keys(series, ['layout', 'latitudesDegrees', 'longitudesDegrees', 'intervalStartTicks', 'intervalEndTicks', 'precipitationRateKgM2S', 'upwardLatentHeatFluxWm2'], 'series keys');
  if (series.layout !== 'time-major-latitude-major-longitude-minor-v1') fail('layout');
  array(series.latitudesDegrees, 94, 'latitudes'); array(series.longitudesDegrees, 192, 'longitudes');
  for (let i = 0; i < 94; i++) if (!Number.isFinite(series.latitudesDegrees[i]) || Math.abs(series.latitudesDegrees[i]) >= 90 || (i && series.latitudesDegrees[i] >= series.latitudesDegrees[i - 1])) fail('latitude ordering');
  for (let i = 0; i < 192; i++) if (series.longitudesDegrees[i] !== i * 1.875) fail('longitude ordering');
  array(series.intervalStartTicks, 5, 'interval starts'); array(series.intervalEndTicks, 5, 'interval ends');
  for (let i = 0; i < 5; i++) if (series.intervalStartTicks[i] !== (BigInt(i) * GLOBAL_CLIMATE_DAY_TICKS).toString() || series.intervalEndTicks[i] !== (BigInt(i + 1) * GLOBAL_CLIMATE_DAY_TICKS).toString()) fail('interval bounds');
  for (const [key, min, max] of [['precipitationRateKgM2S', 0, 0.006553], ['upwardLatentHeatFluxWm2', -2420, 2420]]) {
    array(series[key], 90240, key);
    for (const value of series[key]) if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || Object.is(value, -0))) fail(key);
  }
  return series;
}
export function validateGlobalRainfallInputMetadata(value) {
  if (frozen.has(value)) return value;
  keys(value, ['schemaVersion', 'id', 'dataset', 'series', 'mapping'], 'input keys');
  if (value.schemaVersion !== 3 || value.id !== 'noaa-r2-global-daily-rainfall-v1') fail('input identity');
  validateGlobalRainfallDatasetMetadata(value.dataset); validateGlobalClimateSeries(value.series); fixed(value.mapping, GLOBAL_CLIMATE_MAPPING, 'mapping');
  if (deepFrozen(value)) frozen.add(value);
  return value;
}
export function serializeGlobalClimateSeries(series) {
  validateGlobalClimateSeries(series);
  return JSON.stringify([series.layout, series.latitudesDegrees, series.longitudesDegrees, series.intervalStartTicks, series.intervalEndTicks,
    series.precipitationRateKgM2S, series.upwardLatentHeatFluxWm2]);
}
export async function verifyGlobalRainfallSeriesIntegrity(input) {
  validateGlobalRainfallInputMetadata(input);
  if (!globalThis.crypto?.subtle) throw new Error('Global climate source verification requires SHA-256.');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serializeGlobalClimateSeries(input.series)));
  const actual = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  if (actual !== GLOBAL_CLIMATE_SERIES_SHA256) throw new Error('Global climate source-series SHA-256 does not match the pinned source.');
  return input;
}
export function validateGlobalClimateRange(start, end) {
  if (typeof start !== 'bigint' || typeof end !== 'bigint' || start < 0n || end < start || end > GLOBAL_CLIMATE_END_TICKS) throw new RangeError('Global rainfall request is outside the represented source period.');
}
export function globalRainfallRangeIsZero(input, start, end) {
  validateGlobalRainfallInputMetadata(input); validateGlobalClimateRange(start, end);
  if (start === end) return true;
  const values = input.series.precipitationRateKgM2S;
  for (let d = Number(start / GLOBAL_CLIMATE_DAY_TICKS); d < 5 && BigInt(d) * GLOBAL_CLIMATE_DAY_TICKS < end; d++)
    for (let i = d * 18048; i < (d + 1) * 18048; i++) if (values[i] !== null && values[i] !== 0) return false;
  return true;
}
