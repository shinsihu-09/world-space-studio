import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openLedger, restoreLedger, saveLedger } from './ledger.mjs';
import { stepPlantCycle, syntheticWeather } from './plant-cycle.mjs';

const config = JSON.parse(readFileSync(new URL('./trial-config.json', import.meta.url)));
const dayWeather = { temperatureC: 20, lightMJPerM2: 15, rainKg: 0 };
const total = (state, pool, element) => Object.entries(state.pools)
  .filter(([id]) => id.endsWith('/' + pool)).reduce((sum, [, amounts]) => sum + amounts[element], 0);

function run(scenario, restore = false) {
  let ledger = openLedger(config, scenario);
  let growthDuringDrought = 0;
  let soilDuringDrought = 0;
  let returnedKgN = 0;
  let returnedKgP = 0;
  let day30PlantKgC;
  const maxResidualKg = { waterKg: 0, carbonKg: 0, nitrogenKg: 0, phosphorusKg: 0 };
  for (let day = 1; day <= config.runDays; day++) {
    const next = stepPlantCycle(ledger);
    ledger = next.ledger;
    if (day === 30) day30PlantKgC = total(ledger, 'plant', 'carbonKg');
    for (const patch of Object.values(next.diagnostics)) {
      if (day >= 21 && day <= 60) growthDuringDrought += patch.growthKgC;
      returnedKgN += patch.returnedKgN;
      returnedKgP += patch.returnedKgP;
    }
    if (day >= 21 && day <= 60) soilDuringDrought += total(ledger, 'soilWater', 'waterKg');
    for (const balance of [ledger.dailyBalance, ledger.cumulativeBalance]) {
      for (const { residual } of Object.values(balance)) {
        for (const key of Object.keys(maxResidualKg)) {
          maxResidualKg[key] = Math.max(maxResidualKg[key], Math.abs(residual[key]));
        }
      }
    }
    if (restore && config.checkpointsDays.includes(day)) ledger = restoreLedger(config, saveLedger(ledger));
  }
  return { ledger, day30PlantKgC, growthDuringDrought, soilDuringDrought, returnedKgN, returnedKgP, maxResidualKg };
}

test('90-day control, drought and low-plant trials conserve stocks and resume identically', () => {
  const results = {};
  for (const scenario of ['control', 'drought', 'lowInitialPlants']) {
    const result = run(scenario);
    assert.deepEqual(run(scenario, true), result);
    const { ledger, ...stats } = result;
    for (const element of ['nitrogenKg', 'phosphorusKg']) {
      assert.equal(ledger.cumulativeBalance.world.inbound[element], 0);
      assert.equal(ledger.cumulativeBalance.world.outbound[element], 0);
    }
    results[scenario] = { ...stats, finalPlantKgC: total(ledger, 'plant', 'carbonKg') };
  }
  assert.ok(results.control.growthDuringDrought > results.drought.growthDuringDrought);
  assert.ok(results.control.soilDuringDrought > results.drought.soilDuringDrought);
  assert.ok(results.lowInitialPlants.finalPlantKgC > 0.25 * 21);
  console.log(JSON.stringify(results));
});

test('nutrients released by decomposition become available for uptake the next day', () => {
  const input = structuredClone(config);
  for (const patch of Object.values(input.initialPoolsPerPatch)) {
    patch.mineralKgN = 0;
    patch.mineralKgP = 0;
  }
  const first = stepPlantCycle(openLedger(input));
  assert.equal(first.diagnostics.A.growthKgC, 0);
  assert.ok(first.diagnostics.A.returnedKgN > 0);
  assert.ok(first.diagnostics.A.returnedKgP > 0);
  const second = stepPlantCycle(first.ledger);
  assert.ok(second.diagnostics.A.growthKgC > 0);
  assert.ok(second.ledger.days[1].some(record => record.process === 'uptake'));
});

test('zero seed stock, cold, darkness and dry soil limit production', () => {
  const input = structuredClone(config);
  input.initialPoolsPerPatch.A.plantKgC = 0;
  const absent = stepPlantCycle(openLedger(input));
  assert.equal(absent.ledger.pools['A/plant'].carbonKg, 0);
  const start = openLedger(config);
  for (const override of [{ temperatureC: 0 }, { lightMJPerM2: 0 }]) {
    const next = stepPlantCycle(start, { A: { ...dayWeather, ...override } });
    assert.equal(next.diagnostics.A.growthKgC, 0);
  }
  input.initialPoolsPerPatch.B.soilWaterKg = 0;
  const dry = stepPlantCycle(openLedger(input));
  assert.equal(dry.diagnostics.B.growthKgC, 0);
  assert.equal(dry.diagnostics.B.processedKgC, 0);
});

test('heavy rain is accounted for once and excess leaves as drainage', () => {
  const start = openLedger(config);
  const next = stepPlantCycle(start, { A: { ...dayWeather, rainKg: 3000 } });
  assert.equal(next.diagnostics.A.runoffKg, 1700);
  assert.equal(next.ledger.dailyBalance.A.inbound.waterKg, 3000);
  assert.ok(next.ledger.dailyBalance.A.outbound.waterKg >= 1700);
  assert.ok(next.ledger.pools['A/soilWater'].waterKg <= config.soilWaterCapacityKgPerPatch);
});

test('invalid weather rejects whole day and drought suppresses only scheduled rain', () => {
  const start = openLedger(config);
  const snapshot = structuredClone(start);
  assert.throws(() => stepPlantCycle(start, { B: { ...dayWeather, rainKg: Infinity } }), /Invalid weather/);
  assert.deepEqual(start, snapshot);
  assert.equal(syntheticWeather(20, 'drought', config).rainKg, 400);
  assert.equal(syntheticWeather(24, 'drought', config).rainKg, 0);
  assert.equal(syntheticWeather(24, 'control', config).rainKg, 400);
  assert.equal(syntheticWeather(64, 'drought', config).rainKg, 400);
});
