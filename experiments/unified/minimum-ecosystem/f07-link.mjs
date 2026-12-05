import { rates } from './plant-cycle.mjs';

export function prepareF07GrowthCeilings(config, dailyWeather, runColumn) {
  if (typeof runColumn !== 'function') throw new Error('Missing F07 solver');
  const area = config.patchAreaM2;
  if (!Number.isFinite(area) || area <= 0) throw new Error('Invalid patch area');
  if (!Array.isArray(dailyWeather) || dailyWeather.length < 1 || dailyWeather.length > 30) {
    throw new Error('Expected 1–30 F07 weather days');
  }
  const references = {};
  const inputs = dailyWeather.map(() => ({}));
  for (const patch of Object.keys(config.initialPoolsPerPatch)) {
    const weather = dailyWeather.map((day, index) => {
      const w = day?.[patch];
      if (!w || ![w.rainKg, w.lightMJPerM2, w.temperatureC].every(Number.isFinite) ||
          w.rainKg < 0 || w.lightMJPerM2 < 0) {
        throw new Error('Invalid F07 weather at ' + patch + '/' + (index + 1));
      }
      return {
        rainKgM2: w.rainKg / area, radiationMJPerM2: w.lightMJPerM2, temperatureC: w.temperatureC,
        evapDemandKgM2: rates.soilEvaporationKgPerMj * w.lightMJPerM2 / area
      };
    });
    const result = runColumn({
      capacityKgM2: config.soilWaterCapacityKgPerPatch / area, preset: 'wet', weather
    });
    if (result?.days?.length !== inputs.length) throw new Error('Incomplete F07 output');
    references[patch] = result;
    for (let i = 0; i < inputs.length; i++) {
      const { day, nppKgCM2, gppKgCM2 } = result.days[i];
      if (day !== i + 1 || !Number.isFinite(nppKgCM2) || !Number.isFinite(gppKgCM2) || gppKgCM2 < 0) throw new Error('Invalid F07 daily output');
      // Use gross carbon fixation as an upper bound; retain NPP as a diagnostic.
      inputs[i][patch] = { ...dailyWeather[i][patch], maxPlantGainKgC: gppKgCM2 * area };
    }
  }
  return { inputs, references };
}
