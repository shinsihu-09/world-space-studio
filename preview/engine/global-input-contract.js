/** Bounded global initial recipe. Native geology remains a reference only. */
export const GLOBAL_INPUT_ID = 'global-soil-cover-climate-initial-world-v1';
export const GLOBAL_SOIL_ASSET = Object.freeze({ id: 'isric-soilgrids2-global-soil-1deg-v1', path: './data/soilgrids2-global-soil-1deg.json', bytes: 2034167, sha256: '49e89440c45f409480bb443f29bc09833fbe2a6a8b108c0b8615dd4a258a5a52', manifestPath: './data/global-soil-source-manifest.json', manifestSha256: '408fdec974af18e89e9c4ca165a4ac081a1314c943593da317e1123f1f6802eb' });
export const GLOBAL_COVER_ASSET = Object.freeze({ id: 'nasa-gldas-noah-global-greenness-climatology-1deg-v1', path: './data/gldas-global-cover-climatology-1deg.json', bytes: 676047, sha256: 'eb3762a982e3676a06ea45b1c675d580b4c44662157d2eb12cbc24e011822939', manifestPath: './data/global-cover-source-manifest.json', manifestSha256: 'b9f99f9f968cdf75778c9526e79b323d9a315c7e4b6a92701e66ce601c1b708c' });
export const GLOBAL_CLIMATE_ASSET = Object.freeze({ id: 'noaa-ncep-r2-global-daily-20200701-05-v1', path: './data/global-climate-noaa-r2-20200701-05.json', bytes: 2864383, sha256: '7f6256a7d304cb1a82699903e1aff0ae326999a6eeacd8f0656ff607f1a007dc' });
export const GLOBAL_LITHOLOGY_ASSET = Object.freeze({ id: 'glim-v1-0p5-global-reference-v1', assetSha256: '1634fead7ec7332413b4e1a832ae0bb2534624bc932ac211b9fbf82ad359e65c' });
export const GLOBAL_INITIAL_GRID = Object.freeze({ level: 4, cellCount: 1536, radiusM: 6371000, soilCoverSamplesPerAxis: 8 });
export const GLOBAL_SOURCE_GRID = Object.freeze({ width: 360, height: 180, lonStart: -179.5, latStart: -89.5, lonStep: 1, latStep: 1, order: 'south-to-north' });
export const GLOBAL_SOIL_RECIPE = Object.freeze({ method: 'three-layer-all-valid-thickness-weighted-bulk-density-v1', depthTopM: 0, depthBottomM: 0.3, particleDensityKgM3: 2650, porosity: 'one-minus-bulk-over-assumed-particle-density-v1', moisture: 'initially-dry-assumption-v1', missing: 'zero-represented-depth-without-renormalization-v1', modelSurface: 'dem-minus-equivalent-represented-soil-depth-v1', sampling: 'nearest-native-cell-cube-sphere-midpoint-area-weighted-v1', interpretation: 'initial-lumped-mobile-soil-not-bedrock-depth-or-live-stratigraphy-v1' });
export const GLOBAL_COVER_RECIPE = Object.freeze({ method: 'july-avhrr-1985-1989-monthly-greenness-climatology-proxy-v1', target: 'vegetationCover', missing: 'zero-only-on-unsupported-sample-weight-v1', sampling: 'nearest-native-cell-cube-sphere-midpoint-area-weighted-v1', interpretation: 'canopy-greenness-proxy-not-current-observed-land-cover-v1' });
export const GLOBAL_LITHOLOGY_CLASSES = Object.freeze([0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,3,0,0,0,0,0,0,0,0,0,0,0,1,0,1,3,1,13,0,0,0,0,0,0,0,0,0,8,0,0,1,8,1,8,0,0,0,0,0,0,0,0,0,1,0,8,11,8,1,1,0,0,0,0,0,0,0,0,8,1,0,1,1,8,8,1,0,0,0,0,0,0,0,0,8,1,0,1,8,1,1,1,0,0,0,0,0,0,0,0,0,1,6,1,8,8,8,1,8,0,0,0,0,0,0,0,0,0,6,2,2,1,8,1,3,8,8,8,0,0,0,0,0,0,0,6,1,3,1,1,1,3,1,1,0,0,0,0,0,0,8,0,8,1,1,8,3,1,3,1,0,0,0,0,0,0,8,8,8,1,1,2,3,5,3,3,0,0,0,0,0,0,3,5,3,1,0,0,0,3,3,0,0,0,0,0,0,0,5,5,0,0,0,0,0,0,5,0,0,0,0,0,0,0,5,5,10,3,8,0,0,0,5,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,1,0,0,0,0,0,0,0,0,0,5,0,0,0,0,1,1,3,0,0,0,0,0,0,0,0,0,0,0,0,3,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,1,3,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,2,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,6,6,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,8,6,2,8,9,10,9,6,6,5,1,11,1,7,0,0,13,1,5,1,4,3,6,8,9,5,5,11,5,8,0,0,12,9,7,7,6,5,5,5,5,5,5,5,0,1,0,0,0,12,9,8,6,6,5,5,6,5,5,5,5,0,0,0,0,0,5,3,6,2,5,3,5,5,3,3,5,3,0,0,0,0,3,5,6,3,3,0,1,11,5,5,1,3,0,0,0,10,5,12,0,0,0,0,8,0,8,0,9,6,0,0,0,0,10,0,0,0,0,5,0,0,8,0,1,5,0,0,0,0,8,0,0,0,0,8,0,0,0,0,3,0,0,0,0,5,3,3,0,0,0,16,16,0,0,0,0,0,0,0,0,0,3,5,0,0,8,0,16,0,0,0,0,0,0,0,0,0,5,5,9,8,0,8,0,0,0,0,0,0,0,0,0,0,10,3,3,9,0,8,0,0,0,0,0,0,0,0,0,0,5,3,3,9,5,9,8,0,0,0,0,0,0,0,0,0,2,3,3,9,5,9,0,0,0,0,0,0,0,0,0,12,9,3,1,3,11,9,3,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,8,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,16,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,16,16,16,16,0,0,0,0,0,0,0,0,0,0,5,9,16,16,16,8,0,0,0,0,0,3,0,0,0,0,16,16,16,16,16,0,0,0,0,0,0,0,0,0,0,0,0,16,16,16,16,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,8,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,8,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,10,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,5,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,3,0,0,0,0,0,1,5,0,0,8,0,0,0,0,0,0,0,0,0,0,0,6,3,6,3,5,1,0,0,5,1,1,0,0,0,7,6,6,6,9,5,1,1,5,6,1,1,1,0,3,0,3,9,1,8,15,6,5,5,5,1,1,0,5,0,0,0,9,6,1,1,5,1,1,8,1,1,6,6,14,0,7,0,0,9,5,9,5,12,5,6,5,1,6,10,1,0,0,0,0,7,0,0,0,0,0,0,0,0,0,0,0,0,0,8,1,1,8,0,0,0,0,0,0,0,0,0,0,0,2,3,3,1,0,0,0,0,0,0,0,0,0,0,0,8,3,3,1,1,0,0,0,0,0,0,0,0,0,0,0,5,3,3,1,5,0,0,0,0,0,0,0,0,0,0,0,6,1,3,9,5,0,0,0,0,0,0,0,0,0,0,0,5,9,3,9,3,5,0,0,0,0,0,0,0,0,0,0,3,3,1,1,1,1,9,0,0,0,0,0,0,0,0,0,0,0,8,3,9,3,0,0,0,0,0,0,0,0,0,0,0,0,0,1,5,10,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,6,9,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,7,2,0,0,0,0,0,0,0,0,0,0,5,3,3,1,3,7,0,0,0,0,0,0,0,0,0,0,3,5,1,1,12,3,1,0,0,0,0,0,0,0,0,3,11,3,6,3,3,1,5,0,0,0]);
export const GLOBAL_INITIAL_COVERAGE = Object.freeze({soil: Object.freeze({"sourceCellCount":64800,"sourceValidCellCount":14044,"modelCellCount":1536,"modelCellsWithSupport":618,"representedAreaM2":127254454852010.61,"modelAreaM2":510064471909788.3}), vegetation: Object.freeze({"sourceCellCount":64800,"sourceValidCellCount":15325,"modelCellCount":1536,"modelCellsWithSupport":611,"representedAreaM2":133894191341595.94,"modelAreaM2":510064471909788.3})});
const frozen = new WeakSet();
const invalid = name => { throw new RangeError(`Invalid global input metadata: ${name}.`); };
export function globalKeys(value, expected, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== 'string')
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))
    || Object.keys(value).sort().join('|') !== [...expected].sort().join('|')) invalid(name);
}
export function globalExactObject(value, expected, name) {
  globalKeys(value, Object.keys(expected), name);
  for (const [key, item] of Object.entries(expected)) if (!Object.is(value[key], item)) invalid(`${name}.${key}`);
}
function denseArray(value, count, name) {
  if (!Array.isArray(value) || value.length !== count || Reflect.ownKeys(value).length !== count + 1) invalid(name);
  for (let i = 0; i < count; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) invalid(name);
  }
}
function hash(value, name) { if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) invalid(name); }
function integer(value, max, name) { if (!Number.isSafeInteger(value) || value < 0 || value > max || Object.is(value, -0)) invalid(name); }
function finite(value, max, name) { if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max || Object.is(value, -0)) invalid(name); }
export function globalDeepFreeze(value) {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) globalDeepFreeze(child); if (!Object.isFrozen(value)) Object.freeze(value); }
  return value;
}
function source(value, asset, name) {
  globalKeys(value, ['id', 'assetSha256', 'manifestSha256'], name);
  if (value.id !== asset.id || value.assetSha256 !== asset.sha256 || value.manifestSha256 !== asset.manifestSha256) invalid(`${name} pinned source`);
  hash(value.assetSha256, `${name} asset digest`); hash(value.manifestSha256, `${name} manifest digest`);
}
function coverage(value, name) {
  globalExactObject(value, GLOBAL_INITIAL_COVERAGE[name], `${name} fixed initial coverage`);
  globalKeys(value, ['sourceCellCount', 'sourceValidCellCount', 'modelCellCount', 'modelCellsWithSupport', 'representedAreaM2', 'modelAreaM2'], `${name} coverage`);
  if (value.sourceCellCount !== 64800 || value.modelCellCount !== 1536) invalid(`${name} coverage counts`);
  integer(value.sourceValidCellCount, 64800, `${name} source valid count`); integer(value.modelCellsWithSupport, 1536, `${name} modeled support count`);
  const area = 4 * Math.PI * 6371000 ** 2;
  finite(value.modelAreaM2, area * (1 + 1e-11), `${name} model area`);
  if (Math.abs(value.modelAreaM2 / area - 1) > 1e-11) invalid(`${name} sphere area`);
  finite(value.representedAreaM2, value.modelAreaM2 * (1 + 1e-12), `${name} represented area`);
  if ((value.modelCellsWithSupport === 0) !== (value.representedAreaM2 === 0)) invalid(`${name} support consistency`);
}
export function validateGlobalInputMetadata(value) {
  if (frozen.has(value)) return value;
  globalKeys(value, ['schemaVersion', 'id', 'extent', 'initialGrid', 'soil', 'vegetation', 'lithology', 'climate'], 'keys');
  if (value.schemaVersion !== 1 || value.id !== GLOBAL_INPUT_ID) invalid('version/id');
  globalExactObject(value.extent, { south: -90, north: 90, west: -180, east: 180, meaning: 'global-extent-with-explicit-source-masks-v1' }, 'extent');
  globalExactObject(value.initialGrid, GLOBAL_INITIAL_GRID, 'initialGrid');
  for (const [key, asset, recipe] of [['soil', GLOBAL_SOIL_ASSET, GLOBAL_SOIL_RECIPE], ['vegetation', GLOBAL_COVER_ASSET, GLOBAL_COVER_RECIPE]]) {
    globalKeys(value[key], ['dataset', 'recipe', 'coverage'], key); source(value[key].dataset, asset, key); globalExactObject(value[key].recipe, recipe, `${key} recipe`); coverage(value[key].coverage, key);
  }
  globalKeys(value.lithology, ['dataset', 'usage', 'classValues', 'classCounts'], 'lithology');
  globalExactObject(value.lithology.dataset, GLOBAL_LITHOLOGY_ASSET, 'lithology dataset');
  if (value.lithology.usage !== 'native-model-center-reference-only-no-physical-crosswalk-v1') invalid('lithology use');
  const classes = value.lithology.classValues, counts = value.lithology.classCounts;
  denseArray(classes, 1536, 'native lithology assignments'); denseArray(counts, 17, 'lithology counts');
  for (let i = 0; i < 1536; i++) if (classes[i] !== GLOBAL_LITHOLOGY_CLASSES[i]) invalid('native lithology assignments');
  const expected = new Array(17).fill(0); for (const item of classes) expected[item]++;
  for (let i = 0; i < 17; i++) if (counts[i] !== expected[i]) invalid('lithology counts');
  globalKeys(value.climate, ['id', 'assetSha256', 'usage'], 'climate');
  if (value.climate.id !== GLOBAL_CLIMATE_ASSET.id || value.climate.assetSha256 !== GLOBAL_CLIMATE_ASSET.sha256 || value.climate.usage !== 'historical-global-prate-only-signed-lhtfl-diagnostic-v1') invalid('climate source/use');
  hash(value.climate.assetSha256, 'climate digest');
  return value;
}
export function freezeGlobalInputMetadata(value) { validateGlobalInputMetadata(value); globalDeepFreeze(value); frozen.add(value); return value; }
export function createGlobalInputMetadata({soilCoverage, coverCoverage, classValues, climateAssetSha256}) {
  const descriptor = asset => ({id: asset.id, assetSha256: asset.sha256, manifestSha256: asset.manifestSha256});
  const classCounts = new Array(17).fill(0); for (const code of classValues) classCounts[code]++;
  return freezeGlobalInputMetadata({schemaVersion: 1, id: GLOBAL_INPUT_ID, extent: {south: -90, north: 90, west: -180, east: 180, meaning: 'global-extent-with-explicit-source-masks-v1'}, initialGrid: {...GLOBAL_INITIAL_GRID},
    soil: {dataset: descriptor(GLOBAL_SOIL_ASSET), recipe: {...GLOBAL_SOIL_RECIPE}, coverage: {...soilCoverage}},
    vegetation: {dataset: descriptor(GLOBAL_COVER_ASSET), recipe: {...GLOBAL_COVER_RECIPE}, coverage: {...coverCoverage}},
    lithology: {dataset: {...GLOBAL_LITHOLOGY_ASSET}, usage: 'native-model-center-reference-only-no-physical-crosswalk-v1', classValues: [...classValues], classCounts},
    climate: {id: GLOBAL_CLIMATE_ASSET.id, assetSha256: climateAssetSha256, usage: 'historical-global-prate-only-signed-lhtfl-diagnostic-v1'}});
}
