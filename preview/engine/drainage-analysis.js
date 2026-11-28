/**
 * Disposable drainage diagnostics. This module never redistributes water.
 * Potential drainage area, observed wet connectivity and measured boundary
 * transfers remain distinct. Nested depression totals must not be added together.
 */
import { getDrainageTopology, levelForStorage, sameDrainageGrid } from './drainage-topology.js';
import { drainageFlowArrayNames } from './drainage-contract.js';

const analyses = new WeakMap();
const lakeQueries = new WeakMap();
const updateStats = new WeakMap();
const FLOW_HEADERS = Object.freeze(['schemaVersion', 'startTicks', 'endTicks', 'baseRevision', 'revision']);

function recordUpdate(analysis, mode, { validatedCells = 0, validatedEdges = 0, comparedCells = 0, comparedEdges = 0 } = {}) {
  const reuse = mode !== 'full', grid = analysis.state.grid;
  updateStats.set(analysis, Object.freeze({ mode, validatedCells, validatedEdges, comparedCells, comparedEdges,
    rebuiltCells: reuse ? 0 : grid.cellCount, rebuiltEdges: reuse ? 0 : grid.edgeCount,
    reusedCells: reuse ? grid.cellCount : 0 }));
  return analysis;
}

/** Transient work counters, separate from physical state and computed results. */
export function getDrainageAnalysisUpdateStats(analysis) { return updateStats.get(analysis) ?? null; }

function sameDependencies(state, topology, previous, work) {
  // Previous analysis is explicit and must have been produced here. Never
  // trust a revision, cellVersion or caller-supplied changed-cell hint.
  if (!previous || !updateStats.has(previous) || state.grid !== previous.state.grid || topology !== previous.topology) return false;
  const current = state.fields, before = previous.state.fields, n = state.grid.cellCount;
  if (current.surfaceWater !== before.surfaceWater || current.soilWater !== before.soilWater) {
    for (let i = 0; i < n; i++) {
      work.comparedCells++;
      if (current.surfaceWater[i] !== before.surfaceWater[i] || current.soilWater[i] !== before.soilWater[i]) return false;
    }
  }
  const flow = state.drainage?.lastFlow ?? null, old = previous.state.drainage?.lastFlow ?? null;
  if (flow === old) return true;
  if (!flow || !old || FLOW_HEADERS.some(key => flow[key] !== old[key])) return false;
  if (['subsurfaceDownByCell', 'subsurfaceUpByCell'].some(key => Object.hasOwn(flow, key) !== Object.hasOwn(old, key))) return false;
  const cellFlowKeys = drainageFlowArrayNames(flow).filter(key => !key.startsWith('edge'));
  if (cellFlowKeys.some(key => flow[key] !== old[key])) {
    for (let i = 0; i < n; i++) {
      work.comparedCells++;
      if (cellFlowKeys.some(key => flow[key][i] !== old[key][i])) return false;
    }
  }
  if (flow.edgeForward !== old.edgeForward || flow.edgeReverse !== old.edgeReverse) {
    for (let e = 0; e < state.grid.edgeCount; e++) {
      work.comparedEdges++;
      if (flow.edgeForward[e] !== old.edgeForward[e] || flow.edgeReverse[e] !== old.edgeReverse[e]) return false;
    }
  }
  return true;
}

function sumAccumulator() {
  let sum = 0, correction = 0;
  return {
    add(value) { const next = sum + value; correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum; sum = next; },
    value() { return sum + correction; },
  };
}
function groupedAccumulator(count) {
  const sums = new Float64Array(count), corrections = new Float64Array(count);
  return {
    add(index, value) { const old = sums[index], next = old + value; corrections[index] += Math.abs(old) >= Math.abs(value) ? (old - next) + value : (value - next) + old; sums[index] = next; },
    value(index) { return sums[index] + corrections[index]; },
  };
}
function cellIndex(analysis, value) {
  const index = typeof value === 'string' ? analysis.state.grid.cellIndex?.get(value) : value;
  if (!Number.isInteger(index) || index < 0 || index >= analysis.state.grid.cellCount) throw new RangeError('Unknown drainage cell.');
  return index;
}
function nodeAt(analysis, value) {
  if (!Number.isInteger(value) || value < 0 || value >= analysis.topology.nodes.length) throw new RangeError('Unknown depression node.');
  return analysis.topology.nodes[value];
}
function checkInputs(state, topology) {
  const grid = state?.grid, n = grid?.cellCount;
  if (!Number.isInteger(n) || n < 1 || !Number.isInteger(grid.edgeCount) || !topology || topology.version !== 'drainage-min-tree-v1' || !sameDrainageGrid(topology.grid, grid) || topology.elevation?.length !== n || topology.basinIndex?.length !== n || topology.cellOrder?.length !== n || topology.cellNode?.length !== n || !Number.isInteger(topology.basinCount) || topology.basinCount < 1) throw new RangeError('Drainage topology does not match the accepted grid.');
  if (!(state.fields?.surfaceWater instanceof Float64Array) || !(state.fields?.soilWater instanceof Float64Array) || state.fields.surfaceWater.length !== n || state.fields.soilWater.length !== n) throw new RangeError('Drainage water arrays do not match the grid.');
  for (let i = 0; i < n; i++) if (!Number.isFinite(state.fields.surfaceWater[i]) || state.fields.surfaceWater[i] < 0 || !Number.isFinite(state.fields.soilWater[i]) || state.fields.soilWater[i] < 0 || !Number.isFinite(grid.areas[i]) || grid.areas[i] <= 0 || !Number.isFinite(topology.elevation[i]) || topology.basinIndex[i] >= topology.basinCount) throw new RangeError('Invalid drainage diagnostic cell.');
  const flow = state.drainage?.lastFlow;
  if (flow) {
    for (const key of drainageFlowArrayNames(flow)) {
      const count = key.startsWith('edge') ? grid.edgeCount : n;
      const values = flow[key];
      if (!(values instanceof Float64Array) || values.length !== count || values.some(v => !Number.isFinite(v) || v < 0)) throw new RangeError('Invalid measured drainage transfer array.');
    }
  }
}

/**
 * O(cells + edges) reference aggregation. Exact dependencies may share its
 * derived data across read-only snapshots; validation and comparisons remain.
 * No global strong previous-state cache is retained. forceFull is the baseline.
 */
export function analyzeDrainage(state, { topology = getDrainageTopology(state), previousAnalysis = null, forceFull = false } = {}) {
  if (typeof forceFull !== 'boolean') throw new TypeError('Drainage forceFull must be boolean.');
  const existing = analyses.get(state);
  if (!forceFull && existing?.topology === topology) return recordUpdate(existing, 'snapshot-cache');
  checkInputs(state, topology);
  const { grid, fields } = state, count = grid.cellCount, basinCount = topology.basinCount;
  const flow = state.drainage?.lastFlow ?? null;
  const work = { validatedCells: count, validatedEdges: flow ? grid.edgeCount : 0, comparedCells: 0, comparedEdges: 0 };
  if (!forceFull && sameDependencies(state, topology, previousAnalysis, work)) {
    // Queries and app selection must read the current state, even when all
    // numerical results are shared. The bounded query cache is also safe only
    // because every water, terrain and measured-flow dependency is identical.
    const analysis = Object.freeze({ ...previousAnalysis, state });
    const queries = lakeQueries.get(previousAnalysis);
    if (queries) lakeQueries.set(analysis, queries);
    analyses.set(state, analysis);
    return recordUpdate(analysis, 'dependency-reuse', work);
  }
  const hasDown = Object.hasOwn(flow ?? {}, 'subsurfaceDownByCell'), hasUp = Object.hasOwn(flow ?? {}, 'subsurfaceUpByCell');
  const quantityKeys = ['area', 'surfaceWater', 'soilWater', 'initialWater', 'rainInput', 'evaporated', 'inflow', 'outflow'];
  if (hasDown) quantityKeys.push('subsurfaceDown');
  if (hasUp) quantityKeys.push('subsurfaceUp');
  const quantities = Object.fromEntries(quantityKeys.map(key => [key, groupedAccumulator(basinCount)]));
  const parent = new Int32Array(count).fill(-1), componentSize = new Uint32Array(count);
  const heads = new Float64Array(count), cellPosition = new Uint32Array(count), seen = new Uint8Array(count);
  const find = start => {
    let root = start;
    while (parent[root] !== root) root = parent[root];
    while (parent[start] !== start) { const next = parent[start]; parent[start] = root; start = next; }
    return root;
  };
  for (let i = 0; i < count; i++) {
    const basin = topology.basinIndex[i], surface = fields.surfaceWater[i], soil = fields.soilWater[i];
    quantities.area.add(basin, grid.areas[i]); quantities.surfaceWater.add(basin, surface); quantities.soilWater.add(basin, soil);
    if (flow) {
      quantities.initialWater.add(basin, flow.initialWaterByCell[i]);
      quantities.rainInput.add(basin, flow.rainByCell[i]); quantities.evaporated.add(basin, flow.evaporationByCell[i]);
      if (hasDown) quantities.subsurfaceDown.add(basin, flow.subsurfaceDownByCell[i]);
      if (hasUp) quantities.subsurfaceUp.add(basin, flow.subsurfaceUpByCell[i]);
    }
    heads[i] = topology.elevation[i] + surface / grid.areas[i];
    if (!Number.isFinite(heads[i]) || !Number.isFinite(surface + soil)) throw new RangeError('Drainage diagnostic storage or water head overflowed.');
    if (surface > 0) { parent[i] = i; componentSize[i] = 1; }
    const ordered = topology.cellOrder[i];
    if (!Number.isInteger(ordered) || ordered < 0 || ordered >= count || seen[ordered]) throw new RangeError('Invalid depression cell ordering.');
    cellPosition[ordered] = i; seen[ordered] = 1;
  }
  let movingEdgeCount = 0;
  const transfers = sumAccumulator();
  for (let e = 0; e < grid.edgeCount; e++) {
    const a = grid.edgeCells[2 * e], b = grid.edgeCells[2 * e + 1];
    if (parent[a] >= 0 && parent[b] >= 0 && Math.min(heads[a], heads[b]) > Math.max(topology.elevation[a], topology.elevation[b])) {
      let x = find(a), y = find(b);
      if (x !== y) {
        if (componentSize[x] < componentSize[y] || (componentSize[x] === componentSize[y] && x > y)) [x, y] = [y, x];
        parent[y] = x; componentSize[x] += componentSize[y];
      }
    }
    if (!flow) continue;
    const forward = flow.edgeForward[e], reverse = flow.edgeReverse[e];
    if (forward > 0 || reverse > 0) movingEdgeCount++;
    transfers.add(forward); transfers.add(reverse);
    const ba = topology.basinIndex[a], bb = topology.basinIndex[b];
    if (ba !== bb) {
      quantities.outflow.add(ba, forward); quantities.inflow.add(bb, forward);
      quantities.outflow.add(bb, reverse); quantities.inflow.add(ba, reverse);
    }
  }
  const basins = Array.from({ length: basinCount }, (_, id) => {
    const basin = { id, rootCell: topology.basinRoots[id] };
    for (const key of Object.keys(quantities)) basin[key] = flow || ['area', 'surfaceWater', 'soilWater'].includes(key) ? quantities[key].value(id) : null;
    basin.totalWater = basin.surfaceWater + basin.soilWater;
    basin.waterResidual = flow ? basin.totalWater - (basin.initialWater + basin.rainInput - basin.evaporated - (hasDown ? basin.subsurfaceDown : 0) + (hasUp ? basin.subsurfaceUp : 0) + basin.inflow - basin.outflow) : null;
    return Object.freeze(basin);
  });
  const wetComponent = new Int32Array(count).fill(-1), componentMap = new Map(), raw = [];
  for (let i = 0; i < count; i++) {
    if (parent[i] < 0) continue;
    const root = find(i);
    let index = componentMap.get(root);
    if (index === undefined) { index = raw.length; componentMap.set(root, index); raw.push({ rootCell: i, area: sumAccumulator(), volume: sumAccumulator(), cellCount: 0 }); }
    wetComponent[i] = index;
    raw[index].area.add(grid.areas[i]); raw[index].volume.add(fields.surfaceWater[i]); raw[index].cellCount++;
  }
  const wetComponents = raw.map((value, id) => Object.freeze({ id, rootCell: value.rootCell, area: value.area.value(), volume: value.volume.value(), cellCount: value.cellCount }));
  const analysis = Object.freeze({ state, topology, basins: Object.freeze(basins), basinCount, wetComponent, wetComponents: Object.freeze(wetComponents), wetComponentCount: wetComponents.length, cellPosition, flowAvailable: Boolean(flow), movingEdgeCount, internalTransferredVolume: flow ? transfers.value() : null });
  analyses.set(state, analysis);
  return recordUpdate(analysis, 'full', work);
}

export function getDrainageCell(analysis, idOrIndex) {
  const index = cellIndex(analysis, idOrIndex), { topology, state } = analysis;
  const basinIndex = topology.basinIndex[index], root = topology.basinRoots[basinIndex], receiver = topology.receiver[index];
  const wetComponentIndex = analysis.wetComponent[index];
  return Object.freeze({ index, id: state.grid.cellIds[index], basinIndex, basin: analysis.basins[basinIndex], receiver, receiverId: receiver >= 0 ? state.grid.cellIds[receiver] : null, receiverEdge: topology.receiverEdge[index], potentialUpstreamArea: topology.upstreamArea[index], potentialUpstreamCells: topology.upstreamCells[index], lakeNodeId: topology.cellNode[root], hierarchyNodeId: topology.cellNode[index], wetComponentIndex, wetComponent: wetComponentIndex >= 0 ? analysis.wetComponents[wetComponentIndex] : null,
    ...(Object.hasOwn(state.drainage?.lastFlow ?? {}, 'subsurfaceDownByCell') ? { subsurfaceDown: state.drainage.lastFlow.subsurfaceDownByCell[index] } : {}),
    ...(Object.hasOwn(state.drainage?.lastFlow ?? {}, 'subsurfaceUpByCell') ? { subsurfaceUp: state.drainage.lastFlow.subsurfaceUpByCell[index] } : {}) });
}

/**
 * Lazy O(subtree + edges + inverse-curve queries). Equivalent level is a
 * uniform-water-surface assumption; actual transient heads are not modified.
 * The eight-query bound prevents retaining quadratic nested boundary lists.
 */
export function getLakeNode(analysis, nodeId) {
  let cache = lakeQueries.get(analysis);
  if (!cache) { cache = new Map(); lakeQueries.set(analysis, cache); }
  if (cache.has(nodeId)) { const value = cache.get(nodeId); cache.delete(nodeId); cache.set(nodeId, value); return value; }
  const node = nodeAt(analysis, nodeId), { state, topology, cellPosition } = analysis, flow = state.drainage?.lastFlow;
  const surface = sumAccumulator(), soil = sumAccumulator(), area = sumAccumulator(), inflow = sumAccumulator(), outflow = sumAccumulator(), spillInflow = sumAccumulator(), spillOutflow = sumAccumulator();
  const hasDown = Object.hasOwn(flow ?? {}, 'subsurfaceDownByCell'), hasUp = Object.hasOwn(flow ?? {}, 'subsurfaceUpByCell');
  const initial = sumAccumulator(), rain = sumAccumulator(), evaporation = sumAccumulator(), down = sumAccumulator(), up = sumAccumulator();
  let minWetHead = Infinity, maxWetHead = -Infinity, wetCellCount = 0;
  for (let p = node.cellStart; p < node.cellEnd; p++) {
    const i = topology.cellOrder[p], water = state.fields.surfaceWater[i];
    surface.add(water); soil.add(state.fields.soilWater[i]); area.add(state.grid.areas[i]);
    if (hasDown) { initial.add(flow.initialWaterByCell[i]); rain.add(flow.rainByCell[i]); evaporation.add(flow.evaporationByCell[i]); down.add(flow.subsurfaceDownByCell[i]); }
    if (hasUp) up.add(flow.subsurfaceUpByCell[i]);
    if (water > 0) {
      const head = topology.elevation[i] + water / state.grid.areas[i];
      minWetHead = Math.min(minWetHead, head); maxWetHead = Math.max(maxWetHead, head); wetCellCount++;
    }
  }
  const boundaryTransfers = [], spillTransfers = [];
  const spillEdges = new Set(node.spillEdges ?? (Number.isInteger(node.spillEdge) ? [node.spillEdge] : []));
  if (flow) for (let edge = 0; edge < state.grid.edgeCount; edge++) {
    const a = state.grid.edgeCells[2 * edge], b = state.grid.edgeCells[2 * edge + 1];
    const insideA = cellPosition[a] >= node.cellStart && cellPosition[a] < node.cellEnd;
    const insideB = cellPosition[b] >= node.cellStart && cellPosition[b] < node.cellEnd;
    if (insideA === insideB) continue;
    const entering = insideA ? flow.edgeReverse[edge] : flow.edgeForward[edge], leaving = insideA ? flow.edgeForward[edge] : flow.edgeReverse[edge];
    inflow.add(entering); outflow.add(leaving);
    if (spillEdges.has(edge)) { spillInflow.add(entering); spillOutflow.add(leaving); }
    if (entering > 0 || leaving > 0) {
      const transfer = Object.freeze({ edge, insideCell: insideA ? a : b, outsideCell: insideA ? b : a, inflow: entering, outflow: leaving, sillElevation: Math.max(topology.elevation[a], topology.elevation[b]) });
      boundaryTransfers.push(transfer);
      if (spillEdges.has(edge)) spillTransfers.push(transfer);
    }
  }
  const surfaceWater = surface.value();
  const value = Object.freeze({ ...node, area: area.value(), surfaceWater, soilWater: soil.value(), wetCellCount, minWetHead: wetCellCount ? minWetHead : null, maxWetHead: wetCellCount ? maxWetHead : null, equivalentLevel: surfaceWater > 0 ? levelForStorage(topology, nodeId, surfaceWater) : null, remainingCapacity: node.capacity === null ? null : Math.max(0, node.capacity - surfaceWater), capacityExcess: node.capacity === null ? null : Math.max(0, surfaceWater - node.capacity), inflow: flow ? inflow.value() : null, outflow: flow ? outflow.value() : null, spillInflow: flow ? spillInflow.value() : null, spillOutflow: flow ? spillOutflow.value() : null, flowAvailable: Boolean(flow), spilling: Boolean(flow) && outflow.value() > 0, boundaryTransfers: Object.freeze(boundaryTransfers), spillTransfers: Object.freeze(spillTransfers),
    ...(hasDown ? { initialWater: initial.value(), rainInput: rain.value(), evaporated: evaporation.value(), subsurfaceDown: down.value(), ...(hasUp ? { subsurfaceUp: up.value() } : {}),
      totalWater: surfaceWater + soil.value(), waterResidual: surfaceWater + soil.value() - (initial.value() + rain.value() - evaporation.value() - down.value() + (hasUp ? up.value() : 0) + inflow.value() - outflow.value()) } : {}) });
  cache.set(nodeId, value);
  if (cache.size > 8) cache.delete(cache.keys().next().value);
  return value;
}
