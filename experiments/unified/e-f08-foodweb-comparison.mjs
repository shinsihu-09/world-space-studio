import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { comparisonModels, contract, createWorld, forcingFor, stepWorld, totals } from './e-f08-foodweb.js';

const output = 'e-f08-comparison-evidence';
const scenarios = ['normal', 'shade', 'hypoxia', 'starvation', 'low-density'];
const animals = ['herb', 'pred'];

function initialWorld(scenario) {
  const state = createWorld(scenario === 'low-density' ? 'normal' : scenario);
  if (scenario === 'low-density') {
    for (const patch of state.patches) {
      for (const animal of animals) {
        patch[animal].n *= 0.1;
        patch[animal].reserve *= 0.1;
      }
    }
    state.initial = totals(state);
  }
  return state;
}

function experiment(scenario, model, restoreCheckpoint = true) {
  let state = initialWorld(scenario);
  const schedule = Array.from({ length: 90 }, (_, day) => forcingFor({ ...state, day }));
  const initial = state.initial;
  const series = [];
  const maxima = {};
  const extinctionDay = { herb: null, pred: null };
  const shortfall = { fuel: 0, oxygen: 0 };

  for (const forcing of schedule) {
    const diagnostics = [];
    state = stepWorld(state, forcing, model, diagnostics);
    if (restoreCheckpoint && state.day === 45) state = JSON.parse(JSON.stringify(state));
    const stocks = totals(state);
    const ledger = state.ledger;
    const expected = {
      ...initial,
      energyMJ: initial.energyMJ + ledger.lightInMJ - ledger.heatOutMJ,
      O2: initial.O2 + ledger.gasO2 + contract.oxygenKgPerKgC * (ledger.aquaticProduction - ledger.aquaticRespiration),
      herb: initial.herb + ledger.birth.herb - ledger.death.herb - ledger.predated,
      pred: initial.pred + ledger.birth.pred - ledger.death.pred
    };

    for (const key of Object.keys(stocks)) {
      maxima[key] = Math.max(maxima[key] ?? 0, Math.abs(stocks[key] - expected[key]));
    }
    for (const animal of animals) {
      if (stocks[animal] === 0) extinctionDay[animal] ??= state.day;
    }
    for (const patch of diagnostics) {
      for (const maintenance of Object.values(patch.maintenance)) {
        shortfall.fuel += maintenance.fuelShortfallKgC;
        shortfall.oxygen += maintenance.oxygenShortfallKgC;
      }
    }
    series.push({
      day: state.day,
      stocks,
      predatedCumulative: ledger.predated,
      maxPredatedFraction: Math.max(...diagnostics.map(item => item.predatedFraction)),
      abundanceByPatch: Object.fromEntries(state.patches.map(patch => [patch.id, { herb: patch.herb.n, pred: patch.pred.n }])),
      oxygenMgL: state.patches.filter(patch => patch.oxygen !== null)
        .map(patch => patch.oxygen / patch.volumeM3 * 1000)
    });
  }
  return {
    scenario, model, initial, final: totals(state), extinctionDay, shortfall,
    maxResidual: maxima, maxOxygenMgL: Math.max(...series.flatMap(day => day.oxygenMgL)),
    survived: animals.every(animal => totals(state)[animal] > 0), series
  };
}

const runs = scenarios.flatMap(scenario => comparisonModels.map(model => experiment(scenario, model)));
for (const model of comparisonModels) {
  assert.deepEqual(experiment('normal', model, false), runs.find(run => run.scenario === 'normal' && run.model === model));
  const state = createWorld();
  const forcing = forcingFor(state);
  const saved = stepWorld(state, forcing, model);
  assert.deepEqual(stepWorld(saved, forcing, model), stepWorld(JSON.parse(JSON.stringify(saved)), forcing, model));
  assert.throws(() => stepWorld(state, [], model), /FORCING/);
}
const baseline = runs.find(run => run.scenario === 'normal' && run.model === 'baseline');
assert.deepEqual(baseline.extinctionDay, { herb: 19, pred: 29 });
const state = createWorld();
const forcing = forcingFor(state);
const unchanged = structuredClone(state);
assert.deepEqual(stepWorld(state, forcing), stepWorld(state, forcing, 'baseline'));
assert.deepEqual(state, unchanged);
assert.throws(() => stepWorld(state, forcing, 'invalid'), /MODEL/);
const invalidGeometry = structuredClone(state);
invalidGeometry.patches[0].areaM2 = 0;
assert.throws(() => stepWorld(invalidGeometry, forcing, 'encounter'), /AREA/);
for (const gasRate of [0, 1]) {
  const bounded = stepWorld(state, forcing.map(input => ({ ...input, gasRate })), 'oxygen');
  assert.ok(bounded.patches.every(patch => patch.oxygen === null || patch.oxygen >= 0));
}

const noBiologicalFlux = forcing.map(input => ({ ...input, lightMJ: 0, tempFactor: 0 }));
const oxygenFixture = createWorld();
oxygenFixture.patches[2].oxygen = 0.2;
oxygenFixture.initial = totals(oxygenFixture);
const oxygenStep = stepWorld(oxygenFixture, noBiologicalFlux, 'oxygen');
assert.ok(Math.abs(oxygenStep.patches[2].oxygen - 0.29) < 1e-12);
const hypoxia = runs.find(run => run.scenario === 'hypoxia' && run.model === 'combined');
for (const [patch, abundance] of Object.entries(hypoxia.series.at(-1).abundanceByPatch)) {
  if (!patch.startsWith('land-')) assert.equal(abundance.pred, 0);
}
assert.ok(stepWorld(state, forcing, 'encounter').ledger.predated < stepWorld(state, forcing).ledger.predated);

const summary = runs.map(({ series, ...run }) => run);
const candidate = summary.find(run => run.scenario === 'normal' && run.model === 'combined');
await mkdir(output, { recursive: true });
await writeFile(`${output}/report.json`, JSON.stringify({
  daysPerRun: 90, candidateSurvival: candidate.survived,
  scope: 'Synthetic sensitivity, six 100 m² patches. Search area 5 m² per predator per day. Fixed saturation 8 mg/L, same oxygen-limited respiration and synthetic meteorology. Fractional cohort abundances.',
  runs
}, null, 2));
const number = value => Number(value.toPrecision(5));
await writeFile(`${output}/report.html`, `<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>F08 먹이망 대조 실험</title>
<style>body{font:16px system-ui;margin:1rem;color:#17252d}main{max-width:960px;margin:auto}section{overflow:auto}table{border-collapse:collapse;white-space:nowrap}th,td{border-bottom:1px solid #cdd4d8;padding:.5rem;text-align:left}</style>
<main><h1>F08 먹이망 90일 대조 실험</h1>
<p>합성 환경 6구획의 연구 결과입니다. 개체수는 코호트 기대값이며 산소는 수중 구획의 기간 중 최댓값입니다.</p>
<section tabindex="0" aria-label="실험 결과 표"><table><thead><tr>
<th>환경 조건</th><th>모델</th><th>초식 개체수</th><th>포식 개체수</th><th>초식·포식 소멸일</th><th>최대 용존 산소 (mg/L)</th>
</tr></thead><tbody>${summary.map(run => `<tr><td>${run.scenario}</td><td>${run.model}</td>
<td>${number(run.final.herb)}</td><td>${number(run.final.pred)}</td>
<td>${run.extinctionDay.herb ?? '—'} / ${run.extinctionDay.pred ?? '—'}</td>
<td>${number(run.maxOxygenMgL)}</td></tr>`).join('')}</tbody></table></section></main></html>`);
console.log(JSON.stringify({ candidateSurvival: candidate.survived, runs: summary }));
assert.ok(candidate.survived, '90-day normal survival gate');
