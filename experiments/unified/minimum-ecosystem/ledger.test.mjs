import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openLedger, postDay, restoreLedger, saveLedger } from './ledger.mjs';

const config = JSON.parse(readFileSync(new URL('./trial-config.json', import.meta.url)));
const move = (source, destination, amounts, id = 'one', day = 1) => ({
  day, id, process: 'fixture', source, destination,
  amounts: { waterKg: 0, carbonKg: 0, nitrogenKg: 0, phosphorusKg: 0, ...amounts }
});

test('no transfer leaves each pool and all balances unchanged', () => {
  const opening = openLedger(config);
  const next = postDay(opening, []);
  assert.deepEqual(next.pools, opening.pools);
  for (const { residual } of Object.values(next.dailyBalance)) {
    assert.ok(Object.values(residual).every(value => value === 0));
  }
});

test('water and organic C/N/P cross a boundary once, with no world exchange', () => {
  const opening = openLedger(config);
  const water = move('A/soilWater', 'B/soilWater', { waterKg: 25 });
  const litter = move('B/litter', 'A/litter', { carbonKg: 1, nitrogenKg: .04, phosphorusKg: .004 }, 'two');
  const next = postDay(opening, [water, litter]);
  assert.equal(next.pools['A/soilWater'].waterKg, 1175);
  assert.equal(next.pools['B/soilWater'].waterKg, 925);
  assert.equal(next.dailyBalance.A.inbound.carbonKg, 1);
  assert.equal(next.dailyBalance.B.outbound.nitrogenKg, .04);
  assert.equal(next.dailyBalance.A.inbound.phosphorusKg, .004);
  assert.equal(next.dailyBalance.world.inbound.carbonKg, 0);
  assert.equal(next.dailyBalance.world.outbound.waterKg, 0);
});

test('external exchanges are explicit and routed by element', () => {
  const next = postDay(openLedger(config), [
    move('atmosphere', 'A/soilWater', { waterKg: 400 }),
    move('A/soilWater', 'drainage', { waterKg: 100 }, 'two')
  ]);
  assert.equal(next.pools['A/soilWater'].waterKg, 1500);
  assert.equal(next.dailyBalance.world.inbound.waterKg, 400);
  assert.equal(next.dailyBalance.world.outbound.waterKg, 100);
  assert.equal(next.dailyBalance.world.residual.waterKg, 0);
  assert.throws(() => postDay(next, [
    move('atmosphere', 'A/mineral', { nitrogenKg: .1 }, 'one', 2)
  ]), /Invalid element/);
});

test('bad late transfer rolls back the entire day', () => {
  const opening = openLedger(config);
  const before = structuredClone(opening);
  const valid = move('A/soilWater', 'B/soilWater', { waterKg: 25 });
  const invalid = [
    [valid, /duplicate/],
    [move('A/soilWater', 'B/soilWater', { waterKg: 1200 }, 'two'), /Stock exceeded/],
    [move('A/soilWater', 'B/soilWater', { waterKg: -1 }, 'two'), /amounts/],
    [move('A/soilWater', 'B/soilWater', { waterKg: Infinity }, 'two'), /amounts/],
    [move('A/soilWater', 'B/soilWater', { waterKg: NaN }, 'two'), /amounts/],
    [move('unknown', 'B/soilWater', { waterKg: 1 }, 'two'), /endpoint/],
    [move('atmosphere', 'B/soilWater', { waterKg: 2000 }, 'two'), /capacity/],
    [move('A/plant', 'B/plant', { carbonKg: 1 }, 'two'), /mass ratio/]
  ];
  for (const [record, error] of invalid) {
    assert.throws(() => postDay(opening, [valid, record]), error);
    assert.deepEqual(opening, before);
  }
});

test('90-day deterministic transfers, day-30/45 replay and next-step equality', () => {
  let ledger = openLedger(config);
  let resumed = openLedger(config);
  const max = { waterKg: 0, carbonKg: 0, nitrogenKg: 0, phosphorusKg: 0 };
  for (let day = 1; day <= config.runDays; day++) {
    const [source, target] = day % 2 ? ['A', 'B'] : ['B', 'A'];
    const transfers = [
      move(source + '/soilWater', target + '/soilWater', { waterKg: 1 }, 'water', day),
      move(source + '/litter', target + '/litter', { carbonKg: .05, nitrogenKg: .002, phosphorusKg: .0002 }, 'litter', day)
    ];
    ledger = postDay(ledger, transfers);
    resumed = postDay(resumed, transfers);
    if (config.checkpointsDays.includes(day)) resumed = restoreLedger(config, saveLedger(resumed));
    assert.deepEqual(resumed, ledger);
    for (const balance of [ledger.dailyBalance, ledger.cumulativeBalance]) {
      for (const { residual } of Object.values(balance)) {
        for (const element of Object.keys(max)) max[element] = Math.max(max[element], Math.abs(residual[element]));
      }
    }
  }
  console.log('90-day transfer fixture maximum absolute residuals (kg)', JSON.stringify(max));
  const changed = structuredClone(config);
  changed.initialPoolsPerPatch.A.soilWaterKg++;
  assert.throws(() => restoreLedger(changed, saveLedger(ledger)), /configuration mismatch/);
  const tampered = JSON.parse(saveLedger(ledger));
  tampered.days[0][0].amounts.waterKg = -10;
  assert.throws(() => restoreLedger(config, JSON.stringify(tampered)), /amounts/);
});

test('isolated patch rejects transfers, low-plant case opens its own ledger', () => {
  const isolated = { ...config, edges: [] };
  assert.throws(() => postDay(openLedger(isolated), [
    move('A/soilWater', 'B/soilWater', { waterKg: 1 })
  ]), /Nonadjacent/);
  const low = openLedger(config, 'lowInitialPlants');
  assert.equal(low.opening['A/plant'].carbonKg, 3);
  assert.equal(low.opening['A/plant'].nitrogenKg, .09);
});
