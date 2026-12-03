import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { contract, createWorld, forcingFor, stepWorld, totals } from './e-f08-foodweb.js';

const output = 'e-f08-diagnosis-evidence';
const animals = ['herb', 'pred'];
const tolerance = 1e-8;
const cases = [
  ['normal', 'baseline', true],
  ['normal', 'combined', true],
  ['hypoxia', 'baseline', true],
  ['hypoxia', 'combined', true],
  ['normal', 'baseline', false],
  ['normal', 'combined', false]
];

function simulate(scenario, model, predatorsPresent) {
  let state = createWorld(scenario);
  if (!predatorsPresent) {
    for (const patch of state.patches) patch.pred = { n: 0, reserve: 0 };
    state.initial = totals(state);
  }
  const trace = [];
  const initial = totals(state);
  const extinctionDays = { herb: null, pred: null };
  let allProducerDepletedDay = null;
  const maxResidual = { producer: 0, herb: 0, pred: 0, oxygen: 0 };
  const check = (key, residual) => {
    maxResidual[key] = Math.max(maxResidual[key], Math.abs(residual));
    assert.ok(Math.abs(residual) < tolerance, `${key} residual ${residual}`);
  };
  const losses = { grazersPredated: 0, herbMaintenance: 0, predMaintenance: 0, herbFuelKgC: 0, predFuelKgC: 0 };
  for (let day = 1; day <= 90; day++) {
    const rows = [];
    const next = stepWorld(state, forcingFor(state), model, rows);
    assert.deepEqual(next, stepWorld(state, forcingFor(state), model));
    let oxygenFlux = 0;
    let gasFlux = 0;
    for (const row of rows) {
      const { producer: p, oxygen: o } = row;
      check('producer', p.endKgC - (p.startKgC + p.productionKgC - p.senescenceKgC - p.grazedKgC));
      if (o.startKg !== null) {
        check('oxygen', o.afterProductionKg - o.afterFirstExchangeKg - p.productionKgC * contract.oxygenKgPerKgC);
        oxygenFlux += o.afterProductionKg - o.beforeFinalExchangeKg;
        gasFlux += o.afterFirstExchangeKg - o.startKg + o.endKg - o.beforeFinalExchangeKg;
      }
      losses.grazersPredated += row.predation.count;
      for (const kind of animals) {
        const m = row.maintenance[kind];
        const predation = kind === 'herb' ? row.predation.count : 0;
        check(kind, m.endCount - (m.startCount + m.births - m.deaths - predation + m.migration));
        assert.ok(m.maintenanceDeaths <= m.deaths + tolerance);
        losses[kind + 'Maintenance'] += m.maintenanceDeaths;
        losses[kind + 'FuelKgC'] += m.fuelShortfallKgC;
      }
      trace.push({ day, ...row });
    }
    check('oxygen', gasFlux - (next.ledger.gasO2 - state.ledger.gasO2));
    check('oxygen', oxygenFlux - (next.ledger.aquaticRespiration - state.ledger.aquaticRespiration) * contract.oxygenKgPerKgC);
    if (rows.every(row => row.producer.endKgC === 0)) allProducerDepletedDay ??= day;
    state = next;
    const stock = totals(state);
    for (const kind of animals) {
      if (initial[kind] > 0 && stock[kind] === 0) extinctionDays[kind] ??= day;
    }
  }
  const final = totals(state);
  const finalAquatic = trace.filter(row => row.day === 90 && row.oxygen.startKg !== null);
  return { scenario, model, predatorsPresent, extinctionDays, allProducerDepletedDay, final, losses, maxResidual, finalAquatic, trace };
}

const runs = cases.map(args => simulate(...args));
assert.deepEqual(runs[0].extinctionDays, { herb: 19, pred: 29 });
assert.deepEqual(runs[1].extinctionDays, { herb: 24, pred: 31 });
assert.ok(runs.slice(4).every(run => run.final.pred === 0 && run.losses.grazersPredated === 0 && run.extinctionDays.pred === null));
const summary = runs.map(({ trace, ...run }) => run);
await mkdir(output, { recursive: true });
await writeFile(`${output}/report.json`, JSON.stringify({
  scope: 'Six synthetic patches, day 1–90. Counterfactual removes initial predator count and reserve only, then recomputes opening stock. All runs use existing dynamics.',
  summary, runs
}, null, 2));
const fmt = value => Number(value.toPrecision(5));
await writeFile(`${output}/report.html`, `<!doctype html><html lang="ko">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>F08 구획별 먹이망 진단</title><style>body{font:16px system-ui;margin:1rem;color:#17252d}section{overflow:auto}table{border-collapse:collapse;white-space:nowrap}th,td{padding:.5rem;border-bottom:1px solid #cdd4d8;text-align:left}</style>
<h1>F08 구획별 먹이망 90일 진단</h1><p>합성 조건입니다. 개체수와 사망은 코호트 기대값입니다.</p>
<section tabindex="0" aria-label="실험 결과"><table><thead><tr><th>조건</th><th>모델</th><th>포식자 투입</th><th>초식 생존</th><th>포식 생존</th><th>초식 포식 사망</th><th>초식 유지 대사 미충족 사망</th></tr></thead>
<tbody>${summary.map(run => `<tr><td>${run.scenario}</td><td>${run.model}</td><td>${run.predatorsPresent ? '유' : '무'}</td><td>${fmt(run.final.herb)}</td><td>${fmt(run.final.pred)}</td><td>${fmt(run.losses.grazersPredated)}</td><td>${fmt(run.losses.herbMaintenance)}</td></tr>`).join('')}</tbody></table></section></html>`);
console.log(JSON.stringify(summary, null, 2));
