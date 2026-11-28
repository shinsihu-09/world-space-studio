/** Simulation foundation contract. Original code; all geometry uses SI units. */
export const SIMULATION_SCHEMA_VERSION = 1;
export const TICKS_PER_SECOND = 1_000_000;
export const BIG_TICKS_PER_SECOND = 1_000_000n;
export const SIMULATION_PROVENANCE = Object.freeze({
  modelVersion: 'world-state-test-v1',
  solverVersion: 'ordered-transaction-v1',
  forcingVersion: 'none-v1',
  initialTerrainVersion: 'synthetic-test-field-v1',
});

export const FIELD_SPECS = Object.freeze({
  bedrockElevation: Object.freeze({ type: 'Float64Array', unit: 'm' }),
  bedrockDensity: Object.freeze({ type: 'Float64Array', unit: 'kg/m3', minExclusive: 0 }),
  rockTypeId: Object.freeze({ type: 'Uint16Array', unit: 'rock-type-id', min: 0, max: 3 }),
  soilTypeId: Object.freeze({ type: 'Uint16Array', unit: 'soil-type-id', min: 0, max: 3 }),
  bedrockErodedMass: Object.freeze({ type: 'Float64Array', unit: 'kg', min: 0 }),
  sedimentMass: Object.freeze({ type: 'Float64Array', unit: 'kg', min: 0 }),
  suspendedSedimentMass: Object.freeze({ type: 'Float64Array', unit: 'kg', min: 0 }),
  surfaceWater: Object.freeze({ type: 'Float64Array', unit: 'm3', min: 0 }),
  soilWater: Object.freeze({ type: 'Float64Array', unit: 'm3', min: 0 }),
  solidDensity: Object.freeze({ type: 'Float64Array', unit: 'kg/m3', minExclusive: 0 }),
  porosity: Object.freeze({ type: 'Float64Array', unit: '1', min: 0, maxExclusive: 1 }),
  vegetationCover: Object.freeze({ type: 'Float64Array', unit: '1', min: 0, max: 1 }),
  materialId: Object.freeze({ type: 'Uint16Array', unit: 'material-id', min: 0, max: 4 }),
  cellVersion: Object.freeze({ type: 'Uint32Array', unit: 'revision', min: 0 }),
});

// Numerical bookkeeping thresholds, not a claim of scientific model accuracy.
export const CONSERVATION_TOLERANCE = Object.freeze({ absolute: 1e-8, relative: 1e-12 });
export const GRID_AREA_RELATIVE_TOLERANCE = 1e-11;
export const EXTERNAL_FLOW_KEYS = Object.freeze(['waterInput', 'waterOutput', 'sedimentInput', 'sedimentOutput']);
export const STATE_FIELD_NAMES = Object.freeze(Object.keys(FIELD_SPECS));

export function conservationTolerance(...values) {
  return CONSERVATION_TOLERANCE.absolute + CONSERVATION_TOLERANCE.relative * Math.max(1, ...values.map(Math.abs));
}

/** Number seconds input, BigInt microsecond storage: geological time does not overflow. */
export function secondsToTicks(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Simulation duration must be a finite nonnegative number of seconds.');
  // Scaling first preserves ordinary decimal inputs such as 1_000_000.1;
  // subtracting the whole seconds first can magnify binary rounding error.
  const scaled = seconds * TICKS_PER_SECOND, rounded = Math.round(scaled);
  if (Number.isSafeInteger(rounded) && Math.abs(scaled - rounded) <= 1e-6 && (seconds === 0 || rounded > 0)) return BigInt(rounded);
  const whole = Math.floor(seconds);
  if (!Number.isSafeInteger(whole)) throw new RangeError('Integer seconds must be representable exactly.');
  const fraction = (seconds - whole) * TICKS_PER_SECOND;
  const micros = Math.round(fraction);
  if (Math.abs(fraction - micros) > 1e-6 || (seconds > 0 && whole === 0 && micros === 0)) throw new RangeError('Simulation duration must be representable as integer microseconds.');
  return BigInt(whole) * BIG_TICKS_PER_SECOND + BigInt(micros);
}
