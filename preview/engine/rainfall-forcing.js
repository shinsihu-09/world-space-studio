import { prepareGlobalRainfallContext, validateGlobalRainfallContext } from './global-climate-forcing.js';
/**
 * One queried hourly series, imposed uniformly on one fixed MODEL tile.
 * This tile is not the meteorological product's native footprint. Areas use
 * exact quadtree containment; a partially covered coarse leaf receives an
 * equivalent whole-cell input. There is no vegetation, soil or camera mask.
 */
import { validateRainfallInputMetadata } from './rainfall-input-contract.js';
import { validateSimulationGrid, getSimulationTileArea } from './simulation-grid.js';
import { parseTileId } from './world-core.js';

const HOUR_TICKS = 3_600_000_000n;
const areaCache = new WeakMap(), contexts = new WeakMap();

function range(start, end, originTicks, periodEndTicks) {
  if (typeof start !== 'bigint' || typeof end !== 'bigint' || start < originTicks || end < start || end > periodEndTicks) {
    throw new RangeError('Rainfall request is outside the represented source period.');
  }
}

function overlapAreas(grid, input) {
  let inputs = areaCache.get(grid);
  if (!inputs) { inputs = new WeakMap(); areaCache.set(grid, inputs); }
  let areas = inputs.get(input);
  if (areas) return areas;
  const patch = parseTileId(input.mapping.patchTile), patchArea = getSimulationTileArea(patch.id, grid.radius);
  areas = new Float64Array(grid.cellCount);
  for (let i = 0; i < grid.cellCount; i++) {
    const leaf = parseTileId(grid.cellIds[i]);
    if (leaf.face !== patch.face) continue;
    if (leaf.level >= patch.level) {
      const scale = 2 ** (leaf.level - patch.level);
      if (Math.floor(leaf.x / scale) === patch.x && Math.floor(leaf.y / scale) === patch.y) areas[i] = grid.areas[i];
    } else {
      const scale = 2 ** (patch.level - leaf.level);
      if (Math.floor(patch.x / scale) === leaf.x && Math.floor(patch.y / scale) === leaf.y) areas[i] = patchArea;
    }
  }
  inputs.set(input, areas);
  return areas;
}

/**
 * A stateless private-branded source view. areaByCell is a shared read-only
 * solver buffer, like grid.areas: callers must not mutate it. One cached N*8
 * byte bank is needed per grid/input identity, not hourly per-cell rate banks.
 * Worker clones and new grids have different identities and rebuild the bank.
 */
export function prepareRainfallContext(grid, input, startTicks, endTicks) {
  if (input === null || input === undefined) return null;
  if (input.schemaVersion === 3) return prepareGlobalRainfallContext(grid, input, startTicks, endTicks);
  validateRainfallInputMetadata(input); validateSimulationGrid(grid);
  const originTicks = BigInt(input.mapping.clockOriginTicks), periodEndTicks = BigInt(input.mapping.periodEndExclusiveTicks);
  range(startTicks, endTicks, originTicks, periodEndTicks);
  if (grid.radius !== input.mapping.radiusM) throw new RangeError('Rainfall model-patch radius does not match the simulation grid.');
  const areaByCell = overlapAreas(grid, input);
  // Approved state inputs are already deeply frozen. A direct mutable caller
  // gets a small immutable table snapshot, never a per-cell table or cursor.
  const original = input.series.ratesMmPerHour;
  const rates = Object.isFrozen(original) ? original : Object.freeze(original.slice());
  const context = Object.freeze({
    areaByCell,
    rateAt(ticks) {
      if (typeof ticks !== 'bigint' || ticks < originTicks || ticks >= periodEndTicks) throw new RangeError('Rainfall rate time is outside the represented source period.');
      return rates[Number((ticks - originTicks) / HOUR_TICKS)] / 3_600_000;
    },
    nextBoundary(ticks) {
      if (typeof ticks !== 'bigint' || ticks < originTicks || ticks > periodEndTicks) throw new RangeError('Rainfall boundary time is outside the represented source period.');
      return ticks === periodEndTicks ? periodEndTicks : originTicks + ((ticks - originTicks) / HOUR_TICKS + 1n) * HOUR_TICKS;
    },
    isZeroRange(a, b) {
      range(a, b, originTicks, periodEndTicks);
      if (a === b) return true;
      for (let i = Number((a - originTicks) / HOUR_TICKS); i < rates.length && originTicks + BigInt(i) * HOUR_TICKS < b; i++) if (rates[i] !== 0) return false;
      return true;
    },
  });
  contexts.set(context, { grid, input, startTicks, endTicks, originTicks, periodEndTicks });
  return context;
}

/** Internal seam validation; a plain object cannot impersonate a source view. */
export function validateRainfallContext(context, grid, input, startTicks, endTicks) {
  if (!input && context === null) return null;
  if (input?.schemaVersion === 3) return validateGlobalRainfallContext(context, grid, input, startTicks, endTicks);
  const approved = contexts.get(context);
  if (approved) range(startTicks, endTicks, approved.originTicks, approved.periodEndTicks);
  if (!approved || approved.grid !== grid || approved.input !== input || startTicks < approved.startTicks || endTicks > approved.endTicks) {
    throw new RangeError('Rainfall context does not match this grid, input and physical interval.');
  }
  return context;
}
