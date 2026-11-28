/**
 * Historical EVLAND rates are prescribed, availability-limited liquid withdrawals
 * on the same fixed MODEL patch as the paired rain input. Source land-area and
 * phase assumptions remain metadata; no land/soil/vegetation/camera mask is used.
 */
import { validateEvaporationInputMetadata } from './evaporation-input-contract.js';
import { validateRainfallInputMetadata } from './rainfall-input-contract.js';
import { validateRainfallContext } from './rainfall-forcing.js';

const HOUR_TICKS = 3_600_000_000n;
const contexts = new WeakMap();

function range(start, end, originTicks, periodEndTicks) {
  if (typeof start !== 'bigint' || typeof end !== 'bigint' || start < originTicks || end < start || end > periodEndTicks) {
    throw new RangeError('Evaporation request is outside the represented source period.');
  }
}
function pairedContext(grid, input, rainfallInput, rainfallContext, startTicks, endTicks) {
  validateEvaporationInputMetadata(input); validateRainfallInputMetadata(rainfallInput);
  range(startTicks, endTicks, BigInt(input.mapping.clockOriginTicks), BigInt(input.mapping.periodEndExclusiveTicks));
  validateRainfallContext(rainfallContext, grid, rainfallInput, startTicks, endTicks);
  for (const key of ['patchTile', 'radiusM', 'modelEpochUtc', 'clockOriginTicks', 'periodEndExclusiveTicks']) {
    if (input.mapping[key] !== rainfallInput.mapping[key]) throw new RangeError('Evaporation and rainfall must use the same model patch and physical period.');
  }
  if (grid.radius !== input.mapping.radiusM) throw new RangeError('Evaporation model-patch radius does not match the simulation grid.');
}

/** A stateless private source view; share the existing rain overlap bank exactly. */
export function prepareEvaporationContext(grid, input, rainfallInput, rainfallContext, startTicks, endTicks) {
  if (input === null || input === undefined) return null;
  pairedContext(grid, input, rainfallInput, rainfallContext, startTicks, endTicks);
  const originTicks = BigInt(input.mapping.clockOriginTicks), periodEndTicks = BigInt(input.mapping.periodEndExclusiveTicks);
  const original = input.series.ratesMmPerHour;
  const rates = Object.isFrozen(original) ? original : Object.freeze(original.slice());
  const context = Object.freeze({
    // This is the paired rain context's read-only solver buffer, not a new bank.
    areaByCell: rainfallContext.areaByCell,
    rateAt(ticks) {
      if (typeof ticks !== 'bigint' || ticks < originTicks || ticks >= periodEndTicks) throw new RangeError('Evaporation rate time is outside the represented source period.');
      return rates[Number((ticks - originTicks) / HOUR_TICKS)] / 3_600_000;
    },
    nextBoundary(ticks) {
      if (typeof ticks !== 'bigint' || ticks < originTicks || ticks > periodEndTicks) throw new RangeError('Evaporation boundary time is outside the represented source period.');
      return ticks === periodEndTicks ? periodEndTicks : originTicks + ((ticks - originTicks) / HOUR_TICKS + 1n) * HOUR_TICKS;
    },
    isZeroRange(start, end) {
      range(start, end, originTicks, periodEndTicks);
      if (start === end) return true;
      for (let i = Number((start - originTicks) / HOUR_TICKS); i < rates.length && originTicks + BigInt(i) * HOUR_TICKS < end; i++) if (rates[i] !== 0) return false;
      return true;
    },
  });
  contexts.set(context, { grid, input, rainfallInput, rainfallContext, startTicks, endTicks, originTicks, periodEndTicks });
  return context;
}

/** Reject plain/foreign/stale contexts and intervals outside their owned proof. */
export function validateEvaporationContext(context, grid, input, rainfallInput, rainfallContext, startTicks, endTicks) {
  if (input === null || input === undefined) {
    if (context !== null) throw new RangeError('Evaporation context supplied without its source.');
    return null;
  }
  pairedContext(grid, input, rainfallInput, rainfallContext, startTicks, endTicks);
  const approved = contexts.get(context);
  if (approved) range(startTicks, endTicks, approved.originTicks, approved.periodEndTicks);
  if (!approved || approved.grid !== grid || approved.input !== input || approved.rainfallInput !== rainfallInput
    || approved.rainfallContext !== rainfallContext || startTicks < approved.startTicks || endTicks > approved.endTicks) {
    throw new RangeError('Evaporation context does not match this grid, paired inputs and physical interval.');
  }
  return context;
}
