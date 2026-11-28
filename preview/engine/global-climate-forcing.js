/** Static spatial stencils over pinned native daily NOAA R2 points.
 * No model-cell × time rate bank is allocated; only native source arrays and
 * a bounded grid stencil are retained. Missing precipitation imposes zero
 * over its quadrature share and is reported separately from a valid zero.
 */
import { GLOBAL_CLIMATE_DATASET, GLOBAL_CLIMATE_METADATA, GLOBAL_CLIMATE_MAPPING, GLOBAL_RAINFALL_FORCING_VERSION,
  GLOBAL_CLIMATE_DAY_TICKS, GLOBAL_CLIMATE_END_TICKS, GLOBAL_CLIMATE_MAX_STENCIL_ENTRIES, validateGlobalRainfallInputMetadata, validateGlobalClimateRange,
  verifyGlobalRainfallSeriesIntegrity } from './global-climate-contract.js';
import { validateSimulationGrid } from './simulation-grid.js';
import { parseTileId, getTileBounds, faceUVToDirection, directionToLatLon } from './world-core.js';
export { GLOBAL_CLIMATE_DATASET, GLOBAL_RAINFALL_FORCING_VERSION, GLOBAL_CLIMATE_MAX_STENCIL_ENTRIES } from './global-climate-contract.js';
const parsedDatasets = new WeakMap(), contexts = new WeakMap(), stencilCache = new WeakMap();
const POINTS = 18048, SAMPLES = 16;
function freeze(value) { if (value && typeof value === 'object' && !Object.isFrozen(value)) { for (const child of Object.values(value)) freeze(child); Object.freeze(value); } return value; }
async function hash(text) {
  if (!globalThis.crypto?.subtle) throw new Error('Global climate import requires SHA-256.');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), n => n.toString(16).padStart(2, '0')).join('');
}
export async function parseGlobalClimateDataset(text, { expectedSha256 = GLOBAL_CLIMATE_DATASET.sha256 } = {}) {
  if (typeof text !== 'string' || text.length > 4_000_000 || new TextEncoder().encode(text).byteLength !== GLOBAL_CLIMATE_DATASET.bytes) throw new RangeError('Global climate source byte size does not match.');
  if (expectedSha256 !== GLOBAL_CLIMATE_DATASET.sha256 || await hash(text) !== GLOBAL_CLIMATE_DATASET.sha256) throw new Error('Global climate asset SHA-256 does not match the pinned source.');
  const source = JSON.parse(text);
  if (source.schemaVersion !== 1 || source.id !== GLOBAL_CLIMATE_DATASET.id || source.grid.width !== 192 || source.grid.height !== 94 || source.intervals.length !== 5) throw new RangeError('Invalid global climate source layout.');
  for (let i = 0; i < 5; i++) if (source.intervals[i].start !== new Date(Date.parse(GLOBAL_CLIMATE_MAPPING.modelEpochUtc) + i * 86400000).toISOString().replace('.000Z', 'Z')
    || source.intervals[i].end !== new Date(Date.parse(GLOBAL_CLIMATE_MAPPING.modelEpochUtc) + (i + 1) * 86400000).toISOString().replace('.000Z', 'Z') || source.intervals[i].durationHours !== 24) throw new RangeError('Invalid global climate source time bounds.');
  const series = freeze({ layout: 'time-major-latitude-major-longitude-minor-v1', latitudesDegrees: source.grid.latitudes, longitudesDegrees: source.grid.longitudes,
    intervalStartTicks: Array.from({ length: 5 }, (_, i) => (BigInt(i) * GLOBAL_CLIMATE_DAY_TICKS).toString()),
    intervalEndTicks: Array.from({ length: 5 }, (_, i) => (BigInt(i + 1) * GLOBAL_CLIMATE_DAY_TICKS).toString()),
    precipitationRateKgM2S: source.fields.precipitationRateKgM2S.values, upwardLatentHeatFluxWm2: source.fields.upwardLatentHeatFluxWm2.values });
  const input = freeze({ schemaVersion: 3, id: 'noaa-r2-global-daily-rainfall-v1', dataset: GLOBAL_CLIMATE_METADATA, series, mapping: GLOBAL_CLIMATE_MAPPING });
  await verifyGlobalRainfallSeriesIntegrity(input);
  const parsed = Object.freeze({ id: GLOBAL_CLIMATE_DATASET.id, assetSha256: GLOBAL_CLIMATE_DATASET.sha256 });
  parsedDatasets.set(parsed, input); return parsed;
}
export const parseGlobalClimate = parseGlobalClimateDataset;
export function getGlobalClimateDatasetMetadata(parsed) {
  const input = parsedDatasets.get(parsed); if (!input) throw new TypeError('A validated global climate dataset is required.');
  return input.dataset;
}
export function createGlobalRainfallInput(parsed, state, { samplesPerAxis = 4, clockOriginTicks = 0n } = {}) {
  const input = parsedDatasets.get(parsed); if (!input) throw new TypeError('A validated global climate dataset is required.');
  if (samplesPerAxis !== 4 || (clockOriginTicks !== 0n && clockOriginTicks !== 0)) throw new RangeError('Global climate recipe requires four spatial samples per axis and clock origin zero.');
  if (!state?.grid || state.clock?.ticks !== 0n || state.grid.radius !== GLOBAL_CLIMATE_MAPPING.radiusM) throw new RangeError('Global climate requires a new geographic world at its source epoch.');
  validateSimulationGrid(state.grid);
  if (state.grid.cellCount * SAMPLES > GLOBAL_CLIMATE_MAX_STENCIL_ENTRIES) throw new RangeError('Global climate spatial stencil exceeds its bounded entry budget.');
  return input;
}
/** Nearest latitude; equidistant ties choose the first native row (north). */
function nearestLatitude(latitudes, latitude) {
  let low = 0, high = latitudes.length - 1;
  while (low + 1 < high) { const mid = (low + high) >>> 1; if (latitudes[mid] >= latitude) low = mid; else high = mid; }
  return Math.abs(latitudes[low] - latitude) <= Math.abs(latitudes[high] - latitude) ? low : high;
}
function stencil(grid, series) {
  let inputs = stencilCache.get(grid); if (!inputs) { inputs = new WeakMap(); stencilCache.set(grid, inputs); }
  let cached = inputs.get(series.latitudesDegrees); if (cached) return cached;
  const count = grid.cellCount * SAMPLES;
  if (!Number.isSafeInteger(count) || count > GLOBAL_CLIMATE_MAX_STENCIL_ENTRIES) throw new RangeError('Global climate spatial stencil exceeds its bounded entry budget.');
  const indices = new Uint32Array(count), weights = new Float64Array(count);
  for (let i = 0; i < grid.cellCount; i++) {
    const tile = parseTileId(grid.cellIds[i]), b = getTileBounds(tile.id), delta = (b.uMax - b.uMin) / 4; let total = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const u = b.uMin + (x + 0.5) * delta, v = b.vMin + (y + 0.5) * delta;
      const { lat, lon } = directionToLatLon(faceUVToDirection(tile.face, u, v));
      const nativeY = nearestLatitude(series.latitudesDegrees, lat), wrapped = ((lon % 360) + 360) % 360;
      const nativeX = Math.floor(wrapped / 1.875 + 0.5) % 192, j = i * SAMPLES + y * 4 + x, weight = (1 + u * u + v * v) ** -1.5;
      indices[j] = nativeY * 192 + nativeX; weights[j] = weight; total += weight;
    }
    for (let j = i * SAMPLES; j < (i + 1) * SAMPLES; j++) weights[j] /= total;
  }
  cached = Object.freeze({ indices, weights, entries: count, typedBytes: indices.byteLength + weights.byteLength }); inputs.set(series.latitudesDegrees, cached); return cached;
}
function dayAt(ticks) {
  if (typeof ticks !== 'bigint' || ticks < 0n || ticks >= GLOBAL_CLIMATE_END_TICKS) throw new RangeError('Global rainfall rate time is outside the represented source period.');
  return Number(ticks / GLOBAL_CLIMATE_DAY_TICKS);
}
function immutableSeries(input) {
  // Approved state input arrays are already frozen. A direct mutable caller
  // receives source-size snapshots, never model-cell × time allocations.
  const s = input.series;
  if (Object.isFrozen(s) && Object.values(s).every(v => !Array.isArray(v) || Object.isFrozen(v))) return s;
  return freeze(Object.fromEntries(Object.entries(s).map(([key, value]) => [key, Array.isArray(value) ? value.slice() : value])));
}
export function prepareGlobalRainfallContext(grid, input, startTicks, endTicks) {
  validateGlobalRainfallInputMetadata(input); validateSimulationGrid(grid); validateGlobalClimateRange(startTicks, endTicks);
  if (grid.radius !== input.mapping.radiusM) throw new RangeError('Global rainfall radius does not match the simulation grid.');
  const series = immutableSeries(input), spatial = stencil(grid, series);
  function measure(ticks, cellIndex, values, conditional = false) {
    const day = dayAt(ticks);
    if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= grid.cellCount) throw new RangeError('Global rainfall cell index is outside the grid.');
    let sum = 0, valid = 0;
    for (let j = cellIndex * SAMPLES; j < (cellIndex + 1) * SAMPLES; j++) {
      const value = values[day * POINTS + spatial.indices[j]];
      if (value !== null) { sum += spatial.weights[j] * value; valid += spatial.weights[j]; }
    }
    // Sum of normalized weights may differ from one by roundoff only.
    const coverage = Math.min(1, valid);
    return { value: conditional ? valid > 0 ? sum / valid : null : sum, coverage };
  }
  const context = Object.freeze({
    areaByCell: grid.areas, spatiallyDistributed: true, processId: 'forcing.noaa-r2-global-daily-prate',
    stencilEntries: spatial.entries, stencilTypedBytes: spatial.typedBytes, nativeSeriesValueCount: 180480,
    nativeSeriesNumericBytes: 180480 * 8, nativeSeriesStorage: 'javascript-array-heap-unmeasured-v1', modelCellTimeRateBanks: 0, samplesPerAxis: 4,
    rateByCellAt(ticks, i) { return measure(ticks, i, series.precipitationRateKgM2S).value / 1000; },
    coverageByCellAt(ticks, i) { return measure(ticks, i, series.precipitationRateKgM2S).coverage; },
    latentHeatByCellAt(ticks, i) { return measure(ticks, i, series.upwardLatentHeatFluxWm2, true).value; },
    latentHeatCoverageByCellAt(ticks, i) { return measure(ticks, i, series.upwardLatentHeatFluxWm2, true).coverage; },
    nextBoundary(ticks) {
      validateGlobalClimateRange(ticks, ticks);
      return ticks === GLOBAL_CLIMATE_END_TICKS ? ticks : (ticks / GLOBAL_CLIMATE_DAY_TICKS + 1n) * GLOBAL_CLIMATE_DAY_TICKS;
    },
    isZeroRange(a, b) {
      validateGlobalClimateRange(a, b); if (a === b) return true;
      const values = series.precipitationRateKgM2S;
      for (let d = Number(a / GLOBAL_CLIMATE_DAY_TICKS); d < 5 && BigInt(d) * GLOBAL_CLIMATE_DAY_TICKS < b; d++)
        for (let i = d * POINTS; i < (d + 1) * POINTS; i++) if (values[i] !== null && values[i] !== 0) return false;
      return true;
    },
  });
  contexts.set(context, { grid, input, startTicks, endTicks }); return context;
}
export function validateGlobalRainfallContext(context, grid, input, startTicks, endTicks) {
  validateGlobalClimateRange(startTicks, endTicks); const approved = contexts.get(context);
  if (!approved || approved.grid !== grid || approved.input !== input || startTicks < approved.startTicks || endTicks > approved.endTicks) throw new RangeError('Global rainfall context does not match this grid, input and physical interval.');
  return context;
}
export function inspectGlobalClimateForcing(state, { cellIndex = 0 } = {}) {
  const input = state?.provenance?.rainfallInput;
  if (input?.schemaVersion !== 3) throw new TypeError('A global climate world is required.');
  const ticks = state.clock.ticks, context = prepareGlobalRainfallContext(state.grid, input, ticks, ticks), ended = ticks === GLOBAL_CLIMATE_END_TICKS;
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= state.grid.cellCount) throw new RangeError('Global rainfall cell index is outside the grid.');
  const remainingTicks = GLOBAL_CLIMATE_END_TICKS - ticks;
  return Object.freeze({ currentUTC: new Date(Date.parse(input.mapping.modelEpochUtc) + Number(ticks / 1000n)).toISOString(), remainingTicks: remainingTicks.toString(),
    remainingSeconds: Number(remainingTicks) / 1e6, periodHours: 120, intervalHours: 24, sourceIntervalCount: 5, dayIndex: ended ? null : Number(ticks / GLOBAL_CLIMATE_DAY_TICKS), ended,
    cellIndex, rainRateMmPerHour: ended ? null : context.rateByCellAt(ticks, cellIndex) * 3_600_000,
    sourceCoverageFraction: ended ? null : context.coverageByCellAt(ticks, cellIndex),
    signedLatentHeatFluxWm2: ended ? null : context.latentHeatByCellAt(ticks, cellIndex),
    latentHeatCoverageFraction: ended ? null : context.latentHeatCoverageByCellAt(ticks, cellIndex),
    latentHeatMeaning: 'conditional-valid-sample-signed-energy-diagnostic-only-v1',
    stencilEntries: context.stencilEntries, stencilTypedBytes: context.stencilTypedBytes, nativeSeriesValueCount: context.nativeSeriesValueCount,
    nativeSeriesNumericBytes: context.nativeSeriesNumericBytes, nativeSeriesStorage: context.nativeSeriesStorage, modelCellTimeRateBanks: 0, samplesPerAxis: 4 });
}
/** EXPERIMENT ONLY: alternate mapping context. No default mapping is changed. */
export function prepareExperimentalConservativeContext(grid,input,startTicks,endTicks,rows) {
  validateGlobalRainfallInputMetadata(input); validateSimulationGrid(grid); validateGlobalClimateRange(startTicks,endTicks);
  if(grid.radius!==input.mapping.radiusM||grid.cellCount*16>GLOBAL_CLIMATE_MAX_STENCIL_ENTRIES) throw new RangeError('EXPERIMENT_GRID');
  if(!Array.isArray(rows)||rows.length!==5||rows.some(row=>!Array.isArray(row)||row.length!==grid.cellCount||row.some(x=>!Number.isFinite(x)||x<0))) throw new RangeError('EXPERIMENT_RATES');
  const rates=rows.map(row=>Float64Array.from(row,x=>x/1000));
  const checkedDay=t=>{if(t<startTicks||t>=endTicks)throw new RangeError('EXPERIMENT_INTERVAL');return dayAt(t);};
  const context=Object.freeze({areaByCell:grid.areas,spatiallyDistributed:true,processId:'forcing.experimental-conservative-r2-v1',
    rateByCellAt(t,i){if(!Number.isInteger(i)||i<0||i>=grid.cellCount)throw new RangeError('EXPERIMENT_CELL');return rates[checkedDay(t)][i];},
    nextBoundary(t){validateGlobalClimateRange(t,t);if(t<startTicks||t>endTicks)throw new RangeError('EXPERIMENT_INTERVAL');return t===GLOBAL_CLIMATE_END_TICKS?t:(t/GLOBAL_CLIMATE_DAY_TICKS+1n)*GLOBAL_CLIMATE_DAY_TICKS;},
    isZeroRange(a,b){validateGlobalClimateRange(a,b);if(a<startTicks||b>endTicks)throw new RangeError('EXPERIMENT_INTERVAL');if(a===b)return true;for(let d=Number(a/GLOBAL_CLIMATE_DAY_TICKS);BigInt(d)*GLOBAL_CLIMATE_DAY_TICKS<b;d++)if(rates[d].some(x=>x!==0))return false;return true;}
  });
  contexts.set(context,{grid,input,startTicks,endTicks});return context;
}
