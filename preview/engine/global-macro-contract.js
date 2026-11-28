import { GLOBAL_INPUT_ID, GLOBAL_SOIL_ASSET, GLOBAL_COVER_ASSET, GLOBAL_LITHOLOGY_ASSET, GLOBAL_CLIMATE_ASSET, GLOBAL_SOIL_RECIPE, GLOBAL_COVER_RECIPE, GLOBAL_INITIAL_COVERAGE, globalExactObject, globalKeys, globalDeepFreeze } from './global-input-contract.js';

const frozen = new WeakSet();
const invalid = name => { throw new RangeError(`Invalid global macro initial input: ${name}.`); };

export const GLOBAL_MACRO_INITIAL_GRID = Object.freeze({
  mode: 'coast-relief-refined-v1', baseLevel: 6, level: 7,
  cellCount: 49152, radiusM: 6371000, soilCoverSamplesPerAxis: 8,
});

export function validateGlobalMacroInitialGrid(value) {
  globalKeys(value, [...Object.keys(GLOBAL_MACRO_INITIAL_GRID), 'partitionSha256'], 'adaptive initial grid');
  for (const [name, expected] of Object.entries(GLOBAL_MACRO_INITIAL_GRID)) {
    if (value[name] !== expected) invalid(`adaptive initial grid ${name}`);
  }
  hash(value.partitionSha256, 'adaptive partition digest');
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
function source(value, asset, name) {
  globalKeys(value, ['id', 'assetSha256', 'manifestSha256'], name);
  if (value.id !== asset.id || value.assetSha256 !== asset.sha256 || value.manifestSha256 !== asset.manifestSha256) invalid(`${name} pinned source`);
  hash(value.assetSha256, `${name} asset digest`); hash(value.manifestSha256, `${name} manifest digest`);
}
function coverage(value, name, cellCount) {
  globalKeys(value, ['sourceCellCount', 'sourceValidCellCount', 'modelCellCount', 'modelCellsWithSupport', 'representedAreaM2', 'modelAreaM2'], `${name} coverage`);
  if (value.sourceCellCount !== 64800 || value.sourceValidCellCount !== GLOBAL_INITIAL_COVERAGE[name].sourceValidCellCount || value.modelCellCount !== cellCount) invalid(`${name} coverage counts`);
  integer(value.modelCellsWithSupport, cellCount, `${name} modeled support count`);
  const area = 4 * Math.PI * 6371000 ** 2;
  finite(value.modelAreaM2, area * (1 + 1e-11), `${name} model area`);
  if (Math.abs(value.modelAreaM2 / area - 1) > 1e-11) invalid(`${name} sphere area`);
  finite(value.representedAreaM2, value.modelAreaM2 * (1 + 1e-12), `${name} represented area`);
  if ((value.modelCellsWithSupport === 0) !== (value.representedAreaM2 === 0)) invalid(`${name} support consistency`);
}
export function validateGlobalMacroInputMetadata(value) {
  if (frozen.has(value)) return value;
  globalKeys(value, ['schemaVersion', 'id', 'extent', 'initialGrid', 'soil', 'vegetation', 'lithology', 'climate'], 'keys');
  if (value.schemaVersion !== 2 || value.id !== GLOBAL_INPUT_ID) invalid('version/id');
  globalExactObject(value.extent, { south: -90, north: 90, west: -180, east: 180, meaning: 'global-extent-with-explicit-source-masks-v1' }, 'extent');
  validateGlobalMacroInitialGrid(value.initialGrid);
  const { cellCount } = value.initialGrid;
  for (const [key, asset, recipe] of [['soil', GLOBAL_SOIL_ASSET, GLOBAL_SOIL_RECIPE], ['vegetation', GLOBAL_COVER_ASSET, GLOBAL_COVER_RECIPE]]) {
    globalKeys(value[key], ['dataset', 'recipe', 'coverage'], key); source(value[key].dataset, asset, key); globalExactObject(value[key].recipe, recipe, `${key} recipe`); coverage(value[key].coverage, key, cellCount);
  }
  globalKeys(value.lithology, ['dataset', 'usage', 'classValues', 'classCounts'], 'lithology');
  globalExactObject(value.lithology.dataset, GLOBAL_LITHOLOGY_ASSET, 'lithology dataset');
  if (value.lithology.usage !== 'native-model-center-reference-only-no-physical-crosswalk-v1') invalid('lithology use');
  const classes = value.lithology.classValues, counts = value.lithology.classCounts;
  denseArray(classes, cellCount, 'native lithology assignments'); denseArray(counts, 17, 'lithology counts');
  const expected = new Array(17).fill(0);
  for (let i = 0; i < cellCount; i++) {
    integer(classes[i], 16, 'native lithology code');
    expected[classes[i]]++;
  }
  for (let i = 0; i < 17; i++) if (counts[i] !== expected[i]) invalid('lithology counts');
  globalKeys(value.climate, ['id', 'assetSha256', 'usage'], 'climate');
  if (value.climate.id !== GLOBAL_CLIMATE_ASSET.id || value.climate.assetSha256 !== GLOBAL_CLIMATE_ASSET.sha256 || value.climate.usage !== 'historical-global-prate-only-signed-lhtfl-diagnostic-v1') invalid('climate source/use');
  hash(value.climate.assetSha256, 'climate digest');
  return value;
}
export function freezeGlobalMacroInputMetadata(value) { validateGlobalMacroInputMetadata(value); globalDeepFreeze(value); frozen.add(value); return value; }
export function createGlobalMacroInputMetadata({soilCoverage, coverCoverage, classValues, climateAssetSha256, adaptiveGrid}) {
  const descriptor = asset => ({id: asset.id, assetSha256: asset.sha256, manifestSha256: asset.manifestSha256});
  const classCounts = new Array(17).fill(0); for (const code of classValues) classCounts[code]++;
  return freezeGlobalMacroInputMetadata({schemaVersion: 2, id: GLOBAL_INPUT_ID, extent: {south: -90, north: 90, west: -180, east: 180, meaning: 'global-extent-with-explicit-source-masks-v1'}, initialGrid: {...adaptiveGrid},
    soil: {dataset: descriptor(GLOBAL_SOIL_ASSET), recipe: {...GLOBAL_SOIL_RECIPE}, coverage: {...soilCoverage}},
    vegetation: {dataset: descriptor(GLOBAL_COVER_ASSET), recipe: {...GLOBAL_COVER_RECIPE}, coverage: {...coverCoverage}},
    lithology: {dataset: {...GLOBAL_LITHOLOGY_ASSET}, usage: 'native-model-center-reference-only-no-physical-crosswalk-v1', classValues: [...classValues], classCounts},
    climate: {id: GLOBAL_CLIMATE_ASSET.id, assetSha256: climateAssetSha256, usage: 'historical-global-prate-only-signed-lhtfl-diagnostic-v1'}});
}
