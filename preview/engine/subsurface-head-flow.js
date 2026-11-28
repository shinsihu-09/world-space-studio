/** Explicit, bounded head exchange between conceptual compliant trial stores.
 * Head is not an observed water table or a Richards/Darcy continuum solution.
 */
import { applySimulationTransaction, validateSimulationState } from './simulation-state.js';
import { parseTileId } from './world-core.js';
import { getSubsurfaceNetworkGeometry } from './subsurface-network-geometry.js';
import { getSimulationTileArea } from './simulation-grid.js';
import { SUBSURFACE_LAYERS, subsurfaceTilesOverlap, cloneSubsurface, subsurfaceTransferTolerance } from './subsurface-contract.js';
import { SUBSURFACE_HEAD_FLOW_MODEL_VERSION, DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG, validateSubsurfaceHeadFlowConfig, freezeSubsurfaceFlow, assertSubsurfaceFlowClose, subsurfaceFlowSum } from './subsurface-flow-contract.js';
export { DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG } from './subsurface-flow-contract.js';
import { secondsToTicks } from './simulation-contract.js';
import { prepareSubsurfaceHydraulicConductivities, cloneSubsurfaceHydraulics, sameSubsurfaceHydraulics, readSubsurfaceHydraulicSourceComponent } from './subsurface-hydraulics-contract.js';
import { prepareSubsurfaceFractureConductances, cloneSubsurfaceFractureHydraulics, addSubsurfaceFractureConductance } from './subsurface-fracture-hydraulics-contract.js';
import { cloneSubsurfaceCavityStorage,getSubsurfaceCavityEntries,SUBSURFACE_CAVITY_FLOW_KEYS } from './subsurface-cavity-storage-contract.js';
const workspaces = new WeakMap(), geometryCache = new WeakMap();
let roundingBuffer;
function nextUp(value) { if (value === 0) return Number.MIN_VALUE; roundingBuffer ??= new DataView(new ArrayBuffer(8)); roundingBuffer.setFloat64(0, value); roundingBuffer.setBigUint64(0, roundingBuffer.getBigUint64(0) + 1n); return roundingBuffer.getFloat64(0); }
function nextDown(value) { roundingBuffer ??= new DataView(new ArrayBuffer(8)); roundingBuffer.setFloat64(0, value); roundingBuffer.setBigUint64(0, roundingBuffer.getBigUint64(0) - 1n); return roundingBuffer.getFloat64(0); }
const invalid = name => { throw new RangeError(`Subsurface head exchange ${name}.`); };
function add(sum, correction, i, value) { const next = sum[i] + value; correction[i] += Math.abs(sum[i]) >= Math.abs(value) ? (sum[i] - next) + value : (value - next) + sum[i]; sum[i] = next; }
function prepared(token) { const result = workspaces.get(token); if (!result) throw new TypeError('A prepared subsurface-head-flow workspace is required.'); return result; }
function jsonNodes(value) { return value && typeof value === 'object' ? 1 + Object.values(value).reduce((n, child) => n + jsonNodes(child), 0) : 1; }
function assertHydraulicSource(record) {
  if (record.hydraulicsSnapshot === undefined && record.fracturesSnapshot === undefined && record.cavitySnapshot === undefined && !('subsurfaceHydraulics' in record.base) && !('subsurfaceFractureHydraulics' in record.base) && !('subsurfaceCavityStorage' in record.base)) return;
  const hydraulics = readSubsurfaceHydraulicSourceComponent(record.base, 'subsurfaceHydraulics'), structure = readSubsurfaceHydraulicSourceComponent(record.base, 'subsurfaceStructure'), fractures = readSubsurfaceHydraulicSourceComponent(record.base, 'subsurfaceFractureHydraulics'), cavity = readSubsurfaceHydraulicSourceComponent(record.base, 'subsurfaceCavityStorage');
  if (!sameSubsurfaceHydraulics(record.hydraulicsSnapshot, hydraulics)
    || !sameSubsurfaceHydraulics(record.fracturesSnapshot, fractures)
    || !sameSubsurfaceHydraulics(record.cavitySnapshot, cavity)
    || !sameSubsurfaceHydraulics(record.structureSnapshot, structure)) invalid('authored conductivity or structure changed after workspace preparation');
}
function geometry(state) {
  const {grid, subsurface: bank} = state, key = bank.columnIds.join('|');
  let variants = geometryCache.get(grid); if (!variants) { variants = new Map(); geometryCache.set(grid, variants); }
  const cached = variants.get(key); if (cached) return {geometry: cached, coldWorkUnits: 0};
  const rows = [], columns = [], leaves = new Set();
  for (const id of bank.columnIds) {
    const tile = parseTileId(id), areaM2 = getSimulationTileArea(id, state.world.radius), start = rows.length;
    let sum = 0, correction = 0;
    for (let index = 0; index < grid.cellCount; index++) {
      if (!subsurfaceTilesOverlap(grid.cellIds[index], id)) continue;
      const leaf = parseTileId(grid.cellIds[index]), overlapAreaM2 = leaf.level >= tile.level ? grid.areas[index] : areaM2, fraction = overlapAreaM2 / grid.areas[index];
      if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1) invalid('has an invalid overlap');
      rows.push(Object.freeze({index, overlapAreaM2, fraction})); leaves.add(index);
      const next = sum + overlapAreaM2; correction += Math.abs(sum) >= Math.abs(overlapAreaM2) ? (sum - next) + overlapAreaM2 : (overlapAreaM2 - next) + sum; sum = next;
    }
    if (rows.length === start || Math.abs(sum + correction - areaM2) > 1e-11 * areaM2) invalid('does not cover a fixed column');
    columns.push(Object.freeze({id, start, end: rows.length, areaM2}));
  }
  const result = Object.freeze({rows: Object.freeze(rows), columns: Object.freeze(columns), leaves: Object.freeze([...leaves].sort((a,b) => a-b))});
  if (variants.size >= 4) variants.delete(variants.keys().next().value); variants.set(key, result);
  return {geometry: result, coldWorkUnits: bank.columnIds.length * grid.cellCount + rows.length};
}
export function getSubsurfaceHeadDiagnostics(state) {
  validateSimulationState(state); if (!state.subsurface) invalid('requires an initialized fixed column bank');
  const config = state.subsurfaceFlow?.schemaVersion >= 2 ? state.subsurfaceFlow.config : DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG, bank = state.subsurface;
  const columns = bank.columnIds.map((columnId, c) => {
    const areaM2 = getSimulationTileArea(columnId, state.world.radius);
    const layer = (offset, midpoint, storativity) => {
      const waterM3 = bank.waterM3[2 * c + offset], elevationM = bank.topElevationM[c] - midpoint, pressureHeadM = waterM3 / (areaM2 * storativity), headM = elevationM + pressureHeadM, pressurePa = 1000 * 9.80665 * pressureHeadM;
      if (![pressureHeadM, headM, pressurePa].every(Number.isFinite)) invalid('diagnostic overflow');
      return Object.freeze({elevationM, waterM3, storativity, pressureHeadM, headM, pressurePa});
    };
    return Object.freeze({columnId, areaM2, upper: layer(0, 5, config.upperStorativity), lower: layer(1, 30, config.lowerStorativity)});
  });
  return Object.freeze({modelVersion: state.subsurfaceFlow?.schemaVersion >= 2 ? state.subsurfaceFlow.modelVersion : SUBSURFACE_HEAD_FLOW_MODEL_VERSION, configured: state.subsurfaceFlow?.schemaVersion >= 2, columns: Object.freeze(columns)});
}
export function configureSubsurfaceHeadFlow(state, input = DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG) {
  validateSimulationState(state); if (!state.subsurface) invalid('requires an initialized fixed column bank');
  validateSubsurfaceHeadFlowConfig(input);
  const config = validateSubsurfaceHeadFlowConfig({...DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG, ...(state.subsurfaceFlow?.schemaVersion >= 2 ? Object.fromEntries(Object.keys(DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG).map(key=>[key,state.subsurfaceFlow.config[key]])) : {}), ...input});
  const next = applySimulationTransaction(state, {seconds: 0, label: '수두 기반 양방향 저장수 이동 조건 적용'});
  const result = {...next, subsurfaceFlow: freezeSubsurfaceFlow({schemaVersion: 2, modelVersion: SUBSURFACE_HEAD_FLOW_MODEL_VERSION, config, lastRun: null})};
  validateSimulationState(result); return Object.freeze(result);
}
export function isSubsurfaceHeadWorkspace(token) { return !!token && workspaces.has(token); }
export function prepareSubsurfaceHeadWorkspace(state) {
  validateSimulationState(state);
  if (![2,3].includes(state.subsurfaceFlow?.schemaVersion) || !state.subsurfaceFlow.config.enabled) invalid('requires the enabled head model');
  const cavityStorage = cloneSubsurfaceCavityStorage(readSubsurfaceHydraulicSourceComponent(state,'subsurfaceCavityStorage')), cavityEntries = getSubsurfaceCavityEntries(cavityStorage);
  const {geometry: g, coldWorkUnits} = geometry(state), count = state.grid.cellCount, columnCount = g.columns.length, nodeCount = count + 2 * columnCount + cavityEntries.length, config = state.subsurfaceFlow.config;
  const record = {base: state, bank: cloneSubsurface(state.subsurface), geometry: g, count, config, nodes: [...g.leaves], edges: [], elapsedTicks: 0n, substeps: 0, surfaceWater: undefined, preparationWorkUnits: coldWorkUnits, stepWorkUnits: 0, minimumStabilityFactor: 1};
  const authored = Object.hasOwn(state, 'subsurfaceHydraulics') ? prepareSubsurfaceHydraulicConductivities(state) : null;
  const fractures = Object.hasOwn(state, 'subsurfaceFractureHydraulics') ? prepareSubsurfaceFractureConductances(state) : null;
  if (authored || fractures || cavityStorage) {
    if (authored) record.hydraulicsSnapshot = cloneSubsurfaceHydraulics(readSubsurfaceHydraulicSourceComponent(state, 'subsurfaceHydraulics'));
    const structure = readSubsurfaceHydraulicSourceComponent(state, 'subsurfaceStructure');
    record.structureSnapshot = structure === undefined ? undefined : structuredClone(structure);
    if (authored) record.strataPreparationWorkUnits = authored.preparationWorkUnits;
    // Declared JSON-node comparison work, not a CPU instruction or heap claim.
    if (authored) record.strataGuardWorkUnits = 6 * (jsonNodes(record.hydraulicsSnapshot) + jsonNodes(record.structureSnapshot));
    if (fractures) {
      record.fracturesSnapshot = cloneSubsurfaceFractureHydraulics(readSubsurfaceHydraulicSourceComponent(state, 'subsurfaceFractureHydraulics'));
      record.fracturePreparationWorkUnits = fractures.preparationWorkUnits;
      record.fractureGuardWorkUnits = 6 * (jsonNodes(record.fracturesSnapshot) + (authored ? 0 : jsonNodes(record.structureSnapshot)));
    }
    if (cavityStorage) {
      record.cavityStorage = cavityStorage; record.cavityEntries = cavityEntries; record.cavityOffset = count+2*columnCount;
      record.cavityIds = cavityEntries.map(e=>e.id); record.initialCavityWaterM3 = cavityEntries.map(e=>e.cavity.waterM3);
      record.cavitySnapshot = cloneSubsurfaceCavityStorage(cavityStorage);
      record.cavityPreparationWorkUnits = 24*cavityEntries.length+1;
      record.cavityGuardWorkUnits = 6*(jsonNodes(record.cavitySnapshot)+(authored||fractures?0:jsonNodes(record.structureSnapshot)));
      for(const k of SUBSURFACE_CAVITY_FLOW_KEYS) {record[k]=new Float64Array(cavityEntries.length);record[`${k}Correction`]=new Float64Array(cavityEntries.length);}
    }
  }
  for (const key of ['stock', 'capacity', 'compliance', 'reference', 'degree', 'incoming', 'incomingCorrection', 'outgoing', 'outgoingCorrection', 'net', 'netCorrection', 'gross', 'next']) record[key] = new Float64Array(nodeCount);
  for (const key of ['downSum', 'downCorrection', 'upSum', 'upCorrection']) record[key] = new Float64Array(count);
  for (const key of ['sumD', 'correctionD', 'sumU', 'correctionU', 'sumP', 'correctionP', 'sumR', 'correctionR']) record[key] = new Float64Array(columnCount);
  for (const i of g.leaves) { record.compliance[i] = state.grid.areas[i]; record.capacity[i] = Infinity; }
  const connect = (a, b, conductance, c, row = null, lateralLinkIndex = undefined, authoredPositive = undefined, cavityIndex = undefined, cavityLayer = undefined) => {
    if (!Number.isFinite(conductance) || conductance < 0) invalid('conductance overflow');
    if (authoredPositive === true && conductance === 0) invalid('positive authored conductance is not representable');
    record.edges.push(Object.freeze({a, b, conductance, c, row, ...(lateralLinkIndex !== undefined ? {lateralLinkIndex} : {}), ...(authoredPositive === undefined ? {} : {authoredPositive}), ...(cavityIndex===undefined?{}:{cavityIndex,cavityLayer})})); record.degree[a] += conductance; record.degree[b] += conductance;
  };
  for (let c = 0; c < columnCount; c++) {
    const column = g.columns[c], upper = count + 2 * c, lower = upper + 1; record.nodes.push(upper, lower);
    record.compliance[upper] = column.areaM2 * config.upperStorativity; record.compliance[lower] = column.areaM2 * config.lowerStorativity;
    record.capacity[upper] = column.areaM2 * SUBSURFACE_LAYERS[0].thicknessM * SUBSURFACE_LAYERS[0].porosity;
    record.capacity[lower] = column.areaM2 * SUBSURFACE_LAYERS[1].thicknessM * SUBSURFACE_LAYERS[1].porosity;
    record.reference[upper] = record.bank.topElevationM[c] - 5; record.reference[lower] = record.bank.topElevationM[c] - 30;
    const selected = authored?.byColumn.get(column.id), surfaceK = selected?.surfaceConductivityMmPerHour ?? config.surfaceConductivityMmPerHour,
      interlayerK = selected?.interlayerConductivityMmPerHour ?? config.interlayerConductivityMmPerHour;
    const fracture = fractures?.byColumn.get(column.id), surfaceFractureG = fracture?.surfaceConductanceM2PerSecond ?? 0,
      interlayerFractureG = fracture?.interlayerConductanceM2PerSecond ?? 0;
    for (let p = column.start; p < column.end; p++) {
      const row = g.rows[p], matrixG = surfaceK / 3_600_000 * row.overlapAreaM2 / 5;
      if ((selected || surfaceFractureG > 0) && surfaceK > 0 && matrixG === 0) invalid('positive authored conductance is not representable');
      // One explicit whole-column fracture branch is spread uniformly across
      // the existing overlap footprint, rather than repeated at every leaf.
      const conductance = surfaceFractureG === 0 ? matrixG : addSubsurfaceFractureConductance(matrixG, surfaceFractureG, row.overlapAreaM2 / column.areaM2);
      connect(row.index, upper, conductance, c, row, undefined, surfaceFractureG > 0 ? true : selected ? surfaceK > 0 : undefined);
    }
    const matrixG = interlayerK / 3_600_000 * column.areaM2 / 25;
    if ((selected || interlayerFractureG > 0) && interlayerK > 0 && matrixG === 0) invalid('positive authored conductance is not representable');
    connect(upper, lower, interlayerFractureG === 0 ? matrixG : addSubsurfaceFractureConductance(matrixG, interlayerFractureG), c, null, undefined, interlayerFractureG > 0 ? true : selected ? interlayerK > 0 : undefined);
  }
  if (state.subsurfaceFlow.schemaVersion === 3) {
    record.networkGeometry = getSubsurfaceNetworkGeometry(state);
    record.lateralLinkIds = record.networkGeometry.links.map(link=>link.id);
    for (const key of ['sumLateralForward','correctionLateralForward','sumLateralReverse','correctionLateralReverse']) record[key] = new Float64Array(record.lateralLinkIds.length);
    for (let l = 0; l < record.networkGeometry.links.length; l++) {
      const link = record.networkGeometry.links[l], a = count+2*link.aColumnIndex+link.layerIndex, b = count+2*link.bColumnIndex+link.layerIndex;
      const conductance = config.lateralConductivityMmPerHour/3_600_000*link.sharedBoundaryLengthM*link.verticalOverlapM/link.centerDistanceM;
      connect(a,b,conductance,null,null,l);
    }
  }
  for(let i=0;i<cavityEntries.length;i++) {
    const entry=cavityEntries[i],cavity=entry.cavity,c=record.bank.columnIds.indexOf(entry.columnId),node=record.cavityOffset+i;
    record.nodes.push(node);record.compliance[node]=cavity.complianceM2;record.capacity[node]=cavity.capacityM3;record.reference[node]=record.bank.topElevationM[c]-cavity.bottomDepthM;
    connect(count+2*c,node,cavity.upperConductanceM2PerSecond,c,null,undefined,cavity.upperConductanceM2PerSecond>0,i,0);
    connect(count+2*c+1,node,cavity.lowerConductanceM2PerSecond,c,null,undefined,cavity.lowerConductanceM2PerSecond>0,i,1);
  }
  record.request = new Float64Array(record.edges.length); record.transfer = new Float64Array(record.edges.length);
  let stableSeconds = Infinity;
  for (const i of record.nodes) {
    if (!Number.isFinite(record.compliance[i]) || record.compliance[i] <= 0 || !Number.isFinite(record.degree[i])) invalid('storage response or degree overflow');
    if (record.degree[i] > 0) stableSeconds = Math.min(stableSeconds, record.compliance[i] / record.degree[i]);
  }
  record.stableSeconds = stableSeconds;
  record.typedBytes = Object.values(record).filter(ArrayBuffer.isView).reduce((sum,value) => sum + value.byteLength, 0) + record.bank.topElevationM.byteLength + record.bank.waterM3.byteLength;
  record.geometryPreparationWorkUnits = coldWorkUnits;
  record.graphPreparationWorkUnits = record.typedBytes / 8 + 2 * record.nodes.length + 2 * record.edges.length + columnCount;
  record.preparationWorkUnits = coldWorkUnits + record.graphPreparationWorkUnits + (record.networkGeometry?.preparationWorkUnits ?? 0) + (record.strataPreparationWorkUnits ?? 0) + (record.fracturePreparationWorkUnits ?? 0) + (record.cavityPreparationWorkUnits ?? 0);
  const token = Object.freeze({kind: 'subsurface-head-flow-workspace-v1', preparationWorkUnits: record.preparationWorkUnits}); workspaces.set(token, record); return token;
}
function snapshot(record, forPlan = false) {
  const surfaceDownByCell = new Float64Array(record.count), surfaceUpByCell = new Float64Array(record.count);
  for (const i of record.geometry.leaves) { surfaceDownByCell[i] = record.downSum[i] + record.downCorrection[i]; surfaceUpByCell[i] = record.upSum[i] + record.upCorrection[i]; }
  return {bank: cloneSubsurface(record.bank), surfaceDownByCell, surfaceUpByCell,
    ...(record.networkGeometry ? {lateralLinkIds:record.lateralLinkIds.slice(), lateralForwardM3:Array.from(record.sumLateralForward,(v,i)=>v+record.correctionLateralForward[i]), lateralReverseM3:Array.from(record.sumLateralReverse,(v,i)=>v+record.correctionLateralReverse[i]),networkPreparationWorkUnits:record.networkGeometry.preparationWorkUnits,lateralLinkCount:record.lateralLinkIds.length} : {}),
    surfaceToUpperM3: Array.from(record.sumD, (v,i) => v + record.correctionD[i]), upperToSurfaceM3: Array.from(record.sumU, (v,i) => v + record.correctionU[i]),
    upperToLowerM3: Array.from(record.sumP, (v,i) => v + record.correctionP[i]), lowerToUpperM3: Array.from(record.sumR, (v,i) => v + record.correctionR[i]),
    substeps: record.substeps, seconds: Number(record.elapsedTicks) / 1e6, preparationWorkUnits: record.preparationWorkUnits, ...(forPlan ? {surfaceWater: record.surfaceWater} : {}),
    columnCount: record.bank.columnIds.length, overlapRowCount: record.geometry.rows.length, typedBytes: record.typedBytes, stepWorkUnits: record.stepWorkUnits, minimumStabilityFactor: record.minimumStabilityFactor, geometryPreparationWorkUnits: record.geometryPreparationWorkUnits, graphPreparationWorkUnits: record.graphPreparationWorkUnits,
    ...(record.hydraulicsSnapshot === undefined ? {} : {strataPreparationWorkUnits: record.strataPreparationWorkUnits, strataGuardWorkUnits: record.strataGuardWorkUnits}),
    ...(record.fracturesSnapshot === undefined ? {} : {fracturePreparationWorkUnits: record.fracturePreparationWorkUnits, fractureGuardWorkUnits: record.fractureGuardWorkUnits}),
    ...(record.cavitySnapshot === undefined ? {} : {cavityStorage:cloneSubsurfaceCavityStorage(record.cavityStorage),cavityIds:record.cavityIds.slice(),initialCavityWaterM3:record.initialCavityWaterM3.slice(),
      ...Object.fromEntries(SUBSURFACE_CAVITY_FLOW_KEYS.map(k=>[k,Array.from(record[k],(v,i)=>v+record[`${k}Correction`][i])])),cavityPreparationWorkUnits:record.cavityPreparationWorkUnits,cavityGuardWorkUnits:record.cavityGuardWorkUnits})};
}
export function validateSubsurfaceHeadWorkspaceIdentity(token, base) { const record = prepared(token); if (record.base !== base) invalid('workspace source identity changed'); assertHydraulicSource(record); return true; }
export function getSubsurfaceHeadWorkspacePlanSnapshot(token, base) { validateSubsurfaceHeadWorkspaceIdentity(token, base); return snapshot(prepared(token), true); }
export function getSubsurfaceHeadPreparationWorkUnits(token) { return prepared(token).preparationWorkUnits; }
export function getSubsurfaceHeadWorkspaceResult(token) { return snapshot(prepared(token)); }
export function advanceSubsurfaceHeadFlow(token, fields, dtSeconds) {
  const r = prepared(token), ticks = secondsToTicks(dtSeconds);
  assertHydraulicSource(r);
  if (ticks <= 0n || dtSeconds > 86400 || r.elapsedTicks + ticks > 86400000000n) invalid('requires a positive bounded step and interval');
  const surface = fields?.surfaceWater;
  if (!(surface instanceof Float64Array) || surface.length !== r.count || !(surface.buffer instanceof ArrayBuffer) || surface.byteOffset !== 0 || surface.byteLength !== surface.buffer.byteLength
    || Object.values(r.base.fields).some(value => value.buffer === surface.buffer) || surface.buffer === r.base.subsurface.waterM3.buffer || surface.buffer === r.base.subsurface.topElevationM.buffer) invalid('requires a matching private surface draft without source aliases');
  for (const key of ['bedrockElevation', 'sedimentMass', 'solidDensity', 'porosity']) if (!(fields[key] instanceof Float64Array) || fields[key].length !== r.count) invalid('requires matching private geometry fields');
  if (r.surfaceWater !== undefined && r.surfaceWater !== surface) invalid('cannot change its private draft');
  for (const i of r.geometry.leaves) {
    const soilVolume = fields.sedimentMass[i] / (fields.solidDensity[i] * (1 - fields.porosity[i])), elevation = fields.bedrockElevation[i] + soilVolume / r.base.grid.areas[i];
    if (!Number.isFinite(surface[i]) || surface[i] < 0 || !Number.isFinite(elevation) || fields.sedimentMass[i] < 0 || !(fields.solidDensity[i] > 0) || fields.porosity[i] < 0 || fields.porosity[i] >= 1) invalid('found invalid surface state');
    r.stock[i] = surface[i]; r.reference[i] = elevation;
  }
  for (let j = 0; j < r.bank.waterM3.length; j++) r.stock[r.count + j] = r.bank.waterM3[j];
  for(let i=0;i<(r.cavityEntries?.length??0);i++)r.stock[r.cavityOffset+i]=r.cavityEntries[i].cavity.waterM3;
  for (const i of r.nodes) { r.incoming[i] = 0; r.incomingCorrection[i] = 0; r.outgoing[i] = 0; r.outgoingCorrection[i] = 0; r.net[i] = 0; r.netCorrection[i] = 0; r.gross[i] = 0; }
  const theta = Math.min(1, r.stableSeconds / dtSeconds);
  if (!(theta > 0) || !Number.isFinite(theta)) invalid('cannot represent a positive stability factor');
  for (let e = 0; e < r.edges.length; e++) {
    const edge = r.edges[e], difference = edge.cavityIndex !== undefined
      ? (r.cavityEntries[edge.cavityIndex].cavity.bottomDepthM-(edge.cavityLayer?30:5))+(r.stock[edge.a]/r.compliance[edge.a]-r.stock[edge.b]/r.compliance[edge.b])
      : edge.lateralLinkIndex !== undefined
      ? (r.bank.topElevationM[(edge.a-r.count)>>1]-r.bank.topElevationM[(edge.b-r.count)>>1]) + (r.stock[edge.a]/r.compliance[edge.a]-r.stock[edge.b]/r.compliance[edge.b])
      : (r.reference[edge.a] + r.stock[edge.a] / r.compliance[edge.a]) - (r.reference[edge.b] + r.stock[edge.b] / r.compliance[edge.b]);
    if (!Number.isFinite(difference)) invalid('head difference overflow');
    const donor = difference >= 0 ? edge.a : edge.b, receiver = difference >= 0 ? edge.b : edge.a;
    let magnitude = Math.abs(difference) * edge.conductance * (dtSeconds * theta);
    const available = edge.row && difference >= 0 ? r.stock[donor] * edge.row.fraction : r.stock[donor], room = r.capacity[receiver] - r.stock[receiver];
    const positiveCoefficient = edge.authoredPositive ?? (edge.lateralLinkIndex !== undefined ? r.config.lateralConductivityMmPerHour > 0 : edge.row ? r.config.surfaceConductivityMmPerHour > 0 : r.config.interlayerConductivityMmPerHour > 0);
    if (difference !== 0 && positiveCoefficient && available > 0 && room > 0 && magnitude === 0) invalid('cannot represent a positive head demand');
    const equilibrium = Math.abs(difference) / (1 / r.compliance[edge.a] + 1 / r.compliance[edge.b]);
    magnitude = Math.min(magnitude, equilibrium, available, room);
    if (!Number.isFinite(magnitude) || magnitude < 0) invalid('head request overflow');
    r.request[e] = difference >= 0 ? magnitude : -magnitude;
    add(r.outgoing, r.outgoingCorrection, donor, magnitude); add(r.incoming, r.incomingCorrection, receiver, magnitude);
  }
  for (const i of r.nodes) { r.incoming[i] += r.incomingCorrection[i]; r.outgoing[i] += r.outgoingCorrection[i]; if (!Number.isFinite(r.incoming[i]) || !Number.isFinite(r.outgoing[i])) invalid('aggregate demand overflow'); }
  // All requests use old heads/stocks. A donor never spends this step's incoming
  // water and a receiver never reuses the room vacated by this step's outgoing.
  for (let e = 0; e < r.edges.length; e++) {
    const edge = r.edges[e], request = r.request[e], magnitude = Math.abs(request); r.transfer[e] = 0;
    if (magnitude === 0) continue;
    const donor = request > 0 ? edge.a : edge.b, receiver = request > 0 ? edge.b : edge.a;
    let factor = Math.min(1, r.stock[donor] / r.outgoing[donor], (r.capacity[receiver] - r.stock[receiver]) / r.incoming[receiver]);
    if (factor < 1 && factor > 0) factor = nextDown(factor);
    const desired = magnitude * factor;
    if (!(desired > 0) || !Number.isFinite(desired)) invalid('cannot represent a positive bounded demand');
    let donorNext = r.stock[donor] - desired, actual = r.stock[donor] - donorNext;
    if (actual > desired) { donorNext = nextUp(donorNext); actual = r.stock[donor] - donorNext; }
    let receiverNext = r.stock[receiver] + actual;
    const initialReceiverChange = receiverNext - r.stock[receiver];
    // Keep successful vertical arithmetic unchanged. If a larger receiver's
    // ULP cannot close this donor-quantized amount, use the same downward
    // endpoint quantization already required by lateral exchanges. Both actual
    // endpoint changes still have to pass the original transfer-sized proof.
    const quantizeReceiver = edge.lateralLinkIndex !== undefined
      || Math.abs(actual - initialReceiverChange) > subsurfaceTransferTolerance(actual, initialReceiverChange);
    if (quantizeReceiver) {
      let proposedReceiver = receiverNext, receiverActual = initialReceiverChange;
      if (receiverActual > actual) { proposedReceiver = nextDown(proposedReceiver); receiverActual = proposedReceiver-r.stock[receiver]; }
      actual = receiverActual; donorNext = r.stock[donor]-actual;
      assertSubsurfaceFlowClose(actual,r.stock[donor]-donorNext);
      receiverNext = r.stock[receiver] + actual;
    }
    if (!(actual > 0) || donorNext < 0 || receiverNext === r.stock[receiver] || receiverNext > r.capacity[receiver] || actual > desired || actual > magnitude) invalid('cannot represent a positive bounded local transfer');
    if (Math.abs(actual - desired) > 8 * Number.EPSILON * Math.max(r.stock[donor], quantizeReceiver ? r.stock[receiver] : 0, desired) + 1e-12 * desired) invalid('cannot approximate the local prescribed rate');
    assertSubsurfaceFlowClose(actual, receiverNext - r.stock[receiver]);
    r.transfer[e] = request > 0 ? actual : -actual;
    add(r.net, r.netCorrection, donor, -actual); add(r.net, r.netCorrection, receiver, actual); r.gross[donor] += actual; r.gross[receiver] += actual;
  }
  for (const i of r.nodes) {
    const change = r.net[i] + r.netCorrection[i], next = r.stock[i] + change;
    if (!Number.isFinite(next) || next < 0 || next > r.capacity[i]) invalid('aggregate old-storage bounds failed');
    assertSubsurfaceFlowClose(change, next - r.stock[i], r.gross[i]); r.next[i] = next;
  }
  for(let i=0;i<(r.cavityEntries?.length??0);i++)if(r.next[r.cavityOffset+i]>0&&!(r.next[r.cavityOffset+i]/r.compliance[r.cavityOffset+i]>0))invalid('positive cavity head response is not representable');
  // Nothing above mutates the caller's fields, bank, accepted history or clock.
  // The only writes occur after every edge and aggregate proof has succeeded.
  let maxSurfaceDepthM = 0;
  for (const i of r.geometry.leaves) { surface[i] = r.next[i]; maxSurfaceDepthM = Math.max(maxSurfaceDepthM, surface[i] / r.base.grid.areas[i]); }
  for (let j = 0; j < r.bank.waterM3.length; j++) r.bank.waterM3[j] = r.next[r.count + j];
  for(let i=0;i<(r.cavityEntries?.length??0);i++)r.cavityEntries[i].cavity.waterM3=r.next[r.cavityOffset+i];
  for (let e = 0; e < r.edges.length; e++) {
    const edge = r.edges[e], transfer = r.transfer[e]; if (transfer === 0) continue;
    if(edge.cavityIndex!==undefined) {
      const key=edge.cavityLayer?(transfer>0?'lowerToCavityM3':'cavityToLowerM3'):(transfer>0?'upperToCavityM3':'cavityToUpperM3');
      add(r[key],r[`${key}Correction`],edge.cavityIndex,Math.abs(transfer));
    } else if (edge.lateralLinkIndex !== undefined) {
      if (transfer > 0) add(r.sumLateralForward,r.correctionLateralForward,edge.lateralLinkIndex,transfer); else add(r.sumLateralReverse,r.correctionLateralReverse,edge.lateralLinkIndex,-transfer);
    } else if (edge.row) {
      if (transfer > 0) { add(r.downSum, r.downCorrection, edge.a, transfer); add(r.sumD, r.correctionD, edge.c, transfer); }
      else { add(r.upSum, r.upCorrection, edge.a, -transfer); add(r.sumU, r.correctionU, edge.c, -transfer); }
    } else if (transfer > 0) add(r.sumP, r.correctionP, edge.c, transfer); else add(r.sumR, r.correctionR, edge.c, -transfer);
  }
  r.surfaceWater = surface; r.elapsedTicks += ticks; r.substeps++; r.minimumStabilityFactor = Math.min(r.minimumStabilityFactor, theta);
  const workUnits = 4 * r.nodes.length + 3 * r.edges.length + (r.strataGuardWorkUnits ?? 0) + (r.fractureGuardWorkUnits ?? 0) + (r.cavityGuardWorkUnits ?? 0); r.stepWorkUnits += workUnits;
  return Object.freeze({workUnits, maxSurfaceDepthM});
}
