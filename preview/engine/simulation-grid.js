/**
 * Finite-volume geometry for one spherical world, independent of render meshes.
 * Geometry is computed once and treated as immutable by simulation processes.
 * Cell sides are N/E/S/W in cube-face coordinates, not compass directions.
 * All lengths are metres, areas square metres, centers unit ECEF directions.
 * Original implementation; no external algorithm source has been copied.
 */
import { DEFAULT_WORLD, FACE_NAMES, createTileId, directionToTile, faceUVToDirection, getTileBounds, getTileNeighbors, getTileParent, getTileChildren, parseTileId, validateWorldConfig } from './world-core.js';

export const SIMULATION_GRID_VERSION = 1;
export const SIMULATION_GRID_TOPOLOGY = 'cube-sphere-fv-v1';
export const SIMULATION_LEAF_GRID_TOPOLOGY = 'cube-sphere-leaf-fv-v1';
export const SIMULATION_LEAF_GRID_ORDERING = 'face-quadtree-morton-v1';
export const GRID_SIDE_NAMES = Object.freeze(['N', 'E', 'S', 'W']);
export const MAX_SIMULATION_LEVEL = 7;
export const MAX_SIMULATION_CELLS = 6 * 4 ** MAX_SIMULATION_LEVEL;
const validatedGrids = new WeakSet();
const partitionKeys = new WeakMap();

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function angularDistance(a, b) { const c = cross(a, b); return Math.atan2(Math.hypot(...c), dot(a, b)); }
function triangleArea(a, b, c) {
  return 2 * Math.atan2(Math.abs(dot(a, cross(b, c))), 1 + dot(a, b) + dot(b, c) + dot(c, a));
}
function corners(face, b) {
  return [faceUVToDirection(face, b.uMin, b.vMin), faceUVToDirection(face, b.uMax, b.vMin), faceUVToDirection(face, b.uMax, b.vMax), faceUVToDirection(face, b.uMin, b.vMax)];
}

/** Area of one model tile, using the solver's existing spherical triangles. */
export function getSimulationTileArea(id, radius = DEFAULT_WORLD.radius) {
  const tile = parseTileId(id);
  validateWorldConfig({ radius });
  const vertices = corners(tile.face, getTileBounds(id));
  return (triangleArea(vertices[0], vertices[1], vertices[2]) + triangleArea(vertices[0], vertices[2], vertices[3])) * radius * radius;
}

/**
 * Uniform initial solver grid. Each physical edge is stored once; a positive
 * edge flux leaves edgeCells[2*e] and enters edgeCells[2*e+1]. cell edgeSigns
 * converts this canonical flux to that cell's outward orientation. This is
 * deliberately separate from UI tile levels and renderer tessellation.
 */
export function createSimulationGrid({ level = 4, radius = DEFAULT_WORLD.radius } = {}) {
  if (!Number.isInteger(level) || level < 0 || level > MAX_SIMULATION_LEVEL) throw new RangeError(`Simulation level must be an integer from 0 to ${MAX_SIMULATION_LEVEL}.`);
  validateWorldConfig({ radius });
  const n = 2 ** level, cellCount = 6 * n * n, edgeCount = 2 * cellCount;
  const cellIds = [], cellIndex = new Map();
  for (const face of FACE_NAMES) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const id = createTileId(face, level, x, y);
    cellIndex.set(id, cellIds.length); cellIds.push(id);
  }
  const centers = new Float64Array(3 * cellCount), areas = new Float64Array(cellCount);
  const neighbors = new Int32Array(4 * cellCount), cellEdges = new Uint32Array(4 * cellCount), edgeSigns = new Int8Array(4 * cellCount);
  const edgeCells = new Int32Array(2 * edgeCount), edgeLengths = new Float64Array(edgeCount), centerDistances = new Float64Array(edgeCount);
  const edgeIds = [], edgeLookup = new Map(), edgeIncidence = new Uint8Array(edgeCount);
  const sides = [[3, 2], [1, 2], [0, 1], [0, 3]];
  for (let i = 0; i < cellCount; i++) {
    const id = cellIds[i], face = id.slice(0, 2), b = getTileBounds(id);
    const center = faceUVToDirection(face, (b.uMin + b.uMax) / 2, (b.vMin + b.vMax) / 2);
    centers.set(center, 3 * i);
    const vertices = corners(face, b);
    areas[i] = (triangleArea(vertices[0], vertices[1], vertices[2]) + triangleArea(vertices[0], vertices[2], vertices[3])) * radius * radius;
    const adjacent = getTileNeighbors(id);
    for (let s = 0; s < 4; s++) {
      const j = cellIndex.get(adjacent[GRID_SIDE_NAMES[s]]);
      if (j === undefined || j === i) throw new Error('Invalid spherical cell adjacency.');
      neighbors[4 * i + s] = j;
      const a = Math.min(i, j), bIndex = Math.max(i, j), key = `${a}:${bIndex}`;
      const length = radius * angularDistance(vertices[sides[s][0]], vertices[sides[s][1]]);
      let e = edgeLookup.get(key);
      if (e === undefined) {
        e = edgeIds.length;
        if (e >= edgeCount) throw new Error('Too many spherical grid edges.');
        edgeLookup.set(key, e);
        edgeIds.push([id, cellIds[j]].sort().join('|'));
        edgeCells[2 * e] = a; edgeCells[2 * e + 1] = bIndex;
        edgeLengths[e] = length;
      } else if (Math.abs(edgeLengths[e] - length) > Math.max(1e-8, length * 1e-12)) {
        throw new Error('Cube-face seam has inconsistent edge geometry.');
      }
      cellEdges[4 * i + s] = e;
      edgeSigns[4 * i + s] = i === a ? 1 : -1;
      edgeIncidence[e]++;
    }
  }
  if (edgeIds.length !== edgeCount || edgeIncidence.some(count => count !== 2)) throw new Error('Spherical grid is not a closed two-sided mesh.');
  for (let e = 0; e < edgeCount; e++) {
    const a = 3 * edgeCells[2 * e], b = 3 * edgeCells[2 * e + 1];
    centerDistances[e] = radius * angularDistance(centers.subarray(a, a + 3), centers.subarray(b, b + 3));
  }
  const grid = Object.freeze({ schemaVersion: SIMULATION_GRID_VERSION, topology: SIMULATION_GRID_TOPOLOGY, level, radius, cellCount, edgeCount, cellIds: Object.freeze(cellIds), cellIndex, centers, areas, neighbors, cellEdges, edgeSigns, edgeCells, edgeLengths, centerDistances, edgeIds: Object.freeze(edgeIds) });
  validatedGrids.add(grid);
  return grid;
}

export function gridCellIndex(grid, direction) {
  let id = directionToTile(direction, grid.level);
  if (grid.topology === SIMULATION_LEAF_GRID_TOPOLOGY) {
    while (id !== null) {
      const index = grid.cellIndex.get(id);
      if (index !== undefined) return index;
      id = getTileParent(id);
    }
  } else {
    const index = grid.cellIndex.get(id);
    if (index !== undefined) return index;
  }
  throw new RangeError('Direction is outside the simulation grid.');
}

/** CSR incidence range; uniform v1 retains its original four-side arrays. */
export function gridCellEdgeRange(grid, index) {
  if (!Number.isInteger(index) || index < 0 || index >= grid.cellCount) throw new RangeError('Unknown simulation cell.');
  return grid.cellOffsets ? [grid.cellOffsets[index], grid.cellOffsets[index + 1]] : [4 * index, 4 * index + 4];
}

/** Small diagnostic view only; solvers use the cached arrays directly. */
export function getGridCell(grid, idOrIndex) {
  const index = typeof idOrIndex === 'string' ? grid.cellIndex.get(idOrIndex) : idOrIndex;
  if (!Number.isInteger(index) || index < 0 || index >= grid.cellCount) throw new RangeError('Unknown simulation cell.');
  const [start, end] = gridCellEdgeRange(grid, index);
  const edges = Array.from(grid.cellEdges.subarray(start, end));
  return { index, id: grid.cellIds[index], area: grid.areas[index], center: Array.from(grid.centers.subarray(3 * index, 3 * index + 3)), neighbors: Array.from(grid.neighbors.subarray(start, end)), edges, edgeSigns: Array.from(grid.edgeSigns.subarray(start, end)), edgeLengths: edges.map(e => grid.edgeLengths[e]), centerDistances: edges.map(e => grid.centerDistances[e]) };
}

function partition(cellIds) {
  if (!Array.isArray(cellIds) || cellIds.length < 6 || cellIds.length > MAX_SIMULATION_CELLS) throw new RangeError('A bounded complete leaf-cell list is required.');
  const roots = new Map(), nodes = new Map(), leafMap = new Map();
  const makeNode = (face, level, x, y) => {
    const id = createTileId(face, level, x, y), node = { id, face, level, x, y, leaf: false, children: null };
    nodes.set(id, node); return node;
  };
  for (const face of FACE_NAMES) roots.set(face, makeNode(face, 0, 0, 0));
  for (const id of cellIds) {
    const parsed = parseTileId(id);
    if (parsed.level > MAX_SIMULATION_LEVEL) throw new RangeError(`Leaf simulation cells cannot exceed level ${MAX_SIMULATION_LEVEL}.`);
    let node = roots.get(parsed.face);
    for (let depth = 1; depth <= parsed.level; depth++) {
      if (node.leaf) throw new RangeError('Simulation leaves overlap an ancestor.');
      if (!node.children) node.children = new Array(4);
      const shift = parsed.level - depth, xb = (parsed.x >> shift) & 1, yb = (parsed.y >> shift) & 1, code = xb + 2 * yb;
      if (!node.children[code]) node.children[code] = makeNode(parsed.face, depth, node.x * 2 + xb, node.y * 2 + yb);
      node = node.children[code];
    }
    if (node.leaf) throw new RangeError('Duplicate simulation leaf.');
    if (node.children) throw new RangeError('Simulation leaves overlap descendants.');
    node.leaf = true; leafMap.set(id, node);
  }
  const leaves = [];
  const visit = node => {
    if (node.leaf) { node.index = leaves.length; leaves.push(node); return; }
    if (!node.children || node.children.some(child => !child) || node.children.filter(Boolean).length !== 4) throw new RangeError('Simulation leaf partition does not cover every cube face.');
    for (const child of node.children) visit(child);
  };
  for (const face of FACE_NAMES) visit(roots.get(face));
  return { roots, nodes, leafMap, leaves, neighborCache: new Map(), adjacentIds: new Map() };
}
const BOUNDARY_CHILDREN = Object.freeze([[2, 3], [1, 3], [0, 1], [0, 2]]);
function sideNeighbors(tree, node, side) {
  let cached = tree.neighborCache.get(node.id);
  if (!cached) { cached = new Array(4); tree.neighborCache.set(node.id, cached); }
  if (cached[side]) return cached[side];
  const adjacentIds = id => { let result = tree.adjacentIds.get(id); if (!result) { result = getTileNeighbors(id); tree.adjacentIds.set(id, result); } return result; };
  const neighborId = adjacentIds(node.id)[GRID_SIDE_NAMES[side]];
  let backSide;
  if (neighborId.slice(0, 2) === node.face) backSide = (side + 2) % 4;
  else {
    const back = adjacentIds(neighborId);
    backSide = GRID_SIDE_NAMES.findIndex(name => back[name] === node.id);
    if (backSide < 0) throw new Error('Cube seam does not have reciprocal sides.');
  }
  let ancestor = neighborId;
  while (ancestor !== null) {
    const leaf = tree.leafMap.get(ancestor);
    if (leaf) { cached[side] = [{ node: leaf, side: backSide }]; return cached[side]; }
    ancestor = getTileParent(ancestor);
  }
  const subtree = tree.nodes.get(neighborId);
  if (!subtree) throw new Error('A complete leaf partition has no neighboring subtree.');
  const found = [];
  const boundary = child => {
    if (child.leaf) { found.push({ node: child, side: backSide }); return; }
    for (const code of BOUNDARY_CHILDREN[backSide]) boundary(child.children[code]);
  };
  boundary(subtree);
  found.sort((a, b) => a.node.index - b.node.index);
  cached[side] = found;
  return found;
}
function assertBalanced(tree) {
  for (const leaf of tree.leaves) for (let side = 0; side < 4; side++) for (const other of sideNeighbors(tree, leaf, side)) {
    if (Math.abs(leaf.level - other.node.level) > 1) throw new RangeError('Simulation leaf partition must be face-balanced 2:1.');
  }
}

/**
 * One complete, nonoverlapping, face-balanced leaf mesh. Construction traverses
 * the actual quadtree and touching boundary descendants: O((N+E)*depth), depth
 * <=7, with no globally finest-resolution ownership raster. Canonical ordering
 * is FACE_NAMES then Morton DFS (x bit first; children SW, SE, NW, NE).
 * A coarse face is represented by its actual fine-neighbor subfaces, each with
 * one canonical owner and two incidences. No full coarse face is double-counted.
 */
export function createLeafSimulationGrid({ cellIds, radius = DEFAULT_WORLD.radius } = {}) {
  validateWorldConfig({ radius });
  const tree = partition(cellIds); assertBalanced(tree);
  const leaves = tree.leaves, cellCount = leaves.length;
  const canonicalIds = leaves.map(node => node.id), cellIndex = new Map(canonicalIds.map((id, i) => [id, i]));
  const levels = leaves.map(node => node.level);
  let level = 0, minLevel = MAX_SIMULATION_LEVEL;
  for (const value of levels) { level = Math.max(level, value); minLevel = Math.min(minLevel, value); }
  const centers = new Float64Array(3 * cellCount), areas = new Float64Array(cellCount), cellLevels = Uint8Array.from(levels);
  const sideLengths = new Float64Array(4 * cellCount), sideVertices = [[3, 2], [1, 2], [0, 1], [0, 3]];
  for (const node of leaves) {
    const i = node.index, b = getTileBounds(node.id), vertices = corners(node.face, b);
    centers.set(faceUVToDirection(node.face, (b.uMin + b.uMax) / 2, (b.vMin + b.vMax) / 2), 3 * i);
    areas[i] = (triangleArea(vertices[0], vertices[1], vertices[2]) + triangleArea(vertices[0], vertices[2], vertices[3])) * radius * radius;
    for (let side = 0; side < 4; side++) sideLengths[4 * i + side] = radius * angularDistance(vertices[sideVertices[side][0]], vertices[sideVertices[side][1]]);
  }
  const edgeLookup = new Map(), edges = [], incidence = Array.from({ length: cellCount }, () => []);
  for (const node of leaves) for (let side = 0; side < 4; side++) for (const other of sideNeighbors(tree, node, side)) {
    const i = node.index, j = other.node.index, a = Math.min(i, j), b = Math.max(i, j), key = `${a}:${b}`;
    if (i === j) throw new Error('A leaf cannot neighbor itself.');
    const finer = node.level >= other.node.level ? node : other.node;
    const finerSide = finer === node ? side : other.side;
    const length = sideLengths[4 * finer.index + finerSide];
    let e = edgeLookup.get(key);
    if (e === undefined) {
      e = edges.length; edgeLookup.set(key, e);
      edges.push({ a, b, length, sides: new Map() });
    } else if (Math.abs(edges[e].length - length) > Math.max(1e-8, length * 1e-12)) throw new Error('Leaf interface has inconsistent spherical lengths.');
    if (edges[e].sides.has(i)) throw new Error('Duplicate leaf interface incidence.');
    edges[e].sides.set(i, side); incidence[i].push({ edge: e, neighbor: j, side });
  }
  const edgeCount = edges.length, cellOffsets = new Uint32Array(cellCount + 1);
  const edgeCells = new Int32Array(2 * edgeCount), edgeLengths = new Float64Array(edgeCount), centerDistances = new Float64Array(edgeCount), edgeIds = [];
  for (let e = 0; e < edgeCount; e++) {
    const edge = edges[e];
    if (edge.sides.size !== 2 || !edge.sides.has(edge.a) || !edge.sides.has(edge.b)) throw new Error('Leaf grid is not a closed two-sided interface mesh.');
    edgeCells[2 * e] = edge.a; edgeCells[2 * e + 1] = edge.b; edgeLengths[e] = edge.length;
    centerDistances[e] = radius * angularDistance(centers.subarray(3 * edge.a, 3 * edge.a + 3), centers.subarray(3 * edge.b, 3 * edge.b + 3));
    edgeIds.push([canonicalIds[edge.a], canonicalIds[edge.b]].sort().join('|'));
  }
  for (let i = 0; i < cellCount; i++) {
    incidence[i].sort((a, b) => a.side - b.side || a.neighbor - b.neighbor);
    cellOffsets[i + 1] = cellOffsets[i] + incidence[i].length;
  }
  if (cellOffsets[cellCount] !== 2 * edgeCount) throw new Error('Leaf incidence counts do not match shared edges.');
  const neighbors = new Int32Array(2 * edgeCount), cellEdges = new Uint32Array(2 * edgeCount), edgeSigns = new Int8Array(2 * edgeCount), cellSides = new Uint8Array(2 * edgeCount);
  for (let i = 0; i < cellCount; i++) for (let k = 0; k < incidence[i].length; k++) {
    const entry = incidence[i][k], p = cellOffsets[i] + k;
    neighbors[p] = entry.neighbor; cellEdges[p] = entry.edge; cellSides[p] = entry.side;
    edgeSigns[p] = edgeCells[2 * entry.edge] === i ? 1 : -1;
  }
  const grid = Object.freeze({ schemaVersion: SIMULATION_GRID_VERSION, topology: SIMULATION_LEAF_GRID_TOPOLOGY, ordering: SIMULATION_LEAF_GRID_ORDERING,
    level, minLevel, radius, cellCount, edgeCount, cellIds: Object.freeze(canonicalIds), cellIndex, cellLevels,
    centers, areas, cellOffsets, neighbors, cellEdges, edgeSigns, cellSides, edgeCells, edgeLengths, centerDistances, edgeIds: Object.freeze(edgeIds) });
  validateSimulationGrid(grid, { force: true });
  return grid;
}

/**
 * Explicit refinement/coarsening followed by deterministic 2:1 closure.
 * refineIds name current leaves; coarsenIds name parents whose four immediate
 * children are current leaves. Closure may re-refine a requested coarse parent
 * when an adjacent fine leaf requires it; the returned leaf list is authoritative.
 */
export function createRefinedSimulationGrid(grid, { refineIds = [], coarsenIds = [] } = {}) {
  validateSimulationGrid(grid);
  if (!Array.isArray(refineIds) || !Array.isArray(coarsenIds) || new Set(refineIds).size !== refineIds.length || new Set(coarsenIds).size !== coarsenIds.length) throw new TypeError('Refinement and coarsening addresses must be unique arrays.');
  const oldLeaves = new Set(grid.cellIds), leaves = new Set(grid.cellIds), coarsenedChildren = new Set();
  for (const id of coarsenIds) {
    const parsed = parseTileId(id);
    if (parsed.level >= MAX_SIMULATION_LEVEL || oldLeaves.has(id)) throw new RangeError('Coarsening requires a parent with four immediate leaf children.');
    const children = getTileChildren(id);
    if (!children.every(child => oldLeaves.has(child))) throw new RangeError('Coarsening requires all four immediate children to be leaves.');
    for (const child of children) { leaves.delete(child); coarsenedChildren.add(child); }
    leaves.add(id);
  }
  for (const id of refineIds) {
    const parsed = parseTileId(id);
    if (!oldLeaves.has(id) || coarsenedChildren.has(id)) throw new RangeError('Refinement requires an unambiguous current leaf.');
    if (parsed.level >= MAX_SIMULATION_LEVEL) throw new RangeError('Maximum simulation refinement level reached.');
    leaves.delete(id); for (const child of getTileChildren(id)) leaves.add(child);
  }
  for (let iteration = 0; ; iteration++) {
    if (iteration > MAX_SIMULATION_LEVEL) throw new Error('Leaf balancing did not converge.');
    const tree = partition([...leaves]), refine = new Set();
    for (const node of tree.leaves) for (let side = 0; side < 4; side++) for (const other of sideNeighbors(tree, node, side)) {
      if (node.level + 1 < other.node.level) refine.add(node.id);
      else if (other.node.level + 1 < node.level) refine.add(other.node.id);
    }
    if (refine.size === 0) break;
    for (const id of refine) { leaves.delete(id); for (const child of getTileChildren(id)) leaves.add(child); }
  }
  if (leaves.size === grid.cellCount && grid.cellIds.every(id => leaves.has(id))) return grid;
  return createLeafSimulationGrid({ cellIds: [...leaves], radius: grid.radius });
}

/** Successful validation is cached under the accepted read-only geometry contract. */
export function validateSimulationGrid(grid, { checkPartition = false, force = false } = {}) {
  if (!grid || typeof grid !== 'object') throw new RangeError('Simulation grid is missing.');
  if (!force && !checkPartition && validatedGrids.has(grid)) return true;
  const mixed = grid.topology === SIMULATION_LEAF_GRID_TOPOLOGY, n = grid.cellCount, e = grid.edgeCount;
  if (grid.schemaVersion !== SIMULATION_GRID_VERSION || (!mixed && grid.topology !== SIMULATION_GRID_TOPOLOGY) || !Number.isInteger(grid.level) || grid.level < 0 || grid.level > MAX_SIMULATION_LEVEL || !Number.isSafeInteger(n) || n < 6 || n > MAX_SIMULATION_CELLS || !Number.isSafeInteger(e) || e < 12 || e > 4 * n) throw new RangeError('Unsupported simulation grid header.');
  validateWorldConfig({ radius: grid.radius });
  if (!Array.isArray(grid.cellIds) || grid.cellIds.length !== n || !(grid.cellIndex instanceof Map) || grid.cellIndex.size !== n || !Array.isArray(grid.edgeIds) || grid.edgeIds.length !== e) throw new RangeError('Simulation grid addresses are invalid.');
  if (!mixed && (n !== 6 * 4 ** grid.level || e !== 2 * n)) throw new RangeError('Uniform simulation grid size is invalid.');
  const incidenceCount = mixed ? 2 * e : 4 * n;
  for (const [key, Constructor, length] of [['centers', Float64Array, 3 * n], ['areas', Float64Array, n], ['neighbors', Int32Array, incidenceCount], ['cellEdges', Uint32Array, incidenceCount], ['edgeSigns', Int8Array, incidenceCount], ['edgeCells', Int32Array, 2 * e], ['edgeLengths', Float64Array, e], ['centerDistances', Float64Array, e]]) if (!(grid[key] instanceof Constructor) || grid[key].length !== length) throw new RangeError(`Invalid simulation grid array: ${key}`);
  if (mixed && (!(grid.cellOffsets instanceof Uint32Array) || grid.cellOffsets.length !== n + 1 || grid.cellOffsets[0] !== 0 || grid.cellOffsets[n] !== 2 * e || !(grid.cellLevels instanceof Uint8Array) || grid.cellLevels.length !== n || !(grid.cellSides instanceof Uint8Array) || grid.cellSides.length !== 2 * e || !Number.isInteger(grid.minLevel) || grid.minLevel < 0 || grid.minLevel > grid.level || grid.ordering !== SIMULATION_LEAF_GRID_ORDERING)) throw new RangeError('Invalid leaf incidence metadata.');
  const counts = new Uint8Array(e); let area = 0, correction = 0, minimum = MAX_SIMULATION_LEVEL, maximum = 0;
  for (let i = 0; i < n; i++) {
    const parsed = parseTileId(grid.cellIds[i]);
    if (grid.cellIndex.get(grid.cellIds[i]) !== i || parsed.level > MAX_SIMULATION_LEVEL || (mixed ? grid.cellLevels[i] !== parsed.level : parsed.level !== grid.level)) throw new RangeError('Simulation cell ordering does not match its addresses.');
    minimum = Math.min(minimum, parsed.level); maximum = Math.max(maximum, parsed.level);
    const a = grid.areas[i], length = Math.hypot(grid.centers[3 * i], grid.centers[3 * i + 1], grid.centers[3 * i + 2]);
    if (!Number.isFinite(a) || a <= 0 || !Number.isFinite(length) || Math.abs(length - 1) > 1e-12) throw new RangeError('Invalid spherical cell geometry.');
    const next = area + a; correction += Math.abs(area) >= Math.abs(a) ? (area - next) + a : (a - next) + area; area = next;
    const start = mixed ? grid.cellOffsets[i] : 4 * i, end = mixed ? grid.cellOffsets[i + 1] : 4 * i + 4;
    if (end < start || end - start < 4 || end - start > (mixed ? 8 : 4)) throw new RangeError('Invalid cell incidence range.');
    const seen = new Set();
    for (let p = start; p < end; p++) {
      const edge = grid.cellEdges[p], j = grid.neighbors[p], sign = grid.edgeSigns[p];
      if (edge >= e || j < 0 || j >= n || i === j || seen.has(j) || (sign !== 1 && sign !== -1) || (mixed && grid.cellSides[p] > 3)) throw new RangeError('Invalid shared cell incidence.');
      seen.add(j);
      const from = grid.edgeCells[2 * edge], to = grid.edgeCells[2 * edge + 1];
      if (from < 0 || to >= n || from >= to || (sign === 1 ? from !== i || to !== j : to !== i || from !== j)) throw new RangeError('Shared interface ownership is inconsistent.');
      if (++counts[edge] > 2) throw new RangeError('Interface has more than two owners.');
      if (mixed && Math.abs(grid.cellLevels[i] - grid.cellLevels[j]) > 1) throw new RangeError('Leaf simulation grid is not 2:1 balanced.');
    }
  }
  if (mixed && (minimum !== grid.minLevel || maximum !== grid.level)) throw new RangeError('Leaf refinement bounds do not match the actual cells.');
  if (counts.some(count => count !== 2)) throw new RangeError('Simulation sphere has an unpaired interface.');
  for (let edge = 0; edge < e; edge++) if (!Number.isFinite(grid.edgeLengths[edge]) || grid.edgeLengths[edge] <= 0 || !Number.isFinite(grid.centerDistances[edge]) || grid.centerDistances[edge] <= 0) throw new RangeError('Invalid shared interface metrics.');
  if (Math.abs((area + correction) - 4 * Math.PI * grid.radius ** 2) / (4 * Math.PI * grid.radius ** 2) > 1e-11) throw new RangeError('Simulation grid does not cover exactly one sphere.');
  if (checkPartition && mixed) {
    const tree = partition(grid.cellIds); assertBalanced(tree);
    if (tree.leaves.some((leaf, i) => leaf.id !== grid.cellIds[i])) throw new RangeError('Leaf cell ordering is not canonical Morton order.');
  }
  validatedGrids.add(grid); return true;
}

/** Exact canonical identity for worker dispatch; successful grids are read-only. */
export function gridPartitionKey(grid) {
  let key = partitionKeys.get(grid);
  if (key === undefined) {
    key = JSON.stringify([grid.schemaVersion, grid.topology, grid.radius, grid.level, grid.minLevel ?? grid.level, grid.cellIds]);
    partitionKeys.set(grid, key);
  }
  return key;
}
