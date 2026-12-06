import { rates } from './plant-cycle.mjs';
import { stepWithF05Probe } from './f05-link.mjs';

const diagnosticModes = new Set([
  'without-gpp-cap', 'without-plant-respiration', 'without-senescence', 'without-grazing'
]);

export function parseCarbonDiagnostic(diagnostic) {
  if (diagnostic === 'baseline') return new Set();
  const parts = typeof diagnostic === 'string' ? diagnostic.split('+') : [];
  const modes = new Set(parts);
  if (!parts.length || parts.length !== modes.size || parts.some(part => !diagnosticModes.has(part))) {
    throw new Error('Unknown or repeated carbon diagnostic');
  }
  return modes;
}

export function stepWithF07Opening(ledger, inputs, simulateSoil, probeColumn, diagnostic = 'baseline', { collectLimitations = false, carryTissues = false, previousTissues, herbSlaScale } = {}) {
  const exclusions = parseCarbonDiagnostic(diagnostic);
  if (typeof probeColumn !== 'function') throw new Error('Missing F07 opening-state solver');
  const area = ledger.config.patchAreaM2;
  if (carryTissues && ledger.day>0 && previousTissues===undefined) throw new Error('Missing tissue checkpoint');
  if (previousTissues !== undefined && (!carryTissues ||
      previousTissues.day !== ledger.day ||
      !Object.keys(ledger.config.initialPoolsPerPatch).every(p=>previousTissues.patches?.[p]))) {
    throw new Error('Invalid tissue checkpoint');
  }
  const references = {};
  const resolve = (patch, weather) => {
    const p = key => ledger.pools[patch + '/' + key];
    const organic = key => ({
      C: p(key).carbonKg / area, N: p(key).nitrogenKg / area, P: p(key).phosphorusKg / area
    });
    const result = probeColumn({
      collectLimitations, carryTissues, herbSlaScale, previousTissues: previousTissues?.patches[patch],
      capacityKgM2: ledger.config.soilWaterCapacityKgPerPatch / area,
      opening: {
        waterKgM2: p('soilWater').waterKg / area, plant: organic('plant'), litter: organic('litter'),
        mineral: { N: p('mineral').nitrogenKg / area, P: p('mineral').phosphorusKg / area }
      },
      weather: {
        rainKgM2: weather.rainKg / area, radiationMJPerM2: weather.lightMJPerM2,
        temperatureC: weather.temperatureC, rootZoneSaturation: weather.rootZoneSaturation,
        evapDemandKgM2: weather.referenceEtKgM2 ?? (rates.soilEvaporationKgPerMj * weather.lightMJPerM2 / area)
      }
    });
    references[patch] = result;
    const { gppKgCM2, autotrophicRespKgCM2 } = result.ledger;
    const maintenance = autotrophicRespKgCM2 - 0.25 * gppKgCM2;
    if (![gppKgCM2, autotrophicRespKgCM2, maintenance].every(Number.isFinite) ||
        gppKgCM2 < 0 || maintenance < -1e-12) throw new Error('Invalid F07 carbon exchange');
    if (weather.coupleReferenceEt) {
      const { evapKgM2, transpirationKgM2 } = result.ledger;
      if (![evapKgM2, transpirationKgM2].every(value => Number.isFinite(value) && value >= 0) ||
          evapKgM2 + transpirationKgM2 > weather.referenceEtKgM2 + 1e-8) throw new Error('Invalid F07 ET allocation');
    }
    return {
      ...(weather.coupleReferenceEt ? {
        maxEvaporationKg: result.ledger.evapKgM2 * area,
        maxTranspirationKg: result.ledger.transpirationKgM2 * area,
      } : {}),
      maxPlantGainKgC: exclusions.has('without-gpp-cap') ? undefined : gppKgCM2 * area,
      plantMaintenanceKgC: exclusions.has('without-plant-respiration') ? undefined : Math.max(0, maintenance) * area
    };
  };
  const outcome = stepWithF05Probe(ledger, inputs, simulateSoil, resolve, {
    suppressSenescence: exclusions.has('without-senescence'),
    suppressGrazing: exclusions.has('without-grazing')
  });
  return { ...outcome, references, ...(carryTissues ? { tissueState: {
    day: outcome.ledger.day,
    patches: Object.fromEntries(Object.entries(references).map(([patch,r])=>[patch,r.closingTissues]))
  } } : {}) };
}
