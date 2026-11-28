/**
 * Original limited spherical surface-normal correction for the storage graph.
 * Geometry is independent of rendering and read-only with the accepted grid.
 * A bounded positive factor retains the graph's head ordering; it is not an
 * unrestricted multipoint flux or a proof of physical PDE spatial accuracy.
 */
import { getTileBounds, faceUVToDirection, parseTileId } from './world-core.js';
import { gridCellEdgeRange, gridPartitionKey, validateSimulationGrid } from './simulation-grid.js';

const geometryCache = new WeakMap(), workspaceProofs = new WeakMap();
// Worker messages clone grid headers/arrays. One strong most-recent entry can
// share coefficients across exact clones; it never grows with partition count.
// Both accepted source and incoming geometry retain the read-only contract.
let mostRecentGeometry = null;
const GEOMETRY_HEADERS = Object.freeze(['schemaVersion', 'topology', 'ordering', 'level', 'minLevel', 'radius', 'cellCount', 'edgeCount']);
const GEOMETRY_ARRAYS = Object.freeze(['centers', 'areas', 'neighbors', 'cellEdges', 'edgeSigns', 'edgeCells', 'edgeLengths', 'centerDistances', 'cellOffsets', 'cellLevels', 'cellSides']);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalized = vector => {
  const length = Math.hypot(...vector);
  return Number.isFinite(length) && length > 0 ? vector.map(value => value / length) : null;
};

/** Angular logarithmic displacement, tangent at the unit direction origin. */
function logarithm(origin, direction) {
  const cosine = dot(origin, direction), sine = Math.hypot(...cross(origin, direction));
  if (!(sine > 0) || !Number.isFinite(sine)) return null;
  const angleOverSine = Math.atan2(sine, cosine) / sine;
  return direction.map((value, axis) => (value - cosine * origin[axis]) * angleOverSine);
}

function tangentFrame(center) {
  const axis = Math.abs(center[0]) <= Math.abs(center[1]) && Math.abs(center[0]) <= Math.abs(center[2]) ? [1, 0, 0] : Math.abs(center[1]) <= Math.abs(center[2]) ? [0, 1, 0] : [0, 0, 1];
  const first = normalized(cross(axis, center));
  return [first, cross(center, first)];
}

// The transpose of parallel transport p -> m, applied to a face coefficient c:
// c·PT(g) = [c - m(c·(p+m))/(1+p·m)]·g. This lets each trial use cached scalar
// products instead of constructing transported vectors at every shared edge.
function transportedCoefficient(coefficient, center, midpoint) {
  const sum = center.map((value, axis) => value + midpoint[axis]);
  const denominator = 1 + dot(center, midpoint);
  if (!(denominator > 1e-12)) return null;
  const factor = dot(coefficient, sum) / denominator;
  const result = coefficient.map((value, axis) => 0.5 * (value - factor * midpoint[axis]));
  return result.every(Number.isFinite) ? result : null;
}

function sameGridGeometry(left, right) {
  if (GEOMETRY_HEADERS.some(key => !Object.is(left[key], right[key]))) return false;
  for (const key of ['cellIds', 'edgeIds']) {
    if (left[key].length !== right[key].length) return false;
    for (let i = 0; i < left[key].length; i++) if (left[key][i] !== right[key][i]) return false;
  }
  const leftEntries = left.cellIndex.entries(), rightEntries = right.cellIndex.entries();
  if (left.cellIndex.size !== right.cellIndex.size) return false;
  for (let i = 0; i < left.cellIndex.size; i++) {
    const a = leftEntries.next().value, b = rightEntries.next().value;
    if (a[0] !== b[0] || !Object.is(a[1], b[1])) return false;
  }
  for (const key of GEOMETRY_ARRAYS) {
    const a = left[key], b = right[key];
    if (a === undefined || b === undefined) { if (a !== b) return false; continue; }
    if (a.constructor !== b.constructor || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

function geometryFor(grid) {
  if (geometryCache.has(grid)) {
    const geometry = geometryCache.get(grid);
    mostRecentGeometry = { grid, geometry, key: gridPartitionKey(grid) };
    return geometry;
  }
  validateSimulationGrid(grid);
  const key = gridPartitionKey(grid);
  if (mostRecentGeometry?.key === key && sameGridGeometry(mostRecentGeometry.grid, grid)) {
    const geometry = mostRecentGeometry.geometry;
    geometryCache.set(grid, geometry); mostRecentGeometry = { grid, geometry, key };
    return geometry;
  }
  const count = grid.cellCount, edges = grid.edgeCount, incidences = grid.neighbors.length;
  const gradientCoefficients = new Float64Array(3 * incidences), cellValid = new Uint8Array(count);
  const normalRatio = new Float64Array(edges), correctionA = new Float64Array(3 * edges), correctionB = new Float64Array(3 * edges), edgeValid = new Uint8Array(edges);
  const finerCells = new Int32Array(edges).fill(-1), finerSides = new Uint8Array(edges);
  const levels = Uint8Array.from(grid.cellIds, id => parseTileId(id).level);
  let degenerateCells = 0, degenerateEdges = 0, maxNonorthogonalityRadians = 0, minNormalDistanceM = Infinity;

  for (let i = 0; i < count; i++) {
    const [start, end] = gridCellEdgeRange(grid, i), center = grid.centers.subarray(3 * i, 3 * i + 3), frame = tangentFrame(center);
    const offsets = [];
    let scale = 0;
    for (let p = start; p < end; p++) {
      const edge = grid.cellEdges[p];
      if (finerCells[edge] < 0 || levels[i] > levels[finerCells[edge]]) { finerCells[edge] = i; finerSides[edge] = grid.cellSides ? grid.cellSides[p] : p % 4; }
      const j = grid.neighbors[p], displacement = logarithm(center, grid.centers.subarray(3 * j, 3 * j + 3));
      const offset = displacement ? [dot(displacement, frame[0]), dot(displacement, frame[1])] : null;
      offsets.push(offset); if (offset) scale = Math.max(scale, Math.hypot(...offset));
    }
    if (!(scale > 0) || offsets.some(value => value === null)) { degenerateCells++; continue; }
    let xx = 0, xy = 0, yy = 0;
    for (const offset of offsets) {
      offset[0] /= scale; offset[1] /= scale;
      const inverse = 1 / (offset[0] ** 2 + offset[1] ** 2);
      xx += offset[0] ** 2 * inverse; xy += offset[0] * offset[1] * inverse; yy += offset[1] ** 2 * inverse;
    }
    const determinant = xx * yy - xy * xy;
    if (!Number.isFinite(determinant) || determinant <= 1e-12 * (xx + yy) ** 2) { degenerateCells++; continue; }
    let valid = true;
    for (let p = start; p < end; p++) {
      const [x, y] = offsets[p - start], inverse = 1 / (x * x + y * y);
      const first = (yy * x - xy * y) / determinant * inverse / scale / grid.radius;
      const second = (xx * y - xy * x) / determinant * inverse / scale / grid.radius;
      for (let axis = 0; axis < 3; axis++) {
        const value = first * frame[0][axis] + second * frame[1][axis];
        gradientCoefficients[3 * p + axis] = value; valid &&= Number.isFinite(value);
      }
    }
    if (valid) cellValid[i] = 1; else degenerateCells++;
  }

  const sideVertices = [[3, 2], [1, 2], [0, 1], [0, 3]];
  for (let edge = 0; edge < edges; edge++) {
    const i = finerCells[edge], { face } = parseTileId(grid.cellIds[i]), bounds = getTileBounds(grid.cellIds[i]);
    const vertices = [[bounds.uMin, bounds.vMin], [bounds.uMax, bounds.vMin], [bounds.uMax, bounds.vMax], [bounds.uMin, bounds.vMax]].map(([u, v]) => faceUVToDirection(face, u, v));
    const [first, second] = sideVertices[finerSides[edge]], v0 = vertices[first], v1 = vertices[second];
    const length = grid.radius * Math.atan2(Math.hypot(...cross(v0, v1)), dot(v0, v1));
    if (Math.abs(length - grid.edgeLengths[edge]) > Math.max(1e-8, length * 1e-12)) throw new RangeError('Shared normal segment does not match the accepted interface length.');
    const midpoint = normalized(v0.map((value, axis) => value + v1[axis]));
    let normal = normalized(cross(v0, v1));
    const a = grid.edgeCells[2 * edge], b = grid.edgeCells[2 * edge + 1], ca = grid.centers.subarray(3 * a, 3 * a + 3), cb = grid.centers.subarray(3 * b, 3 * b + 3);
    if (!midpoint || !normal) { degenerateEdges++; continue; }
    if (dot(normal, cb.map((value, axis) => value - ca[axis])) < 0) normal = normal.map(value => -value);
    const da = logarithm(midpoint, ca), db = logarithm(midpoint, cb);
    if (!da || !db) { degenerateEdges++; continue; }
    const displacement = db.map((value, axis) => (value - da[axis]) * grid.radius), normalDistance = dot(normal, displacement), lengthDisplacement = Math.hypot(...displacement);
    const ratio = grid.centerDistances[edge] / normalDistance;
    if (!(normalDistance > 1e-8 * grid.centerDistances[edge]) || !Number.isFinite(ratio) || !Number.isFinite(lengthDisplacement)) { degenerateEdges++; continue; }
    const correction = normal.map((value, axis) => value - displacement[axis] / normalDistance);
    const fromA = transportedCoefficient(correction, ca, midpoint), fromB = transportedCoefficient(correction, cb, midpoint);
    if (!fromA || !fromB) { degenerateEdges++; continue; }
    normalRatio[edge] = ratio; correctionA.set(fromA, 3 * edge); correctionB.set(fromB, 3 * edge); edgeValid[edge] = 1;
    maxNonorthogonalityRadians = Math.max(maxNonorthogonalityRadians, Math.acos(Math.min(1, Math.max(-1, normalDistance / lengthDisplacement))));
    minNormalDistanceM = Math.min(minNormalDistanceM, normalDistance);
  }
  const typedBytes = gradientCoefficients.byteLength + cellValid.byteLength + normalRatio.byteLength + correctionA.byteLength + correctionB.byteLength + edgeValid.byteLength;
  const stats = Object.freeze({ cells: count, edges, incidences, typedBytes, degenerateCells, degenerateEdges, maxNonorthogonalityRadians, minNormalDistanceM: minNormalDistanceM === Infinity ? 0 : minNormalDistanceM });
  const geometry = Object.freeze({ gradientCoefficients, cellValid, normalRatio, correctionA, correctionB, edgeValid, stats });
  geometryCache.set(grid, geometry); mostRecentGeometry = { grid, geometry, key }; return geometry;
}

/** Buffers belong to one call; a grid's cached geometry can serve many calls. */
export function createHydrologyNormalWorkspace(grid, { diagnostics = false } = {}) {
  if (typeof diagnostics !== 'boolean') throw new TypeError('Normal-gradient diagnostics must be boolean.');
  const geometry = geometryFor(grid), gradients = new Float64Array(3 * grid.cellCount), factors = new Float64Array(grid.edgeCount);
  const unlimitedSlopes = diagnostics ? new Float64Array(grid.edgeCount) : null;
  const workspace = Object.freeze({ gradients, factors, unlimitedSlopes });
  workspaceProofs.set(workspace, { grid, geometry, gradients, factors, unlimitedSlopes, stats: { limitedEdges: 0, fallbackEdges: 0, zeroJumpEdges: 0 } });
  return workspace;
}

/** Refresh all state-dependent slopes, including after sources or a retry. */
export function updateHydrologyNormalFactors(grid, head, workspace) {
  const proof = workspaceProofs.get(workspace);
  if (!proof || proof.grid !== grid) throw new RangeError('Normal-gradient workspace belongs to a different grid.');
  if (!(head instanceof Float64Array) || head.length !== grid.cellCount) throw new TypeError('Normal-gradient heads must match the accepted cells.');
  for (const value of head) if (!Number.isFinite(value)) throw new RangeError('Normal-gradient head is not finite.');
  const { geometry, gradients, factors, unlimitedSlopes, stats } = proof;
  stats.limitedEdges = 0; stats.fallbackEdges = 0; stats.zeroJumpEdges = 0;
  for (let i = 0; i < grid.cellCount; i++) {
    let gx = 0, gy = 0, gz = 0;
    const [start, end] = gridCellEdgeRange(grid, i);
    for (let p = start; p < end; p++) {
      const difference = head[grid.neighbors[p]] - head[i];
      gx += geometry.gradientCoefficients[3 * p] * difference;
      gy += geometry.gradientCoefficients[3 * p + 1] * difference;
      gz += geometry.gradientCoefficients[3 * p + 2] * difference;
    }
    const valid = geometry.cellValid[i] && Number.isFinite(gx) && Number.isFinite(gy) && Number.isFinite(gz);
    gradients[3 * i] = valid ? gx : NaN; gradients[3 * i + 1] = valid ? gy : NaN; gradients[3 * i + 2] = valid ? gz : NaN;
  }
  for (let edge = 0; edge < grid.edgeCount; edge++) {
    const a = 3 * grid.edgeCells[2 * edge], b = 3 * grid.edgeCells[2 * edge + 1], offset = 3 * edge;
    const base = (head[b / 3] - head[a / 3]) / grid.centerDistances[edge];
    let candidate = base, valid = geometry.edgeValid[edge] && Number.isFinite(base);
    if (valid) {
      candidate = base * geometry.normalRatio[edge];
      for (let axis = 0; axis < 3; axis++) candidate += geometry.correctionA[offset + axis] * gradients[a + axis] + geometry.correctionB[offset + axis] * gradients[b + axis];
      valid = Number.isFinite(candidate);
    }
    if (unlimitedSlopes) unlimitedSlopes[edge] = valid ? candidate : base;
    if (!valid) { factors[edge] = 1; stats.fallbackEdges++; continue; }
    if (base === 0) { factors[edge] = 1; stats.zeroJumpEdges++; continue; }
    const ratio = candidate / base;
    if (!Number.isFinite(ratio)) { factors[edge] = 1; stats.fallbackEdges++; continue; }
    const factor = Math.max(0.5, Math.min(1.5, ratio));
    factors[edge] = factor;
    if (factor !== ratio) stats.limitedEdges++;
  }
  return factors;
}

/** Transient diagnostics do not enter accepted-state or checkpoint metadata. */
export function getHydrologyNormalDiagnostics(workspace) {
  const proof = workspaceProofs.get(workspace);
  if (!proof) throw new RangeError('Unknown normal-gradient workspace.');
  return Object.freeze({ ...proof.stats });
}
export function getHydrologyNormalGeometryStats(grid) { return geometryFor(grid).stats; }
export function estimateHydrologyNormalGeometryBytes(grid) { return geometryFor(grid).stats.typedBytes; }
export function estimateHydrologyNormalScratchBytes(grid, { diagnostics = false } = {}) {
  return (3 * grid.cellCount + (diagnostics ? 2 : 1) * grid.edgeCount) * Float64Array.BYTES_PER_ELEMENT;
}
