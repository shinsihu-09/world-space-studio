const elements = ['waterKg', 'carbonKg', 'nitrogenKg', 'phosphorusKg'];
const organic = ['plant', 'herbivore', 'predator', 'decomposer', 'litter'];
const external = ['atmosphere', 'drainage', 'harvest'];
const cases = ['control', 'drought', 'lowInitialPlants'];
const stock = (waterKg = 0, carbonKg = 0, nitrogenKg = 0, phosphorusKg = 0) =>
  ({ waterKg, carbonKg, nitrogenKg, phosphorusKg });
const validMass = value => Number.isFinite(value) && value >= 0;
const poolsFor = {
  waterKg: ['soilWater'],
  carbonKg: organic,
  nitrogenKg: [...organic, 'mineral'],
  phosphorusKg: [...organic, 'mineral']
};
const emptyAudit = () => ({ inbound: stock(), outbound: stock() });

export function openLedger(config, scenario = 'control') {
  if (config.version !== 1 || config.stepDays !== 1 || !cases.includes(scenario)) {
    throw new Error('Invalid ledger configuration or scenario');
  }
  const settings = structuredClone(config);
  const pools = {};
  for (const [patch, initial] of Object.entries(settings.initialPoolsPerPatch)) {
    pools[patch + '/soilWater'] = stock(initial.soilWaterKg);
    pools[patch + '/mineral'] = stock(0, 0, initial.mineralKgN, initial.mineralKgP);
    for (const pool of organic) {
      let carbon = initial[pool + 'KgC'];
      if (pool === 'plant' && scenario === 'lowInitialPlants') {
        carbon *= settings.scenarios.lowInitialPlants.plantMultiplier;
      }
      const ratio = settings.organicMassRatios[pool];
      const n = pool === 'litter' ? ratio.initialKgNPerKgC : ratio.kgNPerKgC;
      const p = pool === 'litter' ? ratio.initialKgPPerKgC : ratio.kgPPerKgC;
      pools[patch + '/' + pool] = stock(0, carbon, carbon * n, carbon * p);
    }
  }
  validatePools(settings, pools);
  return { config: settings, scenario, day: 0, opening: structuredClone(pools), pools, days: [] };
}

function validatePools(config, pools) {
  for (const [key, amounts] of Object.entries(pools)) {
    if (!elements.every(element => validMass(amounts[element]))) throw new Error('Invalid stock: ' + key);
    if (amounts.waterKg > config.soilWaterCapacityKgPerPatch) throw new Error('Soil capacity exceeded');
    const pool = key.split('/')[1];
    const ratio = config.organicMassRatios[pool];
    if (ratio && pool !== 'litter') {
      for (const [element, fraction] of [
        ['nitrogenKg', ratio.kgNPerKgC], ['phosphorusKg', ratio.kgPPerKgC]
      ]) {
        const expected = amounts.carbonKg * fraction;
        const limit = Math.max(config.residualTolerance[tolerances[element]],
          config.residualTolerance.relative * Math.max(expected, amounts[element]));
        if (!validMass(expected) || !validMass(limit) || Math.abs(amounts[element] - expected) > limit) {
          throw new Error('Organic mass ratio mismatch: ' + key);
        }
      }
    }
  }
}

function allowed(endpoint, element, isSource) {
  if (endpoint === 'atmosphere') return element === 'waterKg' || element === 'carbonKg';
  if (endpoint === 'harvest') return !isSource && element !== 'waterKg';
  if (endpoint === 'drainage') return !isSource && element === 'waterKg';
  return poolsFor[element].includes(endpoint.split('/')[1]);
}

function transfer(draft, record, day, seen, dayLog) {
  const { id, process, source, destination, amounts } = record;
  if (record.day !== day || typeof id !== 'string' || !id || seen.has(id) ||
      typeof process !== 'string' || !process || source === destination) {
    throw new Error('Invalid or duplicate transfer');
  }
  const from = Object.hasOwn(draft.pools, source);
  const to = Object.hasOwn(draft.pools, destination);
  if ((!from && !external.includes(source)) || (!to && !external.includes(destination)) || (!from && !to)) {
    throw new Error('Invalid endpoint');
  }
  if ((source === 'harvest' || destination === 'harvest') &&
      (destination !== 'harvest' || process !== 'harvest' || !source.endsWith('/plant'))) {
    throw new Error('Invalid harvest transfer');
  }
  if (from && to) {
    const a = source.split('/')[0];
    const b = destination.split('/')[0];
    if (a !== b && !draft.config.edges.some(edge => edge.includes(a) && edge.includes(b))) {
      throw new Error('Nonadjacent patches');
    }
  }
  if (!amounts || Object.keys(amounts).length !== elements.length ||
      !elements.every(element => Object.hasOwn(amounts, element) && validMass(amounts[element]))) {
    throw new Error('Invalid transfer amounts');
  }
  for (const element of elements) {
    const quantity = amounts[element];
    if (quantity === 0) continue;
    if (!allowed(source, element, true) || !allowed(destination, element, false)) {
      throw new Error('Invalid element for endpoint');
    }
    if (from && quantity > draft.pools[source][element]) throw new Error('Stock exceeded');
    if (from) draft.pools[source][element] -= quantity;
    if (to) draft.pools[destination][element] += quantity;
  }
  seen.add(id);
  dayLog.push({ day, id, process, source, destination, amounts: { ...amounts } });
}

const tolerances = {
  waterKg: 'waterAbsoluteKg', carbonKg: 'carbonAbsoluteKg',
  nitrogenKg: 'nitrogenAbsoluteKg', phosphorusKg: 'phosphorusAbsoluteKg'
};

function audit(config, before, after, days) {
  const keys = Object.keys(before);
  const groups = new Map(keys.map(key => [key, new Set([key])]));
  for (const patch of Object.keys(config.initialPoolsPerPatch)) {
    groups.set(patch, new Set(keys.filter(key => key.startsWith(patch + '/'))));
  }
  groups.set('world', new Set(keys));
  const results = {};
  for (const [group, endpoints] of groups) {
    const { inbound, outbound } = emptyAudit();
    for (const records of days) for (const record of records) {
      const from = endpoints.has(record.source);
      const to = endpoints.has(record.destination);
      if (from === to) continue;
      const target = to ? inbound : outbound;
      for (const element of elements) target[element] += record.amounts[element];
    }
    const residual = stock();
    for (const element of elements) {
      const sum = pools => [...endpoints].reduce((total, key) => total + pools[key][element], 0);
      const start = sum(before);
      const end = sum(after);
      const limit = Math.max(config.residualTolerance[tolerances[element]],
        config.residualTolerance.relative * Math.max(start, end, inbound[element], outbound[element]));
      residual[element] = end - start - inbound[element] + outbound[element];
      if (!validMass(limit) || !Number.isFinite(residual[element]) || Math.abs(residual[element]) > limit) {
        throw new Error('Balance exceeded: ' + group + '/' + element);
      }
    }
    results[group] = { inbound, outbound, residual };
  }
  return results;
}

export function postDay(ledger, records) {
  if (!Array.isArray(records)) throw new Error('Expected a list of transfers');
  const day = ledger.day + 1;
  const draft = { ...ledger, day, pools: structuredClone(ledger.pools) };
  const log = [];
  const seen = new Set();
  for (const record of records) transfer(draft, record, day, seen, log);
  validatePools(draft.config, draft.pools);
  draft.days = [...ledger.days, log];
  draft.dailyBalance = audit(draft.config, ledger.pools, draft.pools, [log]);
  draft.cumulativeBalance = audit(draft.config, draft.opening, draft.pools, draft.days);
  return draft;
}

export function saveLedger(ledger) {
  return JSON.stringify({ version: 1, config: ledger.config, scenario: ledger.scenario, days: ledger.days });
}

export function restoreLedger(config, saved) {
  const checkpoint = JSON.parse(saved);
  if (checkpoint.version !== 1 || !Array.isArray(checkpoint.days)) throw new Error('Invalid checkpoint');
  if (JSON.stringify(config) !== JSON.stringify(checkpoint.config)) throw new Error('Checkpoint configuration mismatch');
  return checkpoint.days.reduce(postDay, openLedger(config, checkpoint.scenario));
}
