/**
 * Disposable, continuous display reconstruction of accepted finite-volume state.
 * The solver never reads this interpolation. Cell elevations remain authoritative;
 * a shared-vertex residual augments the seeded reference surface for both views.
 * Original implementation; no third-party code.
 */
import { FACE_NAMES, validateWorldConfig, parseTileId, directionToFaceUV, faceUVToDirection, sampleHeight } from './world-core.js';

export const SIMULATION_SURFACE_VERSION = 'simulation-surface-v1';
const MAX_LEVEL = 7;
const LEAF_TOPOLOGY = 'cube-sphere-leaf-fv-v1';
const projectionAreaCache = new Map();
// Geometry is read-only with the accepted grid. Weak keys release a stencil
// when no state or renderer owns that partition any longer.
const leafProjectionCache = new WeakMap();
const projectionVertexCache = new Map();

// Cube faces are rotations of the same spherical quadrilateral. Cache one
// face's unit-sphere areas, without allocating an entire solver grid. Across
// levels 0..7 this cache contains fewer than 175 KiB of Float64 values.
function projectionAreas(level) {
  if (projectionAreaCache.has(level)) return projectionAreaCache.get(level);
  const n = 2 ** level, areas = new Float64Array(n * n);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const triangle = (a, b, c) => {
    const cross = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]];
    return 2 * Math.atan2(Math.abs(dot(a, cross)), 1 + dot(a, b) + dot(b, c) + dot(c, a));
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u0 = -1 + 2 * x / n, u1 = -1 + 2 * (x + 1) / n;
    const v0 = -1 + 2 * y / n, v1 = -1 + 2 * (y + 1) / n;
    const a = faceUVToDirection('PX', u0, v0), b = faceUVToDirection('PX', u1, v0);
    const c = faceUVToDirection('PX', u1, v1), d = faceUVToDirection('PX', u0, v1);
    areas[y * n + x] = triangle(a, b, c) + triangle(a, c, d);
  }
  projectionAreaCache.set(level, areas);
  return areas;
}

function vertexKey(face, x, y, n) {
  const u = -n + 2 * x, v = -n + 2 * y;
  switch (face) {
    case 'PX': return `${n},${v},${-u}`;
    case 'NX': return `${-n},${v},${u}`;
    case 'PY': return `${u},${n},${-v}`;
    case 'NY': return `${u},${-n},${v}`;
    case 'PZ': return `${u},${v},${n}`;
    case 'NZ': return `${-u},${v},${-n}`;
    default: throw new RangeError('Invalid reconstruction face.');
  }
}

/** A zero residual uses null, preserving the original height/normal fast path. */
export function createSimulationSurface(state) {
  if (!state?.grid || !state.fields) throw new TypeError('Accepted simulation state is required.');
  const world = validateWorldConfig(state.world), { grid, fields } = state;
  if (grid.topology === LEAF_TOPOLOGY) return createLeafSimulationSurface(state, world);
  const n = 2 ** grid.level, count = 6 * n * n;
  if (!Number.isInteger(grid.level) || grid.level < 0 || grid.level > MAX_LEVEL || grid.cellCount !== count || grid.radius !== world.radius || grid.cellIds.length !== count || grid.areas.length !== count || grid.centers.length !== 3 * count) throw new RangeError('Invalid reconstruction grid.');
  for (const key of ['bedrockElevation', 'sedimentMass', 'solidDensity', 'porosity']) if (!(fields[key] instanceof Float64Array) || fields[key].length !== count) throw new TypeError(`Invalid surface state field: ${key}`);
  const sums = new Map();
  let nonzero = false;
  for (let index = 0; index < count; index++) {
    const { face, level, x, y } = parseTileId(grid.cellIds[index]);
    if (level !== grid.level) throw new RangeError('Mixed reconstruction grid levels.');
    const area = grid.areas[index], mass = fields.sedimentMass[index], density = fields.solidDensity[index], porosity = fields.porosity[index];
    if (!Number.isFinite(area) || area <= 0 || !Number.isFinite(mass) || mass < 0 || !Number.isFinite(density) || density <= 0 || !Number.isFinite(porosity) || porosity < 0 || porosity >= 1) throw new RangeError('Invalid surface reconstruction material.');
    const height = fields.bedrockElevation[index] + (mass / (density * (1 - porosity))) / area;
    const reference = sampleHeight(grid.centers.subarray(3 * index, 3 * index + 3), world), offset = height - reference;
    if (!Number.isFinite(offset) || world.radius + height <= 0) throw new RangeError('Surface elevation must define a finite positive radius.');
    if (offset !== 0) nonzero = true;
    for (const [vx, vy] of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]) {
      const key = vertexKey(face, vx, vy, n), previous = sums.get(key);
      if (previous) { previous[0] += offset * area; previous[1] += area; }
      else sums.set(key, [offset * area, area]);
    }
  }
  if (!nonzero) return null;
  return surfaceSnapshot(state, world, n, sums);
}

/**
 * Replicate each accepted leaf's residual on a bounded uniform display grid.
 * Virtual descendants receive their exact spherical-area share of the leaf's
 * area, then use the same canonical shared vertices as the uniform path.
 * This is a continuous display projection, never a conservative solver remap.
 * Refining a cell can change this interpolant because the seed reference is
 * evaluated at each new leaf's own centre; no display-invariance claim is made.
 */
function createLeafSimulationSurface(state, world) {
  const { grid, fields } = state, count = grid.cellCount;
  if (!Number.isInteger(grid.level) || grid.level < 0 || grid.level > MAX_LEVEL || !Number.isInteger(grid.minLevel) || grid.minLevel < 0 || grid.minLevel > grid.level || !Number.isSafeInteger(count) || count < 6 || count > 6 * 4 ** grid.level || grid.radius !== world.radius || grid.cellIds?.length !== count || !(grid.areas instanceof Float64Array) || grid.areas.length !== count || !(grid.centers instanceof Float64Array) || grid.centers.length !== 3 * count) throw new RangeError('Invalid leaf reconstruction grid.');
  for (const key of ['bedrockElevation', 'sedimentMass', 'solidDensity', 'porosity']) if (!(fields[key] instanceof Float64Array) || fields[key].length !== count) throw new TypeError(`Invalid surface state field: ${key}`);
  const stencil = leafProjectionStencil(grid), { n, faceVertices, offsets, starts, weights, first, areas } = stencil;
  const sums = new Float64Array(areas.length), row = n + 1;
  let nonzero = false;
  for (let index = 0; index < count; index++) {
    const area = grid.areas[index], mass = fields.sedimentMass[index], density = fields.solidDensity[index], porosity = fields.porosity[index];
    if (!Number.isFinite(area) || area <= 0 || !Number.isFinite(mass) || mass < 0 || !Number.isFinite(density) || density <= 0 || !Number.isFinite(porosity) || porosity < 0 || porosity >= 1) throw new RangeError('Invalid surface reconstruction material.');
    const height = fields.bedrockElevation[index] + (mass / (density * (1 - porosity))) / area;
    const reference = sampleHeight(grid.centers.subarray(3 * index, 3 * index + 3), world), offset = height - reference;
    if (!Number.isFinite(offset) || world.radius + height <= 0) throw new RangeError('Surface elevation must define a finite positive radius.');
    if (offset !== 0) nonzero = true;
    for (let k = offsets[index]; k < offsets[index + 1]; k++) {
      const p = starts[k], value = offset * weights[k], mask = first[k];
      // Preserve the original first-assignment and later-addition order,
      // including Float64 cancellation and signed zero at shared vertices.
      let v = faceVertices[p]; if (mask & 1) sums[v] = value; else sums[v] += value;
      v = faceVertices[p + 1]; if (mask & 2) sums[v] = value; else sums[v] += value;
      v = faceVertices[p + row]; if (mask & 4) sums[v] = value; else sums[v] += value;
      v = faceVertices[p + row + 1]; if (mask & 8) sums[v] = value; else sums[v] += value;
    }
  }
  if (!nonzero) return null;
  const values = new Float64Array(faceVertices.length);
  let maxAbsOffset = 0;
  for (let i = 0; i < values.length; i++) {
    const v = faceVertices[i], value = sums[v] / areas[v];
    if (!Number.isFinite(value)) throw new RangeError('Surface reconstruction overflow.');
    values[i] = value; maxAbsOffset = Math.max(maxAbsOffset, Math.abs(value));
  }
  return Object.freeze({ version: SIMULATION_SURFACE_VERSION, level: grid.level, world: Object.freeze({ radius: world.radius, seed: world.seed, heightScale: world.heightScale }), revision: state.revision, values, maxAbsOffset });
}

/** Canonical shared-vertex indices depend only on bounded display level. */
function projectionVertices(level) {
  if (projectionVertexCache.has(level)) return projectionVertexCache.get(level);
  const n = 2 ** level, faceSize = (n + 1) ** 2, faceVertices = new Uint32Array(6 * faceSize), indices = new Map();
  for (let f = 0; f < 6; f++) for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
    const key = vertexKey(FACE_NAMES[f], x, y, n);
    if (!indices.has(key)) indices.set(key, indices.size);
    faceVertices[f * faceSize + y * (n + 1) + x] = indices.get(key);
  }
  const value = Object.freeze({ faceVertices, vertexCount: indices.size });
  projectionVertexCache.set(level, value);
  return value;
}

/**
 * Compile and check one complete leaf partition, without state-dependent data.
 * Construction retains the former leaf/descendant/corner traversal exactly.
 * Revisions reuse only geometry; material validation and residuals run afresh.
 * Cost remains O(6*4^maxLevel), including when the leaf count is much smaller.
 */
function leafProjectionStencil(grid) {
  if (leafProjectionCache.has(grid)) return leafProjectionCache.get(grid);
  const n = 2 ** grid.level, virtualCount = 6 * n * n, unitAreas = projectionAreas(grid.level);
  const { faceVertices, vertexCount } = projectionVertices(grid.level), row = n + 1, faceSize = row * row;
  const coverage = new Uint8Array(virtualCount), offsets = new Uint32Array(grid.cellCount + 1);
  const starts = new Uint32Array(virtualCount), weights = new Float64Array(virtualCount), first = new Uint8Array(virtualCount), areas = new Float64Array(vertexCount);
  let position = 0, actualMin = grid.level, actualMax = 0;
  for (let index = 0; index < grid.cellCount; index++) {
    const { face, level, x, y } = parseTileId(grid.cellIds[index]);
    if (level < grid.minLevel || level > grid.level) throw new RangeError('Leaf reconstruction level is outside its bounds.');
    actualMin = Math.min(actualMin, level); actualMax = Math.max(actualMax, level);
    const area = grid.areas[index];
    if (!Number.isFinite(area) || area <= 0) throw new RangeError('Invalid surface reconstruction material.');
    const scale = 2 ** (grid.level - level), x0 = x * scale, y0 = y * scale, faceIndex = FACE_NAMES.indexOf(face), faceOffset = faceIndex * n * n;
    let descendantArea = 0;
    for (let vy = y0; vy < y0 + scale; vy++) for (let vx = x0; vx < x0 + scale; vx++) descendantArea += unitAreas[vy * n + vx];
    const weightScale = area / descendantArea;
    offsets[index] = position;
    for (let vy = y0; vy < y0 + scale; vy++) for (let vx = x0; vx < x0 + scale; vx++) {
      const slot = faceOffset + vy * n + vx;
      if (coverage[slot]) throw new RangeError('Leaf reconstruction cells overlap.');
      coverage[slot] = 1;
      const weight = unitAreas[vy * n + vx] * weightScale, p = faceIndex * faceSize + vy * row + vx;
      starts[position] = p; weights[position] = weight;
      for (let corner = 0; corner < 4; corner++) {
        const v = faceVertices[p + (corner & 1) + (corner >> 1) * row];
        if (areas[v] === 0) { areas[v] = weight; first[position] |= 1 << corner; }
        else areas[v] += weight;
      }
      position++;
    }
  }
  offsets[grid.cellCount] = position;
  if (actualMin !== grid.minLevel || actualMax !== grid.level || position !== virtualCount || coverage.some(value => value !== 1)) throw new RangeError('Leaf reconstruction does not cover one complete sphere.');
  const stencil = Object.freeze({ n, faceVertices, offsets, starts, weights, first, areas });
  leafProjectionCache.set(grid, stencil);
  return stencil;
}

function surfaceSnapshot(state, world, n, sums) {
  const faceSize = (n + 1) ** 2, values = new Float64Array(6 * faceSize);
  let maxAbsOffset = 0;
  for (let f = 0; f < FACE_NAMES.length; f++) for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
    const [sum, area] = sums.get(vertexKey(FACE_NAMES[f], x, y, n));
    const value = sum / area;
    if (!Number.isFinite(value)) throw new RangeError('Surface reconstruction overflow.');
    values[f * faceSize + y * (n + 1) + x] = value;
    maxAbsOffset = Math.max(maxAbsOffset, Math.abs(value));
  }
  return Object.freeze({ version: SIMULATION_SURFACE_VERSION, level: state.grid.level, world: Object.freeze({ radius: world.radius, seed: world.seed, heightScale: world.heightScale }), revision: state.revision, values, maxAbsOffset });
}

/** Validate once per build, never per vertex. Typed arrays are read-only by contract. */
export function validateSimulationSurface(surface, config) {
  if (surface == null) return null;
  const world = validateWorldConfig(config);
  if (surface.version !== SIMULATION_SURFACE_VERSION || !Number.isInteger(surface.level) || surface.level < 0 || surface.level > MAX_LEVEL || !Number.isSafeInteger(surface.revision) || surface.revision < 0) throw new RangeError('Unsupported surface reconstruction.');
  if (!surface.world || surface.world.radius !== world.radius || surface.world.seed !== world.seed || surface.world.heightScale !== world.heightScale) throw new RangeError('Surface reconstruction belongs to another world.');
  const n = 2 ** surface.level;
  if (!(surface.values instanceof Float64Array) || surface.values.length !== 6 * (n + 1) ** 2 || !Number.isFinite(surface.maxAbsOffset) || surface.maxAbsOffset < 0) throw new TypeError('Invalid surface reconstruction values.');
  let maximum = 0;
  for (const value of surface.values) {
    if (!Number.isFinite(value)) throw new RangeError('Non-finite surface reconstruction.');
    maximum = Math.max(maximum, Math.abs(value));
  }
  if (maximum !== surface.maxAbsOffset) throw new RangeError('Surface reconstruction bounds are inconsistent.');
  // Shared edges must have exactly the same vertex values on either face.
  const seams = new Map(), faceSize = (n + 1) ** 2;
  for (let f = 0; f < 6; f++) for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
    if (x !== 0 && x !== n && y !== 0 && y !== n) continue;
    const key = vertexKey(FACE_NAMES[f], x, y, n), value = surface.values[f * faceSize + y * (n + 1) + x];
    if (seams.has(key) && seams.get(key) !== value) throw new RangeError('Surface reconstruction has a cube-face seam.');
    seams.set(key, value);
  }
  return surface;
}

/** Bilinear residual in shared cube-face vertices; input must be validated. */
export function sampleSurfaceOffset(surface, direction) {
  if (!surface) return 0;
  const { face, u, v } = directionToFaceUV(direction), n = 2 ** surface.level;
  const sx = Math.max(0, Math.min(n, (u + 1) * n / 2)), sy = Math.max(0, Math.min(n, (v + 1) * n / 2));
  const x = Math.min(n - 1, Math.floor(sx)), y = Math.min(n - 1, Math.floor(sy)), fx = sx - x, fy = sy - y;
  const p = FACE_NAMES.indexOf(face) * (n + 1) ** 2 + y * (n + 1) + x, a = surface.values;
  const low = a[p] + (a[p + 1] - a[p]) * fx, high = a[p + n + 1] + (a[p + n + 2] - a[p + n + 1]) * fx;
  return low + (high - low) * fy;
}

/** Tangent derivative of only the cheap residual; seeded gradient stays analytic. */
export function surfaceOffsetGradient(surface, direction, out = new Float64Array(4)) {
  out[0] = sampleSurfaceOffset(surface, direction);
  if (!surface) { out[1] = out[2] = out[3] = 0; return out; }
  const epsilon = Math.min(1e-5, 0.01 / 2 ** surface.level);
  const p = Array.from(direction);
  for (let axis = 0; axis < 3; axis++) {
    const original = p[axis];
    p[axis] = original + epsilon; const plus = sampleSurfaceOffset(surface, p);
    p[axis] = original - epsilon; const minus = sampleSurfaceOffset(surface, p);
    p[axis] = original; out[axis + 1] = (plus - minus) / (2 * epsilon);
  }
  return out;
}
