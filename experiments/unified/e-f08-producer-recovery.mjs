import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createWorld, forcingFor, producerModels, stepWorld, totals } from './e-f08-foodweb.js';

const scenarios = ['normal', 'shade', 'hypoxia', 'starvation'];
const models = ['combined', ...producerModels];
const output = 'e-f08-producer-evidence';

function run(scenario, model, checkpoint = false) {
  let state = createWorld(scenario);
  const series = [];
  const extinction = { herb: null, pred: null };
  let firstDepletion = null;
  let maxLocalCarbonResidualKg = 0;
  for (let day = 1; day <= 90; day++) {
    const rows = [];
    state = stepWorld(state, forcingFor(state), model, rows);
    if (checkpoint && day === 45) state = JSON.parse(JSON.stringify(state));
    const summary = totals(state);
    for (const animal of Object.keys(extinction)) {
      if (summary[animal] === 0) extinction[animal] ??= day;
    }
    if (rows.every(row => row.producer.endKgC === 0)) firstDepletion ??= day;
    const producerKgC = rows.map(({ producer: p }) => {
      const residual = p.endKgC - (p.startKgC + p.productionKgC - p.senescenceKgC - p.grazedKgC + (p.dispersalNetKgC ?? 0));
      maxLocalCarbonResidualKg = Math.max(maxLocalCarbonResidualKg, Math.abs(residual));
      return p.endKgC;
    });
    assert.ok(Math.abs(rows.reduce((sum, row) => sum + (row.producer.dispersalNetKgC ?? 0), 0)) < 1e-12);
    series.push({ day, ...summary, producerKgC });
  }
  assert.ok(maxLocalCarbonResidualKg < 1e-10);
  return { scenario, model, extinction, firstDepletion, maxLocalCarbonResidualKg, final: series.at(-1), series };
}

const runs = scenarios.flatMap(scenario => models.map(model => run(scenario, model)));
for (const model of models) assert.deepEqual(run('normal', model, true), runs.find(r => r.scenario === 'normal' && r.model === model));
assert.deepEqual(runs[0].extinction, { herb: 24, pred: 31 });

const initial = createWorld('starvation');
initial.patches[0].producer = 10;
initial.initial = totals(initial);
const noFlux = forcingFor(initial).map(forcing => ({ ...forcing, tempFactor: 0 }));
const same = stepWorld(initial, noFlux, 'grazing');
const moved = stepWorld(initial, noFlux, 'producer-recovery');
assert.equal(initial.patches[1].producer, 0);
assert.equal(same.patches[1].producer, 0);
assert.ok(moved.patches[1].producer > 0);
assert.ok(moved.patches.slice(2).every(patch => patch.producer === 0));
for (const key of ['C', 'N', 'P', 'energyMJ']) assert.ok(Math.abs(totals(same)[key] - totals(moved)[key]) < 1e-12);
const positiveLight = forcingFor(createWorld());
const nextDay = [];
stepWorld(moved, positiveLight, 'producer-recovery', nextDay);
assert.ok(nextDay[1].producer.productionKgC > 0);
assert.ok(runs.filter(r => r.scenario === 'starvation').every(r => r.final.producerKgC.every(stock => stock === 0)));

const candidate = runs.find(r => r.scenario === 'normal' && r.model === 'producer-recovery');
const passed = candidate.final.herb > 0 && candidate.final.pred > 0;
const summary = runs.map(({ series, ...r }) => r);
await mkdir(output, { recursive: true });
await writeFile(`${output}/report.json`, JSON.stringify({
  scope: 'Synthetic comparison. Herbivore search area 5 m² per individual per day. Same-habitat producer transfer at 1% of biomass difference per day. No external producer input.',
  passed, summary, runs
}, null, 2));
await writeFile(`${output}/report.html`, `<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>F08 생산자 회복</title>
<style>body{font:16px system-ui;margin:1rem;color:#17252d}section{overflow:auto}table{border-collapse:collapse;white-space:nowrap}th,td{padding:.5rem;border-bottom:1px solid #cdd4d8;text-align:left}</style>
<h1>F08 생산자 회복 90일 대조 실험</h1><p>합성 환경의 코호트 기대값과 소멸일입니다.</p>
<section tabindex="0" aria-label="실험 결과"><table><thead><tr><th>조건</th><th>모델</th><th>90일 초식</th><th>90일 포식</th><th>초식 소멸일</th><th>포식 소멸일</th></tr></thead><tbody>
${summary.map(r => `<tr><td>${r.scenario}</td><td>${r.model}</td><td>${r.final.herb.toPrecision(4)}</td><td>${r.final.pred.toPrecision(4)}</td><td>${r.extinction.herb ?? '—'}</td><td>${r.extinction.pred ?? '—'}</td></tr>`).join('')}
</tbody></table></section></html>`);
console.log(JSON.stringify({ passed, summary }, null, 2));
assert.ok(passed, '90-day normal survival gate');
