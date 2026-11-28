/** Default-off, synchronous downward routing through fixed trial storage columns.
 * This is an explicit capacity/linear-reservoir law, not Darcy/Richards flow.
 */
import { applySimulationTransaction, validateSimulationState } from './simulation-state.js';
import { parseTileId } from './world-core.js';
import { getSimulationTileArea } from './simulation-grid.js';
import { SUBSURFACE_LAYERS, subsurfaceTilesOverlap, cloneSubsurface } from './subsurface-contract.js';
import { SUBSURFACE_FLOW_MODEL_VERSION, DEFAULT_SUBSURFACE_FLOW_CONFIG, validateSubsurfaceFlowConfig, freezeSubsurfaceFlow,
  assertSubsurfaceFlowClose, subsurfaceFlowSum } from './subsurface-flow-contract.js';
import { secondsToTicks } from './simulation-contract.js';
import { isSubsurfaceHeadWorkspace, prepareSubsurfaceHeadWorkspace, validateSubsurfaceHeadWorkspaceIdentity, getSubsurfaceHeadWorkspacePlanSnapshot, getSubsurfaceHeadPreparationWorkUnits, getSubsurfaceHeadWorkspaceResult, advanceSubsurfaceHeadFlow } from './subsurface-head-flow.js';
export { configureSubsurfaceNetworkFlow, getSubsurfaceNetworkDiagnostics, DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG } from './subsurface-network.js';
export { configureSubsurfaceHeadFlow, getSubsurfaceHeadDiagnostics } from './subsurface-head-flow.js';
const workspaces = new WeakMap(), geometryCache = new WeakMap();
let adjacentBuffer;
function adjacencyBuffer() { return adjacentBuffer ??= new DataView(new ArrayBuffer(8)); }
function nextUp(value) { if (value === 0) return Number.MIN_VALUE; adjacencyBuffer(); adjacentBuffer.setFloat64(0, value); adjacentBuffer.setBigUint64(0, adjacentBuffer.getBigUint64(0) + 1n); return adjacentBuffer.getFloat64(0); }
function nextDown(value) { adjacencyBuffer(); adjacentBuffer.setFloat64(0, value); adjacentBuffer.setBigUint64(0, adjacentBuffer.getBigUint64(0) - 1n); return adjacentBuffer.getFloat64(0); }
function assertRateApproximation(requested, actual, stock) {
  if (!Number.isFinite(actual) || actual <= 0 || Math.abs(requested - actual) > 8 * Number.EPSILON * Math.max(Math.abs(stock), Math.abs(requested)) + 1e-12 * Math.max(Math.abs(requested), Math.abs(actual))) invalid('cannot approximate its rate at the local storage resolution');
}
const invalid = name => { throw new RangeError(`Subsurface routing ${name}.`); };
function add(sum, correction, i, value) { const next = sum[i] + value; correction[i] += Math.abs(sum[i]) >= Math.abs(value) ? (sum[i] - next) + value : (value - next) + sum[i]; sum[i] = next; }
function requireWorkspace(token) { const result = token && workspaces.get(token); if (!result) throw new TypeError('A prepared subsurface-flow workspace is required.'); return result; }
function geometry(state) {
  const {grid, subsurface: bank} = state, key = bank.columnIds.join('|');
  let variants = geometryCache.get(grid); if (!variants) { variants = new Map(); geometryCache.set(grid, variants); }
  const cached = variants.get(key); if (cached) return {geometry: cached, coldWorkUnits: 0};
  const rows = [], columns = [], leafSet = new Set();
  for (const id of bank.columnIds) {
    const column = parseTileId(id), areaM2 = getSimulationTileArea(id, state.world.radius), start = rows.length;
    for (let index = 0; index < grid.cellCount; index++) {
      if (!subsurfaceTilesOverlap(grid.cellIds[index], id)) continue;
      const leaf = parseTileId(grid.cellIds[index]), overlapAreaM2 = leaf.level >= column.level ? grid.areas[index] : areaM2, fraction = overlapAreaM2 / grid.areas[index];
      if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1) invalid('has an invalid overlap fraction');
      rows.push(Object.freeze({index, overlapAreaM2, fraction})); leafSet.add(index);
    }
    const represented = subsurfaceFlowSum(rows.slice(start).map(row => row.overlapAreaM2));
    if (rows.length === start || Math.abs(represented - areaM2) > 1e-11 * areaM2) invalid('does not cover a fixed column');
    columns.push(Object.freeze({id, start, end: rows.length, areaM2, upperCapacityM3: areaM2 * SUBSURFACE_LAYERS[0].thicknessM * SUBSURFACE_LAYERS[0].porosity,
      lowerCapacityM3: areaM2 * SUBSURFACE_LAYERS[1].thicknessM * SUBSURFACE_LAYERS[1].porosity}));
  }
  const result = Object.freeze({rows: Object.freeze(rows), columns: Object.freeze(columns), leafIndices: Object.freeze([...leafSet].sort((a,b) => a-b))});
  if (variants.size >= 4) variants.delete(variants.keys().next().value); variants.set(key, result);
  return {geometry: result, coldWorkUnits: bank.columnIds.length * grid.cellCount + rows.length};
}
function snapshot(record, forPlan = false) {
  const surfaceDownByCell = new Float64Array(record.count);
  for (let i = 0; i < record.count; i++) surfaceDownByCell[i] = record.downSum[i] + record.downCorrection[i];
  return {bank: cloneSubsurface(record.bank), surfaceDownByCell,
    surfaceToUpperM3: Array.from(record.sumD, (value,i) => value + record.correctionD[i]), upperToLowerM3: Array.from(record.sumP, (value,i) => value + record.correctionP[i]),
    substeps: record.substeps, seconds: Number(record.elapsedTicks) / 1e6, preparationWorkUnits: record.preparationWorkUnits,
    ...(forPlan ? {surfaceWater: record.surfaceWater} : {}),
    columnCount: record.bank.columnIds.length, overlapRowCount: record.geometry.rows.length, typedBytes: record.typedBytes, stepWorkUnits: record.stepWorkUnits};
}
export function prepareSubsurfaceFlowWorkspace(state) {
  // The inactive path does not scan geometry, validate again or allocate buffers.
  if (!state?.subsurfaceFlow?.config.enabled) return null;
  if (state.subsurfaceFlow.schemaVersion >= 2) return prepareSubsurfaceHeadWorkspace(state);
  validateSimulationState(state);
  const {geometry: prepared, coldWorkUnits} = geometry(state), columns = prepared.columns.length, ports = prepared.rows.length, count = state.grid.cellCount;
  const record = {base: state, bank: cloneSubsurface(state.subsurface), geometry: prepared, count, config: state.subsurfaceFlow.config,
    requests: new Float64Array(ports), parts: new Float64Array(ports), columnD: new Float64Array(columns), columnP: new Float64Array(columns), nextWater: new Float64Array(2 * columns),
    leafRequested: new Float64Array(count), leafQuota: new Float64Array(count), leafActual: new Float64Array(count), leafNext: new Float64Array(count),
    downSum: new Float64Array(count), downCorrection: new Float64Array(count), sumD: new Float64Array(columns), correctionD: new Float64Array(columns), sumP: new Float64Array(columns), correctionP: new Float64Array(columns),
    elapsedTicks: 0n, substeps: 0, surfaceWater: undefined, preparationWorkUnits: coldWorkUnits, stepWorkUnits: 0};
  record.typedBytes = Object.values(record).filter(value => ArrayBuffer.isView(value)).reduce((sum,value) => sum + value.byteLength, 0) + record.bank.topElevationM.byteLength + record.bank.waterM3.byteLength;
  const token = Object.freeze({kind: 'subsurface-flow-workspace-v1', preparationWorkUnits: coldWorkUnits});
  workspaces.set(token, record); return token;
}
export function validateSubsurfaceFlowWorkspaceIdentity(workspace, base) { if (isSubsurfaceHeadWorkspace(workspace)) return validateSubsurfaceHeadWorkspaceIdentity(workspace, base); if (requireWorkspace(workspace).base !== base) invalid('workspace source identity changed'); return true; }
export function getSubsurfaceFlowWorkspacePlanSnapshot(workspace, base) { if (isSubsurfaceHeadWorkspace(workspace)) return getSubsurfaceHeadWorkspacePlanSnapshot(workspace, base); validateSubsurfaceFlowWorkspaceIdentity(workspace, base); return snapshot(requireWorkspace(workspace), true); }
export function getSubsurfaceFlowPreparationWorkUnits(workspace) { if (isSubsurfaceHeadWorkspace(workspace)) return getSubsurfaceHeadPreparationWorkUnits(workspace); return requireWorkspace(workspace).preparationWorkUnits; }
export function getSubsurfaceFlowWorkspaceResult(workspace) { if (isSubsurfaceHeadWorkspace(workspace)) return getSubsurfaceHeadWorkspaceResult(workspace); return snapshot(requireWorkspace(workspace)); }
export function advanceSubsurfaceFlow(workspace, fields, dtSeconds) {
  if (isSubsurfaceHeadWorkspace(workspace)) return advanceSubsurfaceHeadFlow(workspace, fields, dtSeconds);
  const record = requireWorkspace(workspace), ticks = secondsToTicks(dtSeconds);
  if (ticks <= 0n || dtSeconds > 86400 || record.elapsedTicks + ticks > 86400000000n) invalid('requires a positive bounded step and total interval');
  if (!(fields?.surfaceWater instanceof Float64Array) || fields.surfaceWater.length !== record.count) invalid('requires a matching private surface draft');
  if (!(fields.surfaceWater.buffer instanceof ArrayBuffer) || fields.surfaceWater.byteOffset !== 0 || fields.surfaceWater.byteLength !== fields.surfaceWater.buffer.byteLength
    || Object.values(record.base.fields).some(value => value.buffer === fields.surfaceWater.buffer) || fields.surfaceWater.buffer === record.base.subsurface.waterM3.buffer || fields.surfaceWater.buffer === record.base.subsurface.topElevationM.buffer) invalid('cannot alias any accepted source buffer');
  if (record.surfaceWater !== undefined && record.surfaceWater !== fields.surfaceWater) invalid('cannot change its private surface draft');
  record.surfaceWater = fields.surfaceWater;
  const {geometry: g, bank} = record, surface = fields.surfaceWater;
  const rate = record.config.surfaceInfiltrationMmPerHour / 3_600_000, fractionDrained = -Math.expm1(-record.config.upperDrainagePerSecond * dtSeconds);
  for (const i of g.leafIndices) { record.leafRequested[i] = 0; record.leafQuota[i] = 0; record.leafActual[i] = 0; }
  record.requests.fill(0); record.parts.fill(0);
  // Every request sees the same old surface and old U/L stores. No column can
  // consume this step's new inflow, and column order cannot change availability.
  for (let c = 0; c < g.columns.length; c++) {
    const column = g.columns[c], upper = 2 * c, lower = upper + 1;
    const oldUpper = bank.waterM3[upper], oldLower = bank.waterM3[lower];
    let requestSum = 0, requestCorrection = 0, lastPort = -1;
    for (let p = column.start; p < column.end; p++) {
      const row = g.rows[p], old = surface[row.index];
      if (!Number.isFinite(old) || old < 0) invalid('found invalid surface stock');
      const available = old * row.fraction, demand = rate * row.overlapAreaM2 * dtSeconds, request = Math.min(demand, available);
      if (!Number.isFinite(request) || request < 0) invalid('surface demand overflowed');
      if (column.upperCapacityM3 > oldUpper && record.config.surfaceInfiltrationMmPerHour > 0 && old > 0 && (demand === 0 || available === 0)) invalid('cannot represent a positive surface demand');
      record.requests[p] = request; record.leafQuota[row.index] += request;
      const nextRequestSum = requestSum + request; requestCorrection += Math.abs(requestSum) >= Math.abs(request) ? (requestSum - nextRequestSum) + request : (request - nextRequestSum) + requestSum; requestSum = nextRequestSum;
      if (request > 0 && (lastPort < 0 || request > record.requests[lastPort])) lastPort = p;
    }
    const requested = requestSum + requestCorrection, down = Math.min(requested, column.upperCapacityM3 - oldUpper), percolated = Math.min(oldUpper * fractionDrained, column.lowerCapacityM3 - oldLower);
    if (record.config.upperDrainagePerSecond > 0 && oldUpper > 0 && column.lowerCapacityM3 > oldLower && percolated === 0) invalid('cannot represent a positive drainage demand');
    let afterDrain = oldUpper, actualDown = 0, nextUpper = oldUpper, nextLower = oldLower, actualPercolated = 0;
    // Resolve the small old-store drainage path before a potentially large new
    // surface inflow. Its representability proof cannot be hidden by that inflow.
    if (percolated > 0) {
      afterDrain = oldUpper - percolated; actualPercolated = oldUpper - afterDrain; nextLower = oldLower + actualPercolated;
      if (afterDrain === oldUpper || nextLower === oldLower || afterDrain < 0 || nextLower > column.lowerCapacityM3 || actualPercolated > oldUpper) invalid('cannot represent a positive layer transfer within bounds');
      assertRateApproximation(percolated, actualPercolated, oldUpper); assertSubsurfaceFlowClose(actualPercolated, nextLower - oldLower);
    }
    nextUpper = afterDrain;
    if (down > 0) {
      nextUpper = afterDrain + down; actualDown = nextUpper - afterDrain;
      if (actualDown > requested) { nextUpper = nextDown(nextUpper); actualDown = nextUpper - afterDrain; }
      if (nextUpper === afterDrain || nextUpper > column.upperCapacityM3 || actualDown > requested) invalid('cannot represent a positive upper inflow within capacity');
      assertRateApproximation(down, actualDown, afterDrain);
    }
    if (!Number.isFinite(nextUpper) || !Number.isFinite(nextLower)) invalid('column storage overflowed');
    record.columnD[c] = actualDown; record.columnP[c] = actualPercolated; record.nextWater[upper] = nextUpper; record.nextWater[lower] = nextLower;
    let allocated = 0, allocationCorrection = 0;
    if (actualDown > 0) {
      const allocate = (p, residual) => {
        const rawPart = residual ? actualDown - (allocated + allocationCorrection) : record.requests[p] * (actualDown / requested), part = Math.min(record.requests[p], rawPart);
        if (!Number.isFinite(part) || part <= 0 || part > record.requests[p]) invalid('cannot represent a bounded positive surface allocation');
        record.parts[p] = part; record.leafRequested[g.rows[p].index] += part;
        const next = allocated + part; allocationCorrection += Math.abs(allocated) >= Math.abs(part) ? (allocated - next) + part : (part - next) + allocated; allocated = next;
      };
      // Reserve the largest positive request for the final residual. Tiny wet
      // rows cannot be assigned a large-row summation remainder.
      for (let p = column.start; p < column.end; p++) if (p !== lastPort && record.requests[p] > 0) allocate(p, false);
      allocate(lastPort, true); assertSubsurfaceFlowClose(actualDown, allocated + allocationCorrection);
    }

  }
  // Gather all column debits before touching any leaf. Disjoint fixed column
  // footprints may share a merged leaf, each with its own available-water share.
  for (const i of g.leafIndices) {
    const requested = record.leafRequested[i]; if (requested === 0) continue;
    const old = surface[i]; let next = old - requested, actual = old - next;
    if (actual > record.leafQuota[i] || actual > requested) { next = nextUp(next); actual = old - next; }
    if (!Number.isFinite(next) || next < 0 || next === old || actual > record.leafQuota[i] || actual > old) invalid('cannot represent an aggregate surface debit within its overlap quota');
    assertSubsurfaceFlowClose(requested, actual); record.leafActual[i] = actual; record.leafNext[i] = next;
  }
  let surfaceSum = 0, surfaceCorrection = 0;
  for (const i of g.leafIndices) { const value = record.leafActual[i], next = surfaceSum + value; surfaceCorrection += Math.abs(surfaceSum) >= Math.abs(value) ? (surfaceSum - next) + value : (value - next) + surfaceSum; surfaceSum = next; }
  const actualSurface = surfaceSum + surfaceCorrection, actualBankInflow = subsurfaceFlowSum(record.columnD);
  assertSubsurfaceFlowClose(actualBankInflow, actualSurface);
  for (let p = 0; p < g.rows.length; p++) if (record.parts[p] > 0) {
    const index = g.rows[p].index, share = record.parts[p] * (record.leafActual[index] / record.leafRequested[index]);
    if (share > record.requests[p]) invalid('rounded surface debit exceeds a local rate or available-water cap');
  }
  // Only after every local proof succeeds do private working arrays advance.
  for (const i of g.leafIndices) if (record.leafActual[i] > 0) { surface[i] = record.leafNext[i]; add(record.downSum, record.downCorrection, i, record.leafActual[i]); }
  bank.waterM3.set(record.nextWater);
  for (let c = 0; c < g.columns.length; c++) { add(record.sumD, record.correctionD, c, record.columnD[c]); add(record.sumP, record.correctionP, c, record.columnP[c]); }
  record.elapsedTicks += ticks; record.substeps++;
  const workUnits = g.columns.length + 3 * g.rows.length + 3 * g.leafIndices.length; record.stepWorkUnits += workUnits;
  return Object.freeze({workUnits});
}
export function configureSubsurfaceFlow(state, input = DEFAULT_SUBSURFACE_FLOW_CONFIG) {
  validateSimulationState(state); if (!state.subsurface) invalid('requires an initialized fixed column bank');
  validateSubsurfaceFlowConfig(input);
  const config = validateSubsurfaceFlowConfig({...DEFAULT_SUBSURFACE_FLOW_CONFIG, ...(state.subsurfaceFlow?.schemaVersion === 1 ? state.subsurfaceFlow.config : {}), ...input});
  const next = applySimulationTransaction(state, {seconds: 0, label: '자동 수직 저장수 이동 조건 적용'});
  const flow = freezeSubsurfaceFlow({schemaVersion: 1, modelVersion: SUBSURFACE_FLOW_MODEL_VERSION, config, lastRun: null});
  const result = {...next, subsurfaceFlow: flow}; validateSimulationState(result); return Object.freeze(result);
}
