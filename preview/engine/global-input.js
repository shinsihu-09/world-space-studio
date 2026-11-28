/** Pinned global soil and greenness sources; masks remain distinct from zero. */
import { GLOBAL_SOIL_ASSET, GLOBAL_COVER_ASSET, GLOBAL_SOURCE_GRID, globalKeys, globalExactObject, globalDeepFreeze } from './global-input-contract.js';
const soilRasters = new WeakMap(), coverRasters = new WeakMap();
const invalid = name => { throw new RangeError(`Invalid global initial source: ${name}.`); };
const COUNT = 64800, SOLID_DENSITY = 2650;
function dense(value, name) { if (!Array.isArray(value) || value.length !== COUNT || Object.keys(value).length !== COUNT || value.some((_, i) => !Object.hasOwn(value, i))) invalid(`${name} dense array`); }
function rawDensity(value) { return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10000 && !Object.is(value, -0)); }
async function parsePinned(text, asset, expectedSha256) {
  if (typeof text !== 'string' || text.length > 16 * 1048576) invalid('text size');
  const bytes = new TextEncoder().encode(text);
  if (bytes.byteLength !== asset.bytes) invalid('byte size');
  if (expectedSha256 !== undefined && expectedSha256 !== asset.sha256) invalid('expected pinned digest');
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const actual = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  if (actual !== asset.sha256) invalid('pinned source digest');
  return JSON.parse(text);
}
function reference(asset, validCount, grid) {
  return globalDeepFreeze({id: asset.id, assetSha256: asset.sha256, manifestSha256: asset.manifestSha256,
    sourceManifestPath: asset.manifestPath, grid: {...grid}, sourceCellCount: COUNT, sourceValidCellCount: validCount});
}
export async function parseGlobalSoilRaster(text, {expectedSha256} = {}) {
  const value = await parsePinned(text, GLOBAL_SOIL_ASSET, expectedSha256);
  globalKeys(value, ['schemaVersion', 'sourceId', 'grid', 'layers', 'bulkDensityKgM3', 'porosity'], 'soil keys');
  if (value.schemaVersion !== 1 || value.sourceId !== GLOBAL_SOIL_ASSET.id) invalid('soil version/id');
  globalExactObject(value.grid, GLOBAL_SOURCE_GRID, 'soil grid');
  if (!Array.isArray(value.layers) || value.layers.length !== 3 || Object.keys(value.layers).length !== 3) invalid('soil layers');
  const bounds = [[0, .05], [.05, .15], [.15, .30]];
  for (let n = 0; n < 3; n++) {
    const layer = value.layers[n]; globalKeys(layer, ['depthTopM', 'depthBottomM', 'bulkDensityKgM3'], 'soil layer keys');
    if (layer.depthTopM !== bounds[n][0] || layer.depthBottomM !== bounds[n][1]) invalid('soil depth intervals');
    dense(layer.bulkDensityKgM3, 'layer density'); if (!layer.bulkDensityKgM3.every(rawDensity)) invalid('raw soil density');
  }
  dense(value.bulkDensityKgM3, 'collapsed density'); dense(value.porosity, 'collapsed porosity');
  const bulk = new Float64Array(COUNT), porosity = new Float64Array(COUNT), valid = new Uint8Array(COUNT);
  let validCount = 0;
  for (let i = 0; i < COUNT; i++) {
    const layers = value.layers.map(layer => layer.bulkDensityKgM3[i]);
    const supported = layers.every(d => d !== null && d > 0 && d < SOLID_DENSITY);
    if (!supported) { if (value.bulkDensityKgM3[i] !== null || value.porosity[i] !== null) invalid('unsupported soil derived values'); continue; }
    const density = (.05 * layers[0] + .10 * layers[1] + .15 * layers[2]) / .30, pore = 1 - density / SOLID_DENSITY;
    if (typeof value.bulkDensityKgM3[i] !== 'number' || Math.abs(value.bulkDensityKgM3[i] - density) > 1e-10
      || typeof value.porosity[i] !== 'number' || Math.abs(value.porosity[i] - pore) > 1e-13) invalid('soil derived moments');
    bulk[i] = density; porosity[i] = pore; valid[i] = 1; validCount++;
  }
  const raster = reference(GLOBAL_SOIL_ASSET, validCount, value.grid); soilRasters.set(raster, {bulk, porosity, valid}); return raster;
}
export async function parseGlobalCoverRaster(text, {expectedSha256} = {}) {
  const value = await parsePinned(text, GLOBAL_COVER_ASSET, expectedSha256);
  globalKeys(value, ['schemaVersion', 'sourceId', 'grid', 'coverFraction', 'validFraction'], 'cover keys');
  if (value.schemaVersion !== 1 || value.sourceId !== GLOBAL_COVER_ASSET.id) invalid('cover version/id');
  globalExactObject(value.grid, {...GLOBAL_SOURCE_GRID, layout: 'latitude-major-row-major'}, 'cover grid');
  dense(value.coverFraction, 'cover'); dense(value.validFraction, 'cover support');
  const cover = new Float64Array(COUNT), valid = new Uint8Array(COUNT); let validCount = 0;
  for (let i = 0; i < COUNT; i++) {
    const item = value.coverFraction[i], support = value.validFraction[i];
    if (support !== 0 && support !== 1) invalid('cover support flag');
    if (support === 0) { if (item !== null) invalid('unsupported cover must remain null'); continue; }
    if (typeof item !== 'number' || !Number.isFinite(item) || item < 0 || item > 1 || Object.is(item, -0)) invalid('cover fraction');
    cover[i] = item; valid[i] = 1; validCount++;
  }
  const raster = reference(GLOBAL_COVER_ASSET, validCount, value.grid); coverRasters.set(raster, {cover, valid}); return raster;
}
function sourceIndex(latitude, longitude) {
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) invalid('latitude/longitude');
  const row = Math.min(179, Math.floor(latitude + 90)), column = Math.floor((longitude === 180 ? -180 : longitude) + 180);
  return {index: row * 360 + column, row, column};
}
function requireSource(store, raster, kind) { const source = raster && store.get(raster); if (!source) throw new TypeError(`A validated global ${kind} raster is required.`); return source; }
export function getGlobalSoilDatasetMetadata(raster) { requireSource(soilRasters, raster, 'soil'); return raster; }
export function getGlobalCoverDatasetMetadata(raster) { requireSource(coverRasters, raster, 'cover'); return raster; }
export function sampleGlobalSoilRaster(raster, latitude, longitude) {
  const source = requireSource(soilRasters, raster, 'soil'), {index, row, column} = sourceIndex(latitude, longitude);
  return Object.freeze({sourceRow: row, sourceColumn: column, valid: source.valid[index] === 1,
    bulkDensityKgM3: source.valid[index] ? source.bulk[index] : null, porosity: source.valid[index] ? source.porosity[index] : null});
}
export function sampleGlobalCoverRaster(raster, latitude, longitude) {
  const source = requireSource(coverRasters, raster, 'cover'), {index, row, column} = sourceIndex(latitude, longitude);
  return Object.freeze({sourceRow: row, sourceColumn: column, valid: source.valid[index] === 1, coverFraction: source.valid[index] ? source.cover[index] : null});
}
