/** Optional fixed model columns for bounded liquid-storage experiments.
 * Depths/porosity are explicit trial settings, not interpreted geology. The
 * spherical horizontal footprint is multiplied by fixed layer thickness; no
 * shrinking-shell or moving-rock-volume model is implied.
 */
import { parseTileId, validateWorldConfig } from './world-core.js';
import { getSimulationTileArea } from './simulation-grid.js';

export const SUBSURFACE_MODEL_VERSION = 'fixed-column-liquid-storage-test-v1';
export const SUBSURFACE_GEOMETRY = 'fixed-model-tile-prismatic-trial-v1';
export const MAX_SUBSURFACE_COLUMNS = 64;
export const SUBSURFACE_LAYERS = Object.freeze([
  Object.freeze({ id: 'upper', thicknessM: 10, porosity: 0.1 }),
  Object.freeze({ id: 'lower', thicknessM: 40, porosity: 0.05 }),
]);
export const SUBSURFACE_EXCHANGE_KINDS = Object.freeze(['surface-to-upper', 'upper-to-surface', 'upper-to-lower', 'lower-to-upper']);
/** Local exchange bookkeeping must scale with the transfer, not world stock.
 * The subnormal allowance avoids a zero tolerance without a macroscopic floor.
 */
export function subsurfaceTransferTolerance(a, b) { return 1e-12 * Math.max(Math.abs(a), Math.abs(b)) + 8 * Number.MIN_VALUE; }
const plans = new WeakMap();
const bankKeys = ['schemaVersion', 'modelVersion', 'geometry', 'layers', 'columnIds', 'topElevationM', 'waterM3', 'lastTransfer'];
const transferKeys = ['columnId', 'kind', 'requestedM3', 'movedM3', 'sourceTicks', 'sourceRevision', 'revision', 'surfaceLeafCount'];
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const invalid = name => { throw new RangeError(`Invalid subsurface storage: ${name}.`); };
function keys(value, expected, name) {
  if (!plain(value) || Reflect.ownKeys(value).some(key => typeof key !== 'string')
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))
    || Object.keys(value).sort().join('|') !== [...expected].sort().join('|')) invalid(name);
}
function dense(value, maximum, name) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > maximum
    || Reflect.ownKeys(value).length !== value.length + 1 || Object.keys(value).length !== value.length
    || Reflect.ownKeys(value).some(key => typeof key !== 'string')
    || Object.entries(Object.getOwnPropertyDescriptors(value)).some(([key, d]) => key !== 'length' && (!d.enumerable || !Object.hasOwn(d, 'value')))) invalid(name);
}
function tile(id) {
  const result = parseTileId(id);
  if (result.level > 7) invalid('column tile level');
  return result;
}
/** Cube-face quadtrees are nested or disjoint; no approximate spatial mask. */
export function subsurfaceTilesOverlap(aId, bId) {
  const a = tile(aId), b = tile(bId);
  if (a.face !== b.face) return false;
  const coarse = a.level <= b.level ? a : b, fine = coarse === a ? b : a;
  const scale = 2 ** (fine.level - coarse.level);
  return Math.floor(fine.x / scale) === coarse.x && Math.floor(fine.y / scale) === coarse.y;
}
function shape(value) {
  keys(value, bankKeys, 'bank keys');
  if (value.schemaVersion !== 1 || value.modelVersion !== SUBSURFACE_MODEL_VERSION || value.geometry !== SUBSURFACE_GEOMETRY) invalid('model/geometry version');
  dense(value.layers, 2, 'layers');
  if (value.layers.length !== 2) invalid('layer count');
  for (let i = 0; i < 2; i++) {
    keys(value.layers[i], ['id', 'thicknessM', 'porosity'], 'layer keys');
    for (const key of ['id', 'thicknessM', 'porosity']) if (!Object.is(value.layers[i][key], SUBSURFACE_LAYERS[i][key])) invalid(`layer ${key}`);
  }
  dense(value.columnIds, MAX_SUBSURFACE_COLUMNS, 'column ids');
  if (!value.columnIds.length) invalid('empty column bank');
  for (let i = 0; i < value.columnIds.length; i++) {
    const id = value.columnIds[i]; tile(id);
    if (i > 0 && id <= value.columnIds[i - 1]) invalid('column order/duplicates');
    for (let j = 0; j < i; j++) if (subsurfaceTilesOverlap(id, value.columnIds[j])) invalid('overlapping columns');
  }
  if (!(value.topElevationM instanceof Float64Array) || Object.getPrototypeOf(value.topElevationM) !== Float64Array.prototype
    || value.topElevationM.length !== value.columnIds.length || !(value.waterM3 instanceof Float64Array)
    || Object.getPrototypeOf(value.waterM3) !== Float64Array.prototype || value.waterM3.length !== 2 * value.columnIds.length) invalid('typed column arrays');
  if (!(value.topElevationM.buffer instanceof ArrayBuffer) || !(value.waterM3.buffer instanceof ArrayBuffer)
    || value.topElevationM.buffer === value.waterM3.buffer || value.topElevationM.byteOffset !== 0 || value.waterM3.byteOffset !== 0
    || value.topElevationM.byteLength !== value.topElevationM.buffer.byteLength || value.waterM3.byteLength !== value.waterM3.buffer.byteLength) invalid('shared or aliased column arrays');
  for (const v of value.topElevationM) if (!Number.isFinite(v)) invalid('top elevation');
  for (const v of value.waterM3) if (!Number.isFinite(v) || v < 0 || Object.is(v, -0)) invalid('stored water');
  const last = value.lastTransfer;
  if (last !== null) {
    keys(last, transferKeys, 'transfer keys');
    if (!value.columnIds.includes(last.columnId) || !SUBSURFACE_EXCHANGE_KINDS.includes(last.kind)) invalid('transfer column/kind');
    if (!Number.isFinite(last.requestedM3) || last.requestedM3 <= 0 || !Number.isFinite(last.movedM3) || last.movedM3 <= 0
      || Math.abs(last.requestedM3 - last.movedM3) > subsurfaceTransferTolerance(last.requestedM3, last.movedM3)) invalid('transfer volume');
    if (typeof last.sourceTicks !== 'string' || !/^(0|[1-9]\d*)$/.test(last.sourceTicks) || last.sourceTicks.length > 100) invalid('transfer clock');
    if (!Number.isSafeInteger(last.sourceRevision) || last.sourceRevision < 0 || !Number.isSafeInteger(last.revision)
      || last.revision !== last.sourceRevision + 1 || !Number.isSafeInteger(last.surfaceLeafCount) || last.surfaceLeafCount < 0
      || (last.kind.includes('surface') ? last.surfaceLeafCount < 1 : last.surfaceLeafCount !== 0)) invalid('transfer counters');
  }
  return value;
}

export function validateSubsurface(value, world) {
  shape(value);
  const radius = validateWorldConfig(world).radius;
  for (let i = 0; i < value.columnIds.length; i++) {
    if (!Number.isFinite(radius + value.topElevationM[i]) || radius + value.topElevationM[i] - 50 <= 0) invalid('column radial support');
    const area = getSimulationTileArea(value.columnIds[i], radius);
    for (let layer = 0; layer < 2; layer++) {
      const setting = value.layers[layer], capacity = area * setting.thicknessM * setting.porosity;
      if (!Number.isFinite(capacity) || capacity <= 0 || value.waterM3[2 * i + layer] > capacity) invalid('layer capacity');
    }
  }
  return value;
}

export function freezeSubsurface(value) {
  if (value === undefined) return value;
  shape(value);
  for (const layer of value.layers) Object.freeze(layer);
  Object.freeze(value.layers); Object.freeze(value.columnIds);
  if (value.lastTransfer) Object.freeze(value.lastTransfer);
  // Typed values remain read-only by accepted-state contract, not deep frozen.
  return Object.freeze(value);
}

export function cloneSubsurface(value) {
  if (value === undefined) return value;
  shape(value);
  return { schemaVersion: value.schemaVersion, modelVersion: value.modelVersion, geometry: value.geometry,
    layers: value.layers.map(layer => ({ ...layer })), columnIds: value.columnIds.slice(),
    topElevationM: value.topElevationM.slice(), waterM3: value.waterM3.slice(), lastTransfer: value.lastTransfer === null ? null : { ...value.lastTransfer } };
}

export function sameSubsurface(a, b) {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  shape(a); shape(b);
  if (a.columnIds.length !== b.columnIds.length) return false;
  for (let i = 0; i < a.columnIds.length; i++) if (a.columnIds[i] !== b.columnIds[i] || !Object.is(a.topElevationM[i], b.topElevationM[i])) return false;
  for (let i = 0; i < a.waterM3.length; i++) if (!Object.is(a.waterM3[i], b.waterM3[i])) return false;
  if (a.lastTransfer === null || b.lastTransfer === null) return a.lastTransfer === b.lastTransfer;
  return transferKeys.every(key => Object.is(a.lastTransfer[key], b.lastTransfer[key]));
}

export function subsurfaceWater(value) {
  if (value === undefined) return 0;
  let sum = 0, correction = 0;
  for (const v of value.waterM3) {
    const next = sum + v;
    correction += Math.abs(sum) >= Math.abs(v) ? (sum - next) + v : (v - next) + sum;
    sum = next;
  }
  const result = sum + correction;
  if (!Number.isFinite(result)) invalid('total stored water overflow');
  return result;
}

export function subsurfaceBytes(value) { return value === undefined ? 0 : value.topElevationM.byteLength + value.waterM3.byteLength; }

export function prepareSubsurfacePlan(base, replacement) {
  if (!base || typeof base !== 'object' || !base.world || !base.grid || !base.fields) invalid('plan source state');
  validateSubsurface(replacement, base.world);
  const owned = freezeSubsurface(cloneSubsurface(replacement));
  const plan = Object.freeze({ kind: 'prepared-subsurface-state-v1' });
  plans.set(plan, { base, revision: base.revision, grid: base.grid, fields: base.fields, clock: base.clock,
    ledger: base.ledger, previous: base.subsurface, replacement: owned });
  return plan;
}

export function resolveSubsurfacePlan(plan, base) {
  const record = plans.get(plan);
  if (!record || record.base !== base || record.revision !== base.revision || record.grid !== base.grid
    || record.fields !== base.fields || record.clock !== base.clock || record.ledger !== base.ledger || record.previous !== base.subsurface) invalid('forged or stale prepared plan');
  // A public resolver never exposes the private retained snapshot's arrays.
  return freezeSubsurface(cloneSubsurface(record.replacement));
}
