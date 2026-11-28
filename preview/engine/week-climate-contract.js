/** The actual paired UTC July 1–5 source is a separate bounded profile.
 * Every header/period/hash is pinned; it cannot widen the legacy 24-hour input.
 * Shape checks are synchronous. Async import/checkpoint boundaries verify the
 * separately pinned canonical series before accepting an owned frozen snapshot.
 */
export const WEEK_HOURS = 120;
export const WEEK_END_TICKS = 432000000000n;
export const RAINFALL_WEEK_FORCING_VERSION = 'power-hourly-5day-patch-v1';
export const EVAPORATION_WEEK_FORCING_VERSION = 'power-hourly-rain-evland-5day-patch-v1';
const HOUR_TICKS = 3600000000n;
function freeze(value) {
  if (value && typeof value === 'object') { for (const item of Object.values(value)) freeze(item); Object.freeze(value); }
  return value;
}
export const WEEK_RAINFALL_DATASET = freeze({
  "schemaVersion": 2,
  "id": "nasa-power-yangsan-precip-hourly-20200701-05-v1",
  "title": "양산 POWER 시간별 강수 · 2020-07-01~05 UTC · 120시간",
  "provider": "NASA Langley Research Center POWER / MERRA2",
  "source": {
    "apiVersion": "v2.10.3",
    "model": "MERRA2",
    "requestUrl": "https://power.larc.nasa.gov/api/temporal/hourly/point?parameters=PRECTOTCORR,EVLAND&community=AG&longitude=129&latitude=35.3&start=20200701&end=20200705&format=JSON&time-standard=UTC",
    "documentationUrl": "https://power.larc.nasa.gov/docs/services/api/temporal/hourly/",
    "timeMeaningUrl": "https://power.larc.nasa.gov/docs/faqs/other/",
    "methodologyUrl": "https://power.larc.nasa.gov/docs/methodology/meteorology/",
    "license": "CC-BY-4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
    "citation": "NASA Langley Research Center POWER Project, MERRA2 PRECTOTCORR, POWER Hourly API v2.10.3; accessed 2026-10-23. CC BY4.0 per NASA-managed registry. Actual paired UTC 2020-07-01 through 2020-07-05 hourly response; reformatted and exact signed zero canonicalized for prescribed model forcing. Excludes genuine negative EVLAND in the exploratory longer request; no clipping or repetition.",
    "retrievedAt": "2026-10-23T08:34:13.259094Z",
    "responseSha256": "42c055e64169e5351953b04955453c10d52ab00b040dc75e400ee3d0f65f5ed7",
    "responseBytes": 4802,
    "manifestSha256": "eda23fb7a1796281b185d52cfd8ae304dfbeff53a442ec81af9455ca01d6da62",
    "periodStart": "2020-07-01T00:00:00Z",
    "periodEndExclusive": "2020-07-06T00:00:00Z",
    "timeStandard": "UTC",
    "temporalMeaning": "hour-start-hourly-mean-v1"
  },
  "point": {
    "type": "point-query-of-gridded-average-v1",
    "latitude": 35.3,
    "longitude": 129,
    "reportedElevationM": 188.48,
    "nativeLatitudeSpacingDegrees": 0.5,
    "nativeLongitudeSpacingDegrees": 0.625
  },
  "variable": {
    "name": "PRECTOTCORR",
    "unit": "mm/hour",
    "quantity": "corrected-total-precipitation-v1",
    "sourceFillValue": -999,
    "phase": "undifferentiated-total-precipitation-v1"
  },
  "seriesSha256": "cddb6ab939b9f25480e3a48e4daf68aafd06bb958beeebf11a68d23f65e81ff9",
  "assetSha256": "4a0ee5159c1acf49379be20b48bd892b90f0ddcae9b6cc34d85a4196cf18f9a0"
});

export const WEEK_EVAPORATION_DATASET = freeze({
  "schemaVersion": 2,
  "id": "nasa-power-yangsan-evland-hourly-20200701-05-v1",
  "title": "양산 POWER 시간별 육상 증발산 · 2020-07-01~05 UTC · 120시간",
  "provider": "NASA Langley Research Center POWER / MERRA2",
  "source": {
    "apiVersion": "v2.10.3",
    "model": "MERRA2",
    "requestUrl": "https://power.larc.nasa.gov/api/temporal/hourly/point?parameters=PRECTOTCORR,EVLAND&community=AG&longitude=129&latitude=35.3&start=20200701&end=20200705&format=JSON&time-standard=UTC",
    "documentationUrl": "https://power.larc.nasa.gov/docs/services/api/temporal/hourly/",
    "timeMeaningUrl": "https://power.larc.nasa.gov/docs/faqs/other/",
    "methodologyUrl": "https://power.larc.nasa.gov/docs/methodology/meteorology/",
    "componentDefinitionUrl": "https://gmao.gsfc.nasa.gov/pubs/docs/Bosilovich785.pdf",
    "license": "CC-BY-4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
    "citation": "NASA Langley Research Center POWER Project, MERRA2 EVLAND, POWER Hourly API v2.10.3; accessed 2026-10-23. CC BY4.0 per NASA-managed registry. Actual paired UTC 2020-07-01 through 2020-07-05 hourly response; reformatted and exact signed zero canonicalized for prescribed model forcing. Excludes genuine negative EVLAND in the exploratory longer request; no clipping or repetition.",
    "retrievedAt": "2026-10-23T08:34:13.259094Z",
    "responseSha256": "42c055e64169e5351953b04955453c10d52ab00b040dc75e400ee3d0f65f5ed7",
    "responseBytes": 4802,
    "manifestSha256": "eda23fb7a1796281b185d52cfd8ae304dfbeff53a442ec81af9455ca01d6da62",
    "periodStart": "2020-07-01T00:00:00Z",
    "periodEndExclusive": "2020-07-06T00:00:00Z",
    "timeStandard": "UTC",
    "temporalMeaning": "hour-start-hourly-mean-v1"
  },
  "point": {
    "type": "point-query-of-gridded-land-area-flux-v1",
    "latitude": 35.3,
    "longitude": 129,
    "reportedElevationM": 188.48,
    "nativeLatitudeSpacingDegrees": 0.5,
    "nativeLongitudeSpacingDegrees": 0.625
  },
  "variable": {
    "name": "EVLAND",
    "unit": "mm/hour",
    "quantity": "reanalyzed-land-evaporation-flux-v1",
    "sourceFillValue": -999,
    "components": "transpiration-bare-soil-interception-evaporation-snow-sublimation-v1",
    "areaBasis": "per-unit-land-area-not-land-fraction-weighted-v1",
    "managerHourlyDeclaredUnit": "mm/day",
    "unitPolicy": "response-specific-unit-no-day-conversion-v1",
    "signedZeroPolicy": "canonicalize-exact-signed-zero-only-preserve-raw-v1",
    "canonicalizedSignedZeroHours": [
      15,
      16,
      17,
      18,
      19,
      66,
      67,
      87,
      88,
      89,
      90,
      91,
      92,
      109,
      110,
      111,
      112,
      113,
      114
    ]
  },
  "seriesSha256": "1f9f5bf2018f72c02e7751aec47e11355f12c29d5144fe59aa891ec63ddf043e",
  "assetSha256": "c6f2256bdfb2ed4c1ca94248749f58f14e2294a440ad8dba12f23d0a53894fd6"
});

export const WEEK_RAINFALL_MAPPING = freeze({
  "method": "point-series-uniform-fixed-tile-v1",
  "patchTile": "PZ/7/12/122",
  "radiusM": 6371000,
  "temporalMethod": "piecewise-constant-hourly-mean-v1",
  "modelEpochUtc": "2020-07-01T00:00:00Z",
  "clockOriginTicks": "0",
  "periodEndExclusiveTicks": "432000000000",
  "outsidePatch": "zero-imposed-not-observed-v1",
  "outsideTime": "reject-positive-request-v1",
  "missingPolicy": "reject-missing-source-v1",
  "phase": "all-precipitation-as-liquid-water-v1",
  "initialFieldAlignment": "unmatched-composite-initial-fields-v1"
});

export const WEEK_EVAPORATION_MAPPING = freeze({
  "method": "historical-land-flux-stock-limited-withdrawal-v1",
  "patchTile": "PZ/7/12/122",
  "radiusM": 6371000,
  "temporalMethod": "piecewise-constant-hourly-mean-v1",
  "modelEpochUtc": "2020-07-01T00:00:00Z",
  "clockOriginTicks": "0",
  "periodEndExclusiveTicks": "432000000000",
  "outsidePatch": "zero-imposed-not-observed-v1",
  "outsideTime": "reject-positive-request-v1",
  "missingPolicy": "reject-missing-source-v1",
  "phase": "all-source-components-as-liquid-withdrawal-v1",
  "areaMapping": "land-area-source-uniform-model-patch-no-land-mask-v1",
  "realization": "availability-limited-surface-then-soil-v1",
  "subcellStock": "whole-leaf-well-mixed-availability-v1",
  "initialFieldAlignment": "unmatched-composite-initial-fields-v1"
});

const invalid = name => { throw new RangeError(`Invalid ${name.startsWith('rainfall') ? 'rainfall-input' : 'evaporation-input'} 5-day source metadata: ${name}.`); };
function keys(value, expected, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== 'string')
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))
    || Object.keys(value).sort().join('|') !== [...expected].sort().join('|')) invalid(name);
}
function array(value, count, name) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length !== count
    || Reflect.ownKeys(value).length !== count + 1 || Reflect.ownKeys(value).some(key => typeof key !== 'string')) invalid(name);
  for (let i = 0; i < count; i++) {
    const d = Object.getOwnPropertyDescriptor(value, String(i));
    if (!d?.enumerable || !Object.hasOwn(d, 'value')) invalid(name);
  }
}
function fixed(value, expected, name) {
  if (Array.isArray(expected)) {
    array(value, expected.length, name);
    for (let i = 0; i < expected.length; i++) fixed(value[i], expected[i], `${name}[${i}]`);
  } else if (expected && typeof expected === 'object') {
    keys(value, Object.keys(expected), `${name} keys`);
    for (const key of Object.keys(expected)) fixed(value[key], expected[key], `${name}.${key}`);
  } else if (!Object.is(value, expected)) invalid(name);
}
function series(value, maximum, name) {
  keys(value, ['layout', 'intervalStartTicks', 'intervalEndTicks', 'ratesMmPerHour'], `${name} keys`);
  fixed(value.layout, 'hour-index-ascending-v1', `${name} layout`);
  for (const key of ['intervalStartTicks', 'intervalEndTicks', 'ratesMmPerHour']) array(value[key], WEEK_HOURS, `${name}.${key}`);
  for (let i = 0; i < WEEK_HOURS; i++) {
    fixed(value.intervalStartTicks[i], (BigInt(i) * HOUR_TICKS).toString(), `${name} start ${i}`);
    fixed(value.intervalEndTicks[i], (BigInt(i + 1) * HOUR_TICKS).toString(), `${name} end ${i}`);
    const rate = value.ratesMmPerHour[i];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > maximum || Object.is(rate, -0)) invalid(`${name} rate ${i}`);
  }
}
export function validateWeekRainfallDatasetMetadata(value) {
  fixed(value, WEEK_RAINFALL_DATASET, 'rainfall dataset'); return value;
}
export function validateWeekEvaporationDatasetMetadata(value) {
  fixed(value, WEEK_EVAPORATION_DATASET, 'evaporation dataset'); return value;
}
function input(value, dataset, mapping, id, maximum, name) {
  keys(value, ['schemaVersion', 'id', 'dataset', 'series', 'mapping'], `${name} keys`);
  fixed(value.schemaVersion, 2, `${name} schemaVersion`); fixed(value.id, id, `${name} id`);
  fixed(value.dataset, dataset, `${name} dataset`); fixed(value.mapping, mapping, `${name} mapping`);
  series(value.series, maximum, `${name} series`); return value;
}
export function validateWeekRainfallInputMetadata(value) {
  return input(value, WEEK_RAINFALL_DATASET, WEEK_RAINFALL_MAPPING, 'power-yangsan-hourly-patch-initial-5day-v1', 1000, 'rainfall');
}
export function validateWeekEvaporationInputMetadata(value) {
  return input(value, WEEK_EVAPORATION_DATASET, WEEK_EVAPORATION_MAPPING, 'power-yangsan-hourly-evland-withdrawal-5day-v1', 100, 'evaporation');
}
