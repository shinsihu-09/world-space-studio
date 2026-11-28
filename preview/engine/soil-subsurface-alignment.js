/** Read-only geometry of the current equivalent soil layer and fixed trial columns.
 * A shared number or footprint is not observational alignment or a material link.
 */
import { faceUVToDirection, getTileBounds, parseTileId } from './world-core.js';
import { getSimulationTileArea, gridCellIndex } from './simulation-grid.js';
import { compensatedSum, getCellState, validateSimulationState } from './simulation-state.js';
import { subsurfaceTilesOverlap } from './subsurface-contract.js';

const invalid = reason => { throw new RangeError(`Invalid soil/subsurface alignment inspection: ${reason}.`); };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function options(value) {
  if (!plain(value) || Reflect.ownKeys(value).length !== 1 || !Object.hasOwn(value, 'selectedTileId')) invalid('selection options');
  const descriptor = Object.getOwnPropertyDescriptor(value, 'selectedTileId');
  if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) invalid('selection data descriptor');
  return parseTileId(descriptor.value);
}
// Same metadata preflight as the existing support-scale inspector: no typed
// state copy and no claim that public typed arrays become deeply immutable.
function currentData(state) {
  let nodes = 0; const seen = new Set();
  function visit(value, depth) {
    if (value === null || typeof value !== 'object') return;
    if (++nodes > 300000 || depth > 48) invalid('current metadata budget');
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof Map) return;
    if (seen.has(value)) return; seen.add(value);
    if (!plain(value) && !Array.isArray(value)) invalid('current metadata type');
    for (const key of Reflect.ownKeys(value)) {
      if (Array.isArray(value) && key === 'length') continue;
      const d = Object.getOwnPropertyDescriptor(value, key);
      if (typeof key !== 'string' || !d?.enumerable || !Object.hasOwn(d, 'value')) invalid('current metadata data descriptors');
      visit(d.value, depth + 1);
    }
  }
  visit(state, 0);
}
function freeze(value) {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
  return value;
}
function finite(value, label) { if (!Number.isFinite(value)) invalid(`${label} overflow`); return value; }
function intersection(soil, top, bottom, columnIntervalResolved = true) {
  if (!soil.verticalIntervalResolved || !columnIntervalResolved) return { soilOverlapThicknessM: null, gapM: null, relation: 'vertical-precision-unresolved' };
  const overlap = Math.max(0, Math.min(soil.surfaceElevationM, top) - Math.max(soil.bedrockElevationM, bottom));
  const gap = Math.max(0, soil.bedrockElevationM - top, bottom - soil.surfaceElevationM);
  const relation = soil.thicknessM === 0 ? 'empty-soil' : overlap > 0 ? 'overlapping'
    : soil.bedrockElevationM > top ? 'soil-above-column' : soil.surfaceElevationM < bottom ? 'soil-below-column' : 'touching';
  return { soilOverlapThicknessM: finite(overlap, 'overlap thickness'), gapM: finite(gap, 'vertical gap'), relation };
}

/** One full accepted-state validation; one selected leaf and at most 64 columns.
 * All stocks describe their original supports. No overlap-scaled stock is made.
 */
export function inspectSoilSubsurfaceAlignment(state, input) {
  const selected = options(input), bounds = getTileBounds(selected.id);
  currentData(state);
  validateSimulationState(state);
  const direction = faceUVToDirection(selected.face, (bounds.uMin + bounds.uMax) / 2, (bounds.vMin + bounds.vMax) / 2);
  const cellIndex = gridCellIndex(state.grid, direction), cell = getCellState(state, cellIndex), leaf = parseTileId(cell.id);
  const bulkVolumeM3 = cell.sedimentMass / (cell.solidDensity * (1 - cell.porosity));
  const representedThicknessM = cell.elevation - cell.bedrockElevation;
  const soil = {
    areaM2: cell.area, sedimentMassKg: cell.sedimentMass, solidDensityKgM3: cell.solidDensity,
    porosity: cell.porosity, bulkDensityKgM3: cell.solidDensity * (1 - cell.porosity),
    solidVolumeM3: cell.sedimentMass / cell.solidDensity, poreVolumeM3: cell.soilWaterCapacity,
    bulkVolumeM3, thicknessM: cell.soilThickness, representedThicknessM,
    verticalIntervalResolved: cell.soilThickness === 0 || representedThicknessM > 0,
    bedrockElevationM: cell.bedrockElevation, surfaceElevationM: cell.elevation, soilWaterM3: cell.soilWater,
  };
  for (const [key, value] of Object.entries(soil)) if (typeof value === 'number') finite(value, key);
  const bank = state.subsurface, columns = []; let coverageWeight = 0;
  if (bank) for (let columnIndex = 0; columnIndex < bank.columnIds.length; columnIndex++) {
    const columnId = bank.columnIds[columnIndex];
    if (!subsurfaceTilesOverlap(cell.id, columnId)) continue;
    const tile = parseTileId(columnId), areaM2 = getSimulationTileArea(columnId, state.world.radius);
    // Preserve stored leaf area when it is the finer support, including CP33+.
    const overlapAreaM2 = leaf.level >= tile.level ? cell.area : areaM2;
    coverageWeight += tile.level <= leaf.level ? 1 : 4 ** (leaf.level - tile.level);
    const topElevationM = bank.topElevationM[columnIndex], layers = []; let depth = 0;
    for (let i = 0; i < bank.layers.length; i++) {
      const setting = bank.layers[i], layerTop = topElevationM - depth; depth += setting.thicknessM;
      const layerBottom = topElevationM - depth, representedThicknessM = layerTop - layerBottom;
      const verticalIntervalResolved = representedThicknessM > 0;
      layers.push({ id: setting.id, topElevationM: finite(layerTop, 'layer top'), bottomElevationM: finite(layerBottom, 'layer bottom'),
        thicknessM: setting.thicknessM, representedThicknessM, verticalIntervalResolved, porosity: setting.porosity,
        capacityM3: finite(areaM2 * setting.thicknessM * setting.porosity, 'layer capacity'),
        waterM3: bank.waterM3[2 * columnIndex + i], ...intersection(soil, layerTop, layerBottom, verticalIntervalResolved) });
    }
    const bottomElevationM = finite(topElevationM - depth, 'column bottom');
    const representedThicknessM = topElevationM - bottomElevationM;
    const verticalIntervalResolved = representedThicknessM > 0 && layers.every(layer => layer.verticalIntervalResolved);
    columns.push({ columnId, columnIndex, areaM2, overlapAreaM2,
      cellFraction: overlapAreaM2 / cell.area, columnFraction: overlapAreaM2 / areaM2,
      topElevationM, bottomElevationM, thicknessM: depth, representedThicknessM, verticalIntervalResolved,
      bedrockOffsetM: finite(soil.bedrockElevationM - topElevationM, 'bedrock offset'),
      surfaceOffsetM: finite(soil.surfaceElevationM - topElevationM, 'surface offset'),
      ...intersection(soil, topElevationM, bottomElevationM, verticalIntervalResolved), layers });
  }
  const coveredAreaM2 = compensatedSum(columns.map(column => column.overlapAreaM2));
  return freeze({ schemaVersion: 1, kind: 'soil-subsurface-alignment-inspection-v1',
    selection: { selectedTileId: selected.id, cellId: cell.id, cellIndex, cellLevel: leaf.level },
    source: { ticks: state.clock.ticks.toString(), step: state.clock.step, revision: state.revision }, soil, columns,
    summary: { intersectingColumnCount: columns.length, totalColumns: bank?.columnIds.length ?? 0,
      coveredAreaM2, coveredCellFraction: coveredAreaM2 / cell.area,
      coverage: columns.length === 0 ? 'none' : coverageWeight === 1 ? 'full' : 'partial' },
    scope: { readOnly: true, physicalStateChanged: false, observationalAlignmentAccepted: false,
      hydraulicParametersInferred: false, geometryOnly: true, overlapImpliesMaterialCoupling: false,
      soilStockSupport: 'entire-current-leaf-not-prorated-to-column-v1',
      columnStockSupport: 'entire-fixed-column-not-prorated-to-selected-leaf-v1',
      columnTopMeaning: 'fixed-initial-model-bedrock-elevation-not-current-interface-v1',
      soilMeaning: 'current-mobile-equivalent-layer-not-observed-stratigraphy-v1',
      overlapMeaning: 'represented-elevation-interval-intersection-not-double-counted-mass-v1',
      coverageMeaning: 'quadtree-support-union-spherical-area-fractions-may-have-roundoff-v1',
      soilWaterAndColumnWaterCombined: false, accuracyStatistics: null },
    cost: { validatedCells: state.grid.cellCount, validatedEdges: state.grid.edgeCount,
      columnsVisited: bank?.columnIds.length ?? 0, newStateTypedArrayBytes: 0 } });
}
