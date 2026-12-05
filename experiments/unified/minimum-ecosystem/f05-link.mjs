import { stepFoodWeb } from './food-web.mjs';
import { rates } from './plant-cycle.mjs';

const intervalsPerDay = 1440;
const rootWeights = [0.6, 0.3, 0.1];
const sum = values => values.reduce((a, b) => a + b, 0);

// A synthetic daily column probe, reset from the ecological ledger's opening
// soil inventory. The probe never owns or posts water to the ecological ledger.
export function stepWithF05Probe(ledger, inputs, simulateSoil, resolvePlantExchange, diagnosticOptions) {
  if (typeof simulateSoil !== 'function') throw new Error('Missing F05 soil solver');
  const area = ledger.config.patchAreaM2;
  if (!Number.isFinite(area) || area <= 0) throw new Error('Invalid patch area');
  const weather = {};
  const columns = {};
  for (const patch of Object.keys(ledger.config.initialPoolsPerPatch)) {
    const { rainKg, lightMJPerM2, temperatureC, depthM, cover, maxPlantGainKgC, referenceEtKgM2, coupleReferenceEt } = inputs?.[patch] ?? {};
    if (![rainKg, lightMJPerM2, temperatureC, depthM, cover].every(Number.isFinite) ||
        rainKg < 0 || lightMJPerM2 < 0 || depthM <= 0 || cover < 0 || cover > 1) {
      throw new Error('Incomplete or invalid F05 probe input for ' + patch);
    }
    if (referenceEtKgM2 !== undefined && (!Number.isFinite(referenceEtKgM2) || referenceEtKgM2 < 0)) {
      throw new Error('Invalid reference ET for ' + patch);
    }
    if (coupleReferenceEt && referenceEtKgM2 === undefined) throw new Error('Missing reference ET for ' + patch);
    const columnDemandMm = coupleReferenceEt ? referenceEtKgM2 : rates.soilEvaporationKgPerMj * lightMJPerM2 / area;
    // 1 mm equals 1 kg/m² at the water density used for this experiment.
    const forcing = Array.from({ length: intervalsPerDay }, () => ({
      rainMm: rainKg / area / intervalsPerDay,
      evapDemandMm: columnDemandMm / intervalsPerDay
    }));
    const result = simulateSoil({
      capacityMm: ledger.config.soilWaterCapacityKgPerPatch / area,
      initialSoilMm: ledger.pools[patch + '/soilWater'].waterKg / area,
      initialSurfaceMm: 0, depthM, cover, forcing
    });
    const saturation = result.series.at(-1).layerSaturation;
    const rootZoneSaturation = Math.max(0, Math.min(1, sum(saturation.map((value, index) => value * rootWeights[index]))));
    weather[patch] = { rainKg, lightMJPerM2, temperatureC, rootZoneSaturation, maxPlantGainKgC, referenceEtKgM2, coupleReferenceEt };
    columns[patch] = {
      rootZoneSaturation, initialStorageMm: result.initialStorageMm, finalStorageMm: result.finalStorageMm,
      waterResidualMm: result.residualMm, maxIntervalResidualMm: result.maxStepResidualMm,
      totalsMm: result.totals
    };
  }
  if (resolvePlantExchange !== undefined) {
    for (const patch of Object.keys(weather)) {
      Object.assign(weather[patch], resolvePlantExchange(patch, weather[patch]));
    }
  }
  return { ...stepFoodWeb(ledger, weather, diagnosticOptions), columns, source: 'F05 synthetic daily soil-column probe' };
}
