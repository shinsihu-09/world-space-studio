/** Initial fine-earth density provenance; raw support and model compatibility differ.
 * Neither a conditional mean nor derived porosity is a measured whole-soil state.
 */
const DATASET_ID = 'olm-soildb-korea-bulk-density-area6-v1';
const INPUT_ID = 'olm-density-korea-initial-v1';
const SOURCE_FILE = 'bd.core_iso.11272.2017.g.cm3_m_120m_b0cm..30cm_20200101_20221231_g_epsg.4326_v20250204.tif';
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const invalid = name => { throw new RangeError(`Invalid soil-density source metadata: ${name}.`); };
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
function officialUrl(value, name, hostname, paths) {
  text(value, name, 4096);
  let url;
  try { url = new URL(value); } catch { invalid(name); }
  if (url.protocol !== 'https:' || url.hostname !== hostname || url.username || url.password || url.port || url.hash
    || !paths.includes(url.pathname)) invalid(name);
}
function fixedObject(value, expected, name) {
  keys(value, Object.keys(expected), `${name} keys`);
  for (const [key, expectedValue] of Object.entries(expected)) exact(value[key], expectedValue, `${name}.${key}`);
}

/** JSON-only descriptor; the asset digest identifies sample axes and both supports. */
export function validateSoilDensityDatasetMetadata(value) {
  keys(value, ['schemaVersion', 'id', 'title', 'provider', 'source', 'grid', 'variable', 'aggregation', 'assetSha256'], 'dataset keys');
  exact(value.schemaVersion, 1, 'dataset schemaVersion'); exact(value.id, DATASET_ID, 'dataset id');
  text(value.title, 'title', 160); text(value.provider, 'provider', 160); hash(value.assetSha256, 'asset SHA-256');
  const source = value.source;
  keys(source, ['version', 'recordUrl', 'doi', 'fileUrl', 'fileName', 'license', 'licenseUrl', 'citation', 'retrievedAt', 'recordSha256',
    'headerSha256', 'rangesManifestSha256', 'rangeBytes', 'fileBytes', 'publishedFileMd5', 'periodStart', 'periodEnd', 'temporalMeaning'], 'source keys');
  exact(source.version, 'v20250204', 'source version'); exact(source.fileName, SOURCE_FILE, 'source fileName');
  officialUrl(source.recordUrl, 'recordUrl', 'zenodo.org', ['/records/15471055', '/records/15471055/']);
  officialUrl(source.fileUrl, 'fileUrl', 'zenodo.org', [`/records/15471055/files/${SOURCE_FILE}`, `/api/records/15471055/files/${SOURCE_FILE}/content`]);
  officialUrl(source.licenseUrl, 'licenseUrl', 'creativecommons.org', ['/licenses/by/4.0/', '/licenses/by/4.0']);
  exact(source.doi, '10.5281/zenodo.15471055', 'DOI'); exact(source.license, 'CC-BY-4.0', 'license'); text(source.citation, 'citation', 1024);
  iso(source.retrievedAt, 'retrievedAt');
  for (const key of ['recordSha256', 'headerSha256', 'rangesManifestSha256']) hash(source[key], key);
  exact(source.fileBytes, 13459203176, 'published file byte count');
  if (!Number.isSafeInteger(source.rangeBytes) || source.rangeBytes < 1 || source.rangeBytes > source.fileBytes) invalid('range byte count');
  exact(source.publishedFileMd5, '0ae0e67aa3d5eb0d58aa89ee7c6b1a53', 'published file MD5');
  exact(source.periodStart, '2020-01-01', 'periodStart'); exact(source.periodEnd, '2022-12-31', 'periodEnd');
  exact(source.temporalMeaning, 'recent-period-model-prediction-not-observation-v1', 'temporalMeaning');
  const grid = value.grid;
  const gridExpected = { horizontalCrs: 'EPSG:4326', registration: 'area-aggregate', width: 60, height: 60, sampleSpacingDegrees: 0.1,
    latitudeOrder: 'ascending', longitudeOrder: 'ascending', layout: 'latitude-major-row-major' };
  keys(grid, [...Object.keys(gridExpected), 'bounds'], 'grid keys');
  for (const [key, expected] of Object.entries(gridExpected)) exact(grid[key], expected, `grid.${key}`);
  fixedObject(grid.bounds, { south: 33, north: 39, west: 124, east: 130 }, 'bounds');
  fixedObject(value.variable, { name: 'bd.core_iso.11272.2017.g.cm3', sourceUnit: 'g/cm3', unit: 'kg/m3', sourceScale: 0.01,
    sourceOffset: 0, kgM3PerRawUnit: 10, sourceNoDataValue: 32767, depthTopM: 0, depthBottomM: 0.3, predictionStatistic: 'mean',
    materialSupport: 'dry-fine-earth-lt2mm', missingEncoding: 'null' }, 'variable');
  fixedObject(value.aggregation, { method: 'spherical-pixel-area-conditional-mean-v1', sourceWidth: 360000, sourceHeight: 132000,
    sourcePixelSpacingDegrees: 0.0009999999999998738, normalizedPixelSpacingDegrees: 0.001, sourceWest: -180, sourceNorth: 76,
    sourceStartRow: 37000, sourceStartColumn: 304000, sourceWindowWidth: 6000, sourceWindowHeight: 6000,
    factorLatitude: 100, factorLongitude: 100, geometryNormalization: 'snap-affine-roundoff-to-millidegree-v1',
    sourcePixelAssumption: 'piecewise-constant', weighting: 'sin-latitude-band', noDataPolicy: 'separate-valid-and-compatible-support-v1',
    compatibleDensityMaxKgM3: 2650 }, 'aggregation');
  return value;
}

/** Dry 0.30m fine-earth equivalent layer with assumed grain density, not observed pores. */
export function validateSoilDensityInputMetadata(value) {
  keys(value, ['schemaVersion', 'id', 'dataset', 'initialization'], 'soilMaterialInput keys');
  exact(value.schemaVersion, 1, 'soilMaterialInput schemaVersion'); exact(value.id, INPUT_ID, 'soilMaterialInput id');
  validateSoilDensityDatasetMetadata(value.dataset);
  const initialization = value.initialization;
  const expected = { method: 'conditional-density-spherical-midpoint-v1', samplesPerAxis: 8, soilLayerDepthM: 0.3, solidDensityKgM3: 2650,
    porosityMethod: 'one-minus-bulk-over-assumed-grain-v1', coverage: 'compatible-sample-area-equivalent-layer-v1',
    noDataPolicy: 'leave-uninitialized-v1', unsupportedDensityPolicy: 'preserve-source-exclude-initial-layer-v1',
    sourceReconstruction: 'piecewise-constant-aggregate-cells-v1', modelSurface: 'dem-minus-effective-soil-layer-v1',
    initialWater: 'dry-assumption-not-observation-v1' };
  keys(initialization, [...Object.keys(expected), 'scopeBounds'], 'initialization keys');
  for (const [key, expectedValue] of Object.entries(expected)) exact(initialization[key], expectedValue, `initialization.${key}`);
  fixedObject(initialization.scopeBounds, { south: 33, north: 39, west: 124, east: 130 }, 'scopeBounds');
  return value;
}
