import { openLedger, restoreLedger, saveLedger } from './ledger.mjs';
import { stepFoodWeb } from './food-web.mjs';

function check(condition, label) {
  if (!condition) throw new Error(label);
}

export function verifyFoodWeb(config) {
  const result = {};
  for (const scenario of ['control', 'drought', 'lowInitialPlants']) {
    let ledger = openLedger(config, scenario);
    let resumed = ledger;
    const maxResidualKg = { waterKg: 0, carbonKg: 0, nitrogenKg: 0, phosphorusKg: 0 };
    const totals = { grazedKgC: 0, huntedKgC: 0, returnedKgN: 0 };
    for (let day = 1; day <= config.runDays; day++) {
      const next = stepFoodWeb(ledger);
      ledger = next.ledger;
      resumed = stepFoodWeb(resumed).ledger;
      if (config.checkpointsDays.includes(day)) resumed = restoreLedger(config, saveLedger(resumed));
      check(JSON.stringify(ledger) === JSON.stringify(resumed), 'Replay mismatch on day ' + day);
      for (const { herbivore, predator, returnedKgN } of Object.values(next.diagnostics)) {
        for (const item of [herbivore, predator]) {
          check(item.eatenKgC <= item.availableKgC && item.eatenKgC <= item.demandKgC + 1e-12, 'Intake exceeds bound');
          check(Math.abs(item.eatenKgC - item.retainedKgC - item.respirationKgC - item.waste.carbonKg) < 1e-12,
            'Intake partition mismatch');
        }
        totals.grazedKgC += herbivore.eatenKgC;
        totals.huntedKgC += predator.eatenKgC;
        totals.returnedKgN += returnedKgN;
      }
      for (const balance of [ledger.dailyBalance, ledger.cumulativeBalance]) {
        for (const { residual } of Object.values(balance)) {
          for (const element of Object.keys(maxResidualKg)) {
            maxResidualKg[element] = Math.max(maxResidualKg[element], Math.abs(residual[element]));
          }
        }
      }
    }
    check(Object.values(totals).every(value => value > 0), 'Missing trophic transfer');
    check(ledger.cumulativeBalance.world.inbound.nitrogenKg === 0 &&
      ledger.cumulativeBalance.world.outbound.nitrogenKg === 0 &&
      ledger.cumulativeBalance.world.inbound.phosphorusKg === 0 &&
      ledger.cumulativeBalance.world.outbound.phosphorusKg === 0, 'Unexpected external nutrient transfer');
    const finalKgC = {};
    for (const [key, stock] of Object.entries(ledger.pools)) {
      const pool = key.split('/')[1];
      finalKgC[pool] = (finalKgC[pool] ?? 0) + stock.carbonKg;
    }
    result[scenario] = { ...totals, maxResidualKg, finalKgC };
  }

  const barren = JSON.parse(JSON.stringify(config));
  for (const patch of Object.values(barren.initialPoolsPerPatch)) patch.plantKgC = 0;
  const baseline = openLedger(barren);
  const before = JSON.stringify(baseline);
  const day = stepFoodWeb(baseline);
  check(day.diagnostics.A.herbivore.eatenKgC === 0, 'Consumption without food');
  check(day.diagnostics.A.herbivore.carcass.carbonKg > 0, 'Mortality missing from litter');
  check(JSON.stringify(baseline) === before, 'Opening ledger mutated');
  let rejected = false;
  try {
    stepFoodWeb(baseline, { B: { temperatureC: 20, lightMJPerM2: 15, rainKg: -1 } });
  } catch (error) {
    if (!error.message.includes('Invalid weather')) throw error;
    rejected = true;
  }
  check(rejected && JSON.stringify(baseline) === before, 'Invalid input did not roll back');
  const pressured = JSON.parse(JSON.stringify(config));
  pressured.initialPoolsPerPatch.A.plantKgC = 0.001;
  pressured.initialPoolsPerPatch.A.herbivoreKgC = 100;
  const cap = stepFoodWeb(openLedger(pressured)).diagnostics.A.herbivore;
  check(cap.demandKgC > cap.availableKgC && cap.eatenKgC / cap.availableKgC > 0.99999 &&
    cap.eatenKgC <= cap.availableKgC, 'Supply cap not reached');
  return result;
}
