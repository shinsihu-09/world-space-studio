import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { openLedger, postDay, restoreLedger, saveLedger } from './ledger.mjs';
import { stepFoodWeb } from './food-web.mjs';

const output = process.argv[2];
if (!output) throw new Error('Usage: node food-web-trial.mjs OUTPUT_DIRECTORY');
const config = JSON.parse(await readFile(new URL('./trial-config.json', import.meta.url), 'utf8'));
const patches = Object.keys(config.initialPoolsPerPatch);
const groups = ['plant', 'herbivore', 'predator', 'decomposer'];
const foodPulseDay = 20;
const foodPulseFraction = 0.9;
const runs = [
  { name: 'control', days: 365, scenario: 'control' },
  { name: 'drought', days: 90, scenario: 'drought' },
  { name: 'foodPulse', days: 90, scenario: 'control' },
  { name: 'lowInitialPlants', days: 90, scenario: 'lowInitialPlants' },
  { name: 'noPredatorDiagnostic', days: 90, scenario: 'control' }
];

function stock(ledger, group, element = 'carbonKg') {
  return patches.reduce((sum, patch) => sum + ledger.pools[patch + '/' + group][element], 0);
}

function recordDay(opening, trial) {
  const next = stepFoodWeb(opening);
  if (trial.name !== 'foodPulse' || next.ledger.day !== foodPulseDay) return next;
  const { day, pools, days } = next.ledger;
  const pulse = patches.map(patch => {
    const source = patch + '/plant';
    const amounts = Object.fromEntries(Object.entries(pools[source]).map(([key, mass]) => [key, mass * foodPulseFraction]));
    return { day, id: patch + '/food-pulse', process: 'food-pulse', source, destination: patch + '/litter', amounts };
  });
  return { ...next, ledger: postDay(opening, [...days.at(-1), ...pulse]) };
}

function summarizeDay(ledger, diagnostics = {}) {
  const records = ledger.days.at(-1) ?? [];
  const flux = process => records.filter(item => item.process === process)
    .reduce((sum, item) => sum + item.amounts.carbonKg, 0);
  const sumDiag = key => Object.values(diagnostics).reduce((sum, item) => sum + item[key], 0);
  return {
    day: ledger.day,
    ...Object.fromEntries(groups.map(group => [group + 'KgC', stock(ledger, group)])),
    soilWaterKg: stock(ledger, 'soilWater', 'waterKg'),
    litterKgC: stock(ledger, 'litter'),
    productionKgC: sumDiag('growthKgC'),
    herbivoreIntakeKgC: Object.values(diagnostics).reduce((sum, item) => sum + item.herbivore.eatenKgC, 0),
    herbivoreGainKgC: flux('herbivore-growth'),
    predationKgC: Object.values(diagnostics).reduce((sum, item) => sum + item.predator.eatenKgC, 0),
    herbivoreCarcassKgC: flux('herbivore-carcass'),
    predatorGainKgC: flux('predator-growth'),
    predatorCarcassKgC: flux('predator-carcass'),
    foodPulseKgC: flux('food-pulse'),
    returnedKgN: sumDiag('returnedKgN'),
    returnedKgP: sumDiag('returnedKgP'),
    exactZero: groups.filter(group => stock(ledger, group) === 0)
  };
}

function run(trial) {
  const input = structuredClone(config);
  if (trial.name === 'noPredatorDiagnostic') {
    for (const initial of Object.values(input.initialPoolsPerPatch)) initial.predatorKgC = 0;
  }
  let ledger = openLedger(input, trial.scenario);
  const rows = [summarizeDay(ledger)];
  const recoveredDays = [];
  const maxResidualKg = { waterKg: 0, carbonKg: 0, nitrogenKg: 0, phosphorusKg: 0 };
  for (let day = 1; day <= trial.days; day++) {
    const next = recordDay(ledger, trial);
    ledger = next.ledger;
    rows.push(summarizeDay(ledger, next.diagnostics));
    for (const balance of [ledger.dailyBalance, ledger.cumulativeBalance]) {
      for (const { residual } of Object.values(balance)) {
        for (const key of Object.keys(maxResidualKg)) {
          maxResidualKg[key] = Math.max(maxResidualKg[key], Math.abs(residual[key]));
        }
      }
    }
    if (day === 30 || day === 90) {
      assert.deepEqual(restoreLedger(input, saveLedger(ledger)), ledger);
      recoveredDays.push(day);
    }
  }
  const through90 = rows.slice(0, 91);
  const sum = field => through90.reduce((total, row) => total + row[field], 0);
  const herbivoreBudget90 = {
    openingKgC: rows[0].herbivoreKgC,
    growthKgC: sum('herbivoreGainKgC'),
    predationKgC: sum('predationKgC'),
    carcassKgC: sum('herbivoreCarcassKgC'),
    closingKgC: rows[90].herbivoreKgC
  };
  const b = herbivoreBudget90;
  assert.ok(Math.abs(b.closingKgC - (b.openingKgC + b.growthKgC - b.predationKgC - b.carcassKgC)) < 1e-10);
  const minimum = {}, firstExactZero = {}, firstBelowIndividualEquivalent = {};
  for (const group of groups) {
    const key = group + 'KgC';
    const row = rows.reduce((a, b) => a[key] <= b[key] ? a : b);
    minimum[group] = { day: row.day, kgC: row[key] };
    firstExactZero[group] = rows.find(item => item[key] === 0)?.day ?? null;
    const threshold = config.kgCPerIndividual[group];
    if (threshold !== undefined) {
      firstBelowIndividualEquivalent[group] = rows.find(item => item[key] < threshold)?.day ?? null;
    }
  }
  return { name: trial.name, rows, summary: { recoveredDays, maxResidualKg, herbivoreBudget90,
    return90KgN: sum('returnedKgN'), return90KgP: sum('returnedKgP'), minimum, firstExactZero,
    firstBelowIndividualEquivalent, day30: rows[30], day90: rows[90], final: rows.at(-1) } };
}

const results = runs.map(run);
const [control, drought, foodPulse, lowPlants, noPredator] = results;
assert.equal(control.rows.length, 366);
assert.ok(groups.every(group => control.rows[90][group + 'KgC'] > 0));
assert.ok(control.summary.return90KgN > 0 && control.summary.return90KgP > 0 &&
  control.summary.herbivoreBudget90.growthKgC > 0 && control.summary.herbivoreBudget90.predationKgC > 0);
assert.ok(drought.rows[60].soilWaterKg < control.rows[60].soilWaterKg);
assert.ok(foodPulse.rows[20].foodPulseKgC > 0 && foodPulse.rows[21].herbivoreIntakeKgC < control.rows[21].herbivoreIntakeKgC);
assert.ok(lowPlants.rows[0].plantKgC < control.rows[0].plantKgC);
assert.equal(noPredator.summary.herbivoreBudget90.predationKgC, 0);

await mkdir(output, { recursive: true });
await writeFile(join(output, 'food-web-trials.json'), JSON.stringify({
  forcing: config.forcing.source, foodPulse: { day: foodPulseDay, fraction: foodPulseFraction },
  kgCPerIndividual: config.kgCPerIndividual, results
}, null, 2) + '\n');
const fields = Object.keys(control.rows[0]).filter(field => field !== 'exactZero');
await writeFile(join(output, 'food-web-daily.csv'), ['scenario,' + fields.join(','),
  ...results.flatMap(result => result.rows.map(row => [result.name, ...fields.map(field => row[field])].join(',')))
].join('\n') + '\n');
console.log(JSON.stringify(Object.fromEntries(results.map(({ name, summary }) => [name, summary])), null, 2));
