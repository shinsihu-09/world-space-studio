/**
 * Original conservative display invalidation, independent of physical updates.
 * Retain the full surface reconstruction as reference; only mesh work is culled.
 * Dependencies match generateTile's centre, vertex and finite-gradient queries.
 */
import { FACE_NAMES, parseTileId, getTileBounds, faceUVToDirection, directionToFaceUV } from './world-core.js';
import { validateSimulationSurface } from './simulation-surface.js';

const MAX_CACHE_ENTRIES = 256;
const MAX_CACHE_BYTES = 16 * 1024 * 1024;
const dependencies = new Map();
let cacheBytes = 0, cacheHits = 0, cacheMisses = 0, dependencySamples = 0, dependencyIndices = 0;

function checkTile(id, resolution) {
  const tile = parseTileId(id);
  if (!Number.isInteger(resolution) || resolution < 2 || resolution > 128) throw new RangeError('Tile resolution must be an integer between 2 and 128.');
  return tile;
}
function sameWorld(a, b) { return a.radius === b.radius && a.seed === b.seed && a.heightScale === b.heightScale; }

/** Static typed-array bytes only; excludes Map/key/set construction overhead. */
export function getSurfaceDependencyCacheStats() {
  return Object.freeze({ cacheEntries: dependencies.size, cacheBytes, cacheHits, cacheMisses, dependencySamples, dependencyIndices });
}
export function clearSurfaceDependencyCache() {
  dependencies.clear(); cacheBytes = cacheHits = cacheMisses = dependencySamples = dependencyIndices = 0;
}

function tileDependencies(level, tile, resolution) {
  const key = `${level}:${resolution}:${tile.id}`, cached = dependencies.get(key);
  if (cached) {
    dependencies.delete(key); dependencies.set(key, cached); cacheHits++;
    return { indices: cached, hit: true, samples: 0 };
  }
  const n = 2 ** level, row = n + 1, faceSize = row * row, addresses = new Set();
  let samples = 0;
  const read = direction => {
    const { face, u, v } = directionToFaceUV(direction);
    // Keep the sampler's clamp/floor/address expressions exactly. Zero-weight
    // corners are included: this is a conservative support, not a derivative.
    const sx = Math.max(0, Math.min(n, (u + 1) * n / 2)), sy = Math.max(0, Math.min(n, (v + 1) * n / 2));
    const x = Math.min(n - 1, Math.floor(sx)), y = Math.min(n - 1, Math.floor(sy));
    const p = FACE_NAMES.indexOf(face) * faceSize + y * row + x;
    addresses.add(p); addresses.add(p + 1); addresses.add(p + row); addresses.add(p + row + 1); samples++;
  };
  const bounds = getTileBounds(tile.id);
  read(faceUVToDirection(tile.face, (bounds.uMin + bounds.uMax) / 2, (bounds.vMin + bounds.vMax) / 2));
  const gridCount = 2 ** tile.level * resolution, epsilon = Math.min(1e-5, 0.01 / 2 ** level);
  for (let y = 0; y <= resolution; y++) {
    const v = -1 + 2 * (tile.y * resolution + y) / gridCount;
    for (let x = 0; x <= resolution; x++) {
      const u = -1 + 2 * (tile.x * resolution + x) / gridCount;
      const direction = faceUVToDirection(tile.face, u, v);
      read(direction);
      const shifted = Array.from(direction);
      for (let axis = 0; axis < 3; axis++) {
        const original = shifted[axis];
        shifted[axis] = original + epsilon; read(shifted);
        shifted[axis] = original - epsilon; read(shifted);
        shifted[axis] = original;
      }
    }
  }
  const indices = Uint32Array.from([...addresses].sort((a, b) => a - b));
  cacheMisses++; dependencySamples += samples; dependencyIndices += indices.length;
  // A single supported tile fits this budget; keep the guard for future limits.
  if (indices.byteLength <= MAX_CACHE_BYTES) {
    dependencies.set(key, indices); cacheBytes += indices.byteLength;
    while (dependencies.size > MAX_CACHE_ENTRIES || cacheBytes > MAX_CACHE_BYTES) {
      const oldest = dependencies.keys().next().value;
      cacheBytes -= dependencies.get(oldest).byteLength; dependencies.delete(oldest);
    }
  }
  return { indices, hit: false, samples };
}

/**
 * changedVertexCount counts face-array addresses, including seam duplicates.
 * A changed partition, world, level or null/non-null representation falls back
 * to a full rebuild. Callers decide partition identity conservatively.
 */
export function planSurfaceUpdate(previousSurface, nextSurface, { samePartition = true } = {}) {
  if (typeof samePartition !== 'boolean') throw new TypeError('samePartition must be boolean.');
  if (previousSurface != null) validateSimulationSurface(previousSurface, previousSurface.world);
  if (nextSurface != null) validateSimulationSurface(nextSurface, nextSurface.world);
  let mode = 'full', reason = 'partition-changed', changed = null, changedVertexCount = 0, scannedVertices = 0;
  if (samePartition) {
    if (previousSurface == null && nextSurface == null) { mode = 'unchanged'; reason = 'no-surface'; }
    else if (previousSurface == null || nextSurface == null) reason = 'surface-presence-changed';
    else if (!sameWorld(previousSurface.world, nextSurface.world)) reason = 'world-changed';
    else if (previousSurface.level !== nextSurface.level) reason = 'surface-level-changed';
    else {
      const before = previousSurface.values, after = nextSurface.values;
      changed = new Uint8Array(after.length); scannedVertices = after.length;
      for (let i = 0; i < after.length; i++) if (!Object.is(before[i], after[i])) { changed[i] = 1; changedVertexCount++; }
      mode = changedVertexCount ? 'partial' : 'unchanged'; reason = changedVertexCount ? 'surface-values-changed' : 'surface-values-equal';
    }
  }
  const work = { dependencyCacheHits: 0, dependencyCacheMisses: 0, dependencySamples: 0, dependencyIndicesBuilt: 0, dependencyChecks: 0 };
  const getStats = () => Object.freeze({ mode, reason, changedVertexCount, scannedVertices, ...work, cacheEntries: dependencies.size, cacheBytes });
  const affectsTile = (id, resolution = 24) => {
    const tile = checkTile(id, resolution);
    if (mode === 'full') return true;
    if (mode === 'unchanged') return false;
    const support = tileDependencies(nextSurface.level, tile, resolution);
    work[support.hit ? 'dependencyCacheHits' : 'dependencyCacheMisses']++;
    work.dependencySamples += support.samples;
    if (!support.hit) work.dependencyIndicesBuilt += support.indices.length;
    for (const index of support.indices) { work.dependencyChecks++; if (changed[index]) return true; }
    return false;
  };
  return Object.freeze({ mode, reason, changedVertexCount, scannedVertices, affectsTile, getStats });
}
