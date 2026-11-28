/**
 * Original mean-aware ambient-face-integral reconstruction and great-circle flux integral.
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

const MAX_STENCIL_CELLS = 114; // 2 roots + 14 one-hop + 98 two-hop at degree<=8.
function stencilFor(grid, a, b) {
  const cells = [a, b];
  let frontier = [a, b];
  for (let ring = 0; ring < 2; ring++) {
    const next = [];
    for (const cell of frontier) {
      const [start, end] = gridCellEdgeRange(grid, cell);
      if (end - start > 8) throw new RangeError('Face integral requires bounded 2:1 square-cell incidence.');
      for (let p = start; p < end; p++) if (!cells.includes(grid.neighbors[p])) {
        cells.push(grid.neighbors[p]); next.push(grid.neighbors[p]);
      }
    }
    frontier = next;
  }
  if (cells.length > MAX_STENCIL_CELLS) throw new RangeError('Face integral two-ring stencil exceeded its graph bound.');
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
  if (slot === end) throw new RangeError('FaceIntegral interface has no owning cell side.');
  const side = grid.cellSides ? grid.cellSides[slot] : slot - start;
  const { face, bounds } = tiles[owner], uv = [[bounds.uMin, bounds.vMin], [bounds.uMax, bounds.vMin], [bounds.uMax, bounds.vMax], [bounds.uMin, bounds.vMax]];
  const corners = [[3, 2], [1, 2], [0, 1], [0, 3]][side];
  const first = faceUVToDirection(face, ...uv[corners[0]]), second = faceUVToDirection(face, ...uv[corners[1]]);
  const length = grid.radius * Math.atan2(Math.hypot(...cross(first, second)), dot(first, second));
  if (Math.abs(length - grid.edgeLengths[edge]) > Math.max(1e-8, length * 1e-12)) throw new RangeError('FaceIntegral normal segment does not match the accepted interface.');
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
  // x=p·n, y=p·t, u=p·m-1. Together with the sphere identity
  // x²+y²+u²+2u=0 these eight scaled nonconstant functions span the
  // restriction of every ambient quadratic to the local sphere. u² is
  // O(h^4); scale each degree separately before rank-revealing QR.
  const result = new Float64Array([dot(mean, first) / scale, dot(mean, second) / scale,
    product(first, first) / scale ** 2, product(first, second) / scale ** 2, product(second, second) / scale ** 2,
    (product(first, midpoint) - dot(mean, first)) / scale ** 3,
    (product(second, midpoint) - dot(mean, second)) / scale ** 3,
    (product(midpoint, midpoint) - 2 * dot(mean, midpoint) + 1) / scale ** 4]);
  return result.every(Number.isFinite) ? result : null;
}

/** Column-scaled, pivoted modified Gram-Schmidt with reorthogonalization.
 * Returns the derivative functional of a weighted least-squares fit, not the
 * polynomial coefficients; only the resulting head weights are cached.
 */
function derivativeWeights(rows, rowWeights) {
  const count = rows.length, width = 8;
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
  const functionals = [];
  for (const target of [0, 3, 5]) {
    const dual = new Float64Array(width);
    for (let j = 0; j < width; j++) {
      let value = permutation[j] === target ? 1 / scales[target] : 0;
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
      if (!Number.isFinite(reproduced) || Math.abs(reproduced - (j === target ? 1 : 0)) > 1e-8) return null;
    }
    functionals.push(result);
  }
  return functionals;
}

function geometryFor(grid) {
  if (cache.has(grid)) { const geometry = cache.get(grid); recent = { grid, geometry, key: geometry.key }; return geometry; }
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
  const cells = new Uint32Array(total), coefficients = new Float64Array(3 * total), cellMoments = cellMomentsFor(grid);
  let fallbackEdges = 0;
  for (let edge = 0; edge < edges; edge++) {
    const a = grid.edgeCells[2 * edge], b = grid.edgeCells[2 * edge + 1], stencil = stencilFor(grid, a, b), start = offsets[edge];
    cells.set(stencil.slice(1), start);
    const frame = edgeFrame(grid, edge, cellMoments.tiles);
    const averages = frame && frame.scale > 0 && Number.isFinite(frame.scale) ? stencil.map(cell => moments(cell, frame, cellMoments, grid)) : [];
    if (!averages.length || averages.some(row => row === null)) { fallbackEdges++; continue; }
    const base = averages[0], rows = averages.slice(1).map(row => Float64Array.from(row, (value, j) => value - base[j]));
    const rowWeights = averages.slice(1).map(row => 1 / Math.max(0.1, row[0] ** 2 + row[1] ** 2));
    const functionals = derivativeWeights(rows, rowWeights), denominator = frame.scale * grid.radius;
    if (!functionals || !(denominator > 0) || !Number.isFinite(denominator)) { fallbackEdges++; continue; }
    const scales = [denominator, denominator * frame.scale, denominator * frame.scale * frame.scale];
    let finite = true;
    for (let j = 0; j < 3; j++) for (let k = 0; k < functionals[j].length; k++) {
      const value = functionals[j][k] / scales[j]; coefficients[3 * (start + k) + j] = value;
      if (!Number.isFinite(value)) finite = false;
    }
    if (!finite) { fallbackEdges++; continue; }
    valid[edge] = 1;
  }

  const typedBytes = offsets.byteLength + references.byteLength + valid.byteLength + cells.byteLength + coefficients.byteLength;
  const stats = Object.freeze({ cells: count, edges, stencilEntries: total, maximumStencilCells, meanStencilCells: 1 + total / edges,
    fallbackEdges, chart: 'ambient-quadratic-sphere-v1', maximumStencilBound: MAX_STENCIL_CELLS, quadratureOrder: NODES.length, typedBytes, constructionMomentTypedBytes: cellMoments.first.byteLength + cellMoments.second.byteLength + cellMoments.angularRadius.byteLength });
  const geometry = Object.freeze({ key, offsets, references, cells, coefficients, valid, stats });
  cache.set(grid, geometry); recent = { grid, geometry, key }; return geometry;
}


// These are quadrature estimator controls, not a mathematical error bound or
// a new physical threshold. Every attempted edge has finite work; a failure
// rejects the owning transaction rather than silently changing its operator.
const MAX_QUADRATURE_DEPTH = 20, MAX_EDGE_EVALUATIONS = 65536;
const MAX_REQUEST_QUADRATURE_EVALUATIONS = 10_000_000;
const ABSOLUTE_DENSITY_TOLERANCE = 1e-12, RELATIVE_QUADRATURE_TOLERANCE = 2e-12;
const STACK_CAPACITY = MAX_QUADRATURE_DEPTH + 2;
const finite = (value, name) => {
  if (!Number.isFinite(value)) throw new RangeError(`Face-integral ${name} is not finite.`);
  return value;
};
const resetDiagnostics = stats => {
  stats.fallbackEdges = 0; stats.integratedEdges = 0; stats.branchSplits = 0;
  stats.quadratureEvaluations = 0; stats.maximumEdgeEvaluations = 0;
  stats.quadratureRefinements = 0; stats.maximumQuadratureDepth = 0; stats.quadratureFailures = 0;
};

export function createHydrologyFaceIntegralWorkspace(grid) {
  const geometry = geometryFor(grid), profiles = new Float64Array(3 * grid.edgeCount);
  const workspace = Object.freeze({ profiles });
  const stats = {}; resetDiagnostics(stats);
  // Four DFS stack columns (a,b,coarse integral,depth) are
  // call-local reusable typed scratch, independent of the number of edges.
  workspaces.set(workspace, { grid, geometry, profiles, updated: false, stats,
    requestQuadratureEvaluations: 0, cuts: new Float64Array(9), stack: new Float64Array(4 * STACK_CAPACITY) });
  return workspace;
}

/** Refit current cell-average heads. The three signed B-minus-A coefficients
 * give d(theta)=d0+dSin*sin(theta)+dCosDelta*(cos(theta)-1). Profiles are an
 * observational read-only view; mutating them violates the workspace contract.
 */
export function updateHydrologyFaceIntegralSlopes(grid, head, workspace) {
  const proof = workspaces.get(workspace);
  if (!proof || proof.grid !== grid) throw new RangeError('Face-integral workspace belongs to a different grid.');
  if (!(head instanceof Float64Array) || head.length !== grid.cellCount) throw new TypeError('Face-integral heads must match the accepted cells.');
  for (const value of head) if (!Number.isFinite(value)) throw new RangeError('Face-integral head is not finite.');
  const { geometry, profiles, stats } = proof; resetDiagnostics(stats); proof.updated = true;
  for (let edge = 0; edge < grid.edgeCount; edge++) {
    let constant = 0, sine = 0, cosine = 0;
    if (geometry.valid[edge]) {
      const reference = head[geometry.references[edge]];
      for (let p = geometry.offsets[edge]; p < geometry.offsets[edge + 1]; p++) {
        const difference = head[geometry.cells[p]] - reference;
        constant += geometry.coefficients[3 * p] * difference;
        sine += geometry.coefficients[3 * p + 1] * difference;
        cosine += geometry.coefficients[3 * p + 2] * difference;
      }
    } else constant = sine = cosine = NaN;
    if (!Number.isFinite(constant) || !Number.isFinite(sine) || !Number.isFinite(cosine)) {
      profiles[3 * edge] = profiles[3 * edge + 1] = profiles[3 * edge + 2] = NaN; stats.fallbackEdges++;
    } else {
      profiles[3 * edge] = constant; profiles[3 * edge + 1] = sine; profiles[3 * edge + 2] = cosine;
    }
  }
  return profiles;
}

/** Unit-radius great-circle normal derivative. The half-angle identity avoids
 * cancellation of cos(theta)-1 near the centre or on highly refined cells.
 */
function profileValue(constant, sine, cosine, theta) {
  const halfSine = Math.sin(theta / 2);
  return finite(constant + sine * Math.sin(theta) - (2 * cosine * halfSine) * halfSine, 'profile value');
}
function insertCut(cuts, count, value, halfAngle) {
  if (!(value > -halfAngle && value < halfAngle)) return count;
  for (let i = 0; i < count; i++) if (cuts[i] === value) return count;
  if (count >= cuts.length) throw new RangeError('Face-integral branch count exceeded its sinusoidal bound.');
  cuts[count] = value; return count + 1;
}
/** The derivative of d(theta) has at most one zero in this (<pi) arc. Split
 * into monotone intervals before bisection of each -floor/0/+floor crossing.
 * This avoids unstable acos(1-small) roots at a highly refined edge.
 */
function branchCuts(proof, constant, sine, cosine, halfAngle, floor) {
  const { cuts } = proof;
  cuts[0] = -halfAngle; cuts[1] = halfAngle; let count = 2;
  let critical = Math.atan2(sine, cosine);
  if (critical > Math.PI / 2) critical -= Math.PI;
  if (critical < -Math.PI / 2) critical += Math.PI;
  const hasCritical = (sine !== 0 || cosine !== 0) && critical > -halfAngle && critical < halfAngle;
  if (hasCritical) count = insertCut(cuts, count, critical, halfAngle);
  for (let targetIndex = 0; targetIndex < 3; targetIndex++) {
    const target = targetIndex === 0 ? -floor : targetIndex === 1 ? 0 : floor;
    const intervals = hasCritical ? 2 : 1;
    for (let interval = 0; interval < intervals; interval++) {
      let a = interval === 0 ? -halfAngle : critical, b = interval === intervals - 1 ? halfAngle : critical;
      let fa = finite(profileValue(constant, sine, cosine, a) - target, 'branch residual');
      let fb = finite(profileValue(constant, sine, cosine, b) - target, 'branch residual');
      if (fa === 0) count = insertCut(cuts, count, a, halfAngle);
      if (fb === 0) count = insertCut(cuts, count, b, halfAngle);
      if (!(fa < 0 && fb > 0 || fa > 0 && fb < 0)) continue;
      for (let iteration = 0; iteration < 64; iteration++) {
        const middle = (a + b) / 2;
        if (middle === a || middle === b) break;
        const value = finite(profileValue(constant, sine, cosine, middle) - target, 'branch residual');
        if (value === 0) { a = b = middle; break; }
        if ((value < 0) === (fa < 0)) { a = middle; fa = value; } else { b = middle; fb = value; }
      }
      count = insertCut(cuts, count, (a + b) / 2, halfAngle);
    }
  }
  // Small fixed arrays avoid a new cut array and comparator allocation per edge.
  for (let i = 1; i < count; i++) {
    const value = cuts[i]; let j = i;
    while (j > 0 && cuts[j - 1] > value) { cuts[j] = cuts[j - 1]; j--; }
    cuts[j] = value;
  }
  proof.stats.branchSplits += count - 2;
  return count;
}

/** Signed net rate [m3/s] across the accepted physical subface. Positive means
 * A->B. Each integration point uses its prospective donor's actual depth cap.
 * Opposite pointwise flows are summed into ONE net FV candidate: this does not
 * introduce subface gross counterflow or a separate momentum law.
 */
export function integrateHydrologyFaceIntegralRate(workspace, edge, flowingDepth, depthA, depthB, manningN, slopeFloor) {
  const proof = workspaces.get(workspace);
  if (!proof || !proof.updated) throw new RangeError('Update the face-integral workspace before integrating rates.');
  const { grid, profiles, stats, stack } = proof;
  if (!Number.isInteger(edge) || edge < 0 || edge >= grid.edgeCount) throw new RangeError('Invalid face-integral edge.');
  if (!Number.isFinite(flowingDepth) || flowingDepth < 0 || !Number.isFinite(depthA) || depthA < 0 || !Number.isFinite(depthB) || depthB < 0) throw new RangeError('Invalid face-integral water depth.');
  if (!Number.isFinite(manningN) || !(manningN > 0) || !Number.isFinite(slopeFloor) || !(slopeFloor > 0)) throw new RangeError('Invalid face-integral constitutive coefficient.');
  const constant = profiles[3 * edge], sine = profiles[3 * edge + 1], cosine = profiles[3 * edge + 2];
  if (!Number.isFinite(constant) || !Number.isFinite(sine) || !Number.isFinite(cosine)) return NaN;
  stats.integratedEdges++;
  if (flowingDepth === 0 || depthA === 0 && depthB === 0 || constant === 0 && sine === 0 && cosine === 0) return 0;
  const factorA = finite(Math.min(flowingDepth, depthA) ** (5 / 3) / manningN, 'A Manning factor');
  const factorB = finite(Math.min(flowingDepth, depthB) ** (5 / 3) / manningN, 'B Manning factor');
  const length = grid.edgeLengths[edge], halfAngle = length / grid.radius / 2;
  if (!(halfAngle > 0 && halfAngle < Math.PI / 2)) throw new RangeError('Face-integral arc is not a local great-circle subface.');
  if (sine === 0 && cosine === 0) return finite(-length * (constant > 0 ? factorB : factorA) * (constant / Math.sqrt(Math.max(Math.abs(constant), slopeFloor))), 'constant rate');
  const cutCount = branchCuts(proof, constant, sine, cosine, halfAngle, slopeFloor);
  let evaluations = 0;
  let lastAbsolute = 0;
  const gauss = (a, b) => {
    if (evaluations + NODES.length > MAX_EDGE_EVALUATIONS) throw new RangeError('Face-integral quadrature evaluation limit exceeded.');
    if (proof.requestQuadratureEvaluations + NODES.length > MAX_REQUEST_QUADRATURE_EVALUATIONS) throw new RangeError('Face-integral request quadrature evaluation limit exceeded.');
    evaluations += NODES.length; proof.requestQuadratureEvaluations += NODES.length;
    const middle = (a + b) / 2, half = (b - a) / 2; let sum = 0, absolute = 0;
    for (let i = 0; i < NODES.length; i++) {
      const slope = profileValue(constant, sine, cosine, middle + half * NODES[i]);
      const value = finite(-(slope > 0 ? factorB : factorA) * (slope / Math.sqrt(Math.max(Math.abs(slope), slopeFloor))), 'quadrature density');
      sum += WEIGHTS[i] * value; absolute += WEIGHTS[i] * Math.abs(value);
    }
    lastAbsolute = finite(absolute * half, 'quadrature scale');
    return finite(sum * half, 'quadrature integral');
  };
  let integral = 0;
  try {
    for (let cut = 1; cut < cutCount; cut++) {
      const a = proof.cuts[cut - 1], b = proof.cuts[cut];
      if (!(b > a)) continue;
      const coarse = gauss(a, b);
      let size = 1;
      stack[0] = a; stack[1] = b; stack[2] = coarse; stack[3] = 0;
      while (size > 0) {
        const slot = 4 * --size, left = stack[slot], right = stack[slot + 1], whole = stack[slot + 2], depth = stack[slot + 3];
        const middle = (left + right) / 2, first = gauss(left, middle), firstAbsolute = lastAbsolute, second = gauss(middle, right), secondAbsolute = lastAbsolute;
        const fine = finite(first + second, 'refined integral'), absolute = finite(firstAbsolute + secondAbsolute, 'refined scale');
        const tolerance = ABSOLUTE_DENSITY_TOLERANCE * (right - left) + RELATIVE_QUADRATURE_TOLERANCE * absolute;
        stats.maximumQuadratureDepth = Math.max(stats.maximumQuadratureDepth, depth);
        if (Math.abs(fine - whole) <= tolerance) { integral = finite(integral + fine, 'summed integral'); continue; }
        if (depth >= MAX_QUADRATURE_DEPTH || middle === left || middle === right || size + 2 > STACK_CAPACITY) throw new RangeError('Face-integral quadrature did not converge within its bounded depth.');
        stats.quadratureRefinements++;
        let p = 4 * size++;
        stack[p] = middle; stack[p + 1] = right; stack[p + 2] = second; stack[p + 3] = depth + 1;
        p = 4 * size++;
        stack[p] = left; stack[p + 1] = middle; stack[p + 2] = first; stack[p + 3] = depth + 1;
      }
    }
  } catch (error) { stats.quadratureFailures++; throw error; }
  finally {
    stats.quadratureEvaluations += evaluations;
    stats.maximumEdgeEvaluations = Math.max(stats.maximumEdgeEvaluations, evaluations);
  }
  return finite(length * (integral / (2 * halfAngle)), 'integrated rate');
}

export function getHydrologyFaceIntegralDiagnostics(workspace) {
  const proof = workspaces.get(workspace); if (!proof) throw new RangeError('Unknown face-integral workspace.');
  return Object.freeze({ ...proof.stats, requestQuadratureEvaluations: proof.requestQuadratureEvaluations,
    requestQuadratureEvaluationLimit: MAX_REQUEST_QUADRATURE_EVALUATIONS, edgeQuadratureEvaluationLimit: MAX_EDGE_EVALUATIONS, maximumAllowedQuadratureDepth: MAX_QUADRATURE_DEPTH });
}
export function getHydrologyFaceIntegralGeometryStats(grid) { return geometryFor(grid).stats; }
export function estimateHydrologyFaceIntegralGeometryBytes(grid) { return geometryFor(grid).stats.typedBytes; }
export function estimateHydrologyFaceIntegralScratchBytes(grid) {
  return (3 * grid.edgeCount + 9 + 4 * STACK_CAPACITY) * Float64Array.BYTES_PER_ELEMENT;
}
