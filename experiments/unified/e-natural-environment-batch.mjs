import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createWorld, forcingFor, oxygenModels, stepWorld, totals } from './e-f08-foodweb.js';
import { climates, startSeasonalWorld, stepSeasonalWorld } from './e-f09-seasonal-disturbance.js';

const output = 'e-natural-environment-evidence';
const stock = state => ({ ...totals(state), producerKgC: state.patches.reduce((sum, p) => sum + p.producer, 0) });

function oxygenRun(scenario, model) {
  let state = createWorld(scenario);
  const series = [];
  const extinction = { herb: null, pred: null };
  for (let day = 1; day <= 90; day++) {
    const diagnostics = [];
    const next = stepWorld(state, forcingFor(state), model, diagnostics);
    assert.deepEqual(stepWorld(state, forcingFor(state), model), next);
    const summary = stock(next);
    for (const animal of Object.keys(extinction)) {
      if (summary[animal] === 0) extinction[animal] ??= day;
    }
    const predator = Object.fromEntries(
      ['requiredKgC', 'assimilatedKgC', 'fuelShortfallKgC', 'oxygenShortfallKgC', 'maintenanceDeaths']
        .map(key => [key, diagnostics.reduce((sum, patch) => sum + patch.maintenance.pred[key], 0)])
    );
    series.push({ day, ...summary, predator, patches: diagnostics });
    state = next;
  }
  return { scenario, model, extinction, final: stock(state), series };
}

function seasonalRun(climate, disturbed, restoreAtCheckpoint) {
  let state = startSeasonalWorld(climate, disturbed);
  let maxWaterResidualMm = 0;
  const series = [];
  for (let day = 1; day <= 365; day++) {
    const next = stepSeasonalWorld(state);
    state = next.state;
    maxWaterResidualMm = Math.max(maxWaterResidualMm, Math.abs(next.waterResidualMm));
    assert.equal(state.foodweb.humanCount, 0);
    assert.equal(state.foodweb.day, day);
    series.push({
      day, ...stock(state.foodweb), soilMm: state.soilMm,
      disturbance: state.disturbance, water: state.water
    });
    if (restoreAtCheckpoint && (day === 30 || day === 90)) state = JSON.parse(JSON.stringify(state));
  }
  return { climate, disturbed, maxWaterResidualMm, checkpoints: [series[29], series[89], series[364]], series };
}

const oxygen = ['normal', 'shade', 'hypoxia', 'starvation'].flatMap(
  scenario => ['producer-recovery', ...oxygenModels].map(model => oxygenRun(scenario, model))
);
const base = oxygen[0];
assert.equal(base.extinction.pred, 84);
const collapse = base.series[83].predator;
assert.ok(collapse.assimilatedKgC > collapse.requiredKgC);
assert.equal(collapse.fuelShortfallKgC, 0);
assert.ok(Math.abs(collapse.requiredKgC - collapse.oxygenShortfallKgC) < 1e-12);
const seasonal = Object.keys(climates).flatMap(climate => [false, true].map(disturbed => seasonalRun(climate, disturbed, true)));
assert.throws(() => startSeasonalWorld('invalid', true), /INPUT/);
for (const run of seasonal) assert.deepEqual(run, seasonalRun(run.climate, run.disturbed, false));
const control = seasonal.find(run => run.climate === 'dry' && !run.disturbed);
const trial = seasonal.find(run => run.climate === 'dry' && run.disturbed);
assert.equal(control.checkpoints[2].disturbance.burnedKgC, 0);
assert.ok(trial.checkpoints[2].disturbance.burnedKgC > 0);
assert.ok(trial.checkpoints[2].disturbance.floodedKgC > 0);
// A dedicated living-cohort fixture distinguishes a valid mortality rule
// from the annual runs where an event may occur after local extinction.
const occupiedAtEvent = startSeasonalWorld('dry', true);
occupiedAtEvent.foodweb.day = 194;
const testedEvent = stepSeasonalWorld(occupiedAtEvent);
assert.equal(testedEvent.state.foodweb.humanCount, 0);
assert.ok(Math.abs(testedEvent.state.disturbance.diseaseMortality - 43.2) < 1e-12);
const normalVariants = oxygen.filter(run => run.scenario === 'normal');
const passed = normalVariants.some(run => run.final.herb > 0 && run.final.pred > 0);
await mkdir(output, { recursive: true });
await writeFile(`${output}/report.json`, JSON.stringify({
  scope: 'Synthetic, isolated six-patch food web. F09 rain/soil bucket and stress scenarios; no independent climate observations, hydrology/ocean module coupling, disease transmission or wildfire spread.',
  f08SurvivalGate: passed, collapse, livingCohortFixtureMortality: testedEvent.state.disturbance.diseaseMortality, oxygen, seasonal
}, null, 2));
await writeFile(`${output}/report.html`, `<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>자연환경 무인 대조 시험</title>
<style>body{font:16px system-ui;margin:1rem;color:#17252d}section{overflow:auto}table{border-collapse:collapse;white-space:nowrap}th,td{padding:.5rem;border-bottom:1px solid #cdd4d8;text-align:left}</style>
<h1>자연환경 무인 대조 시험</h1><p>실험용 합성 환경입니다. 개체수는 코호트 기대값입니다.</p>
<h2>산소 배분과 포식자 생존</h2><section tabindex="0"><table><thead><tr><th>모델</th><th>초식 90일차</th><th>포식 소멸일</th></tr></thead><tbody>
${normalVariants.map(run => `<tr><td>${run.model}</td><td>${run.final.herb.toPrecision(4)}</td><td>${run.extinction.pred ?? '—'}</td></tr>`).join('')}
</tbody></table></section><h2>30·90·365일 무인 교란 실험</h2><section tabindex="0"><table><thead><tr><th>기후</th><th>교란</th><th>일차</th><th>생산자 kgC</th><th>초식</th><th>포식</th></tr></thead><tbody>
${seasonal.flatMap(run => run.checkpoints.map(item => `<tr><td>${run.climate}</td><td>${run.disturbed ? '유' : '무'}</td><td>${item.day}</td><td>${item.producerKgC.toPrecision(4)}</td><td>${item.herb.toPrecision(4)}</td><td>${item.pred.toPrecision(4)}</td></tr>`)).join('')}
</tbody></table></section></html>`);
console.log(JSON.stringify({
  f08SurvivalGate: passed, collapse,
  normal: normalVariants.map(({ series, ...run }) => run),
  seasonal: seasonal.map(({ series, ...run }) => run)
}));
assert.ok(passed, '90-day normal survival gate');
