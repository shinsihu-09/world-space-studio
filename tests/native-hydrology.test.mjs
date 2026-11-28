import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_WORLD } from '../preview/engine/world-core.js';
import { createSimulationState, getSimulationDiagnostics, validateSimulationState, compensatedSum } from '../preview/engine/simulation-state.js';
import { DEFAULT_HYDROLOGY_CONFIG } from '../preview/engine/hydrology-contract.js';
import { advanceHydrology } from '../preview/engine/hydrology.js';

const zeroForcing = { ...DEFAULT_HYDROLOGY_CONFIG, rainfallMmPerHour: 0, evaporationMmPerHour: 0, infiltrationMmPerHour: 0 };
function fixture({ level = 2, setup = () => {} } = {}) {
  const base = createSimulationState({ ...DEFAULT_WORLD, radius: 100000, heightScale: 0 }, { level });
  const fields = Object.fromEntries(Object.entries(base.fields).map(([key, value]) => [key, value.slice()]));
  setup(fields, base.grid);
  const ledger = { ...base.ledger, initialWater: compensatedSum(fields.surfaceWater) + compensatedSum(fields.soilWater),
    initialSediment: compensatedSum(fields.sedimentMass) + compensatedSum(fields.suspendedSedimentMass), waterInput: 0, waterOutput: 0, sedimentInput: 0, sedimentOutput: 0 };
  const state = { ...base, fields: Object.freeze(fields), ledger: Object.freeze(ledger) };
  validateSimulationState(state);
  return Object.freeze(state);
}
function close(actual, expected, relative = 1e-11, absolute = 1e-8) { assert.ok(Math.abs(actual - expected) <= absolute + relative * Math.abs(expected), `${actual} differs from ${expected}`); }
function conserved(state) {
  const diagnostics = getSimulationDiagnostics(state);
  assert.equal(diagnostics.conserved, true);
  assert.ok(state.fields.surfaceWater.every(value => Number.isFinite(value) && value >= 0));
  assert.ok(state.fields.soilWater.every(value => Number.isFinite(value) && value >= 0));
  return diagnostics;
}

test('uniform rainfall integrates actual spherical area and exact requested time', () => {
  const initial = fixture();
  const next = advanceHydrology(initial, { seconds: 3600, config: { ...zeroForcing, rainfallMmPerHour: 10 } });
  const expected = compensatedSum(initial.grid.areas) * 0.01;
  close(conserved(next).water, expected);
  close(next.ledger.waterInput, expected);
  close(next.hydrology.lastRun.rainInput, expected);
  assert.equal(next.clock.ticks, 3_600_000_000n);
  assert.equal(next.clock.step, 1);
  assert.equal(initial.clock.ticks, 0n);
  assert.equal(initial.fields.surfaceWater[0], 0);
  assert.deepEqual(next.lastStep.processIds, ['hydrology.graph-manning']);
  assert.equal(next.hydrology.config.rainfallMmPerHour, 10);
});

test('cell-scoped rainfall uses its own area while unobserved neighboring cells still receive flow', () => {
  const initial = fixture();
  const config = { ...zeroForcing, rainfallMmPerHour: 100, rainfallScope: 'cell', rainfallCell: initial.grid.cellIds[0] };
  const next = advanceHydrology(initial, { seconds: 60, config });
  const expected = initial.grid.areas[0] * 0.1 / 60;
  close(next.ledger.waterInput, expected);
  close(conserved(next).water, expected);
  assert(next.fields.surfaceWater.some((value, index) => index !== 0 && value > 0));
  assert(next.fields.surfaceWater[0] > 0);
});

test('evaporation removes only available surface and soil water and records actual loss', () => {
  const initial = fixture({ setup(fields, grid) {
    for (let i = 0; i < grid.cellCount; i++) {
      fields.sedimentMass[i] = 2650 * 0.6 * grid.areas[i];
      fields.surfaceWater[i] = 0.001 * grid.areas[i];
      fields.soilWater[i] = 0.002 * grid.areas[i];
    }
  } });
  const next = advanceHydrology(initial, { seconds: 3600, config: { ...zeroForcing, evaporationMmPerHour: 100 } });
  assert.equal(conserved(next).water, 0);
  close(next.ledger.waterOutput, initial.ledger.initialWater);
  close(next.hydrology.lastRun.evaporated, initial.ledger.initialWater);
  assert.equal(next.ledger.waterInput, 0);
});

test('infiltration is capacity-limited internal transfer rather than an external sink', () => {
  const initial = fixture({ setup(fields, grid) {
    for (let i = 0; i < grid.cellCount; i++) {
      fields.sedimentMass[i] = 2650 * 0.6 * 0.01 * grid.areas[i];
      fields.surfaceWater[i] = 0.1 * grid.areas[i];
    }
  } });
  const next = advanceHydrology(initial, { seconds: 3600, config: { ...zeroForcing, infiltrationMmPerHour: 20 } });
  const expectedSoil = compensatedSum(initial.grid.areas) * 0.004;
  close(compensatedSum(next.fields.soilWater), expectedSoil);
  close(next.hydrology.lastRun.infiltrated, expectedSoil);
  close(conserved(next).water, initial.ledger.initialWater);
  assert.equal(next.ledger.waterInput, 0); assert.equal(next.ledger.waterOutput, 0);
  const rock = advanceHydrology(fixture(), { seconds: 60, config: { ...zeroForcing, rainfallMmPerHour: 10, infiltrationMmPerHour: 100 } });
  assert.equal(compensatedSum(rock.fields.soilWater), 0);
});

test('unequal bed elevations at the same water level stay at rest', () => {
  const initial = fixture({ setup(fields, grid) {
    for (let i = 0; i < grid.cellCount; i++) {
      fields.bedrockElevation[i] = i % 7 - 3;
      fields.surfaceWater[i] = (10 - fields.bedrockElevation[i]) * grid.areas[i];
    }
  } });
  const next = advanceHydrology(initial, { seconds: 60, config: zeroForcing });
  assert.deepEqual(next.fields.surfaceWater, initial.fields.surfaceWater);
  assert.deepEqual(next.fields.bedrockElevation, initial.fields.bedrockElevation);
  conserved(next);
});

test('wet water below a dry high barrier cannot climb over the bed', () => {
  const initial = fixture({ setup(fields, grid) {
    fields.bedrockElevation.fill(2); fields.bedrockElevation[0] = 0;
    fields.surfaceWater[0] = grid.areas[0];
  } });
  const next = advanceHydrology(initial, { seconds: 3600, config: zeroForcing });
  assert.deepEqual(next.fields.surfaceWater, initial.fields.surfaceWater);
  assert.equal(next.hydrology.lastRun.transferredVolume, 0);
  conserved(next);
});

test('an exact stationary deep lake does not spend its budget on zero-flux stiffness', () => {
  const initial = fixture({ setup(fields, grid) { for (let i = 0; i < grid.cellCount; i++) fields.surfaceWater[i] = 8192 * grid.areas[i]; } });
  const next = advanceHydrology(initial, { seconds: 3600, config: zeroForcing });
  assert.deepEqual(next.fields.surfaceWater, initial.fields.surfaceWater);
  assert.equal(next.hydrology.lastRun.transferredVolume, 0);
  assert.equal(next.hydrology.lastRun.substeps, 60);
  conserved(next);
});

test('downhill flow crosses cube-face boundaries conservatively and leaves sediment in place', () => {
  const initial = fixture({ setup(fields, grid) { fields.surfaceWater[0] = 10 * grid.areas[0]; fields.suspendedSedimentMass[0] = 123; } });
  const next = advanceHydrology(initial, { seconds: 600, config: zeroForcing });
  const sourceFace = initial.grid.cellIds[0].slice(0, 2);
  assert(next.fields.surfaceWater.some((value, index) => value > 0 && initial.grid.cellIds[index].slice(0, 2) !== sourceFace));
  assert(next.fields.surfaceWater[0] < initial.fields.surfaceWater[0]);
  close(conserved(next).water, initial.ledger.initialWater);
  assert.deepEqual(next.fields.suspendedSedimentMass, initial.fields.suspendedSedimentMass);
  assert.deepEqual(next.fields.sedimentMass, initial.fields.sedimentMass);
  assert(next.hydrology.lastRun.maxDischarge > 0);
  assert(next.hydrology.lastRun.transferredVolume > 0);
});

test('stiff deep-water input subcycles instead of producing negative depths', () => {
  const initial = fixture({ setup(fields, grid) { fields.surfaceWater[0] = 500 * grid.areas[0]; } });
  const next = advanceHydrology(initial, { seconds: 60, config: zeroForcing });
  conserved(next);
  assert(next.hydrology.lastRun.substeps > 1);
  assert(next.hydrology.lastRun.retries > 0);
  assert(next.hydrology.lastRun.minSubstepSeconds < 60);
  assert(next.fields.surfaceWater[0] < initial.fields.surfaceWater[0]);
});

test('halving the explicit cap converges toward a finer same-model reference', () => {
  const initial = fixture({ setup(fields, grid) { fields.surfaceWater[0] = 100 * grid.areas[0]; } });
  const run = cap => advanceHydrology(initial, { seconds: 1800, config: { ...zeroForcing, maxSubstepSeconds: cap } });
  const reference = run(1);
  const error = state => compensatedSum(Float64Array.from(state.fields.surfaceWater, (value, i) => Math.abs(value - reference.fields.surfaceWater[i])));
  const a = run(60), b = run(30), c = run(15);
  assert(error(b) < error(a) * 0.8, `${error(b)} is not below ${error(a)}`);
  assert(error(c) < error(b) * 0.8, `${error(c)} is not below ${error(b)}`);
  conserved(a); conserved(b); conserved(c); conserved(reference);
});

test('rejected settings, tiny stability steps and exhausted budgets leave the accepted state intact', () => {
  const initial = fixture({ setup(fields, grid) { fields.surfaceWater[0] = 10000 * grid.areas[0]; } });
  const before = Object.fromEntries(Object.entries(initial.fields).map(([key, value]) => [key, value.slice()]));
  const actions = [
    () => advanceHydrology(initial, { seconds: 0 }),
    () => advanceHydrology(initial, { seconds: 86401 }),
    () => advanceHydrology(initial, { seconds: 1 / 3 }),
    () => advanceHydrology(initial, { config: { ...zeroForcing, manningN: 0 } }),
    () => advanceHydrology(initial, { config: { ...zeroForcing, rainfallScope: 'cell', rainfallCell: 'PZ/22/0/0' } }),
    () => advanceHydrology(initial, { config: { ...zeroForcing, maxSubsteps: 1 } }),
  ];
  for (const action of actions) {
    assert.throws(action);
    assert.deepEqual(initial.fields, before);
    assert.equal(initial.clock.ticks, 0n);
    assert.equal(initial.ledger.waterInput, 0);
  }
});

test('identical state, forcing and duration produce identical arrays and model-clock metadata', () => {
  const initial = fixture();
  const config = { ...zeroForcing, rainfallMmPerHour: 25, evaporationMmPerHour: 2 };
  const a = advanceHydrology(initial, { seconds: 123.456789, config });
  const b = advanceHydrology(initial, { seconds: 123.456789, config });
  assert.deepEqual(a.fields, b.fields);
  assert.deepEqual(a.clock, b.clock); assert.deepEqual(a.ledger, b.ledger);
  assert.equal(a.hydrology.lastRun.substeps, b.hydrology.lastRun.substeps);
  assert.equal(a.hydrology.lastRun.rainInput, b.hydrology.lastRun.rainInput);
  assert.equal(a.clock.dtTicks, 123456789n);
  conserved(a);
});
