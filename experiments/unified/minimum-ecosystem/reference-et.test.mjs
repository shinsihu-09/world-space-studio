import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openLedger } from './ledger.mjs';
import { stepWithF07Opening } from './f07-state-link.mjs';

const settings = JSON.parse(readFileSync(new URL('./trial-config.json', import.meta.url)));
const inputs = (et, coupleReferenceEt) => Object.fromEntries(['A', 'B'].map(patch => [patch, {
  lightMJPerM2: 15, rainKg: 0, temperatureC: 20, depthM: .3, cover: .45,
  referenceEtKgM2: et, coupleReferenceEt
}]));
const placeholderColumn = { series: [{ layerSaturation: [1, 1, 1] }], totals: {} };

test('reference ET has constant depth across areas and ledger posts one bounded debit', () => {
  for (const area of [25, 100, 200]) {
    const state = openLedger({ ...settings, patchAreaM2: area });
    const sim = ({ forcing }) => {
      assert.equal(forcing[0].evapDemandMm, 2 / 1440);
      return placeholderColumn;
    };
    const probe = ({ weather }) => {
      assert.equal(weather.evapDemandKgM2, 2);
      return { ledger: { gppKgCM2: .01, autotrophicRespKgCM2: .0025, evapKgM2: 1.5, transpirationKgM2: .5 } };
    };
    const { ledger } = stepWithF07Opening(state, inputs(2, true), sim, probe);
    for (const patch of ['A', 'B']) {
      const flows = ledger.days[0].filter(flow => flow.source === patch + '/soilWater');
      assert.equal(flows.find(flow => flow.process === 'evaporation').amounts.waterKg, 1.5 * area);
      assert.ok(flows.find(flow => flow.process === 'transpiration').amounts.waterKg <= .5 * area);
      assert.ok(ledger.dailyBalance[patch].outbound.waterKg <= 2 * area);
      assert.ok(Math.abs(ledger.dailyBalance[patch].residual.waterKg) < 1e-9);
    }
  }
});

test('zero and invalid ET are distinct and over-allocation is rejected', () => {
  const state = openLedger(settings);
  const sim = () => placeholderColumn;
  const probe = () => ({ ledger: {
    gppKgCM2: 0, autotrophicRespKgCM2: 0, evapKgM2: 0, transpirationKgM2: 0
  } });
  const { ledger } = stepWithF07Opening(state, inputs(0, true), sim, probe);
  assert.equal(ledger.dailyBalance.A.outbound.waterKg, 0);
  assert.throws(() => stepWithF07Opening(state, inputs(-1, true), sim, probe), /Invalid reference ET/);
  assert.throws(() => stepWithF07Opening(state, inputs(undefined, true), sim, probe), /Missing reference ET/);
  const excessive = () => ({ ledger: {
    gppKgCM2: 0, autotrophicRespKgCM2: 0, evapKgM2: 3, transpirationKgM2: 0
  } });
  assert.throws(() => stepWithF07Opening(state, inputs(2, true), sim, excessive), /Invalid F07 ET allocation/);
});
