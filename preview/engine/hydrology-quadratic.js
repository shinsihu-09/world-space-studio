/**
 * Original mean-aware quadratic reconstruction on spherical finite-volume cells.
 * All coefficients are disposable read-only geometry; no physical state is cached.
 * Signed slopes are unrestricted candidates. The owning hydrology operator must
 * apply its conservative cell-storage limiter before accepting any candidate.
 */
import { getTileBounds, faceUVToDirection, parseTileId } from './world-core.js';
import { gridCellEdgeRange, gridPartitionKey, validateSimulationGrid } from './simulation-grid.js';

const cache = new WeakMap(), workspaces = new WeakMap();
let recent = null;
const HEADERS = ['schemaVersion', 'topology', 'ordering', 'level', 'minLevel', 'radius', 'cellCount', 'edgeCount'];
const ARRAYS = ['centers', 'areas', 'neighbors', 'cellEdges', 'edgeSigns', 'edgeCells', 'edgeLengths', 'centerDistances', 'cellOffsets', 'cellLevels', 'cellSides'];
const NODES = [-0.8611363115940526, -0.3399810435848563, 0.3399810435848563, 0.8611363115940526];
const WEIGHTS = [0.3478548451374539, 0.6521451548625461, 0.6521451548625461, 0.3478548451374539];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = vector => { const length = Math.hypot(...vector); return Number.isFinite(length) && length > 0 ? vector.map(value => value / length) : null; };

function exactGeometry(a, b) {
  if (HEADERS.some(key => !Object.is(a[key], b[key]))) return false;
  for (const key of ['cellIds', 'edgeIds']) {
    if (a[key].length !== b[key].length) return false;
    for (let i = 0; i < a[key].length; i++) if (a[key][i] !== b[key][i]) return false;
  }
  if (a.cellIndex.size !== b.cellIndex.size) return false;
  const left = a.cellIndex.entries(), right = b.cellIndex.entries();
  for (let i = 0; i < a.cellIndex.size; i++) {
    const l = left.next().value, r = right.next().value;
    if (l[0] !== r[0] || !Object.is(l[1], r[1])) return false;
  }
  for (const key of ARRAYS) {
    const l = a[key], r = b[key];
    if (l === undefined || r === undefined) { if (l !== r) return false; continue; }
    if (l.constructor !== r.constructor || l.length !== r.length) return false;
    for (let i = 0; i < l.length; i++) if (!Object.is(l[i], r[i])) return false;
  }
  return true;
}

function stencilFor(grid, a, b) {
  const cells = [a, b];
  for (const i of [a, b]) {
    const [start, end] = gridCellEdgeRange(grid, i);
    if (end - start > 8) throw new RangeError('Quadratic reconstruction requires a bounded 2:1 square-cell stencil.');
    for (let p = start; p < end; p++) if (!cells.includes(grid.neighbors[p])) cells.push(grid.neighbors[p]);
  }
  if (cells.length > 16) throw new RangeError('Quadratic reconstruction stencil exceeded its bounded neighbor count.');
  return cells;
}

function cellMomentsFor(grid) {
  const first = new Float64Array(3 * grid.cellCount), second = new Float64Array(6 * grid.cellCount), angularRadius = new Float64Array(grid.cellCount), tiles = [];
  for (let i = 0; i < grid.cellCount; i++) {
    const tile = parseTileId(grid.cellIds[i]), bounds = getTileBounds(grid.cellIds[i]), center = grid.centers.subarray(3 * i, 3 * i + 3);
    tiles.push({ ...tile, bounds });
    let sum = 0;
    for (let y = 0; y < NODES.length; y++) for (let x = 0; x < NODES.length; x++) {
      const u = (bounds.uMin + bounds.uMax) / 2 + NODES[x] * (bounds.uMax - bounds.uMin) / 2;
      const v = (bounds.vMin + bounds.vMax) / 2 + NODES[y] * (bounds.vMax - bounds.vMin) / 2;
      const p = faceUVToDirection(tile.face, u, v), weight = WEIGHTS[x] * WEIGHTS[y] / (1 + u * u + v * v) ** 1.5;
      for (let j = 0; j < 3; j++) first[3 * i + j] += weight * p[j];
      const values = [p[0] * p[0], p[0] * p[1], p[0] * p[2], p[1] * p[1], p[1] * p[2], p[2] * p[2]];
      for (let j = 0; j < 6; j++) second[6 * i + j] += weight * values[j];
      sum += weight;
    }
    for (let j = 0; j < 3; j++) first[3 * i + j] /= sum;
    for (let j = 0; j < 6; j++) second[6 * i + j] /= sum;
    for (const [u, v] of [[bounds.uMin, bounds.vMin], [bounds.uMax, bounds.vMin], [bounds.uMax, bounds.vMax], [bounds.uMin, bounds.vMax]]) {
      const p = faceUVToDirection(tile.face, u, v);
      angularRadius[i] = Math.max(angularRadius[i], Math.atan2(Math.hypot(...cross(center, p)), dot(center, p)));
    }
  }
  return { first, second, angularRadius, tiles };
}

function edgeFrame(grid, edge, tiles) {
  const a = grid.edgeCells[2 * edge], b = grid.edgeCells[2 * edge + 1], owner = tiles[b].level > tiles[a].level ? b : a;
  const [start, end] = gridCellEdgeRange(grid, owner);
  let slot = start;
  while (slot < end && grid.cellEdges[slot] !== edge) slot++;
  if (slot === end) throw new RangeError('Quadratic interface has no owning cell side.');
  const side = grid.cellSides ? grid.cellSides[slot] : slot - start;
  const { face, bounds } = tiles[owner], uv = [[bounds.uMin, bounds.vMin], [bounds.uMax, bounds.vMin], [bounds.uMax, bounds.vMax], [bounds.uMin, bounds.vMax]];
  const corners = [[3, 2], [1, 2], [0, 1], [0, 3]][side];
  const first = faceUVToDirection(face, ...uv[corners[0]]), second = faceUVToDirection(face, ...uv[corners[1]]);
  const length = grid.radius * Math.atan2(Math.hypot(...cross(first, second)), dot(first, second));
  if (Math.abs(length - grid.edgeLengths[edge]) > Math.max(1e-8, length * 1e-12)) throw new RangeError('Quadratic normal segment does not match the accepted interface.');
  const midpoint = unit(first.map((value, axis) => value + second[axis]));
  let normal = unit(cross(first, second));
  if (!midpoint || !normal) return null;
  const ca = grid.centers.subarray(3 * a, 3 * a + 3), cb = grid.centers.subarray(3 * b, 3 * b + 3);
  if (dot(normal, cb) - dot(normal, ca) < 0) normal = normal.map(value => -value);
  return { midpoint, first: normal, second: cross(midpoint, normal), scale: grid.centerDistances[edge] / grid.radius };
}

function moments(cell, frame, source, grid) {
  const { midpoint, first, second, scale } = frame;
  // A spherical cap enclosing the entire cell must remain on the local chart
  // hemisphere. Coarser/nonlocal stencils return to the owning low graph.
  const center = grid.centers.subarray(3 * cell, 3 * cell + 3);
  if (!(dot(midpoint, center) > Math.sin(source.angularRadius[cell]) + 1e-8)) return null;
  const mean = source.first.subarray(3 * cell, 3 * cell + 3), q = source.second.subarray(6 * cell, 6 * cell + 6);
  const product = (a, b) => a[0] * b[0] * q[0] + (a[0] * b[1] + a[1] * b[0]) * q[1]
    + (a[0] * b[2] + a[2] * b[0]) * q[2] + a[1] * b[1] * q[3]
    + (a[1] * b[2] + a[2] * b[1]) * q[4] + a[2] * b[2] * q[5];
  // Orthographic tangent coordinates: x=p·normal, y=p·tangent. Their complete
  // quadratic cell means are rotations of nine global moments, computed once
  // per cell, avoiding an edge×stencil×quadrature logarithmic-map pass.
  const result = new Float64Array([dot(mean, first) / scale, dot(mean, second) / scale,
    product(first, first) / (scale * scale), product(first, second) / (scale * scale), product(second, second) / (scale * scale)]);
  return result.every(Number.isFinite) ? result : null;
}

/** Column-scaled, pivoted modified Gram-Schmidt with reorthogonalization.
 * Returns the derivative functional of a weighted least-squares fit, not the
 * polynomial coefficients; only the resulting head weights are cached.
 */
function derivativeWeights(rows, rowWeights) {
  const count = rows.length, width = 5;
  if (count < width) return null;
  const squareRoots = rowWeights.map(Math.sqrt), scales = new Float64Array(width), permutation = Array.from({ length: width }, (_, i) => i);
  const columns = Array.from({ length: width }, (_, j) => Float64Array.from(rows, (row, k) => row[j] * squareRoots[k]));
  for (let j = 0; j < width; j++) {
    scales[j] = Math.hypot(...columns[j]);
    if (!(scales[j] > 0) || !Number.isFinite(scales[j])) return null;
    for (let k = 0; k < count; k++) columns[j][k] /= scales[j];
  }
  const q = [], r = Array.from({ length: width }, () => new Float64Array(width));
  let smallestDiagonal = Infinity, largestDiagonal = 0;
  for (let j = 0; j < width; j++) {
    let pivot = j, norm = Math.hypot(...columns[j]);
    for (let p = j + 1; p < width; p++) { const next = Math.hypot(...columns[p]); if (next > norm) { norm = next; pivot = p; } }
    if (!(norm > 1e-10) || !Number.isFinite(norm)) return null;
    if (pivot !== j) {
      [columns[j], columns[pivot]] = [columns[pivot], columns[j]];
      [permutation[j], permutation[pivot]] = [permutation[pivot], permutation[j]];
      for (let k = 0; k < j; k++) [r[k][j], r[k][pivot]] = [r[k][pivot], r[k][j]];
    }
    r[j][j] = norm; smallestDiagonal = Math.min(smallestDiagonal, norm); largestDiagonal = Math.max(largestDiagonal, norm);
    const basis = Float64Array.from(columns[j], value => value / norm); q.push(basis);
    for (let p = j + 1; p < width; p++) {
      let projection = 0;
      for (let k = 0; k < count; k++) projection += basis[k] * columns[p][k];
      for (let k = 0; k < count; k++) columns[p][k] -= projection * basis[k];
      let correction = 0;
      for (let k = 0; k < count; k++) correction += basis[k] * columns[p][k];
      for (let k = 0; k < count; k++) columns[p][k] -= correction * basis[k];
      r[j][p] = projection + correction;
    }
  }
  if (smallestDiagonal / largestDiagonal < 1e-10) return null;
  const dual = new Float64Array(width);
  for (let j = 0; j < width; j++) {
    let value = permutation[j] === 0 ? 1 / scales[0] : 0;
    for (let k = 0; k < j; k++) value -= r[k][j] * dual[k];
    dual[j] = value / r[j][j];
  }
  const result = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    for (let j = 0; j < width; j++) result[k] += q[j][k] * dual[j];
    result[k] *= squareRoots[k];
  }
  if (result.some(value => !Number.isFinite(value)) || result.reduce((sum, value) => sum + Math.abs(value), 0) > 1e6) return null;
  for (let j = 0; j < width; j++) {
    let reproduced = 0;
    for (let k = 0; k < count; k++) reproduced += result[k] * rows[k][j];
    if (!Number.isFinite(reproduced) || Math.abs(reproduced - (j === 0 ? 1 : 0)) > 1e-8) return null;
  }
  return result;
}

function geometryFor(grid) {
  if (cache.has(grid)) { const geometry = cache.get(grid); recent = { grid, geometry, key: gridPartitionKey(grid) }; return geometry; }
  validateSimulationGrid(grid);
  const key = gridPartitionKey(grid);
  if (recent?.key === key && exactGeometry(recent.grid, grid)) { const geometry = recent.geometry; cache.set(grid, geometry); recent = { grid, geometry, key }; return geometry; }
  const count = grid.cellCount, edges = grid.edgeCount, offsets = new Uint32Array(edges + 1), references = new Uint32Array(edges), valid = new Uint8Array(edges);
  let total = 0, maximumStencilCells = 0;
  for (let edge = 0; edge < edges; edge++) {
    const a = grid.edgeCells[2 * edge], b = grid.edgeCells[2 * edge + 1], cells = stencilFor(grid, a, b);
    references[edge] = a; offsets[edge] = total; total += cells.length - 1; maximumStencilCells = Math.max(maximumStencilCells, cells.length);
  }
  offsets[edges] = total;
  const cells = new Uint32Array(total), coefficients = new Float64Array(total), cellMoments = cellMomentsFor(grid);
  let fallbackEdges = 0;
  for (let edge = 0; edge < edges; edge++) {
    const a = grid.edgeCells[2 * edge], b = grid.edgeCells[2 * edge + 1], stencil = stencilFor(grid, a, b), start = offsets[edge];
    cells.set(stencil.slice(1), start);
    const frame = edgeFrame(grid, edge, cellMoments.tiles);
    const averages = frame && frame.scale > 0 && Number.isFinite(frame.scale) ? stencil.map(cell => moments(cell, frame, cellMoments, grid)) : [];
    if (!averages.length || averages.some(row => row === null)) { fallbackEdges++; continue; }
    const base = averages[0], rows = averages.slice(1).map(row => Float64Array.from(row, (value, j) => value - base[j]));
    const rowWeights = averages.slice(1).map(row => 1 / Math.max(0.1, row[0] ** 2 + row[1] ** 2));
    const functional = derivativeWeights(rows, rowWeights), denominator = frame.scale * grid.radius;
    if (!functional || !(denominator > 0) || !Number.isFinite(denominator)) { fallbackEdges++; continue; }
    const scaled = Float64Array.from(functional, value => value / denominator);
    if (scaled.some(value => !Number.isFinite(value))) { fallbackEdges++; continue; }
    coefficients.set(scaled, start); valid[edge] = 1;
  }
  const typedBytes = offsets.byteLength + references.byteLength + valid.byteLength + cells.byteLength + coefficients.byteLength;
  const stats = Object.freeze({ cells: count, edges, stencilEntries: total, maximumStencilCells, meanStencilCells: 1 + total / edges,
    fallbackEdges, chart: 'orthographic-tangent-v1', quadratureOrder: NODES.length, typedBytes, constructionMomentTypedBytes: cellMoments.first.byteLength + cellMoments.second.byteLength + cellMoments.angularRadius.byteLength });
  const geometry = Object.freeze({ offsets, references, cells, coefficients, valid, stats });
  cache.set(grid, geometry); recent = { grid, geometry, key }; return geometry;
}

export function createHydrologyQuadraticWorkspace(grid) {
  const geometry = geometryFor(grid), slopes = new Float64Array(grid.edgeCount), workspace = Object.freeze({ slopes });
  workspaces.set(workspace, { grid, geometry, slopes, stats: { fallbackEdges: 0 } }); return workspace;
}
export function updateHydrologyQuadraticSlopes(grid, head, workspace) {
  const proof = workspaces.get(workspace);
  if (!proof || proof.grid !== grid) throw new RangeError('Quadratic workspace belongs to a different grid.');
  if (!(head instanceof Float64Array) || head.length !== grid.cellCount) throw new TypeError('Quadratic heads must match the accepted cells.');
  for (const value of head) if (!Number.isFinite(value)) throw new RangeError('Quadratic head is not finite.');
  const { geometry, slopes, stats } = proof; stats.fallbackEdges = 0;
  for (let edge = 0; edge < grid.edgeCount; edge++) {
    let value = 0;
    if (geometry.valid[edge]) {
      const reference = head[geometry.references[edge]];
      for (let p = geometry.offsets[edge]; p < geometry.offsets[edge + 1]; p++) value += geometry.coefficients[p] * (head[geometry.cells[p]] - reference);
    } else value = NaN;
    if (!Number.isFinite(value)) { slopes[edge] = NaN; stats.fallbackEdges++; } else slopes[edge] = value;
  }
  return slopes;
}
export function getHydrologyQuadraticDiagnostics(workspace) {
  const proof = workspaces.get(workspace); if (!proof) throw new RangeError('Unknown quadratic workspace.'); return Object.freeze({ ...proof.stats });
}
export function getHydrologyQuadraticGeometryStats(grid) { return geometryFor(grid).stats; }
export function estimateHydrologyQuadraticGeometryBytes(grid) { return geometryFor(grid).stats.typedBytes; }
export function estimateHydrologyQuadraticScratchBytes(grid) { return grid.edgeCount * Float64Array.BYTES_PER_ELEMENT; }
