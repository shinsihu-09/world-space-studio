/** Bounded provenance for a native NOAA R2 subset and explicit soil initialization.
 * Reanalysis water content is not a measured soil type, depth or liquid fraction.
 */
const DATASET_ID = 'noaa-ncep-r2-korea-soilwater-20200101-v1';
const INPUT_ID = 'ncep-r2-korea-soilwater-initial-v1';
const PRODUCT_PATH = '/thredds/dodsC/Datasets/ncep.reanalysis2/gaussian_grid/soilw.0-10cm.gauss.2020.nc';
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const invalid = name => { throw new RangeError(`Invalid soil-water source metadata: ${name}.`); };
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
function noaaUrl(value, name, path) {
  text(value, name, 4096);
  let url;
  try { url = new URL(value); } catch { invalid(name); }
  if (url.protocol !== 'https:' || !['psl.noaa.gov', 'www.psl.noaa.gov'].includes(url.hostname)
    || url.username || url.password || url.port || url.hash || url.pathname !== path) invalid(name);
}
function fixedObject(value, expected, name) {
  keys(value, Object.keys(expected), `${name} keys`);
  for (const [key, expectedValue] of Object.entries(expected)) exact(value[key], expectedValue, `${name}.${key}`);
}

/** Dataset descriptor excludes samples; the pinned asset digest identifies axes and values. */
export function validateSoilWaterDatasetMetadata(value) {
  keys(value, ['schemaVersion', 'id', 'title', 'provider', 'source', 'grid', 'variable', 'assetSha256'], 'dataset keys');
  exact(value.schemaVersion, 1, 'dataset schemaVersion'); exact(value.id, DATASET_ID, 'dataset id');
  text(value.title, 'title', 160); text(value.provider, 'provider', 160); hash(value.assetSha256, 'asset SHA-256');
  const source = value.source;
  keys(source, ['version', 'sourceUrl', 'dataUrl', 'requestUrl', 'ddsUrl', 'dasUrl', 'license', 'licenseUrl', 'doi', 'citation', 'retrievedAt',
    'responseSha256', 'ddsSha256', 'dasSha256', 'responseBytes', 'timeCoordinateHours', 'timeUnits', 'intervalStart', 'intervalEnd', 'temporalMeaning'], 'source keys');
  exact(source.version, 'NCEP-DOE-R2', 'source version');
  noaaUrl(source.sourceUrl, 'sourceUrl', '/data/gridded/data.ncep.reanalysis2.html');
  noaaUrl(source.dataUrl, 'dataUrl', PRODUCT_PATH); noaaUrl(source.requestUrl, 'requestUrl', `${PRODUCT_PATH}.ascii`);
  noaaUrl(source.ddsUrl, 'ddsUrl', `${PRODUCT_PATH}.dds`); noaaUrl(source.dasUrl, 'dasUrl', `${PRODUCT_PATH}.das`);
  noaaUrl(source.licenseUrl, 'licenseUrl', '/data/help/index.html');
  exact(source.license, 'US-government-public-domain', 'license'); exact(source.doi, '10.1175/BAMS-83-11-1631', 'DOI');
  text(source.citation, 'citation', 1024); iso(source.retrievedAt, 'retrievedAt');
  for (const key of ['responseSha256', 'ddsSha256', 'dasSha256']) hash(source[key], key);
  if (!Number.isSafeInteger(source.responseBytes) || source.responseBytes < 1 || source.responseBytes > 1024 * 1024) invalid('response byte count');
  exact(source.timeCoordinateHours, 1928472, 'timeCoordinateHours'); exact(source.timeUnits, 'hours since 1800-1-1 00:00:0.0', 'timeUnits');
  iso(source.intervalStart, 'intervalStart'); iso(source.intervalEnd, 'intervalEnd');
  exact(source.intervalStart, '2020-01-01T00:00:00Z', 'intervalStart'); exact(source.intervalEnd, '2020-01-01T06:00:00Z', 'intervalEnd');
  exact(source.temporalMeaning, 'six-hour-forecast-mean-reanalysis-not-live-v1', 'temporalMeaning');
  fixedObject(value.grid, { horizontalCrs: 'EPSG:4326', registration: 'native-gaussian-points', sourceGrid: 'T62-gaussian-94x192',
    width: 5, height: 5, sourceLatitudeStartIndex: 26, sourceLongitudeStartIndex: 66, latitudeOrder: 'descending', longitudeOrder: 'ascending',
    layout: 'latitude-major-row-major', latitudeFirst: 39.047000885009766, latitudeLast: 31.4281005859375,
    longitudeFirst: 123.75, longitudeLast: 131.25, longitudeSpacingDegrees: 1.875 }, 'grid');
  fixedObject(value.variable, { name: 'soilw', sourceUnit: 'fraction', unit: 'm3/m3', depthTopM: 0, depthBottomM: 0.1,
    scaleFactor: 1, addOffset: 0, sourceNoDataValue: -9.969209968386869e36, missingEncoding: 'null',
    numericRepresentation: 'float32-to-float64', phaseMeaning: 'unresolved-water-phase' }, 'variable');
  return value;
}

/** These fixed mapping choices are assumptions of this model, not observed soil properties. */
export function validateSoilWaterInputMetadata(value) {
  keys(value, ['schemaVersion', 'id', 'dataset', 'initialization'], 'soilInput keys');
  exact(value.schemaVersion, 1, 'soilInput schemaVersion'); exact(value.id, INPUT_ID, 'soilInput id');
  validateSoilWaterDatasetMetadata(value.dataset);
  const initialization = value.initialization;
  const expected = { method: 'nearest-gaussian-spherical-midpoint-v1', samplesPerAxis: 8,
    noDataPolicy: 'uninitialized-no-extrapolation-v1', soilLayerDepthM: 0.1, solidDensityKgM3: 2650, porosity: 0.5,
    coverage: 'valid-sample-area-equivalent-layer-v1', modelSurface: 'dem-minus-effective-soil-layer-v1',
    waterInterpretation: 'phase-unresolved-stored-soil-water-v1' };
  keys(initialization, [...Object.keys(expected), 'scopeBounds'], 'initialization keys');
  for (const [key, expectedValue] of Object.entries(expected)) exact(initialization[key], expectedValue, `initialization.${key}`);
  fixedObject(initialization.scopeBounds, { south: 33, north: 39, west: 124, east: 130 }, 'scopeBounds');
  return value;
}
