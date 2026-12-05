import { postDay } from './ledger.mjs';
import { stepPlantCycle } from './plant-cycle.mjs';

// Synthetic rates. Intake and mortality are fractions of body carbon per day.
// Half-saturation densities use kgC per square metre.
export const animalRates = Object.freeze({
  herbivore: Object.freeze({ intake: 0.8, halfSaturation: 0.10, yield: 0.30, turnover: 0.025 }),
  predator: Object.freeze({ intake: 0.65, halfSaturation: 0.012, yield: 0.35, turnover: 0.035 })
});

const amounts = (carbonKg = 0, nitrogenKg = 0, phosphorusKg = 0) =>
  ({ waterKg: 0, carbonKg, nitrogenKg, phosphorusKg });

function feed(patch, day, consumer, food, body, prey, area, ratio, records, suppressFeeding = false) {
  const rates = animalRates[consumer];
  const density = prey.carbonKg / area;
  const demand = suppressFeeding ? 0 : body.carbonKg * rates.intake * density / (density + rates.halfSaturation);
  // Leave floating-point headroom when the prey stock is the binding limit.
  const fraction = prey.carbonKg > 0 ? Math.min(demand / prey.carbonKg, 1 - 8 * Number.EPSILON) : 0;
  const eaten = amounts(prey.carbonKg * fraction, prey.nitrogenKg * fraction, prey.phosphorusKg * fraction);
  const retainedC = Math.min(eaten.carbonKg * rates.yield,
    eaten.nitrogenKg / ratio.kgNPerKgC, eaten.phosphorusKg / ratio.kgPPerKgC);
  const retained = amounts(retainedC, Math.min(eaten.nitrogenKg, retainedC * ratio.kgNPerKgC),
    Math.min(eaten.phosphorusKg, retainedC * ratio.kgPPerKgC));
  const unusedC = eaten.carbonKg - retained.carbonKg;
  const respiration = unusedC * 0.55;
  const waste = amounts(unusedC - respiration,
    eaten.nitrogenKg - retained.nitrogenKg, eaten.phosphorusKg - retained.phosphorusKg);
  const add = (kind, source, destination, mass) => {
    if (Object.values(mass).some(value => value > 0)) {
      const process = consumer + '-' + kind;
      records.push({ day, id: patch + '/' + process, process, source, destination, amounts: mass });
    }
  };
  const consumerKey = patch + '/' + consumer;
  const preyKey = patch + '/' + food;
  const litterKey = patch + '/litter';
  add('growth', preyKey, consumerKey, retained);
  add('respiration', preyKey, 'atmosphere', amounts(respiration));
  add('waste', preyKey, litterKey, waste);

  const grown = amounts(body.carbonKg + retained.carbonKg, body.nitrogenKg + retained.nitrogenKg,
    body.phosphorusKg + retained.phosphorusKg);
  const carcass = amounts(grown.carbonKg * rates.turnover, grown.nitrogenKg * rates.turnover,
    grown.phosphorusKg * rates.turnover);
  add('carcass', consumerKey, litterKey, carcass);
  return {
    surviving: amounts(grown.carbonKg - carcass.carbonKg, grown.nitrogenKg - carcass.nitrogenKg,
      grown.phosphorusKg - carcass.phosphorusKg),
    diagnostics: { availableKgC: prey.carbonKg, demandKgC: demand, eatenKgC: eaten.carbonKg,
      retainedKgC: retained.carbonKg, respirationKgC: respiration, waste, carcass }
  };
}

export function stepFoodWeb(ledger, weatherByPatch, { suppressSenescence = false, suppressGrazing = false } = {}) {
  const plant = stepPlantCycle(ledger, weatherByPatch, { suppressSenescence });
  const day = plant.ledger.day;
  const records = [...plant.ledger.days.at(-1)];
  const { patchAreaM2, organicMassRatios, initialPoolsPerPatch } = ledger.config;
  if (!Number.isFinite(patchAreaM2) || patchAreaM2 <= 0) throw new Error('Invalid patch area');
  const diagnostics = {};
  for (const patch of Object.keys(initialPoolsPerPatch)) {
    const pool = name => plant.ledger.pools[patch + '/' + name];
    const herbivore = feed(patch, day, 'herbivore', 'plant', pool('herbivore'), pool('plant'),
      patchAreaM2, organicMassRatios.herbivore, records, suppressGrazing);
    const predator = feed(patch, day, 'predator', 'herbivore', pool('predator'), herbivore.surviving,
      patchAreaM2, organicMassRatios.predator, records);
    diagnostics[patch] = { ...plant.diagnostics[patch], herbivore: herbivore.diagnostics, predator: predator.diagnostics };
  }
  // Reapply the combined records from the original opening state as one day.
  return { ledger: postDay(ledger, records), diagnostics };
}
