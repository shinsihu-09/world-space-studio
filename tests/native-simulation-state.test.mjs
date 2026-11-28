import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_WORLD } from '../preview/engine/world-core.js';
import { FIELD_SPECS, TICKS_PER_SECOND, secondsToTicks } from '../preview/engine/simulation-contract.js';
import { createSimulationState, getCellState, getSimulationDiagnostics, validateSimulationState, applySimulationTransaction, advanceSimulation, applyEdgeTransfers, compensatedSum } from '../preview/engine/simulation-state.js';

const initial = () => createSimulationState(DEFAULT_WORLD, { level: 1 });
function mutableCopy(state) {
  return { ...state, fields: Object.fromEntries(Object.entries(state.fields).map(([key, field]) => [key, field.slice()])),
    clock: { ...state.clock }, ledger: { ...state.ledger }, provenance: { ...state.provenance }, randomState: { ...state.randomState }, lastStep: { ...state.lastStep, processIds: [...state.lastStep.processIds] } };
}
function initializeWater(state, volume, cell = 0) {
  return applySimulationTransaction(state, { waterInput: volume, update: ({ fields }) => { fields.surfaceWater[cell] += volume; } });
}

test('SI field contract and reproducible authoritative initial state', () => {
  const a = initial(), b = initial();
  assert.equal(a.schemaVersion, 1);
  assert.equal(a.grid.cellCount, 24);
  assert.equal(FIELD_SPECS.surfaceWater.unit, 'm3');
  for (const name of Object.keys(FIELD_SPECS)) assert.deepEqual(a.fields[name], b.fields[name]);
  const cell = getCellState(a, 0);
  assert.equal(cell.elevation, cell.bedrockElevation);
  assert.equal(cell.soilThickness, 0);
  assert.equal(cell.surfaceWaterDepth, 0);
  assert.equal(cell.soilWaterCapacity, 0);
  const metrics = getSimulationDiagnostics(a);
  assert.equal(metrics.conserved, true);
  assert.equal(metrics.water, 0);
  assert.equal(metrics.sediment, 0);
  assert.equal(metrics.stateBytes, 24 * (10 * 8 + 3 * 2 + 4));
  assert(metrics.areaRelativeError < 1e-11);
  assert.throws(() => getCellState(a, -1));
});

test('internal time advances independently of views, wall time and unchanged arrays', () => {
  const start = initial();
  const first = advanceSimulation(start, { seconds: 0.125 });
  const second = advanceSimulation(first, { seconds: 59.875 });
  assert.equal(second.clock.ticks, 60n * BigInt(TICKS_PER_SECOND));
  assert.equal(second.clock.step, 2);
  assert.equal(second.revision, 2);
  assert.equal(start.clock.ticks, 0n);
  assert.strictEqual(start.fields, second.fields);
  assert.equal(second.lastStep.changedCells, 0);
  assert.deepEqual(second.lastStep.processIds, []);
  assert.equal(getSimulationDiagnostics(second).waterResidual, 0);
});

test('source/sink ledger accounts for water and sediment storage without conflating them', () => {
  const start = initial();
  const wet = applySimulationTransaction(start, { waterInput: 50, sedimentInput: 100,
    update: ({ fields }) => { fields.surfaceWater[0] = 50; fields.sedimentMass[0] = 80; fields.suspendedSedimentMass[0] = 20; } });
  assert.equal(getSimulationDiagnostics(wet).water, 50);
  assert.equal(getSimulationDiagnostics(wet).sediment, 100);
  assert.equal(wet.fields.cellVersion[0], 1);
  assert.equal(wet.fields.cellVersion[1], 0);
  assert.equal(start.fields.surfaceWater[0], 0);
  const cell = getCellState(wet, 0);
  assert.equal(cell.soilThickness, (80 / (2650 * 0.6)) / cell.area);
  assert.equal(cell.surfaceWaterDepth, 50 / cell.area);
  const dry = applySimulationTransaction(wet, { waterOutput: 10, sedimentOutput: 5,
    update: ({ fields }) => { fields.surfaceWater[0] -= 10; fields.suspendedSedimentMass[0] -= 5; } });
  const metrics = getSimulationDiagnostics(dry);
  assert.equal(metrics.waterResidual, 0); assert.equal(metrics.sedimentResidual, 0);
  assert.equal(metrics.water, 40); assert.equal(metrics.sediment, 95);
  assert.equal(dry.ledger.initialWater, 0);
});

test('soil water capacity is separate from surface water, using mass, density and porosity', () => {
  const start = initial();
  const wet = applySimulationTransaction(start, { waterInput: 0.1, sedimentInput: 2650,
    update: ({ fields }) => { fields.sedimentMass[0] = 2650; fields.soilWater[0] = 0.1; } });
  const cell = getCellState(wet, 0);
  assert.equal(cell.surfaceWaterDepth, 0);
  assert(Math.abs(cell.soilWaterCapacity - 2 / 3) < 1e-14);
  assert.throws(() => applySimulationTransaction(start, { waterInput: 1, update: ({ fields }) => { fields.soilWater[0] = 1; } }), /pore capacity/);
});

test('rejected updates leave every accepted field, clock, ledger and version unchanged', () => {
  const start = initializeWater(initial(), 30);
  const before = mutableCopy(start);
  const invalidUpdates = [
    ({ fields }) => { fields.surfaceWater[0] -= 1; }, // missing sink
    ({ fields }) => { fields.surfaceWater[0] = -1; },
    ({ fields }) => { fields.surfaceWater[0] = NaN; },
    ({ fields }) => { fields.porosity[0] = 1; },
    ({ fields }) => { fields.solidDensity[0] = 0; },
    ({ fields }) => { fields.vegetationCover[0] = 1.5; },
    ({ fields }) => { fields.bedrockElevation[0] += 1; },
    ({ fields }) => { fields.cellVersion[0] += 1; },
    ({ fields }) => { fields.surfaceWater[0] = 0; throw new Error('solver failed'); },
    draft => { assert.deepEqual(Object.keys(draft), ['fields']); draft.clock = { ticks: 999 }; },
    ({ fields }) => { fields.surfaceWater = new Float64Array(0); },
    async ({ fields }) => { fields.surfaceWater[0] = 0; },
  ];
  for (const update of invalidUpdates) {
    assert.throws(() => applySimulationTransaction(start, { seconds: 60, update }));
    for (const key of Object.keys(start.fields)) assert.deepEqual(start.fields[key], before.fields[key]);
    assert.deepEqual(start.clock, before.clock);
    assert.deepEqual(start.ledger, before.ledger);
    assert.equal(start.revision, before.revision);
  }
});

test('synchronous scheduler runs stable explicit order and ignores registration order', () => {
  const start = initializeWater(initial(), 50);
  const a = { id: 'a-first', order: 10, update: ({ fields }, ctx) => {
    assert.equal(ctx.startTicks, 0n); assert.equal(ctx.endTicks, 60_000_000n);
    assert.deepEqual(Object.keys(ctx).sort(), ['cellCount', 'dtSeconds', 'endTicks', 'startTicks', 'world']);
    fields.surfaceWater[0] -= 5; fields.surfaceWater[1] += 5;
  } };
  const b = { id: 'b-second', order: 10, update: ({ fields }) => { fields.surfaceWater[1] -= 2; fields.surfaceWater[2] += 2; } };
  const x = advanceSimulation(start, { processes: [b, a] }), y = advanceSimulation(start, { processes: [a, b] });
  for (const key of Object.keys(x.fields)) assert.deepEqual(x.fields[key], y.fields[key]);
  assert.deepEqual(x.clock, y.clock);
  assert.deepEqual(x.ledger, y.ledger);
  assert.deepEqual(x.lastStep.processIds, ['a-first', 'b-second']);
  assert.equal(x.fields.surfaceWater[0], 45); assert.equal(x.fields.surfaceWater[1], 3); assert.equal(x.fields.surfaceWater[2], 2);
  assert.throws(() => advanceSimulation(start, { processes: [a, a] }), /unique IDs/);
  assert.throws(() => advanceSimulation(start, { processes: [{ id: 'async', update: async () => {} }] }), /synchronous/);
});

test('scheduled external flow declarations are incorporated into the accepted ledger', () => {
  const next = advanceSimulation(initial(), { seconds: 10, processes: [{ id: 'test-forcing', update: ({ fields }) => { fields.surfaceWater[0] += 7; return { waterInput: 7 }; } }] });
  assert.equal(next.ledger.waterInput, 7);
  assert.equal(next.clock.ticks, 10_000_000n);
  assert.equal(getSimulationDiagnostics(next).waterResidual, 0);
});

test('clock, versions, ledger overflow and invalid duration are rejected before acceptance', () => {
  const start = initial();
  for (const seconds of [-1, Infinity, NaN, 0.0000001, 1 / 3]) assert.throws(() => advanceSimulation(start, { seconds }));
  assert.throws(() => advanceSimulation(start, { seconds: 0 }));
  assert.equal(secondsToTicks(0.000001), 1n);
  assert.equal(secondsToTicks(1_000_000.1), 1_000_000_100_000n);
  const late = mutableCopy(start); late.clock = { ticks: 10n ** 30n, step: 1, dtTicks: 0n }; late.revision = 1;
  const advanced = advanceSimulation(late, { seconds: 1 });
  assert.equal(advanced.clock.ticks, 10n ** 30n + 1_000_000n);
  const geological = advanceSimulation(start, { seconds: 31_557_600 * 1_000_000 });
  assert.equal(geological.clock.ticks, 31_557_600n * 1_000_000n * 1_000_000n);
  const micro = advanceSimulation(geological, { seconds: 0.000001 });
  assert.equal(micro.clock.ticks - geological.clock.ticks, 1n);
  const old = mutableCopy(start); old.fields.cellVersion[0] = 0xffffffff;
  assert.throws(() => initializeWater(old, 1), /version overflow/);
  assert.throws(() => applySimulationTransaction(start, { waterInput: -1 }));
  assert.throws(() => applySimulationTransaction(start, { update: () => ({ waterInput: Infinity }) }));
  assert.throws(() => applySimulationTransaction(start, { update: () => ({ fakeUnit: 1 }) }));
});

test('single canonical edge transfer conserves cross-face storage and rejects duplicate application', () => {
  const start = initial();
  let edge = -1;
  for (let i = 0; i < start.grid.edgeCount; i++) {
    const from = start.grid.edgeCells[2 * i], to = start.grid.edgeCells[2 * i + 1];
    if (start.grid.cellIds[from].slice(0, 2) !== start.grid.cellIds[to].slice(0, 2)) { edge = i; break; }
  }
  assert(edge >= 0);
  const from = start.grid.edgeCells[2 * edge], to = start.grid.edgeCells[2 * edge + 1];
  const prepared = applySimulationTransaction(start, { waterInput: 100, sedimentInput: 20, update: ({ fields }) => { fields.surfaceWater[from] = 100; fields.suspendedSedimentMass[from] = 20; } });
  const moved = applyEdgeTransfers(prepared, [{ edge, water: 35, sediment: 7 }], { seconds: 1 });
  assert.equal(moved.fields.surfaceWater[from], 65); assert.equal(moved.fields.surfaceWater[to], 35);
  assert.equal(moved.fields.suspendedSedimentMass[from], 13); assert.equal(moved.fields.suspendedSedimentMass[to], 7);
  assert.equal(moved.ledger.waterInput, 100); assert.equal(moved.ledger.sedimentInput, 20);
  assert.equal(getSimulationDiagnostics(moved).waterResidual, 0);
  assert.throws(() => applyEdgeTransfers(prepared, [{ edge, water: 1 }, { edge, water: 1 }]), /unique/);
  assert.throws(() => applyEdgeTransfers(prepared, [{ edge, water: 101 }]), /surfaceWater/);
  const returned = applyEdgeTransfers(moved, [{ edge, water: -35, sediment: -7 }]);
  assert.deepEqual(returned.fields.surfaceWater, prepared.fields.surfaceWater);
  assert.deepEqual(returned.fields.suspendedSedimentMass, prepared.fields.suspendedSedimentMass);
});

test('state validation rejects malformed arrays, unknown provenance, clock and missing metadata', () => {
  const start = initial();
  const mutations = [
    s => { s.fields.surfaceWater = new Float32Array(s.grid.cellCount); },
    s => { s.fields.surfaceWater = new Float64Array(2); },
    s => { s.fields.extra = new Float64Array(s.grid.cellCount); },
    s => { s.provenance.solverVersion = 'unknown'; },
    s => { s.clock.ticks = 1; },
    s => { s.randomState.counter = -1; },
    s => { s.randomState.seed = 123; },
    s => { s.lastStep = null; },
    s => { s.ledger.waterInput = 1; },
  ];
  for (const mutate of mutations) { const copy = mutableCopy(start); mutate(copy); assert.throws(() => validateSimulationState(copy)); }
  assert.equal(compensatedSum([1e16, 1, -1e16]), 1);
});


test('derived geometry rejects overflow and preserves valid extreme bulk-volume arithmetic', () => {
  const start = initial();
  assert.throws(() => applySimulationTransaction(start, { sedimentInput: 1e308, update: ({ fields }) => {
    fields.sedimentMass[0] = 1e308; fields.solidDensity[0] = 1e-308; fields.porosity[0] = 0;
  } }), /Derived surface geometry/);
  const extreme = applySimulationTransaction(start, { sedimentInput: 1e308, update: ({ fields }) => {
    fields.sedimentMass[0] = 1e308; fields.solidDensity[0] = 1e308; fields.porosity[0] = 0;
  } });
  const cell = getCellState(extreme, 0);
  assert.equal(cell.soilThickness, 1 / cell.area);
  assert(Number.isFinite(cell.elevation));
});
