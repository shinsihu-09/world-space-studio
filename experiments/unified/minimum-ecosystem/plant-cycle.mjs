import { postDay } from './ledger.mjs';

// Illustrative rates for the synthetic trial. Carbon rates use kgC and days.
export const rates = Object.freeze({
  growthPerDay: 0.06, senescencePerDay: 0.012, soilEvaporationKgPerMj: 0.6,
  transpirationKgPerKgC: 95, litterDecayPerDay: 0.06,
  biomassTurnoverPerDay: 0.025, decomposerYield: 0.22
});

const unit = value => Math.max(0, Math.min(1, value));
const empty = () => ({ waterKg: 0, carbonKg: 0, nitrogenKg: 0, phosphorusKg: 0 });

export function syntheticWeather(day, scenario, config) {
  const phase = 2 * Math.PI * (day - 1) / 90;
  const drought = config.scenarios.drought;
  const dry = scenario === 'drought' && day >= drought.fromDay && day <= drought.throughDay;
  return {
    temperatureC: 18 + 4 * Math.sin(phase),
    lightMJPerM2: 15 + 3 * Math.sin(phase),
    rainKg: day % 4 === 0 ? 400 * (dry ? drought.rainMultiplier : 1) : 0
  };
}

export function stepPlantCycle(ledger, weatherByPatch) {
  const day = ledger.day + 1;
  const records = [];
  const diagnostics = {};
  const config = ledger.config;
  const capacity = config.soilWaterCapacityKgPerPatch;
  const ratios = config.organicMassRatios;

  for (const patch of Object.keys(config.initialPoolsPerPatch)) {
    const weather = weatherByPatch?.[patch] ?? syntheticWeather(day, ledger.scenario, config);
    const { temperatureC, lightMJPerM2, rainKg } = weather;
    if (![temperatureC, lightMJPerM2, rainKg].every(Number.isFinite) || lightMJPerM2 < 0 || rainKg < 0) {
      throw new Error('Invalid weather for ' + patch);
    }
    const key = pool => patch + '/' + pool;
    const add = (process, source, destination, amounts) => {
      if (Object.values(amounts).some(value => value > 0)) {
        records.push({ day, id: patch + '/' + process, process, source, destination,
          amounts: { ...empty(), ...amounts } });
      }
    };
    const soil = ledger.pools[key('soilWater')].waterKg;
    const plant = ledger.pools[key('plant')];
    const litter = ledger.pools[key('litter')];
    const mineral = ledger.pools[key('mineral')];
    const decomposer = ledger.pools[key('decomposer')];
    const infiltration = Math.min(rainKg, Math.max(0, capacity - soil));
    const runoff = Math.max(0, rainKg - infiltration);
    const wetSoil = soil + infiltration;
    const evaporation = Math.min(wetSoil, rates.soilEvaporationKgPerMj * lightMJPerM2 * unit(wetSoil / (capacity * 0.25)));
    const availableWater = wetSoil - evaporation;
    const moisture = unit(availableWater / (capacity * 0.55));
    const warmth = unit((temperatureC - 2) / 20);
    const light = unit(lightMJPerM2 / 15);

    add('rain', 'atmosphere', key('soilWater'), { waterKg: rainKg });
    add('drainage', key('soilWater'), 'drainage', { waterKg: runoff });
    add('evaporation', key('soilWater'), 'atmosphere', { waterKg: evaporation });

    const growth = Math.min(
      plant.carbonKg * rates.growthPerDay * light * warmth * moisture,
      availableWater / rates.transpirationKgPerKgC,
      mineral.nitrogenKg / ratios.plant.kgNPerKgC,
      mineral.phosphorusKg / ratios.plant.kgPPerKgC
    );
    add('transpiration', key('soilWater'), 'atmosphere', { waterKg: Math.min(availableWater, growth * rates.transpirationKgPerKgC) });
    add('photosynthesis', 'atmosphere', key('plant'), { carbonKg: growth });
    add('uptake', key('mineral'), key('plant'), {
      nitrogenKg: Math.min(mineral.nitrogenKg, growth * ratios.plant.kgNPerKgC),
      phosphorusKg: Math.min(mineral.phosphorusKg, growth * ratios.plant.kgPPerKgC)
    });
    const senescence = rates.senescencePerDay;
    add('senescence', key('plant'), key('litter'), {
      carbonKg: plant.carbonKg * senescence, nitrogenKg: plant.nitrogenKg * senescence,
      phosphorusKg: plant.phosphorusKg * senescence
    });

    const decay = rates.litterDecayPerDay * moisture * warmth * unit(decomposer.carbonKg / 0.4);
    const processedC = litter.carbonKg * decay;
    const processedN = litter.nitrogenKg * decay;
    const processedP = litter.phosphorusKg * decay;
    const assimilated = Math.min(processedC * rates.decomposerYield,
      processedN / ratios.decomposer.kgNPerKgC, processedP / ratios.decomposer.kgPPerKgC);
    const retainedN = Math.min(processedN, assimilated * ratios.decomposer.kgNPerKgC);
    const retainedP = Math.min(processedP, assimilated * ratios.decomposer.kgPPerKgC);
    add('assimilation', key('litter'), key('decomposer'), {
      carbonKg: assimilated, nitrogenKg: retainedN, phosphorusKg: retainedP
    });
    add('respiration', key('litter'), 'atmosphere', { carbonKg: processedC - assimilated });
    add('mineralization', key('litter'), key('mineral'), {
      nitrogenKg: processedN - retainedN, phosphorusKg: processedP - retainedP
    });
    const turnover = rates.biomassTurnoverPerDay;
    add('turnover', key('decomposer'), key('litter'), {
      carbonKg: decomposer.carbonKg * turnover, nitrogenKg: decomposer.nitrogenKg * turnover,
      phosphorusKg: decomposer.phosphorusKg * turnover
    });
    diagnostics[patch] = { rainKg, runoffKg: runoff, evaporationKg: evaporation,
      growthKgC: growth, processedKgC: processedC, returnedKgN: processedN - retainedN,
      returnedKgP: processedP - retainedP, moisture, warmth, light };
  }
  return { ledger: postDay(ledger, records), diagnostics };
}
