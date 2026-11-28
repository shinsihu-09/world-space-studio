/**
 * Original drainage graph and lower-star depression tree on the calculation
 * graph. Geometry/terrain are read only. This analysis never fills terrain,
 * moves water, or creates an external ocean outlet on a closed sphere.
 */
export const DRAINAGE_TOPOLOGY_VERSION = 'drainage-min-tree-v1';

const cache = new WeakMap();
let lastCanonical = null;
const TERRAIN_FIELDS = ['bedrockElevation', 'sedimentMass', 'solidDensity', 'porosity'];

function add(sum, correction, value) {
  const next = sum + value;
  return [next, correction + (Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum)];
}
function finite(value, name) {
  if (!Number.isFinite(value)) throw new RangeError(`Drainage ${name} overflowed.`);
  return value;
}
function terrainInputs(state) {
  const grid = state?.grid, n = grid?.cellCount, fields = state?.fields;
  if (!grid || !Number.isSafeInteger(n) || n < 1 || !fields || !(grid.areas instanceof Float64Array) || grid.areas.length !== n) throw new RangeError('Invalid drainage state or areas.');
  for (const key of TERRAIN_FIELDS) if (!(fields[key] instanceof Float64Array) || fields[key].length !== n) throw new RangeError(`Invalid drainage terrain field: ${key}`);
  return { grid, n, fields };
}
function elevationAt(fields, grid, i) {
  const b = fields.bedrockElevation[i], m = fields.sedimentMass[i], rho = fields.solidDensity[i], p = fields.porosity[i], area = grid.areas[i];
  if (!Number.isFinite(b) || !Number.isFinite(m) || m < 0 || !Number.isFinite(rho) || rho <= 0 || !Number.isFinite(p) || p < 0 || p >= 1 || !Number.isFinite(area) || area <= 0) throw new RangeError(`Invalid drainage material or geometry at cell ${i}.`);
  return finite(b + (m / (rho * (1 - p))) / area, 'elevation');
}
/** Exact ordered partition and geometry comparison, including cloned grids. */
export function sameDrainageGrid(a, b) {
  if (a === b) return Boolean(a);
  if (!a || !b) return false;
  for (const key of ['schemaVersion', 'topology', 'level', 'radius', 'cellCount', 'edgeCount']) if (a[key] !== b[key]) return false;
  if ((a.minLevel ?? a.level) !== (b.minLevel ?? b.level)) return false;
  if (!Array.isArray(a.cellIds) || !Array.isArray(b.cellIds) || a.cellIds.length !== a.cellCount || b.cellIds.length !== b.cellCount) return false;
  for (let i = 0; i < a.cellIds.length; i++) if (a.cellIds[i] !== b.cellIds[i]) return false;
  for (const key of ['areas', 'neighbors', 'cellEdges', 'edgeSigns', 'edgeCells', 'edgeLengths', 'centerDistances', 'centers', 'cellOffsets', 'cellLevels', 'cellSides']) {
    if (a[key] === b[key]) continue;
    if (!a[key] || !b[key] || a[key].length !== b[key].length) return false;
    for (let i = 0; i < a[key].length; i++) if (a[key][i] !== b[key][i]) return false;
  }
  return true;
}
const canonicalGrid = grid => ['cube-sphere-fv-v1', 'cube-sphere-leaf-fv-v1'].includes(grid.topology);

/** One bounded last-world reuse also survives a Worker's cloned grid object. */
export function getDrainageTopology(state) {
  const { grid, n, fields } = terrainInputs(state);
  const existing = cache.get(grid) ?? (lastCanonical && sameDrainageGrid(grid, lastCanonical.grid) ? lastCanonical : null);
  if (existing) {
    let equal = true;
    for (let i = 0; i < n; i++) if (elevationAt(fields, grid, i) !== existing.elevation[i]) equal = false;
    if (equal) {
      const result = existing.grid === grid ? existing : Object.freeze({ ...existing, grid });
      cache.set(grid, result);
      if (canonicalGrid(grid)) lastCanonical = result;
      return result;
    }
  }
  const result = createDrainageTopology(state);
  cache.set(grid, result);
  if (canonicalGrid(grid)) lastCanonical = result;
  return result;
}

export function createDrainageTopology(state) {
  const { grid, n, fields } = terrainInputs(state), eCount = grid.edgeCount;
  const offsets = grid.cellOffsets ?? null, incidenceCount = offsets ? 2 * eCount : 4 * n;
  if (!Number.isSafeInteger(eCount) || eCount < 0 || !(grid.neighbors instanceof Int32Array) || grid.neighbors.length !== incidenceCount || !(grid.cellEdges instanceof Uint32Array) || grid.cellEdges.length !== incidenceCount || !(grid.edgeCells instanceof Int32Array) || grid.edgeCells.length !== 2 * eCount || !(grid.centerDistances instanceof Float64Array) || grid.centerDistances.length !== eCount) throw new RangeError('Invalid drainage graph geometry.');
  if (offsets && (!(offsets instanceof Uint32Array) || offsets.length !== n + 1 || offsets[0] !== 0 || offsets[n] !== incidenceCount)) throw new RangeError('Invalid drainage adjacency offsets.');
  if (grid.edgeSigns && (!(grid.edgeSigns instanceof Int8Array) || grid.edgeSigns.length !== incidenceCount)) throw new RangeError('Invalid drainage edge signs.');
  if (grid.edgeLengths && (!(grid.edgeLengths instanceof Float64Array) || grid.edgeLengths.length !== eCount || grid.edgeLengths.some(value => !Number.isFinite(value) || value <= 0))) throw new RangeError('Invalid drainage edge lengths.');
  if (grid.cellIds && (!Array.isArray(grid.cellIds) || grid.cellIds.length !== n || grid.cellIds.some(id => typeof id !== 'string') || new Set(grid.cellIds).size !== n)) throw new RangeError('Invalid drainage cell addresses.');
  const startAt = i => offsets ? offsets[i] : 4 * i;
  const endAt = i => offsets ? offsets[i + 1] : 4 * i + 4;
  const incidence = new Uint8Array(eCount);
  for (let e = 0; e < eCount; e++) {
    const a = grid.edgeCells[2 * e], b = grid.edgeCells[2 * e + 1];
    if (a < 0 || a >= n || b < 0 || b >= n || a === b || !Number.isFinite(grid.centerDistances[e]) || grid.centerDistances[e] <= 0) throw new RangeError('Invalid drainage graph edge.');
  }
  for (let i = 0; i < n; i++) {
    if (offsets && (offsets[i] > offsets[i + 1] || offsets[i + 1] > incidenceCount)) throw new RangeError('Invalid drainage adjacency offsets.');
    const seen = new Set();
    for (let p = startAt(i), end = endAt(i); p < end; p++) {
      const j = grid.neighbors[p];
      if (j === -1 && !offsets) continue; // Small fixed-degree test graphs may have walls.
      const e = grid.cellEdges[p];
      if (j < 0 || j >= n || j === i || seen.has(j) || e >= eCount || !((grid.edgeCells[2 * e] === i && grid.edgeCells[2 * e + 1] === j) || (grid.edgeCells[2 * e] === j && grid.edgeCells[2 * e + 1] === i))) throw new RangeError('Inconsistent drainage adjacency.');
      if (grid.edgeSigns && grid.edgeSigns[p] !== (grid.edgeCells[2 * e] === i ? 1 : -1)) throw new RangeError('Inconsistent drainage edge orientation.');
      if (incidence[e] >= 2) throw new RangeError('Drainage edge has too many incidences.');
      seen.add(j); incidence[e]++;
    }
  }
  if (incidence.some(value => value !== 2)) throw new RangeError('Drainage edges must have two incidences.');
  const elevation = new Float64Array(n);
  for (let i = 0; i < n; i++) elevation[i] = elevationAt(fields, grid, i);

  // Natural drainage: only strict downhill edges, with equal-height plateau
  // BFS paths to their lower outlets. No raised/flood-filled routing surface.
  const receiver = new Int32Array(n).fill(-1), receiverEdge = new Int32Array(n).fill(-1);
  const visited = new Uint8Array(n), reached = new Uint8Array(n), queue = new Uint32Array(n);
  for (let start = 0; start < n; start++) {
    if (visited[start]) continue;
    let read = 0, write = 1; queue[0] = start; visited[start] = 1;
    const members = [];
    while (read < write) {
      const i = queue[read++]; members.push(i);
      for (let p = startAt(i), end = endAt(i); p < end; p++) {
        const j = grid.neighbors[p];
        if (j >= 0 && !visited[j] && elevation[j] === elevation[i]) { visited[j] = 1; queue[write++] = j; }
      }
    }
    members.sort((a, b) => a - b);
    read = 0; write = 0;
    for (const i of members) {
      let bestSlope = 0, best = -1, bestEdge = -1;
      for (let p = startAt(i), end = endAt(i); p < end; p++) {
        const j = grid.neighbors[p], e = grid.cellEdges[p];
        if (j < 0 || elevation[j] >= elevation[i]) continue;
        const slope = (elevation[i] - elevation[j]) / grid.centerDistances[e];
        if (slope > bestSlope || (slope === bestSlope && j < best)) { bestSlope = slope; best = j; bestEdge = e; }
      }
      if (best >= 0) { receiver[i] = best; receiverEdge[i] = bestEdge; reached[i] = 1; queue[write++] = i; }
    }
    if (write === 0) { const root = members[0]; reached[root] = 1; queue[write++] = root; }
    while (read < write) {
      const i = queue[read++];
      for (let p = startAt(i), end = endAt(i); p < end; p++) {
        const j = grid.neighbors[p];
        if (j >= 0 && !reached[j] && elevation[j] === elevation[i]) {
          reached[j] = 1; receiver[j] = i; receiverEdge[j] = grid.cellEdges[p]; queue[write++] = j;
        }
      }
    }
  }
  const roots = [];
  for (let i = 0; i < n; i++) if (receiver[i] < 0) roots.push(i);
  const basinRoots = Uint32Array.from(roots), basinIndex = new Uint32Array(n), indegree = new Uint32Array(n);
  const upstreamArea = grid.areas.slice(), upstreamCorrection = new Float64Array(n), upstreamCells = new Uint32Array(n).fill(1), flowOrder = new Uint32Array(n);
  for (let i = 0; i < roots.length; i++) basinIndex[roots[i]] = i;
  for (let i = 0; i < n; i++) if (receiver[i] >= 0) indegree[receiver[i]]++;
  let read = 0, write = 0;
  for (let i = 0; i < n; i++) if (indegree[i] === 0) queue[write++] = i;
  while (read < write) {
    const i = queue[read]; flowOrder[read++] = i;
    const j = receiver[i];
    if (j >= 0) {
      const pair = add(upstreamArea[j], upstreamCorrection[j], upstreamArea[i] + upstreamCorrection[i]);
      upstreamArea[j] = pair[0]; upstreamCorrection[j] = pair[1]; upstreamCells[j] += upstreamCells[i];
      if (--indegree[j] === 0) queue[write++] = j;
    }
  }
  if (read !== n) throw new Error('Drainage routing contains a cycle.');
  for (let i = 0; i < n; i++) upstreamArea[i] = finite(upstreamArea[i] + upstreamCorrection[i], 'contributing area');
  for (let k = n - 1; k >= 0; k--) { const i = flowOrder[k]; if (receiver[i] >= 0) basinIndex[i] = basinIndex[receiver[i]]; }
  const borderEdges = [];
  for (let e = 0; e < eCount; e++) if (basinIndex[grid.edgeCells[2 * e]] !== basinIndex[grid.edgeCells[2 * e + 1]]) borderEdges.push(e);

  // Lower-star tree. Snapshot lower components before joining a whole equal-
  // height batch: simultaneous multi-way saddles must not create fake chains.
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => elevation[a] - elevation[b] || a - b);
  const parent = new Int32Array(n).fill(-1), rank = new Uint8Array(n), componentNode = new Int32Array(n).fill(-1), cellNode = new Int32Array(n).fill(-1), working = [];
  function find(i) { let root = i; while (parent[root] !== root) root = parent[root]; while (parent[i] !== i) { const next = parent[i]; parent[i] = root; i = next; } return root; }
  function join(a, b) { a = find(a); b = find(b); if (a === b) return; if (rank[a] < rank[b] || (rank[a] === rank[b] && a > b)) [a, b] = [b, a]; parent[b] = a; if (rank[a] === rank[b]) rank[a]++; }
  function raisedVolume(node, height) { return finite(node.volume + node.volumeCorrection + (node.area + node.areaCorrection) * (height - node.lastLevel), 'storage capacity'); }
  for (let first = 0; first < n;) {
    let end = first + 1;
    const height = elevation[order[first]];
    while (end < n && elevation[order[end]] === height) end++;
    const ports = [];
    for (let k = first; k < end; k++) {
      const i = order[k];
      for (let p = startAt(i), end = endAt(i); p < end; p++) {
        const j = grid.neighbors[p];
        if (j >= 0 && parent[j] >= 0) ports.push({ i, node: componentNode[find(j)], edge: grid.cellEdges[p] });
      }
    }
    for (let k = first; k < end; k++) { const i = order[k]; parent[i] = i; }
    for (let k = first; k < end; k++) {
      const i = order[k];
      for (let p = startAt(i), end = endAt(i); p < end; p++) { const j = grid.neighbors[p]; if (j >= 0 && parent[j] >= 0) join(i, j); }
    }
    const events = new Map();
    for (let k = first; k < end; k++) {
      const i = order[k], root = find(i);
      if (!events.has(root)) events.set(root, { cells: [], lower: new Map() });
      events.get(root).cells.push(i);
    }
    for (const port of ports) {
      const event = events.get(find(port.i));
      if (!event.lower.has(port.node)) event.lower.set(port.node, []);
      event.lower.get(port.node).push(port.edge);
    }
    for (const [root, event] of events) {
      const children = [...event.lower.keys()].sort((a, b) => a - b);
      let id;
      if (children.length === 1) id = children[0];
      else {
        id = working.length;
        let area = 0, areaCorrection = 0, volume = 0, volumeCorrection = 0, minElevation = height;
        for (const child of children) {
          const node = working[child], capacity = raisedVolume(node, height);
          node.parent = id; node.spillElevation = height; node.capacity = capacity;
          node.spillEdges = [...new Set(event.lower.get(child))].sort((a, b) => a - b); node.spillEdge = node.spillEdges[0];
          [area, areaCorrection] = add(area, areaCorrection, node.area + node.areaCorrection);
          [volume, volumeCorrection] = add(volume, volumeCorrection, capacity);
          minElevation = Math.min(minElevation, node.minElevation);
        }
        working.push({ id, parent: -1, children, minElevation, birthElevation: height, spillElevation: null, spillEdge: null, spillEdges: [], capacity: null, area: finite(area + areaCorrection, 'area'), areaCorrection: 0, volume, volumeCorrection, lastLevel: height, local: [] });
      }
      const node = working[id];
      if (node.lastLevel !== height) {
        [node.volume, node.volumeCorrection] = add(node.volume, node.volumeCorrection, (node.area + node.areaCorrection) * (height - node.lastLevel));
        finite(node.volume + node.volumeCorrection, 'storage capacity'); node.lastLevel = height;
      }
      for (const i of event.cells) {
        [node.area, node.areaCorrection] = add(node.area, node.areaCorrection, grid.areas[i]);
        node.local.push(i); cellNode[i] = id;
      }
      finite(node.area + node.areaCorrection, 'area');
      componentNode[root] = id;
    }
    first = end;
  }
  const rootNode = componentNode[find(0)];
  for (let i = 1; i < n; i++) if (find(i) !== find(0)) throw new RangeError('Drainage graph must be connected.');
  const cellOrder = new Uint32Array(n), nodes = new Array(working.length), stack = [{ id: rootNode, exit: false }];
  let cursor = 0;
  while (stack.length) {
    const task = stack.pop(), node = working[task.id];
    if (task.exit) { nodes[task.id].cellEnd = cursor; continue; }
    nodes[task.id] = { id: node.id, parent: node.parent, children: Object.freeze([...node.children]), minElevation: node.minElevation, birthElevation: node.birthElevation, spillElevation: node.spillElevation, spillEdge: node.spillEdge, spillEdges: Object.freeze([...node.spillEdges]), capacity: node.capacity, area: node.area + node.areaCorrection, cellStart: cursor, cellEnd: -1 };
    for (const i of node.local) cellOrder[cursor++] = i;
    stack.push({ id: task.id, exit: true });
    for (let k = node.children.length - 1; k >= 0; k--) stack.push({ id: node.children[k], exit: false });
  }
  if (cursor !== n) throw new Error('Depression hierarchy does not partition the cells.');
  for (const node of nodes) Object.freeze(node);
  const basinNode = Uint32Array.from(basinRoots, i => cellNode[i]);
  return Object.freeze({ version: DRAINAGE_TOPOLOGY_VERSION, grid, elevation, receiver, receiverEdge, basinIndex, basinRoots, basinNode, basinCount: basinRoots.length, upstreamArea, upstreamCells, flowOrder, basinEdges: Uint32Array.from(borderEdges), nodes: Object.freeze(nodes), nodeCount: nodes.length, rootNode, cellNode, cellOrder, minElevation: elevation[order[0]], maxElevation: elevation[order[n - 1]] });
}

function nodeAt(topology, id) {
  if (!topology || topology.version !== DRAINAGE_TOPOLOGY_VERSION || !Number.isInteger(id) || id < 0 || id >= topology.nodes.length) throw new RangeError('Unknown depression node.');
  return topology.nodes[id];
}

/** Potential equilibrium volume, not a mutation of the actual water state. */
export function storageAtLevel(topology, nodeId, level) {
  const node = nodeAt(topology, nodeId);
  if (!Number.isFinite(level)) throw new RangeError('Storage level must be finite.');
  let sum = 0, correction = 0;
  for (let k = node.cellStart; k < node.cellEnd; k++) {
    const i = topology.cellOrder[k], depth = Math.max(0, level - topology.elevation[i]);
    const value = finite(depth * topology.grid.areas[i], 'storage volume'), next = sum + value;
    correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;
    sum = next;
  }
  return finite(sum + correction, 'storage volume');
}

/** Inverse potential storage curve. Values above a spill are not routed here. */
export function levelForStorage(topology, nodeId, volume) {
  const node = nodeAt(topology, nodeId);
  if (!Number.isFinite(volume) || volume < 0) throw new RangeError('Storage volume must be finite and nonnegative.');
  if (volume === 0) return node.minElevation;
  let low = node.minElevation, highest = low, area = 0, areaCorrection = 0;
  for (let k = node.cellStart; k < node.cellEnd; k++) { const i = topology.cellOrder[k]; highest = Math.max(highest, topology.elevation[i]); [area, areaCorrection] = add(area, areaCorrection, topology.grid.areas[i]); }
  area += areaCorrection;
  const atHighest = storageAtLevel(topology, nodeId, highest);
  if (volume >= atHighest) return finite(highest + (volume - atHighest) / area, 'storage level');
  let high = highest;
  for (let iteration = 0; iteration < 80; iteration++) {
    const middle = low + (high - low) / 2;
    if (middle === low || middle === high) break;
    if (storageAtLevel(topology, nodeId, middle) < volume) low = middle; else high = middle;
  }
  return low + (high - low) / 2;
}
