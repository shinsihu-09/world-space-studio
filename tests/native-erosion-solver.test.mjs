import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_WORLD } from '../preview/engine/world-core.js';
import { createSimulationState, validateSimulationState, getSimulationDiagnostics, compensatedSum } from '../preview/engine/simulation-state.js';
import { DEFAULT_EROSION_CONFIG } from '../preview/engine/erosion-contract.js';
import { advanceLandscape, estimateErosionScratchBytes } from '../preview/engine/erosion.js';
import { advanceHydrology } from '../preview/engine/hydrology.js';

const noProcesses = { ...DEFAULT_EROSION_CONFIG, bedrockErodibilityPerM: 0, sedimentErodibilityPerM: 0,
  effectiveSettlingVelocityMPerS: 0, hillslopeDiffusivityM2PerS: 0 };
function fixture(setup = () => {}, level = 2) {
  const base = createSimulationState({ ...DEFAULT_WORLD, radius: 100000, heightScale: 0 }, { level });
  const fields = Object.fromEntries(Object.entries(base.fields).map(([key, value]) => [key, value.slice()]));
  setup(fields, base.grid);
  const ledger = { ...base.ledger, initialWater: compensatedSum(fields.surfaceWater) + compensatedSum(fields.soilWater),
    initialSediment: compensatedSum(fields.sedimentMass) + compensatedSum(fields.suspendedSedimentMass) };
  const result = { ...base, fields, ledger };
  validateSimulationState(result); return result;
}
const noWaterSources = state => ({ ...state.hydrology.config, rainfallMmPerHour: 0, evaporationMmPerHour: 0, infiltrationMmPerHour: 0 });
function run(state, config = noProcesses, seconds = 60, hydroOverrides = {}) {
  return advanceLandscape(state, { config, seconds, hydrologyConfig: { ...noWaterSources(state), ...hydroOverrides } });
}
function close(actual, expected, relative = 1e-10, absolute = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= absolute + relative * Math.abs(expected), `${actual} != ${expected}`);
}
function check(state) {
  const d = getSimulationDiagnostics(state); assert.equal(d.conserved, true);
  assert(state.fields.sedimentMass.every(x => x >= 0 && Number.isFinite(x)));
  assert(state.fields.suspendedSedimentMass.every(x => x >= 0 && Number.isFinite(x)));
  assert(state.fields.surfaceWater.every(x => x >= 0 && Number.isFinite(x)));
  return d;
}

test('dry bare sphere remains exact even with a large inactive hillslope coefficient', () => {
  const initial = fixture(fields => { for (let i = 0; i < fields.bedrockElevation.length; i++) fields.bedrockElevation[i] = i % 7; });
  const next = run(initial, { ...DEFAULT_EROSION_CONFIG, hillslopeDiffusivityM2PerS: 1e6 }, 3600, { maxSubsteps: 60 });
  assert.deepEqual(next.fields, initial.fields);
  assert.equal(next.hydrology.lastRun.substeps, 60);
  assert.equal(next.erosion.lastRun.hillslopeTransferred, 0);
  assert.equal(next.erosion.lastRun.bedrockConverted, 0);
  assert.equal(next.clock.ticks, 3_600_000_000n); assert.equal(next.clock.step, 1);
  assert.equal(next.lastStep.processIds.includes('erosion.water-coupled'), true);
  check(next);
});

test('disabled material processes reproduce water-only numerical results and one physical interval', () => {
  const initial = fixture((f, g) => { f.surfaceWater[0] = 10 * g.areas[0]; });
  const water = advanceHydrology(initial, { seconds: 600, config: noWaterSources(initial) });
  const coupled = run(initial, noProcesses, 600);
  assert.deepEqual(coupled.fields, water.fields);
  assert.deepEqual(coupled.clock, water.clock); assert.deepEqual(coupled.ledger, water.ledger);
  assert.deepEqual(coupled.drainage.lastFlow, water.drainage.lastFlow);
  check(coupled);
});

test('stationary wet settling follows the exponential solution and creates no external material', () => {
  const initial = fixture((f, g) => { for (let i = 0; i < g.cellCount; i++) { f.surfaceWater[i] = 8 * g.areas[i]; f.suspendedSedimentMass[i] = 2 * g.areas[i]; } });
  const next = run(initial, { ...noProcesses, effectiveSettlingVelocityMPerS: 0.001 }, 100, { maxSubstepSeconds: 100 });
  const fraction = -Math.expm1(-0.001 * 100 / 8);
  for (let i = 0; i < initial.grid.cellCount; i++) {
    close(next.fields.sedimentMass[i], initial.fields.suspendedSedimentMass[i] * fraction);
    close(next.fields.suspendedSedimentMass[i], initial.fields.suspendedSedimentMass[i] * (1 - fraction));
  }
  assert.equal(next.ledger.sedimentInput, 0); assert.equal(next.ledger.bedrockConverted, 0);
  assert.equal(next.hydrology.lastRun.transferredVolume, 0);
  close(next.erosion.lastRun.deposited, compensatedSum(next.fields.sedimentMass));
  check(next);
});

test('dry suspension settles entirely without inventing water or a dt-dependent remnant', () => {
  const initial = fixture(f => { f.suspendedSedimentMass[0] = 1e14; });
  const next = run(initial, { ...noProcesses, maxTerrainChangeM: 1e-6 }, 60);
  assert.equal(next.fields.suspendedSedimentMass[0], 0);
  assert.equal(next.fields.sedimentMass[0], 1e14);
  assert.equal(next.erosion.lastRun.deposited, 1e14);
  assert(next.erosion.lastRun.maxAbsTerrainChange > 1e-6, 'dry phase correction is recorded even when it exceeds continuous deformation cap');
  assert.equal(check(next).water, 0);
});

test('a one-step suspended tracer follows actual donor water across cube faces', () => {
  const initial = fixture((f, g) => { f.surfaceWater[0] = 10 * g.areas[0]; f.suspendedSedimentMass[0] = 123; });
  const next = run(initial, noProcesses, 1);
  const history = next.drainage.lastFlow, volume = initial.fields.surfaceWater[0];
  let exported = 0, crossFace = false;
  for (let e = 0; e < initial.grid.edgeCount; e++) {
    const a = initial.grid.edgeCells[2 * e], b = initial.grid.edgeCells[2 * e + 1];
    if (a !== 0 && b !== 0) continue;
    const movedWater = a === 0 ? history.edgeForward[e] : history.edgeReverse[e];
    const receiver = a === 0 ? b : a, expected = 123 * (movedWater / volume);
    close(next.fields.suspendedSedimentMass[receiver], expected);
    exported += expected;
    if (expected > 0 && initial.grid.cellIds[receiver].slice(0, 2) !== initial.grid.cellIds[0].slice(0, 2)) crossFace = true;
  }
  assert.equal(crossFace, true);
  close(next.fields.suspendedSedimentMass[0], 123 - exported);
  close(next.erosion.lastRun.advectedMass, exported);
  close(check(next).sediment, 123);
  assert.deepEqual(next.fields.bedrockElevation, initial.fields.bedrockElevation);
});

test('bedrock production credits actual rounded lowering and preserves the material budget', () => {
  const initial = fixture((f, g) => { f.surfaceWater[0] = 10 * g.areas[0]; });
  const next = run(initial, { ...noProcesses, bedrockErodibilityPerM: 0.01 }, 60);
  let actual = 0;
  for (let i = 0; i < initial.grid.cellCount; i++) {
    const mass = (initial.fields.bedrockElevation[i] - next.fields.bedrockElevation[i]) * initial.grid.areas[i] * initial.fields.solidDensity[i];
    close(next.fields.bedrockErodedMass[i], mass); actual += mass;
  }
  assert(actual > 0); close(next.ledger.bedrockConverted, actual);
  close(check(next).sediment, actual); close(next.erosion.lastRun.bedrockConverted, actual);
  assert.equal(next.ledger.sedimentInput, 0);
  assert.equal(next.erosion.lastRun.soilEntrained, 0);
  assert.equal(initial.fields.bedrockElevation[0], 0);
});

test('soil cover suppresses bedrock erosion while permitting soil entrainment under the same initial flow', () => {
  const bare = fixture((f, g) => { f.surfaceWater[0] = 10 * g.areas[0]; });
  const covered = fixture((f, g) => { for (let i = 0; i < g.cellCount; i++) { f.bedrockElevation[i] = -1; f.sedimentMass[i] = 2650 * 0.6 * g.areas[i]; } f.surfaceWater[0] = 10 * g.areas[0]; });
  const config = { ...noProcesses, bedrockErodibilityPerM: 0.01, sedimentErodibilityPerM: 0.01, coverDepthM: 0.5 };
  const a = run(bare, config, 1), b = run(covered, config, 1);
  close(b.erosion.lastRun.bedrockConverted / a.erosion.lastRun.bedrockConverted, Math.exp(-2), 1e-7);
  assert(b.erosion.lastRun.soilEntrained > 0); assert.equal(a.erosion.lastRun.soilEntrained, 0);
  check(a); check(b);
});

test('hillslope soil transfer conserves mass across unequal densities and releases displaced pore water', () => {
  const initial = fixture((f, g) => {
    for (let i = 0; i < g.cellCount; i++) { f.solidDensity[i] = 2000 + i % 5 * 500; f.porosity[i] = 0.2 + i % 3 * 0.1; }
    f.bedrockElevation[0] = 9;
    f.sedimentMass[0] = f.solidDensity[0] * (1 - f.porosity[0]) * g.areas[0];
    f.soilWater[0] = f.porosity[0] * g.areas[0];
  });
  const next = run(initial, { ...noProcesses, hillslopeDiffusivityM2PerS: 10000 }, 1);
  assert(next.fields.sedimentMass[0] < initial.fields.sedimentMass[0]);
  assert(next.fields.sedimentMass.some((mass, i) => i > 0 && mass > 0));
  assert(next.fields.surfaceWater[0] > 0); assert(next.erosion.lastRun.exfiltratedWater > 0);
  close(check(next).water, initial.ledger.initialWater); close(check(next).sediment, initial.ledger.initialSediment);
  assert.deepEqual(next.fields.bedrockElevation, initial.fields.bedrockElevation);
  assert.equal(next.ledger.bedrockConverted, 0);
  assert.equal(next.hydrology.lastRun.transferredVolume, 0, 'pore release is internal, after this interval\'s water flux');
  assert(next.erosion.lastRun.hillslopeTransferred > 0);
});

test('thin multi-port soil donors remain nonnegative under supply-limited hillslope transfer', () => {
  const initial = fixture((f, g) => { f.bedrockElevation[0] = 100; f.sedimentMass[0] = 1e-9; });
  const next = run(initial, { ...noProcesses, hillslopeDiffusivityM2PerS: 1e6 }, 1);
  assert.equal(next.fields.sedimentMass[0], 0);
  close(compensatedSum(next.fields.sedimentMass), 1e-9, 1e-12, 1e-24);
  check(next);
});

test('terrain-change retries subcycle material dynamics and reject atomically if the budget is exhausted', () => {
  const initial = fixture((f, g) => { f.surfaceWater[0] = 10 * g.areas[0]; });
  const config = { ...noProcesses, bedrockErodibilityPerM: 1, maxTerrainChangeM: 0.0001 };
  const next = run(initial, config, 10);
  assert(next.hydrology.lastRun.retries > 0); assert(next.hydrology.lastRun.substeps > 1);
  assert(next.erosion.lastRun.maxAbsTerrainChange <= config.maxTerrainChangeM * (1 + 1e-10));
  assert.equal(next.clock.ticks, 10_000_000n); check(next);
  const before = structuredClone(initial);
  assert.throws(() => run(initial, config, 10, { maxSubsteps: 1 }), /budget/);
  assert.deepEqual(initial, before);
});

test('halving the coupled timestep converges in transported and deposited sediment', () => {
  const initial = fixture((f, g) => {
    for (let i = 0; i < g.cellCount; i++) { f.bedrockElevation[i] = -1; f.sedimentMass[i] = 2650 * 0.6 * g.areas[i]; }
    f.surfaceWater[0] = 100 * g.areas[0]; f.suspendedSedimentMass[0] = 1e9;
  });
  const config = { ...noProcesses, bedrockErodibilityPerM: 1e-6, sedimentErodibilityPerM: 1e-5, effectiveSettlingVelocityMPerS: 0.001 };
  const calculate = cap => run(initial, config, 300, { maxSubstepSeconds: cap });
  const reference = calculate(1), a = calculate(60), b = calculate(30), c = calculate(15);
  const error = state => compensatedSum(Float64Array.from(state.fields.suspendedSedimentMass, (x, i) => Math.abs(x - reference.fields.suspendedSedimentMass[i])))
    + compensatedSum(Float64Array.from(state.fields.sedimentMass, (x, i) => Math.abs(x - reference.fields.sedimentMass[i])));
  assert(error(b) < error(a) * 0.8, `${error(b)} !< ${error(a)}`);
  assert(error(c) < error(b) * 0.8, `${error(c)} !< ${error(b)}`);
  check(reference); check(a); check(b); check(c);
});

test('landscape scratch accounting counts typed-array storage separately from water and state arrays', () => {
  const initial = fixture();
  assert.equal(estimateErosionScratchBytes(initial.grid), (13 * initial.grid.cellCount + initial.grid.edgeCount) * 8);
});
