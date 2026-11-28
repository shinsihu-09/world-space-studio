/** Bounded provenance for one MOD44B annual VCF window and its initial mapping.
 * Cover, quality support and assumed generic-model meaning remain separate.
 */
const DATASET_ID = 'modis-mod44b-yangsan-cover-2020-v1';
const INPUT_ID = 'mod44b-yangsan-cover-initial-v1';
const GRANULE = 'MOD44B.A2020065.h28v05.061.2022284061803';
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const invalid = name => { throw new RangeError(`Invalid vegetation-input source metadata: ${name}.`); };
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
  let url;
  try { url = new URL(value); } catch { invalid(name); }
  if (url.protocol !== 'https:' || url.hostname !== hostname || url.username || url.password || url.port || url.hash || url.pathname !== path) invalid(name);
  const entries = [...url.searchParams];
  if (entries.length !== Object.keys(query).length || entries.some(([key, value]) => !Object.hasOwn(query, key) || value !== query[key])
    || Object.keys(query).some(key => url.searchParams.getAll(key).length !== 1)) invalid(`${name} query`);
}
function fixedObject(value, expected, name) {
  keys(value, Object.keys(expected), `${name} keys`);
  for (const [key, expectedValue] of Object.entries(expected)) exact(value[key], expectedValue, `${name}.${key}`);
}
function sourceRange(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length !== 2
    || Reflect.ownKeys(value).some(key => typeof key !== 'string') || Reflect.ownKeys(value).sort().join('|') !== '0|1|length') invalid('variable.sourceValidRange');
  for (const [index, expected] of [[0, 0], [1, 100]]) {
    const property = Object.getOwnPropertyDescriptor(value, String(index));
    if (!property?.enumerable || !Object.hasOwn(property, 'value') || !Object.is(property.value, expected)) invalid('variable.sourceValidRange');
  }
}

/** The asset digest identifies all four conditional arrays; metadata contains no samples. */
export function validateVegetationCoverDatasetMetadata(value) {
  keys(value, ['schemaVersion', 'id', 'title', 'provider', 'source', 'grid', 'variable', 'aggregation', 'assetSha256'], 'dataset keys');
  exact(value.schemaVersion, 1, 'dataset schemaVersion'); exact(value.id, DATASET_ID, 'dataset id');
  text(value.title, 'title', 160); text(value.provider, 'provider', 160); hash(value.assetSha256, 'asset SHA-256');
  const source = value.source;
  keys(source, ['product', 'collection', 'productDoi', 'toolDoi', 'productUrl', 'toolUrl', 'nonVegetatedRequestUrl', 'qualityRequestUrl',
    'cmrMetadataUrl', 'producerGranuleId', 'cmrGranuleId', 'cmrCollectionId', 'modisDate', 'processingDate', 'tile', 'periodStart', 'periodEndExclusive',
    'temporalMeaning', 'license', 'licenseUrl', 'citation', 'retrievedAt', 'nonVegetatedSha256', 'qualitySha256', 'cmrSha256', 'manifestSha256', 'wireBytes', 'decodedBytes'], 'source keys');
  exact(source.product, 'MOD44B', 'product'); exact(source.collection, '061', 'collection');
  exact(source.productDoi, '10.5067/MODIS/MOD44B.061', 'product DOI'); exact(source.toolDoi, '10.3334/ORNLDAAC/1600', 'tool DOI');
  officialUrl(source.productUrl, 'productUrl', 'doi.org', '/10.5067/MODIS/MOD44B.061');
  officialUrl(source.toolUrl, 'toolUrl', 'modis.ornl.gov', '/data/modis_webservice.html');
  const subsetQuery = { latitude: '35.3', longitude: '129', startDate: 'A2020065', endDate: 'A2020065', kmAboveBelow: '100', kmLeftRight: '100' };
  officialUrl(source.nonVegetatedRequestUrl, 'nonVegetatedRequestUrl', 'modis.ornl.gov', '/rst/api/v1/MOD44B/subset', { ...subsetQuery, band: 'Percent_NonVegetated' });
  officialUrl(source.qualityRequestUrl, 'qualityRequestUrl', 'modis.ornl.gov', '/rst/api/v1/MOD44B/subset', { ...subsetQuery, band: 'Quality' });
  officialUrl(source.cmrMetadataUrl, 'cmrMetadataUrl', 'cmr.earthdata.nasa.gov', '/search/granules.json', {
    short_name: 'MOD44B', version: '061', temporal: '2020-03-05T00:00:00Z,2020-03-06T00:00:00Z',
    bounding_box: '128.99,35.29,129.01,35.31', page_size: '2' });
  exact(source.producerGranuleId, GRANULE, 'producer granule'); exact(source.cmrGranuleId, 'G2655441064-LPCLOUD', 'CMR granule');
  exact(source.cmrCollectionId, 'C2565805839-LPCLOUD', 'CMR collection'); exact(source.modisDate, 'A2020065', 'MODIS date');
  exact(source.processingDate, '2022284061803', 'processing date'); exact(source.tile, 'h28v05', 'tile');
  iso(source.periodStart, 'periodStart'); iso(source.periodEndExclusive, 'periodEndExclusive');
  exact(source.periodStart, '2020-03-05T00:00:00Z', 'periodStart'); exact(source.periodEndExclusive, '2021-03-06T00:00:00Z', 'periodEndExclusive');
  exact(source.temporalMeaning, 'annual-vcf-estimate-not-instant-observation-v1', 'temporalMeaning');
  exact(source.license, 'NASA-LP-DAAC-unrestricted-use', 'license');
  officialUrl(source.licenseUrl, 'licenseUrl', 'www.usgs.gov', '/centers/eros/science/usgs-eros-archive-data-use-and-citation');
  text(source.citation, 'citation', 1536); iso(source.retrievedAt, 'retrievedAt');
  for (const key of ['nonVegetatedSha256', 'qualitySha256', 'cmrSha256', 'manifestSha256']) hash(source[key], key);
  if (!Number.isSafeInteger(source.wireBytes) || source.wireBytes < 1 || source.wireBytes > 32 * 1048576) invalid('wire byte count');
  if (!Number.isSafeInteger(source.decodedBytes) || source.decodedBytes < 1 || source.decodedBytes > 48 * 1048576) invalid('decoded byte count');
  fixedObject(value.grid, { projection: 'MODIS-Sinusoidal', projectionRadiusM: 6371007.181, centralMeridianDegrees: 0,
    falseEastingM: 0, falseNorthingM: 0, sourceXMinM: 11614091.56, sourceYMinM: 3832291.10, sourceCellSizeM: 231.656358264,
    sourceWidth: 801, sourceHeight: 801, width: 51, height: 51, layout: 'north-to-south-row-major', registration: 'area-aggregate',
    unit: 'm', nativeWindowDefinition: 'api-lower-left-corner-affine-v1' }, 'grid');
  const variable = value.variable;
  const variableExpected = { name: 'fractional-tree-and-nontree-cover', sourceBand: 'Percent_NonVegetated', sourceUnit: 'percent', unit: 'fraction',
    conversion: 'one-minus-percent-divided-by100-v1', sourceWaterValue: 200, sourceFillValue: 253, qualityBand: 'Quality',
    qualityZeroMeaning: 'no-poor-input-composite-bits-set-v1', missingEncoding: 'null', quantityMeaning: 'annual-vcf-tree-plus-nontree-projected-cover-v1' };
  keys(variable, [...Object.keys(variableExpected), 'sourceValidRange'], 'variable keys');
  for (const [key, expected] of Object.entries(variableExpected)) exact(variable[key], expected, `variable.${key}`);
  sourceRange(variable.sourceValidRange);
  fixedObject(value.aggregation, { method: 'equal-area-native-block-conditional-mean-v1', factorX: 16, factorY: 16,
    partialEdges: 'retain-last-native-row-and-column-v1', sourcePixelAssumption: 'piecewise-constant',
    noDataPolicy: 'separate-valid-and-quality-zero-support-v1', goodQualityValue: 0 }, 'aggregation');
  return value;
}

/** Initial cover is a generic test-model mapping; no soil, water or biology is inferred. */
export function validateVegetationInputMetadata(value) {
  keys(value, ['schemaVersion', 'id', 'dataset', 'initialization'], 'vegetationInput keys');
  exact(value.schemaVersion, 1, 'vegetationInput schemaVersion'); exact(value.id, INPUT_ID, 'vegetationInput id');
  validateVegetationCoverDatasetMetadata(value.dataset);
  fixedObject(value.initialization, { method: 'quality-fraction-spherical-midpoint-v1', samplesPerAxis: 8,
    scope: 'returned-native-projected-window-v1', sourceReconstruction: 'piecewise-constant-native-aggregate-cells-v1',
    coverage: 'quality-support-whole-cell-average-v1', noDataPolicy: 'leave-uninitialized-zero-not-observed-bare-v1',
    modelQuantity: 'fractional-projected-cover-v1', mappingAssumption: 'vcf-cover-as-generic-model-cover-v1',
    initialWater: 'dry-assumption-not-observation-v1', initialSoil: 'uninitialized-no-observed-soil-v1',
    growthAndMaterialResponse: 'test-laws-disabled-at-initialization-v1' }, 'initialization');
  return value;
}
