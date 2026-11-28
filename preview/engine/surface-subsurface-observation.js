/** Read-only current surface values and the fixed trial columns under one leaf.
 * Display-tile resolution does not select a different physical model. A tile's
 * center selects one current physical leaf; column stocks retain full supports.
 */
import { directionToLatLon, directionToTile, faceUVToDirection, getTileBounds, parseTileId } from './world-core.js';
import { getCellState } from './simulation-state.js';
import { inspectSoilSubsurfaceAlignment } from './soil-subsurface-alignment.js';

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function centerOf(id) {
  const tile = parseTileId(id), bounds = getTileBounds(id);
  return faceUVToDirection(tile.face, (bounds.uMin + bounds.uMax) / 2, (bounds.vMin + bounds.vMax) / 2);
}
function latestFlow(state, columnId) {
  const run = state.subsurfaceFlow?.lastRun;
  if (!run) return null;
  const index = run.columnIds.indexOf(columnId);
  // Accepted-state validation ensures these identities match the fixed bank.
  // Match the stable identity anyway, rather than borrowing a display index.
  if (index < 0) return null;
  const lateral = [];
  for (let i = 0; i < (run.lateralLinkIds?.length ?? 0); i++) {
    const [aColumnId, bColumnId, layer] = run.lateralLinkIds[i].split('|');
    if (aColumnId !== columnId && bColumnId !== columnId) continue;
    lateral.push({ linkId: run.lateralLinkIds[i], aColumnId, bColumnId, layer,
      forwardM3: run.lateralForwardM3[i], reverseM3: run.lateralReverseM3[i],
      forwardDirection: 'a-to-b', reverseDirection: 'b-to-a' });
  }
  return { seconds: run.seconds, substeps: run.substeps, startTicks: run.startTicks, endTicks: run.endTicks,
    sourceRevision: run.sourceRevision, revision: run.revision,
    endsAtCurrentTicks: run.endTicks === state.clock.ticks.toString(),
    revisionMatchesCurrentState: run.revision === state.revision,
    surfaceToUpperM3: run.surfaceToUpperM3[index], upperToSurfaceM3: run.upperToSurfaceM3?.[index] ?? null,
    upperToLowerM3: run.upperToLowerM3[index], lowerToUpperM3: run.lowerToUpperM3?.[index] ?? null, lateral };
}
function structureSnapshot(state, columnId) {
  const profile = state.subsurfaceStructure?.profiles.find(item => item.columnId === columnId);
  if (!profile) return null;
  // These validated drawings contain scalar feature fields. Copy every array
  // and item; an authored cavity is not inferred water capacity or geology.
  return { columnId: profile.columnId, topElevationM: profile.topElevationM,
    strata: profile.strata.map(item => ({ ...item })), fractures: profile.fractures.map(item => ({ ...item })),
    cavities: profile.cavities.map(item => ({ ...item })), stratumCount: profile.strata.length,
    fractureCount: profile.fractures.length, cavityCount: profile.cavities.length,
    scope: { geometryOnly: true, coupling: state.subsurfaceStructure.coupling,
      hydraulicAcceptanceInferred: false, observedGeology: false, geometricCavityVolumeIsAddedStorage: false } };
}

/** One full validation, one current physical leaf, at most 64 fixed columns.
 * Every returned value is an owned, frozen plain JSON snapshot. No physical
 * process, source-array copy, calibration or new material property is applied.
 */
export function inspectSurfaceSubsurfaceObservation(state, input) {
  // Reuse the established descriptor preflight, full accepted-state validation,
  // center-to-leaf selection and exact fixed-column overlap/interval policy.
  const alignment = inspectSoilSubsurfaceAlignment(state, input);
  const direction = centerOf(alignment.selection.selectedTileId);
  const cell = getCellState(state, alignment.selection.cellIndex);
  const cellDirection = Array.from(state.grid.centers.subarray(3 * cell.index, 3 * cell.index + 3));
  const columns = alignment.columns.map(column => {
    let depth = 0;
    const layers = column.layers.map(layer => {
      const topDepthM = depth; depth += layer.thicknessM;
      return { ...layer, topDepthM, bottomDepthM: depth };
    });
    const containsSelectionCenter = directionToTile(direction, parseTileId(column.columnId).level) === column.columnId;
    const transfer = state.subsurface?.lastTransfer;
    return { ...column, layers, containsSelectionCenter, overlapsSelectedPhysicalCell: true,
      structure: structureSnapshot(state, column.columnId),
      latestFlow: latestFlow(state, column.columnId),
      latestManualTransfer: transfer?.columnId === column.columnId ? { ...transfer } : null };
  });
  return freeze({ schemaVersion: 1, kind: 'surface-subsurface-observation-v1',
    selection: { ...alignment.selection, selectedCenter: directionToLatLon(direction), cellCenter: directionToLatLon(cellDirection),
      mapping: 'selected-display-tile-center-to-current-physical-cell-v1' },
    source: { ...alignment.source },
    surface: { ...alignment.soil, soilThicknessM: cell.soilThickness,
      surfaceWaterM3: cell.surfaceWater, surfaceWaterDepthM: cell.surfaceWaterDepth,
      soilWaterCapacityM3: cell.soilWaterCapacity, vegetationCover: cell.vegetationCover,
      bedrockDensityKgM3: cell.bedrockDensity, rockTypeId: cell.rockTypeId, soilTypeId: cell.soilTypeId,
      materialId: cell.materialId, bedrockErodedMassKg: cell.bedrockErodedMass,
      suspendedSedimentMassKg: cell.suspendedSedimentMass, cellVersion: cell.cellVersion },
    columns,
    flowModel: state.subsurfaceFlow ? { schemaVersion: state.subsurfaceFlow.schemaVersion,
      modelVersion: state.subsurfaceFlow.modelVersion, enabled: state.subsurfaceFlow.config.enabled } : null,
    summary: { ...alignment.summary, preferredColumnId: columns.find(column => column.containsSelectionCenter)?.columnId ?? null },
    scope: { ...alignment.scope, geometryOnly: false,
      selectionMeaning: 'one-current-physical-cell-at-selected-display-center-not-entire-display-tile-v1',
      columnSelectionMeaning: 'fixed-columns-overlapping-selected-current-physical-cell-v1',
      preferredColumnMeaning: 'contains-selected-display-center-or-null-v1',
      surfaceMeaning: 'current-cell-values-not-interpolated-display-geometry-v1',
      directionalFlowMeaning: 'recorded-whole-column-integrated-transfer-over-last-accepted-interval-not-instantaneous-rate-v1',
      missingDirectionalFlowMeaning: 'null-is-unrecorded-direction-not-zero-v1',
      lateralDirectionMeaning: 'forward-a-to-b-reverse-b-to-a-with-stable-link-identities-v1',
      fixedDepthMeaning: 'nominal-depth-below-fixed-initial-column-top-not-current-surface-v1',
      manualTransferMeaning: 'last-recorded-zero-time-explicit-bank-transfer-separate-from-time-flow-v1',
      structureMeaning: 'existing-authored-fixed-column-drawings-only-not-inferred-geology-or-hydraulic-acceptance-v1',
      cavityFlowIncluded: false, observedStratigraphy: false, observedWaterTable: false, calibrationApplied: false },
    cost: { ...alignment.cost } });
}
