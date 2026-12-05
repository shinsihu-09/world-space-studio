import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openLedger, postDay, restoreLedger, saveLedger } from './ledger.mjs';
import { harvestHerbAboveground } from './harvest.mjs';

const config = JSON.parse(readFileSync(new URL('./trial-config.json', import.meta.url)));
const tissue = { herb_leaf: 1, herb_stem: 1, herb_root: 1, woody_leaf: 1, woody_stem: 1, woody_root: 1 };
function fixture() {
  const opening = openLedger(config);
  const patches = Object.fromEntries(['A', 'B'].map(patch => [patch, { C: tissue, N: tissue, P: tissue }]));
  return { opening, outcome: { ledger: postDay(opening, []), tissueState: { day: 1, patches } } };
}

test('harvest removes only herb leaves and stems, exports C/N/P and restores by replay', () => {
  const { opening, outcome } = fixture();
  const before = structuredClone(outcome);
  const next = harvestHerbAboveground(opening, outcome, 1);
  assert.deepEqual(outcome, before);
  assert.equal(next.ledger.pools['A/plant'].carbonKg, 8);
  assert.equal(next.tissueState.patches.A.C.herb_leaf, 0);
  assert.equal(next.tissueState.patches.A.C.herb_stem, 0);
  assert.equal(next.tissueState.patches.A.C.herb_root, 1);
  assert.equal(next.tissueState.patches.A.C.woody_stem, 1);
  const world = next.ledger.dailyBalance.world.outbound;
  assert.equal(world.carbonKg, 7);
  assert.ok(Math.abs(world.nitrogenKg - 0.21) < 1e-12);
  assert.ok(Math.abs(world.phosphorusKg - 0.021) < 1e-12);
  assert.equal(world.waterKg, 0);
  assert.deepEqual(restoreLedger(config, saveLedger(next.ledger)), next.ledger);
  assert.strictEqual(harvestHerbAboveground(opening, outcome, 0), outcome);
});

test('harvest rejects invalid input without committing a partial day', () => {
  const { opening, outcome } = fixture();
  const before = structuredClone(opening);
  assert.throws(() => harvestHerbAboveground(opening, outcome, -0.1), /fraction/);
  assert.throws(() => harvestHerbAboveground(opening, outcome, 1.1), /fraction/);
  assert.throws(() => harvestHerbAboveground(opening, { ...outcome, tissueState: undefined }, 0.5), /tissue state/);
  const transfer = { id: 'test', day: 1, process: 'harvest', destination: 'harvest',
    amounts: { waterKg: 0, carbonKg: 1, nitrogenKg: 0.03, phosphorusKg: 0.003 } };
  assert.throws(() => postDay(opening, [{ ...transfer, source: 'A/litter' }]), /Invalid harvest transfer/);
  assert.throws(() => postDay(opening, [{ ...transfer, source: 'harvest', destination: 'A/plant' }]), /Invalid harvest transfer/);
  assert.throws(() => postDay(opening, [{ ...transfer, source: 'A/plant', amounts: {
    waterKg: 1, carbonKg: 0, nitrogenKg: 0, phosphorusKg: 0 } }]), /Invalid element/);
  assert.deepEqual(opening, before);
});
