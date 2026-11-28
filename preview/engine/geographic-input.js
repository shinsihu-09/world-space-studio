/**
 * Bounded geographic initial-surface input. Original implementation.
 * The raster is a sparse point sample, not a native-resolution/area-mean DEM.
 * Parsing copies arrays once; parsed typed arrays are read-only by contract.
 */
import { DEFAULT_WORLD, directionToLatLon, faceUVToDirection, getTileBounds, parseTileId } from './world-core.js';
import { createSimulationState, validateSimulationState, compensatedSum } from './simulation-state.js';
import { createHydrologyMetadata } from './hydrology-contract.js';
import { validateTerrainInputMetadata, freezeSimulationProvenance } from './geographic-contract.js';

export const MAX_GEOGRAPHIC_JSON_BYTES = 4 * 1024 * 1024;
const parsedRasters = new WeakSet();
const TOP_KEYS = ['schemaVersion', 'id', 'title', 'provider', 'source', 'grid', 'latitudes', 'longitudes', 'elevationsM', 'statistics'];
const STAT_KEYS = ['minM', 'maxM', 'missingCount', 'sampleCount'];
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const mix = (a, b, t) => a + (b - a) * t;

function exactKeys(value, names, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join('|') !== [...names].sort().join('|')) {
    throw new RangeError(`Invalid geographic ${label} structure.`);
  }
}
function requireParsed(raster) {
  if (!raster || !parsedRasters.has(raster)) throw new TypeError('A validated geographic raster is required.');
}
function deepFreeze(value) {
  if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}
function metadataFor(raster, level, samplesPerAxis, adaptiveGrid) {
  const result = {
    schemaVersion: adaptiveGrid ? 3 : 1, id: raster.id, title: raster.title, provider: raster.provider,
    source: structuredClone(raster.source), grid: structuredClone(raster.grid), axes: { ...raster.axes }, assetSha256: raster.assetSha256,
    resampling: {
      method: 'bilinear-spherical-midpoint-v1', samplesPerAxis, longitudePolicy: 'periodic360', latitudePolicy: 'linear-to-polar-mean-v1',
      coordinateMapping: 'wgs84-degrees-on-sphere-v1', modelSurface: 'zero-soil-model-floor-v1', initialWater: 'dry-v1', initialMaterial: 'neutral-test-v1',
    },
    initialGrid: adaptiveGrid ?? { level, cellCount: 6 * 4 ** level, radius: DEFAULT_WORLD.radius },
  };
  validateTerrainInputMetadata(result);
  return result;
}

/** Verify the exact downloaded bytes before accepting a bundled input. */
export async function parseGeographicRaster(text, { expectedSha256 } = {}) {
  if (typeof text !== 'string') throw new TypeError('Geographic input must be JSON text.');
  // A preliminary UTF-16 bound prevents encoding an unexpectedly huge string.
  if (text.length > MAX_GEOGRAPHIC_JSON_BYTES) throw new RangeError('Geographic input exceeds its byte limit.');
  const bytes = new TextEncoder().encode(text);
  if (bytes.byteLength > MAX_GEOGRAPHIC_JSON_BYTES) throw new RangeError('Geographic input exceeds its byte limit.');
  if (expectedSha256 !== undefined && (typeof expectedSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(expectedSha256))) throw new RangeError('Invalid expected geographic SHA-256.');
  if (!globalThis.crypto?.subtle) throw new Error('Geographic input requires SHA-256 support.');
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const assetSha256 = Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('');
  if (expectedSha256 !== undefined && assetSha256 !== expectedSha256) throw new Error('Geographic asset SHA-256 does not match.');
  let value;
  try { value = JSON.parse(text); } catch { throw new RangeError('Invalid geographic JSON.'); }
  exactKeys(value, TOP_KEYS, 'raster');
  exactKeys(value.statistics, STAT_KEYS, 'statistics');
  if (value.schemaVersion !== 1 || !value.grid || value.grid.width !== 360 || value.grid.height !== 180) throw new RangeError('Unsupported geographic raster dimensions/version.');
  const width = value.grid.width, height = value.grid.height;
  for (const [key, count, minimum, maximum] of [['latitudes', height, -90, 90], ['longitudes', width, -180, 180]]) {
    const values = value[key];
    if (!Array.isArray(values) || values.length !== count) throw new RangeError(`Invalid geographic ${key} length.`);
    for (let i = 0; i < count; i++) {
      if (!Number.isFinite(values[i]) || values[i] <= minimum || values[i] >= maximum || (i > 0 && Math.abs(values[i] - values[i - 1] - 1) > 1e-10)) throw new RangeError(`Invalid ascending one-degree ${key} axis.`);
    }
  }
  // Source index 29 in the 60s, cell-centered source is deliberately offset by
  // -1/120 degree from conventional one-degree cell centers. Do not recenter.
  const expectedLat = -90 + 29.5 / 60, expectedLon = -180 + 29.5 / 60;
  if (Math.abs(value.latitudes[0] - expectedLat) > 1e-10 || Math.abs(value.longitudes[0] - expectedLon) > 1e-10) throw new RangeError('Geographic source axes do not match the declared stride extraction.');
  if (!Array.isArray(value.elevationsM) || value.elevationsM.length !== width * height) throw new RangeError('Invalid geographic elevation length.');
  let minM = Infinity, maxM = -Infinity;
  for (const h of value.elevationsM) {
    if (!Number.isFinite(h) || h === value.grid.noDataValue || h < -12000 || h > 10000) throw new RangeError('Missing, nonfinite or unsupported geographic elevation.');
    minM = Math.min(minM, h); maxM = Math.max(maxM, h);
  }
  if (value.statistics.minM !== minM || value.statistics.maxM !== maxM || value.statistics.missingCount !== 0 || value.statistics.sampleCount !== width * height) throw new RangeError('Geographic statistics do not match the stored samples.');
  const header = {
    schemaVersion: value.schemaVersion, id: value.id, title: value.title, provider: value.provider,
    source: value.source, grid: value.grid,
    axes: Object.freeze({ latitudeFirst: value.latitudes[0], latitudeLast: value.latitudes.at(-1), longitudeFirst: value.longitudes[0], longitudeLast: value.longitudes.at(-1), spacingDegrees: 1 }),
    assetSha256, statistics: Object.freeze({ ...value.statistics }),
  };
  metadataFor(header, 4, 4); // Validate source/CRS/unit/policy before typed arrays.
  const elevationsM = Float64Array.from(value.elevationsM);
  const raster = {
    ...header, source: deepFreeze(structuredClone(value.source)), grid: deepFreeze(structuredClone(value.grid)),
    polarMeans: Object.freeze({ southM: compensatedSum(elevationsM.subarray(0, width)) / width, northM: compensatedSum(elevationsM.subarray((height - 1) * width)) / width }),
    latitudes: Float64Array.from(value.latitudes), longitudes: Float64Array.from(value.longitudes), elevationsM,
  };
  Object.freeze(raster); parsedRasters.add(raster);
  return raster;
}

/** Bilinear interpolation of sparse point samples, with recorded edge policies. */
export function sampleGeographicElevation(raster, direction) {
  requireParsed(raster);
  const { lat, lon } = directionToLatLon(direction), width = raster.grid.width, height = raster.grid.height;
  const x = ((lon - raster.axes.longitudeFirst) % 360 + 360) % 360;
  const y = clamp(lat - raster.axes.latitudeFirst, 0, height - 1);
  const x0 = Math.floor(x), x1 = (x0 + 1) % width, y0 = Math.floor(y), y1 = Math.min(y0 + 1, height - 1);
  const tx = x - x0, ty = y - y0, h = raster.elevationsM;
  const value = mix(mix(h[y0 * width + x0], h[y0 * width + x1], tx), mix(h[y1 * width + x0], h[y1 * width + x1], tx), ty);
  if (lat < raster.axes.latitudeFirst) return mix(raster.polarMeans.southM, value, (lat + 90) / (raster.axes.latitudeFirst + 90));
  if (lat > raster.axes.latitudeLast) return mix(value, raster.polarMeans.northM, (lat - raster.axes.latitudeLast) / (90 - raster.axes.latitudeLast));
  return value;
}

/**
 * Create a new world only. Observed surface initializes a zero-soil model floor;
 * this does not infer actual bedrock, material, ocean water or vegetation.
 */
export function createGeographicSimulation(raster, { level = 4, samplesPerAxis = 4, seed = DEFAULT_WORLD.seed } = {}) {
  requireParsed(raster);
  if (!Number.isInteger(level) || level < 2 || level > 5 || ![2, 4, 8].includes(samplesPerAxis)) throw new RangeError('Geographic initialization supports levels 2–5 and 2/4/8 midpoint samples per axis.');
  return initializeGeographicSimulation(raster, { level, samplesPerAxis, seed });
}

export function createAdaptiveGeographicSimulation(raster, grid, initialGrid, seed) {
  requireParsed(raster);
  if (grid.cellCount !== initialGrid.cellCount || grid.level !== initialGrid.level || grid.minLevel !== initialGrid.baseLevel) {
    throw new RangeError('Adaptive geographic grid and recipe do not match.');
  }
  const { radiusM, soilCoverSamplesPerAxis, ...terrainGrid } = initialGrid;
  return initializeGeographicSimulation(raster, {
    level: grid.level, samplesPerAxis: 4, seed, grid,
    adaptiveGrid: { ...terrainGrid, radius: radiusM },
  });
}

function initializeGeographicSimulation(raster, { level, samplesPerAxis, seed, grid, adaptiveGrid }) {
  const metadata = metadataFor(raster, level, samplesPerAxis, adaptiveGrid);
  let base = createSimulationState({ ...DEFAULT_WORLD, heightScale: 0, seed }, { level: grid ? 0 : level });
  if (grid) {
    const fields = Object.fromEntries(Object.entries(base.fields).map(([name, defaults]) => {
      const values = new defaults.constructor(grid.cellCount);
      if (defaults[0]) values.fill(defaults[0]);
      return [name, values];
    }));
    base = { ...base, fields, grid, hydrology: createHydrologyMetadata(grid) };
  }
  const floor = new Float64Array(base.grid.cellCount), materialId = new Uint16Array(base.grid.cellCount);
  for (let i = 0; i < base.grid.cellCount; i++) {
    const tile = parseTileId(base.grid.cellIds[i]), b = getTileBounds(tile.id);
    const span = b.uMax - b.uMin, delta = span / samplesPerAxis;
    let weighted = 0, totalWeight = 0, first = null, constant = true;
    for (let y = 0; y < samplesPerAxis; y++) for (let x = 0; x < samplesPerAxis; x++) {
      const u = b.uMin + (x + 0.5) * delta, v = b.vMin + (y + 0.5) * delta;
      const h = sampleGeographicElevation(raster, faceUVToDirection(tile.face, u, v));
      const weight = (1 + u * u + v * v) ** -1.5;
      weighted += h * weight; totalWeight += weight;
      if (first === null) first = h; else if (h !== first) constant = false;
    }
    // Preserve exact constants without making floating-point normalization noise.
    floor[i] = constant ? first : weighted / totalWeight;
  }
  const provenance = { ...base.provenance, initialTerrainVersion: 'geographic-initial-surface-v1', terrainInput: metadata };
  freezeSimulationProvenance(provenance);
  const state = { ...base, fields: Object.freeze({ ...base.fields, bedrockElevation: floor, materialId }), provenance,
    lastStep: Object.freeze({ label: '실제 표고 초기 상태 · 토양·물 없음', processIds: Object.freeze([]), processingMs: 0, changedCells: 0 }) };
  validateSimulationState(state);
  return Object.freeze(state);
}
