import assert from 'node:assert/strict';

const HEAT_CAPACITY_J_KG_C = 3990;

export function initializeMarine(sea, profile, startUtc, oceanTotal, oceanView) {
  assert.equal(profile.schema, 'coastal-initial-state-v1');
  assert.equal(profile.startUtc, startUtc);
  assert.equal(sea.seconds, 0);
  assert.deepEqual(Object.keys(profile.cells).sort(), sea.cells.map(cell => cell.id).sort());

  const states = sea.cells.map(cell => {
    const input = profile.cells[cell.id];
    assert.deepEqual(input.modelCoordinates, [cell.lat, cell.lon]);
    assert.equal(input.icePercent, 0, 'Warm-liquid diagnostic requires an ice-free source cell');
    const { temperatureC, salinityGKg, depthM } = input;
    assert.ok(Number.isFinite(temperatureC) && temperatureC > 0 && temperatureC <= 45);
    assert.ok(Number.isFinite(salinityGKg) && salinityGKg >= 0 && salinityGKg < 75);
    assert.ok(Number.isFinite(depthM) && depthM > 0);
    const massKg = (cell.water + cell.salt) * (depthM / 20);
    const salt = massKg * salinityGKg / 1000;
    const initialized = {
      ...cell, salt, water: massKg - salt, H: massKg * HEAT_CAPACITY_J_KG_C * temperatureC,
    };
    const state = oceanView(initialized);
    assert.equal(state.iceKg, 0);
    assert.ok(Math.abs(state.temperatureC - temperatureC) < 1e-10);
    assert.ok(Math.abs(state.salinityGKg - salinityGKg) < 1e-10);
    return initialized;
  });

  sea.cells = states;
  sea.initial = oceanTotal(sea);
}
