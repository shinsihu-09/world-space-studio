import { RAINFALL_WEEK_FORCING_VERSION, EVAPORATION_WEEK_FORCING_VERSION } from './week-climate-contract.js';
/** Immutable, bounded source records for explicitly imported initial surface data.
 * This is metadata validation, not validation of observed geographic accuracy.
 */
import { SIMULATION_PROVENANCE } from './simulation-contract.js';
import { validateSoilWaterInputMetadata } from './soil-water-contract.js';
import { validateSoilDensityInputMetadata } from './soil-density-contract.js';
import { validateVegetationInputMetadata } from './vegetation-input-contract.js';
import { validateCompositeInputMetadata } from './composite-input-contract.js';
import { RAINFALL_FORCING_VERSION, validateRainfallInputMetadata } from './rainfall-input-contract.js';
import { EVAPORATION_FORCING_VERSION, validateEvaporationInputMetadata } from './evaporation-input-contract.js';
import { validateLithologyDensityInputMetadata } from './lithology-density-contract.js';
import { validateCommonInputMetadata } from './common-input-contract.js';
import { validateGlobalInputMetadata, freezeGlobalInputMetadata } from './global-input-contract.js';
import { validateGlobalMacroInputMetadata, freezeGlobalMacroInputMetadata, validateGlobalMacroInitialGrid, GLOBAL_MACRO_INITIAL_GRID } from './global-macro-contract.js';
import { GLOBAL_RAINFALL_FORCING_VERSION } from './global-climate-contract.js';

export const GEOGRAPHIC_INITIAL_TERRAIN_VERSION = 'geographic-initial-surface-v1';
const CATALOG_ID = 'noaa-etopo2022-v1-60s-stride60';
const REGIONAL_ID = 'noaa-etopo2022-v1-60s-korea-area5';
const COMPOSITE_ID = 'noaa-etopo2022-global-korea-area5-v1';
const EARTH_RADIUS_M = 6371000;
// Only this module's fully validated/deep-frozen records are eligible. Mutable
// clones are always scanned; immutable source strings are not reparsed per step.
const validatedFrozenTerrain = new WeakSet();
const validatedFrozenRegional = new WeakSet();
const validatedFrozenProvenance = new WeakSet();
const has = (value, key) => Object.hasOwn(value, key);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const ownValue = (value, key) => value !== null && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
const invalid = name => { throw new RangeError(`Invalid geographic source metadata: ${name}.`); };
function keys(value, expected, name) {
  if (!plain(value) || Reflect.ownKeys(value).some(key => typeof key !== 'string')
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(descriptor => !descriptor.enumerable || !Object.hasOwn(descriptor, 'value'))
    || Object.keys(value).sort().join('|') !== [...expected].sort().join('|')) invalid(name);
}
function text(value, name, maximum = 1024) {
  if (typeof value !== 'string' || value.length < 1 || value.length > maximum || value.trim() !== value || /[\u0000-\u001f\u007f]/u.test(value)) invalid(name);
}
function https(value, name) {
  text(value, name, 4096);
  let parsed;
  try { parsed = new URL(value); } catch { invalid(name); }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) invalid(name);
}
function hash(value, name) { if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) invalid(name); }
function iso(value, name) {
  text(value, name, 40);
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) invalid(name);
  const normalized = new Date(value).toISOString();
  if (normalized.slice(0, 19) !== match[1] || normalized.slice(20, 23) !== (match[2] ?? '').padEnd(3, '0').slice(0, 3)) invalid(name);
}
function exact(value, expected, name) { if (!Object.is(value, expected)) invalid(name); }
function finite(value, name) { if (typeof value !== 'number' || !Number.isFinite(value)) invalid(name); }

function validateSource(source) {
  keys(source, ['version', 'product', 'sourceUrl', 'requestUrl', 'metadataUrl', 'dapMetadataUrl', 'userGuideUrl', 'doi', 'license', 'licenseUrl', 'retrievedAt', 'responseSha256', 'metadataSha256', 'dapMetadataSha256', 'responseBytes', 'temporalMeaning'], 'source keys');
  exact(source.version, '2022-v1', 'source version'); exact(source.product, 'surface', 'source product');
  for (const key of ['sourceUrl', 'requestUrl', 'metadataUrl', 'dapMetadataUrl', 'userGuideUrl', 'licenseUrl']) https(source[key], `source.${key}`);
  text(source.doi, 'source.doi', 256);
  if (!/^(?:https:\/\/doi\.org\/)?10\.\d{4,9}\/[^\s]+$/.test(source.doi)) invalid('source.doi');
  exact(source.license, 'CC0-1.0', 'license'); iso(source.retrievedAt, 'retrievedAt');
  hash(source.responseSha256, 'response SHA-256'); hash(source.metadataSha256, 'metadata SHA-256'); hash(source.dapMetadataSha256, 'DAP metadata SHA-256');
  if (!Number.isSafeInteger(source.responseBytes) || source.responseBytes < 1 || source.responseBytes > 32 * 1048576) invalid('response byte count');
  text(source.temporalMeaning, 'temporalMeaning', 1024);
}

/** JSON-only catalog provenance. Input is inspected without normalization. */
export function validateTerrainInputMetadata(value) {
  if (validatedFrozenTerrain.has(value)) return value;
  if (value?.schemaVersion === 2) return validateCompositeTerrain(value);
  keys(value, ['schemaVersion', 'id', 'title', 'provider', 'source', 'grid', 'axes', 'assetSha256', 'resampling', 'initialGrid'], 'terrainInput keys');
  const adaptive = value.schemaVersion === 3;
  if (!adaptive) exact(value.schemaVersion, 1, 'schemaVersion');
  exact(value.id, CATALOG_ID, 'catalog id');
  text(value.title, 'title', 160); text(value.provider, 'provider', 160);
  validateSource(value.source); hash(value.assetSha256, 'asset SHA-256');
  const grid = value.grid;
  const expectedGrid = { horizontalCrs: 'EPSG:4326', verticalCrs: 'EPSG:3855', heightUnit: 'm', heightPositive: 'up', registration: 'source-cell-centers',
    sampleMeaning: 'point-stride-no-filter', sourceResolutionArcSeconds: 60, stride: 60, sourceStartIndex: 29, sampleSpacingDegrees: 1, width: 360, height: 180,
    latitudeOrder: 'ascending', longitudeOrder: 'ascending', layout: 'latitude-major-row-major', noDataValue: -99999 };
  keys(grid, Object.keys(expectedGrid), 'grid keys');
  for (const [key, expected] of Object.entries(expectedGrid)) exact(grid[key], expected, `grid.${key}`);
  const axes = value.axes;
  keys(axes, ['latitudeFirst', 'latitudeLast', 'longitudeFirst', 'longitudeLast', 'spacingDegrees'], 'axes keys');
  for (const key of Object.keys(axes)) finite(axes[key], `axes.${key}`);
  exact(axes.spacingDegrees, 1, 'axis spacing');
  const latitudeFirst = -90 + (grid.sourceStartIndex + 0.5) * grid.sourceResolutionArcSeconds / 3600;
  const longitudeFirst = -180 + (grid.sourceStartIndex + 0.5) * grid.sourceResolutionArcSeconds / 3600;
  if (Math.abs(axes.latitudeFirst - latitudeFirst) > 1e-10 || Math.abs(axes.longitudeFirst - longitudeFirst) > 1e-10
    || axes.latitudeFirst < -90 || axes.latitudeFirst > -89 || axes.latitudeLast < 89 || axes.latitudeLast > 90
    || axes.longitudeFirst < -180 || axes.longitudeFirst >= 180
    || Math.abs(axes.latitudeLast - axes.latitudeFirst - (grid.height - 1)) > 1e-9
    || Math.abs(axes.longitudeLast - axes.longitudeFirst - (grid.width - 1)) > 1e-9) invalid('axis bounds or span');
  const resampling = value.resampling;
  const expectedResampling = { method: 'bilinear-spherical-midpoint-v1', longitudePolicy: 'periodic360', latitudePolicy: 'linear-to-polar-mean-v1',
    coordinateMapping: 'wgs84-degrees-on-sphere-v1', modelSurface: 'zero-soil-model-floor-v1', initialWater: 'dry-v1', initialMaterial: 'neutral-test-v1' };
  keys(resampling, [...Object.keys(expectedResampling), 'samplesPerAxis'], 'resampling keys');
  for (const [key, expected] of Object.entries(expectedResampling)) exact(resampling[key], expected, `resampling.${key}`);
  if (![2, 4, 8].includes(resampling.samplesPerAxis)) invalid('samplesPerAxis');
  const initial = value.initialGrid;
  if (adaptive) {
    keys(initial, ['mode', 'baseLevel', 'level', 'cellCount', 'radius', 'partitionSha256'], 'adaptive initialGrid keys');
    const { radius, ...grid } = initial;
    validateGlobalMacroInitialGrid({ ...grid, radiusM: radius, soilCoverSamplesPerAxis: GLOBAL_MACRO_INITIAL_GRID.soilCoverSamplesPerAxis });
    return value;
  }
  keys(initial, ['level', 'cellCount', 'radius'], 'initialGrid keys');
  if (!Number.isInteger(initial.level) || initial.level < 2 || initial.level > 5 || initial.cellCount !== 6 * 4 ** initial.level
    || initial.radius !== EARTH_RADIUS_M) invalid('initial grid');
  return value;
}

/** The area-mean regional descriptor excludes raster values and axes. */
export function validateRegionalInputMetadata(value) {
  if (validatedFrozenRegional.has(value)) return value;
  keys(value, ['schemaVersion', 'id', 'title', 'provider', 'source', 'grid', 'aggregation', 'assetSha256'], 'regional descriptor keys');
  exact(value.schemaVersion, 1, 'regional schemaVersion'); exact(value.id, REGIONAL_ID, 'regional catalog id');
  text(value.title, 'regional title', 160); text(value.provider, 'regional provider', 160);
  validateSource(value.source); hash(value.assetSha256, 'regional asset SHA-256');
  const grid = value.grid;
  const expectedGrid = { horizontalCrs: 'EPSG:4326', verticalCrs: 'EPSG:3855', heightUnit: 'm', heightPositive: 'up',
    registration: 'area-mean', sampleMeaning: 'spherical-area-mean-piecewise-constant-source', sourceResolutionArcSeconds: 60,
    sampleSpacingDegrees: 1 / 12, width: 72, height: 72, latitudeOrder: 'ascending', longitudeOrder: 'ascending',
    layout: 'latitude-major-row-major', noDataValue: -99999 };
  keys(grid, [...Object.keys(expectedGrid), 'bounds'], 'regional grid keys');
  for (const [key, expected] of Object.entries(expectedGrid)) exact(grid[key], expected, `regional grid.${key}`);
  const expectedBounds = { south: 33, north: 39, west: 124, east: 130 };
  keys(grid.bounds, Object.keys(expectedBounds), 'regional bounds keys');
  for (const [key, expected] of Object.entries(expectedBounds)) exact(grid.bounds[key], expected, `regional bounds.${key}`);
  const expectedAggregation = { method: 'spherical-pixel-area-mean-v1', factorLatitude: 5, factorLongitude: 5,
    sourceLatitudeStartIndex: 7380, sourceLongitudeStartIndex: 18240, sourceWidth: 360, sourceHeight: 360,
    noDataPolicy: 'reject', sourceCellAssumption: 'piecewise-constant', weighting: 'sin-latitude-band' };
  keys(value.aggregation, Object.keys(expectedAggregation), 'aggregation keys');
  for (const [key, expected] of Object.entries(expectedAggregation)) exact(value.aggregation[key], expected, `aggregation.${key}`);
  return value;
}

function validateCompositeTerrain(value) {
  keys(value, ['schemaVersion', 'id', 'background', 'region', 'resampling', 'initialGrid'], 'composite terrainInput keys');
  exact(value.schemaVersion, 2, 'composite schemaVersion'); exact(value.id, COMPOSITE_ID, 'composite catalog id');
  // Check before recursion so no nested composite/cycle can masquerade as the
  // uniform global background. Its original source and processing stay intact.
  if (value.background?.schemaVersion !== 1) invalid('background schemaVersion');
  validateTerrainInputMetadata(value.background);
  exact(value.background.initialGrid.level, 4, 'background initial level');
  exact(value.background.initialGrid.cellCount, 1536, 'background initial cell count');
  exact(value.background.resampling.samplesPerAxis, 4, 'background samplesPerAxis');
  validateRegionalInputMetadata(value.region);
  const expectedResampling = { method: 'regional-blend-spherical-midpoint-v1', samplesPerAxis: 8, backgroundSamplesPerAxis: 4,
    regionInterpolation: 'bilinear-area-cell-centers-v1', blend: 'four-edge-smoothstep-product-v1', featherDegrees: 0.5 };
  keys(value.resampling, Object.keys(expectedResampling), 'composite resampling keys');
  for (const [key, expected] of Object.entries(expectedResampling)) exact(value.resampling[key], expected, `composite resampling.${key}`);
  const initial = value.initialGrid;
  keys(initial, ['mode', 'baseLevel', 'minLevel', 'maxLevel', 'cellCount', 'radius', 'partitionSha256', 'refinement'], 'composite initialGrid keys');
  exact(initial.mode, 'cap-refined-leaves-v1', 'composite grid mode'); exact(initial.baseLevel, 4, 'baseLevel'); exact(initial.minLevel, 4, 'minLevel');
  if (![5, 6, 7].includes(initial.maxLevel) || !Number.isSafeInteger(initial.cellCount) || initial.cellCount < 1536 || initial.cellCount > 4096) invalid('composite grid count or maximum level');
  exact(initial.radius, EARTH_RADIUS_M, 'composite radius'); hash(initial.partitionSha256, 'initial partition SHA-256');
  const expectedRefinement = { centerLatitude: 36, centerLongitude: 127, radiusDegrees: 5, maxCells: 4096 };
  keys(initial.refinement, Object.keys(expectedRefinement), 'initial refinement keys');
  for (const [key, expected] of Object.entries(expectedRefinement)) exact(initial.refinement[key], expected, `refinement.${key}`);
  return value;
}

/** Model/solver/forcing versions remain exact; optional initial data stay explicit. */
export function validateSimulationProvenance(provenance) {
  if (validatedFrozenProvenance.has(provenance)) return provenance;
  if (!plain(provenance)) throw new RangeError('Unsupported model or forcing provenance.');
  const terrain = ownValue(provenance, 'initialTerrainVersion');
  const geographic = terrain === GEOGRAPHIC_INITIAL_TERRAIN_VERSION;
  const soil = has(provenance, 'soilInput');
  const soilMaterial = has(provenance, 'soilMaterialInput');
  const vegetation = has(provenance, 'vegetationInput');
  const composite = has(provenance, 'compositeInput');
  const rainfall = has(provenance, 'rainfallInput');
  const evaporation = has(provenance, 'evaporationInput');
  const weekRainfall = ownValue(ownValue(provenance, 'rainfallInput'), 'schemaVersion') === 2;
  const weekEvaporation = ownValue(ownValue(provenance, 'evaporationInput'), 'schemaVersion') === 2;
  const lithologyDensity = has(provenance, 'lithologyDensityInput');
  const common = has(provenance, 'commonInput');
  const global = has(provenance, 'globalInput');
  const globalRainfall = ownValue(ownValue(provenance, 'rainfallInput'), 'schemaVersion') === 3;
  const expected = geographic ? [...Object.keys(SIMULATION_PROVENANCE), 'terrainInput', ...(soil ? ['soilInput'] : []), ...(soilMaterial ? ['soilMaterialInput'] : []), ...(vegetation ? ['vegetationInput'] : []), ...(composite ? ['compositeInput'] : []), ...(rainfall ? ['rainfallInput'] : []), ...(evaporation ? ['evaporationInput'] : []), ...(lithologyDensity ? ['lithologyDensityInput'] : []), ...(common ? ['commonInput'] : []), ...(global ? ['globalInput'] : [])] : Object.keys(SIMULATION_PROVENANCE);
  keys(provenance, expected, 'provenance keys');
  if (Object.entries(SIMULATION_PROVENANCE).some(([key, value]) => key !== 'initialTerrainVersion' && key !== 'forcingVersion' && provenance[key] !== value)
    || provenance.forcingVersion !== (globalRainfall ? GLOBAL_RAINFALL_FORCING_VERSION : evaporation ? (weekEvaporation ? EVAPORATION_WEEK_FORCING_VERSION : EVAPORATION_FORCING_VERSION) : rainfall ? (weekRainfall ? RAINFALL_WEEK_FORCING_VERSION : RAINFALL_FORCING_VERSION) : SIMULATION_PROVENANCE.forcingVersion)
    || (!geographic && terrain !== SIMULATION_PROVENANCE.initialTerrainVersion)) throw new RangeError('Unsupported model or forcing provenance.');
  if (geographic) {
    validateTerrainInputMetadata(provenance.terrainInput);
    if (global) {
      const adaptive = provenance.globalInput.schemaVersion === 2;
      if (provenance.terrainInput.schemaVersion !== (adaptive ? 3 : 1) || !rainfall || !globalRainfall || soil || soilMaterial || vegetation || composite || evaporation || lithologyDensity || common) invalid('global input requires only the original global DEM and distributed rainfall');
      if (adaptive) validateGlobalMacroInputMetadata(provenance.globalInput);
      else validateGlobalInputMetadata(provenance.globalInput);
      validateRainfallInputMetadata(provenance.rainfallInput);
      if (provenance.terrainInput.initialGrid.level !== provenance.globalInput.initialGrid.level || provenance.terrainInput.initialGrid.cellCount !== provenance.globalInput.initialGrid.cellCount
        || provenance.terrainInput.initialGrid.radius !== provenance.globalInput.initialGrid.radiusM
        || (adaptive && provenance.terrainInput.initialGrid.partitionSha256 !== provenance.globalInput.initialGrid.partitionSha256)) invalid('global initial grid history');
      if (provenance.rainfallInput.dataset.assetSha256 !== provenance.globalInput.climate.assetSha256) invalid('global climate source pairing');
      return provenance;
    }
    if (globalRainfall) invalid('distributed rainfall requires its explicit global initial recipe');
    if (soil && soilMaterial) invalid('initial soil-water and density profiles are mutually exclusive');
    if (vegetation && (soil || soilMaterial)) invalid('initial vegetation and soil profiles are mutually exclusive');
    if (composite && (soil || soilMaterial || vegetation)) invalid('composite and standalone initial profiles are mutually exclusive');
    if (soil) {
      if (provenance.terrainInput.schemaVersion !== 2) invalid('soil input requires the composite regional initial terrain');
      validateSoilWaterInputMetadata(provenance.soilInput);
    }
    if (soilMaterial) {
      if (provenance.terrainInput.schemaVersion !== 2) invalid('soil material input requires the composite regional initial terrain');
      validateSoilDensityInputMetadata(provenance.soilMaterialInput);
    }
    if (vegetation) {
      if (provenance.terrainInput.schemaVersion !== 2) invalid('vegetation input requires the composite regional initial terrain');
      validateVegetationInputMetadata(provenance.vegetationInput);
    }
    if (composite) {
      if (provenance.terrainInput.schemaVersion !== 2) invalid('composite input requires the composite regional initial terrain');
      validateCompositeInputMetadata(provenance.compositeInput);
    }
    if (rainfall) {
      if (provenance.terrainInput.schemaVersion !== 2 || !composite) invalid('rainfall input requires the composite regional initial profile');
      if (weekRainfall && provenance.compositeInput.schemaVersion !== 2) invalid('5-day rainfall requires the separate soil-profile initial world');
      validateRainfallInputMetadata(provenance.rainfallInput);
    }
    if (evaporation) {
      if (provenance.terrainInput.schemaVersion !== 2 || !rainfall || !composite || provenance.compositeInput.schemaVersion !== 2) invalid('evaporation input requires the soil-profile composite regional world and rainfall input');
      if (weekEvaporation !== weekRainfall) invalid('rain and evaporation source periods must match');
      validateEvaporationInputMetadata(provenance.evaporationInput);
    }
    if (lithologyDensity) {
      if (provenance.terrainInput.schemaVersion !== 2 || !evaporation || !rainfall || !composite || provenance.compositeInput.schemaVersion !== 2) invalid('lithology density scenario requires the original soil-profile climate world');
      if ((weekRainfall || weekEvaporation) && !common) invalid('5-day lithology density requires the explicit common-input recipe');
      validateLithologyDensityInputMetadata(provenance.lithologyDensityInput);
      if (provenance.lithologyDensityInput.initialAssignment.initialCellCount !== provenance.terrainInput.initialGrid.cellCount) invalid('lithology density initial grid history');
    }
    if (common) {
      if (provenance.terrainInput.schemaVersion !== 2 || !composite || provenance.compositeInput.schemaVersion !== 2
        || !rainfall || !evaporation || !weekRainfall || !weekEvaporation || !lithologyDensity) invalid('common input requires the paired 5-day soil-profile world and initial lithology density');
      validateCommonInputMetadata(provenance.commonInput);
    }
  }
  else if (has(provenance, 'terrainInput')) throw new RangeError('Synthetic terrain cannot claim geographic input.');
  return provenance;
}

function deepFreeze(value) {
  if (plain(value) || Array.isArray(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}
export function freezeSimulationProvenance(provenance) {
  validateSimulationProvenance(provenance);
  if (provenance.globalInput?.schemaVersion === 2) freezeGlobalMacroInputMetadata(provenance.globalInput);
  else if (provenance.globalInput) freezeGlobalInputMetadata(provenance.globalInput);
  deepFreeze(provenance);
  if (provenance.terrainInput) {
    const terrain = provenance.terrainInput;
    validatedFrozenTerrain.add(terrain);
    if (terrain.schemaVersion === 2) {
      validatedFrozenTerrain.add(terrain.background);
      validatedFrozenRegional.add(terrain.region);
    }
  }
  validatedFrozenProvenance.add(provenance);
  return provenance;
}
function exactJSON(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b)
    && a.length === b.length && a.every((value, index) => exactJSON(value, b[index]));
  if (!plain(a) || !plain(b)) return false;
  const aKeys = Object.keys(a), bKeys = Object.keys(b);
  return aKeys.length === bKeys.length && aKeys.every(key => has(b, key) && exactJSON(a[key], b[key]));
}
/** Exact values, independent of property insertion order; no tolerant hash shortcut. */
export function sameSimulationProvenance(a, b) {
  validateSimulationProvenance(a); validateSimulationProvenance(b);
  return exactJSON(a, b);
}
