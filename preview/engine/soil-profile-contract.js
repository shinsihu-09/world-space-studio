/** Initial native-prefix column moments describe source initialization history.
 * The represented column is a lumped mixture, not current live stratigraphy.
 */
const DATASET_ID = 'olm-yangsan-three-depth-column-v1';
const INPUT_ID = 'olm-profile-yangsan-initial-v1';
const SOURCE_LAYERS = [
  { top: 0, bottom: 0.3, interval: '0cm..30cm', record: 15471055, bytes: 13459203176, md5: '0ae0e67aa3d5eb0d58aa89ee7c6b1a53' },
  { top: 0.3, bottom: 0.6, interval: '30cm..60cm', record: 15471059, bytes: 13924296255, md5: '5df1bbd3a66e20bd7de87b96a7091630' },
  { top: 0.6, bottom: 1, interval: '60cm..100cm', record: 15471063, bytes: 14376670421, md5: '42963cc0cbade8bf6d695197c18b6731' },
];
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const invalid = name => { throw new RangeError(`Invalid soil-profile source metadata: ${name}.`); };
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
function fixedObject(value, expected, name) {
  keys(value, Object.keys(expected), `${name} keys`);
  for (const [key, expectedValue] of Object.entries(expected)) exact(value[key], expectedValue, `${name}.${key}`);
}
function iso(value, name) {
  text(value, name, 45);
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(?:Z|\+00:00)$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) invalid(name);
  const normalized = new Date(value).toISOString();
  if (normalized.slice(0, 19) !== match[1] || normalized.slice(20, 23) !== (match[2] ?? '').padEnd(3, '0').slice(0, 3)) invalid(name);
}
function layers(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length !== 3
    || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !['0', '1', '2', 'length'].includes(key))
    || [0, 1, 2].some(index => {
      const d = Object.getOwnPropertyDescriptor(value, String(index));
      return !d || !d.enumerable || !Object.hasOwn(d, 'value');
    })) invalid('source datasets dense JSON array');
  for (let i = 0; i < 3; i++) {
    const source = value[i], expected = SOURCE_LAYERS[i];
    keys(source, ['depthTopM', 'depthBottomM', 'recordUrl', 'doi', 'fileUrl', 'fileName', 'recordSha256', 'headerSha256', 'fileBytes', 'publishedFileMd5'], `source datasets[${i}] keys`);
    const filename = `bd.core_iso.11272.2017.g.cm3_m_120m_b${expected.interval}_20200101_20221231_g_epsg.4326_v20250204.tif`;
    exact(source.depthTopM, expected.top, `source datasets[${i}] depthTopM`);
    exact(source.depthBottomM, expected.bottom, `source datasets[${i}] depthBottomM`);
    exact(source.recordUrl, `https://zenodo.org/records/${expected.record}`, `source datasets[${i}] recordUrl`);
    exact(source.doi, `10.5281/zenodo.${expected.record}`, `source datasets[${i}] DOI`);
    exact(source.fileUrl, `https://zenodo.org/records/${expected.record}/files/${filename}`, `source datasets[${i}] fileUrl`);
    exact(source.fileName, filename, `source datasets[${i}] fileName`);
    hash(source.recordSha256, `source datasets[${i}] record SHA-256`);
    hash(source.headerSha256, `source datasets[${i}] header SHA-256`);
    exact(source.fileBytes, expected.bytes, `source datasets[${i}] published byte count`);
    exact(source.publishedFileMd5, expected.md5, `source datasets[${i}] published MD5 metadata`);
  }
}

/** JSON-only sample descriptor; its SHA identifies the independently parsed asset. */
export function validateSoilProfileDatasetMetadata(value) {
  keys(value, ['schemaVersion', 'id', 'title', 'provider', 'source', 'grid', 'variable', 'aggregation', 'assetSha256'], 'dataset keys');
  exact(value.schemaVersion, 1, 'dataset schemaVersion'); exact(value.id, DATASET_ID, 'dataset id');
  text(value.title, 'title', 160); text(value.provider, 'provider', 160); hash(value.assetSha256, 'asset SHA-256');
  const source = value.source;
  keys(source, ['version', 'periodStart', 'periodEnd', 'temporalMeaning', 'license', 'licenseUrl', 'citation', 'retrievedAt', 'rangesManifestSha256', 'rangeBytes', 'datasets'], 'source keys');
  exact(source.version, 'v20250204', 'source version');
  exact(source.periodStart, '2020-01-01', 'source periodStart'); exact(source.periodEnd, '2022-12-31', 'source periodEnd');
  exact(source.temporalMeaning, 'recent-period-model-prediction-not-observation-v1', 'source temporalMeaning');
  exact(source.license, 'CC-BY-4.0', 'source license'); exact(source.licenseUrl, 'https://creativecommons.org/licenses/by/4.0/', 'source licenseUrl');
  text(source.citation, 'citation', 1024); iso(source.retrievedAt, 'retrievedAt'); hash(source.rangesManifestSha256, 'ranges manifest SHA-256');
  if (!Number.isSafeInteger(source.rangeBytes) || source.rangeBytes < 1 || source.rangeBytes > 16 * 1024 * 1024) invalid('source range byte count');
  layers(source.datasets);
  const gridExpected = { horizontalCrs: 'EPSG:4326', registration: 'area-aggregate', width: 20, height: 20, sampleSpacingDegrees: 0.01,
    latitudeOrder: 'ascending', longitudeOrder: 'ascending', layout: 'latitude-major-row-major' };
  keys(value.grid, [...Object.keys(gridExpected), 'bounds'], 'grid keys');
  for (const [key, expected] of Object.entries(gridExpected)) exact(value.grid[key], expected, `grid.${key}`);
  fixedObject(value.grid.bounds, { south: 35.2, north: 35.4, west: 128.9, east: 129.1 }, 'bounds');
  fixedObject(value.variable, { name: 'bd.core_iso.11272.2017.g.cm3', sourceUnit: 'g/cm3', unit: 'kg/m3', sourceScale: 0.01,
    sourceOffset: 0, kgM3PerRawUnit: 10, sourceNoDataValue: 32767, predictionStatistic: 'mean',
    materialSupport: 'dry-fine-earth-lt2mm', missingEncoding: 'null' }, 'variable');
  fixedObject(value.aggregation, { method: 'native-prefix-column-spherical-area-v1', sourceWidth: 360000, sourceHeight: 132000,
    sourcePixelSpacingDegrees: 0.0009999999999998738, normalizedPixelSpacingDegrees: 0.001, sourceWest: -180, sourceNorth: 76,
    sourceStartRow: 40600, sourceStartColumn: 308900, sourceWindowWidth: 200, sourceWindowHeight: 200,
    factorLatitude: 10, factorLongitude: 10, geometryNormalization: 'snap-affine-roundoff-to-millidegree-v1',
    sourcePixelAssumption: 'piecewise-constant', weighting: 'sin-latitude-band', compatibleDensityMaxKgM3: 2650,
    columnPolicy: 'contiguous-compatible-native-prefix-v1', modelMaxDepthM: 1 }, 'aggregation');
  return value;
}

/** Initial moments map into one mobile mass/pore column with an assumed grain density. */
export function validateSoilProfileInputMetadata(value) {
  keys(value, ['schemaVersion', 'id', 'dataset', 'mapping'], 'soilProfileInput keys');
  exact(value.schemaVersion, 1, 'soilProfileInput schemaVersion'); exact(value.id, INPUT_ID, 'soilProfileInput id');
  validateSoilProfileDatasetMetadata(value.dataset);
  fixedObject(value.mapping, { method: 'whole-cell-profile-moment-midpoint-v1', samplesPerAxis: 8, solidDensityKgM3: 2650,
    maxRepresentedDepthM: 1, spatialMethod: 'piecewise-constant-native-prefix-aggregate-v1',
    columnPolicy: 'contiguous-compatible-native-prefix-v1', modelQuantity: 'initial-lumped-mobile-column-not-live-stratigraphy-v1',
    modelSurface: 'dem-minus-represented-equivalent-column-v1', porosityMethod: 'pore-over-pore-plus-solid-volume-v1',
    initialWater: 'dry-assumption-not-observation-v1', noDataPolicy: 'leave-uninitialized-v1',
    grainAndCoarseFragments: 'assumed-grain-2650-ignore-coarse-fragments-v1' }, 'mapping');
  return value;
}
