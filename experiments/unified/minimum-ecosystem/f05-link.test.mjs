import { readFileSync } from 'node:fs';
import test from 'node:test';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import { openLedger, saveLedger, restoreLedger } from './ledger.mjs';
import { stepFoodWeb } from './food-web.mjs';
import { syntheticWeather } from './plant-cycle.mjs';
import { stepWithF05Probe as step } from './f05-link.mjs';

// The F05 profile normally copies its entry into preview/engine. Resolve just
// that module's native imports there for this isolated Node trial.
const source = new URL('../f05-soil.js', import.meta.url);
const native = new URL('../../../preview/engine/', import.meta.url);
const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL === source.href && specifier.startsWith('./')) {
    return next(new URL(specifier, native).href, context);
  }
  return next(specifier, context);
} });
let soil;
try { soil = (await import(source.href)).simulateSoil; }
finally { hooks.deregister(); }
const stepWithF05Probe = (state, input) => step(state, input, soil);

const config = JSON.parse(readFileSync(new URL('./trial-config.json', import.meta.url)));
const weather = (day, scenario) => syntheticWeather(day, scenario, config);
const inputs = (day, scenario) => ({
  A: { ...weather(day, scenario), depthM: 0.3, cover: 0.45 },
  B: { ...weather(day, scenario), depthM: 0.3, cover: 0.45 }
});

test('F05 probe and ecosystem each close water separately and resume', () => {
  for (const scenario of ['control', 'drought']) {
    let linked = openLedger(config, scenario);
    let baseline = linked;
    let worstColumnMm = 0, worstEcoKg = 0, maxGrowthDifference = 0;
    for (let day = 1; day <= 60; day++) {
      const w = inputs(day, scenario);
      const x = stepWithF05Probe(linked, w);
      linked = x.ledger;
      baseline = stepFoodWeb(baseline).ledger;
      for (const [patch, result] of Object.entries(x.columns)) {
        worstColumnMm = Math.max(worstColumnMm, Math.abs(result.waterResidualMm));
        assert.ok(result.rootZoneSaturation >= 0 && result.rootZoneSaturation <= 1);
        assert.ok(Math.abs(result.totalsMm.rainMm * config.patchAreaM2 - w[patch].rainKg) < 1e-8);
        assert.equal(linked.dailyBalance[patch].inbound.waterKg, w[patch].rainKg);
        const ref = baseline.days.at(-1).find(r => r.id === patch + '/photosynthesis')?.amounts.carbonKg ?? 0;
        maxGrowthDifference = Math.max(maxGrowthDifference, Math.abs(ref - x.diagnostics[patch].growthKgC));
      }
      worstEcoKg = Math.max(worstEcoKg, Math.abs(linked.cumulativeBalance.world.residual.waterKg));
      if (day === 30) {
        const restored = restoreLedger(config, saveLedger(linked));
        assert.deepEqual(restored, linked);
        assert.deepEqual(stepWithF05Probe(restored, inputs(day + 1, scenario)),
          stepWithF05Probe(linked, inputs(day + 1, scenario)));
      }
    }
    assert.ok(worstColumnMm < 1e-9 && worstEcoKg < 1e-8);
    assert.ok(maxGrowthDifference > 0);
    console.log(JSON.stringify({ scenario, days: linked.day, worstColumnMm, worstEcoKg, maxGrowthDifference }));
  }
});

test('missing a patch input or invalid soil saturation rejects before a new day is committed', () => {
  const opening = openLedger(config);
  const saved = saveLedger(opening);
  assert.throws(() => stepWithF05Probe(opening, { A: inputs(1, 'control').A }), /for B/);
  assert.throws(() => stepFoodWeb(opening, { A: { ...weather(1, 'control'), rootZoneSaturation: 2 } }), /saturation/);
  assert.equal(saveLedger(opening), saved);
});
