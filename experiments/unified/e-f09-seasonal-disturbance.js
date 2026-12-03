import { cohortBodyKgC, contract, createWorld, stepWorld } from './e-f08-foodweb.js';

export const climates = Object.freeze({
  dry: Object.freeze({ rainMm: 1.2, seasonality: 0.78, heat: 1.25 }),
  temperate: Object.freeze({ rainMm: 3, seasonality: 0.42, heat: 1 }),
  wet: Object.freeze({ rainMm: 6, seasonality: 0.25, heat: 0.8 })
});

const capacityMm = 80;

export function startSeasonalWorld(climate, disturbances) {
  if (!Object.hasOwn(climates, climate) || typeof disturbances !== 'boolean') throw new Error('E_F09_INPUT');
  return {
    climate, disturbances, foodweb: createWorld(), soilMm: [45, 60], initialSoilMm: 105,
    water: { rainMm: 0, evaporationMm: 0, drainageMm: 0 },
    disturbance: { burnedKgC: 0, floodedKgC: 0, diseaseMortality: 0, droughtPatchDays: 0 }
  };
}

export function stepSeasonalWorld(previous, model = 'producer-recovery') {
  const next = structuredClone(previous);
  const { foodweb, water, soilMm, disturbance } = next;
  const climate = climates[next.climate];
  const day = foodweb.day + 1;
  const season = Math.sin(2 * Math.PI * (day - 90) / 365);
  const forcing = foodweb.patches.map(() => ({
    lightMJ: 21 + 7 * season,
    gasRate: 0.15,
    tempFactor: climate.heat * (0.95 + 0.22 * season)
  }));

  for (let i = 0; i < soilMm.length; i++) {
    const rain = climate.rainMm * (1 - climate.seasonality * season)
      + (next.disturbances && day === 170 ? 95 : 0);
    const available = soilMm[i] + rain;
    const drainage = Math.max(0, available - capacityMm);
    const retained = available - drainage;
    const evap = Math.min(retained, forcing[i].lightMJ * 0.13 * climate.heat);
    soilMm[i] = retained - evap;
    water.rainMm += rain;
    water.evaporationMm += evap;
    water.drainageMm += drainage;
    forcing[i].lightMJ *= Math.min(1, soilMm[i] / 25);
    if (soilMm[i] < 15) disturbance.droughtPatchDays++;

    const patch = foodweb.patches[i];
    if (next.disturbances && day === 170 && drainage > 0) {
      const flooded = patch.producer * Math.min(0.35, drainage / 200);
      patch.producer -= flooded;
      patch.detritus += flooded;
      disturbance.floodedKgC += flooded;
    }
    // Prescribed ignition on one patch; soil water constrains whether it burns.
    if (next.disturbances && day === 225 && i === 0 && soilMm[i] < 15) {
      const burned = patch.producer * 0.45;
      patch.producer -= burned;
      for (const [element, ratio] of Object.entries(contract.organicCNP)) patch.inorganic[element] += burned * ratio;
      foodweb.ledger.heatOutMJ += burned * contract.chemicalMJPerKgC;
      disturbance.burnedKgC += burned;
    }
  }

  // Prescribed animal mortality episode with transfer to detritus.
  if (next.disturbances && day === 195) {
    for (const patch of foodweb.patches) {
      for (const [kind, body] of Object.entries(cohortBodyKgC)) {
        const cohort = patch[kind];
        const dead = cohort.n * 0.15;
        const reserve = cohort.reserve * 0.15;
        cohort.n -= dead;
        cohort.reserve -= reserve;
        patch.detritus += dead * body + reserve;
        foodweb.ledger.death[kind] += dead;
        disturbance.diseaseMortality += dead;
      }
    }
  }
  const waterResidualMm = soilMm[0] + soilMm[1] - next.initialSoilMm
    - water.rainMm + water.evaporationMm + water.drainageMm;
  if (Math.abs(waterResidualMm) > 1e-8) throw new Error('E_F09_WATER_BALANCE');
  next.foodweb = stepWorld(foodweb, forcing, model);
  return { state: next, waterResidualMm };
}
