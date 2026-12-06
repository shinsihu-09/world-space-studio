import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { openLedger, restoreLedger, saveLedger } from './ledger.mjs';
import { parseCarbonDiagnostic, stepWithF07Opening } from './f07-state-link.mjs';
import { harvestHerbAboveground } from './harvest.mjs';

const [inputPath, outputPath, option, fractionOption, composition, etPath, mesocosmMode, recoveryContrast, ...extraArgs] = process.argv.slice(2);
assert.ok(inputPath && outputPath, 'Usage: node innsbruck-rewetting.mjs STATION_GEOJSON OUTPUT_JSON [--start-at-target [HARVEST_FRACTION [--herb-only]] | --peak-recovery PEAK_INPUT_JSON [--carbon-budget | --gpp-limits | --without-grazing | --without-gpp-cap | --without-senescence | --reference-et-f07 ET_JSON | --reference-et-coupled ET_JSON [area | geometry | capacity | maintained [CARBON_EXCLUSIONS]]]]');
const peakRecovery = option === '--peak-recovery';
assert.ok(option === undefined || option === '--start-at-target' || peakRecovery, 'Unknown initialization option');
const harvestFraction = peakRecovery || fractionOption === undefined ? 0 : Number(fractionOption);
assert.ok(peakRecovery || fractionOption === undefined || (option === '--start-at-target' && fractionOption.trim()
  && Number.isFinite(harvestFraction) && harvestFraction >= 0 && harvestFraction <= 1),
'Invalid diagnostic harvest fraction');
const herbOnly = peakRecovery || composition === '--herb-only';
const budgetOptions = new Map([
  ['--carbon-budget', 'baseline'],
  ['--gpp-limits', 'baseline'],
  ['--reference-et-f07', 'baseline'],
  ['--reference-et-coupled', 'baseline'],
  ['--without-grazing', 'without-grazing'],
  ['--without-gpp-cap', 'without-gpp-cap'],
  ['--without-senescence', 'without-senescence'],
]);
const recordBudget = peakRecovery && budgetOptions.has(composition);
const diagnostic = recoveryContrast ?? (recordBudget ? budgetOptions.get(composition) : 'baseline');
const exclusions = parseCarbonDiagnostic(diagnostic);
const useReferenceEt = peakRecovery && ['--reference-et-f07', '--reference-et-coupled'].includes(composition);
const coupleReferenceEt = composition === '--reference-et-coupled';
assert.ok(recoveryContrast === undefined ||
  (useReferenceEt && coupleReferenceEt && ['capacity', 'maintained'].includes(mesocosmMode) &&
    exclusions.size > 0 && !exclusions.has('without-plant-respiration')),
'Combined recovery exclusions require capacity or maintained mode with coupled reference ET');
const traceGppLimits = useReferenceEt || (peakRecovery && composition === '--gpp-limits');
assert.equal(Boolean(etPath), useReferenceEt, 'Reference ET modes require exactly one ET file');
assert.equal(extraArgs.length, 0, 'Unexpected extra arguments');
assert.ok(mesocosmMode === undefined || (useReferenceEt && coupleReferenceEt &&
  ['area', 'geometry', 'capacity', 'maintained'].includes(mesocosmMode)),
'Mesocosm modes require coupled reference ET');
assert.ok(composition === undefined || recordBudget || (!peakRecovery && herbOnly), 'Unknown plant composition or diagnostic');

function validatePeakInput(data) {
  const keys = (object, expected) => assert.deepEqual(Object.keys(object).sort(), [...expected].sort());
  const permitted = ['asOf', 'community', 'carbonFraction', 'assumedShootResidualPerHarvest', 'conditions'];
  if (Object.hasOwn(data, 'herbSlaScale')) {
    permitted.push('herbSlaScale');
    assert.ok(Number.isFinite(data.herbSlaScale) && data.herbSlaScale >= 0.25 && data.herbSlaScale <= 4,
      'Invalid herb leaf area scale');
  }
  keys(data, permitted);
  assert.equal(data.asOf, '2021-08-03');
  assert.ok(['fast', 'slow'].includes(data.community), 'Invalid peak community');
  assert.ok(data.carbonFraction > 0 && data.carbonFraction <= 1 && typeof data.carbonFraction === 'number');
  assert.ok(Number.isFinite(data.assumedShootResidualPerHarvest) && data.assumedShootResidualPerHarvest > 0);
  keys(data.conditions, ['control', 'drought']);
  for (const state of Object.values(data.conditions)) {
    keys(state, ['potCount', 'harvestedShootGPerM2', 'rootGPerM2', 'assumedSoilWaterKgPerM2']);
    assert.equal(state.potCount, 5, 'Expected five peak pots per condition');
    assert.ok(Number.isFinite(state.harvestedShootGPerM2) && state.harvestedShootGPerM2 > 0);
    assert.ok(Number.isFinite(state.rootGPerM2) && state.rootGPerM2 > 0);
    assert.ok(Number.isFinite(state.assumedSoilWaterKgPerM2) && state.assumedSoilWaterKgPerM2 >= 0);
  }
  return data;
}

assert.ok(!peakRecovery || fractionOption, 'Missing peak input JSON');
const peakInput = peakRecovery ? validatePeakInput(JSON.parse(await readFile(fractionOption, 'utf8'))) : null;
const harvestDate = '2021-08-03';
const config = JSON.parse(await readFile(new URL('./trial-config.json', import.meta.url), 'utf8'));
const raw = JSON.parse(await readFile(inputPath, 'utf8'));
assert.equal(raw.features.length, 1);
const { station, parameters } = raw.features[0].properties;
assert.equal(Number(station), 11803, 'Expected Innsbruck Universität station');
const keys = { rr: 'mm', tl_mittel: '°C', cglo_j: 'J/cm²' };
for (const [key, unit] of Object.entries(keys)) {
  assert.equal(parameters[key].unit, unit);
  assert.equal(parameters[key].data.length, raw.timestamps.length);
  const flags = parameters[key + '_flag'].data;
  assert.equal(flags.length, raw.timestamps.length);
  assert.ok(flags.every(flag => flag === 20), 'Unexpected station quality code');
}
assert.equal(raw.timestamps.length, 79);
const start = Date.UTC(2021, 6, 6);
const weather = raw.timestamps.map((timestamp, i) => {
  assert.equal(Date.parse(timestamp), start + i * 86_400_000, 'Noncontiguous station dates');
  const [rain, temperatureC, radiation] = Object.keys(keys).map(key => parameters[key].data[i]);
  assert.ok([rain, temperatureC, radiation].every(Number.isFinite), 'Missing station weather');
  assert.ok((rain === -1 || rain >= 0) && radiation >= 0, 'Invalid station weather');
  return { date: timestamp.slice(0, 10), stationRainMm: rain === -1 ? 0 : rain,
    temperatureC, lightMJPerM2: radiation / 100 };
});

const f05 = new URL('../f05-soil.js', import.meta.url).href;
const f07 = new URL('../e-f07-bgc.js', import.meta.url).href;
const engine = new URL('../../../preview/engine/', import.meta.url);
const hooks = registerHooks({ resolve(specifier, context, next) {
  if ([f05, f07].includes(context.parentURL) && specifier !== './f04-column.js' && specifier.startsWith('.')) {
    return next(new URL(specifier, engine).href, context);
  }
  return next(specifier, context);
} });
let simulateSoil, probeColumn, herbProfile;
try {
  ({ simulateSoil } = await import(f05));
  const bgc = await import(f07);
  probeColumn = bgc.probeBGCOpening;
  herbProfile = bgc.TYPES.find(type => type.id === 'herb');
} finally { hooks.deregister(); }

const previousCapacityMm = config.soilWaterCapacityKgPerPatch / config.patchAreaM2;
let depthM = 0.3;
let mesocosm;
if (mesocosmMode) {
  // 2020 container dimensions and water content are transferred to the 2021 run as sensitivities.
  const diameterM = 0.21, containerHeightM = 0.25, nominalVolumeM3 = 0.007;
  const drySoilKg = 5 + 0.78;
  const wetBasisWaterFractionAt80PercentFieldCapacity = 0.266;
  const areaM2 = Math.PI * (diameterM / 2) ** 2;
  const estimatedFieldCapacityKg = drySoilKg *
    (wetBasisWaterFractionAt80PercentFieldCapacity / (1 - wetBasisWaterFractionAt80PercentFieldCapacity)) / 0.8;
  const filledDepthM = Math.min(containerHeightM, nominalVolumeM3 / areaM2);
  const transferCapacity = ['capacity', 'maintained'].includes(mesocosmMode);
  const areaRatio = areaM2 / config.patchAreaM2;
  depthM = mesocosmMode === 'area' ? depthM : filledDepthM;
  config.patchAreaM2 = areaM2;
  config.soilWaterCapacityKgPerPatch = transferCapacity ? estimatedFieldCapacityKg : previousCapacityMm * areaM2;
  for (const pools of Object.values(config.initialPoolsPerPatch)) {
    for (const key of Object.keys(pools)) pools[key] *= areaRatio;
  }
  mesocosm = {
    mode: mesocosmMode, diameterM, containerHeightM, nominalVolumeM3, drySoilKg,
    wetBasisWaterFractionAt80PercentFieldCapacity, areaM2, depthM, filledDepthM, estimatedFieldCapacityKg,
    modeledCapacityMm: config.soilWaterCapacityKgPerPatch / areaM2,
    postRewettingIrrigation: mesocosmMode === 'maintained' ? 'assumed-weekday-top-up-after-accounting-for-rain' : 'none',
  };
}
const targetKg = 0.8 * config.soilWaterCapacityKgPerPatch;
const startAtTarget = option === '--start-at-target';
const patches = Object.keys(config.initialPoolsPerPatch);
const firstDate = peakRecovery ? '2021-08-04' : startAtTarget ? '2021-07-13' : weather[0].date;
const forcing = weather.filter(day => day.date >= firstDate);
const referenceEt = useReferenceEt ? JSON.parse(await readFile(etPath, 'utf8')) : null;
if (referenceEt) {
  assert.equal(referenceEt.utc_offset_seconds, 0);
  assert.equal(referenceEt.daily_units.et0_fao_evapotranspiration, 'mm');
  assert.deepEqual(referenceEt.daily.time, forcing.map(day => day.date));
  const values = referenceEt.daily.et0_fao_evapotranspiration;
  assert.equal(values.length, forcing.length);
  assert.ok(values.every(value => Number.isFinite(value) && value >= 0), 'Incomplete reference ET series');
}

if (startAtTarget) {
  for (const pools of Object.values(config.initialPoolsPerPatch)) pools.soilWaterKg = targetKg;
}
const sum = values => values.reduce((total, value) => total + value, 0);
const area = config.patchAreaM2;
const covered = date => date >= '2021-07-13' && date < '2021-08-04';
const rewettingDaysLeft = { '2021-08-04': 3, '2021-08-05': 2, '2021-08-06': 1 };

function waterInput(ledger, patch, day, scenario) {
  const topUp = Math.max(0, targetKg - ledger.pools[patch + '/soilWater'].waterKg);
  if (covered(day.date)) return { stationRainKg: 0, assumedIrrigationKg: scenario === 'drought' ? 0 : topUp };
  const daysLeft = rewettingDaysLeft[day.date];
  if (daysLeft) return { stationRainKg: 0, assumedIrrigationKg: topUp / (scenario === 'drought' ? daysLeft : 1) };
  const stationRainKg = day.stationRainMm * area;
  const weekday = new Date(day.date).getUTCDay();
  const maintained = mesocosmMode === 'maintained' && weekday >= 1 && weekday <= 5;
  return { stationRainKg, assumedIrrigationKg: maintained ? Math.max(0, topUp - stationRainKg) : 0 };
}

function projectPlant(ledger, patch, tissues) {
  const carbon = tissues.C;
  const totalTissuesKgM2 = sum(Object.values(carbon));
  const plantKgC = ledger.pools[patch + '/plant'].carbonKg;
  assert.ok(totalTissuesKgM2 > 0 || plantKgC === 0, 'Cannot allocate positive plant stock');
  const portion = names => plantKgC === 0 ? 0 : plantKgC *
    (sum(names.map(name => carbon[name])) / totalTissuesKgM2);
  const herbAbovegroundKgC = portion(['herb_leaf','herb_stem']);
  const woodyAbovegroundKgC = portion(['woody_leaf','woody_stem']);
  const rootsKgC = portion(['herb_root','woody_root']);
  assert.ok(Math.abs(herbAbovegroundKgC + woodyAbovegroundKgC + rootsKgC - plantKgC) < 1e-12);
  return { plantKgC, herbAbovegroundKgC, woodyAbovegroundKgC, rootsKgC };
}

function herbOpening(ledger, shootFraction) {
  const organs = ['leaf', 'root', 'stem'];
  const referenceTotal = sum(herbProfile.initial);
  const [leaf, , stem] = herbProfile.initial;
  const shares = shootFraction === undefined ?
    herbProfile.initial.map(value => value / referenceTotal) :
    [shootFraction * leaf / (leaf + stem), 1 - shootFraction, shootFraction * stem / (leaf + stem)];
  return {
    day: ledger.day,
    patches: Object.fromEntries(patches.map(patch => {
      const stock = ledger.pools[patch + '/plant'];
      const elements = { C: stock.carbonKg, N: stock.nitrogenKg, P: stock.phosphorusKg };
      return [patch, Object.fromEntries(Object.entries(elements).map(([symbol, amount]) => {
        const total = amount / area;
        const fractions = organs.map((organ, i) => ['herb_' + organ, total * shares[i]]);
        assert.ok(Math.abs(sum(fractions.map(([, value]) => value)) * area - amount) < 1e-12);
        return [symbol, Object.fromEntries([...fractions, ...organs.map(organ => ['woody_' + organ, 0])])];
      }))];
    }))
  };
}

const carbonFlows = {
  photosynthesis: 'productionKgC',
  'plant-respiration': 'respirationKgC',
  senescence: 'senescenceKgC',
  'herbivore-growth': 'grazingKgC',
  'herbivore-respiration': 'grazingKgC',
  'herbivore-waste': 'grazingKgC'
};
const flowFields = [...new Set(Object.values(carbonFlows))];
const emptyCarbonFlows = () => Object.fromEntries(flowFields.map(field => [field, 0]));
const carbonNet = flows =>
  flows.productionKgC - flows.respirationKgC - flows.senescenceKgC - flows.grazingKgC;

function plantCarbonBudget(before, after, patch) {
  const stock = patch + '/plant';
  const openingKgC = before.pools[stock].carbonKg;
  const closingKgC = after.pools[stock].carbonKg;
  const flows = emptyCarbonFlows();
  for (const record of after.days.at(-1)) {
    if (record.source !== stock && record.destination !== stock) continue;
    if (record.amounts.carbonKg === 0) continue;
    const field = carbonFlows[record.process];
    assert.ok(Object.hasOwn(flows, field), 'Unclassified plant carbon movement: ' + record.process);
    assert.equal(record.destination === stock, field === 'productionKgC');
    flows[field] += record.amounts.carbonKg;
  }
  const residualKgC = closingKgC - openingKgC - carbonNet(flows);
  assert.ok(Math.abs(residualKgC) < 1e-10, 'Daily plant carbon budget mismatch');
  if (exclusions.has('without-grazing')) assert.equal(flows.grazingKgC, 0);
  if (exclusions.has('without-senescence')) assert.equal(flows.senescenceKgC, 0);
  return { openingKgC, closingKgC, ...flows, residualKgC };
}

function run(scenario) {
  const scenarioConfig = peakRecovery ? structuredClone(config) : config;
  let shootFraction;
  if (peakRecovery) {
    const state = peakInput.conditions[scenario];
    const shoot = state.harvestedShootGPerM2 * peakInput.assumedShootResidualPerHarvest;
    const root = state.rootGPerM2;
    shootFraction = shoot / (shoot + root);
    for (const pools of Object.values(scenarioConfig.initialPoolsPerPatch)) {
      pools.plantKgC = (shoot + root) * peakInput.carbonFraction * area / 1000;
      pools.soilWaterKg = state.assumedSoilWaterKgPerM2 * area;
      if (mesocosm) pools.soilWaterKg *= mesocosm.modeledCapacityMm / previousCapacityMm;
    }
  }
  let ledger = openLedger(scenarioConfig, scenario);
  let tissueState = herbOnly ? herbOpening(ledger, shootFraction) : undefined;
  const opening = peakRecovery ? patches.map(patch => ({
    patch, ...projectPlant(ledger, patch, tissueState.patches[patch]),
    soilWaterKg: ledger.pools[patch + '/soilWater'].waterKg
  })) : null;
  const maxResidual = { waterKg: 0, carbonKg: 0, nitrogenKg: 0, phosphorusKg: 0 };
  const carbonTotals = recordBudget ? emptyCarbonFlows() : null;
  let maxDailyBudgetResidualKgC = 0;
  const advance = (state, inputs, previousTissues) =>
    stepWithF07Opening(state, inputs, simulateSoil, probeColumn, diagnostic, { carryTissues: true, previousTissues, collectLimitations: traceGppLimits, herbSlaScale: peakInput?.herbSlaScale });
  const rows = forcing.map((day, index) => {
    const referenceEtKgM2 = referenceEt?.daily.et0_fao_evapotranspiration[index];
    const applied = Object.fromEntries(patches.map(patch => [patch, waterInput(ledger, patch, day, scenario)]));
    const inputs = Object.fromEntries(patches.map(patch => [patch, {
      temperatureC: day.temperatureC, lightMJPerM2: day.lightMJPerM2, depthM, cover: 0.45,
      rainKg: applied[patch].stationRainKg + applied[patch].assumedIrrigationKg,
      referenceEtKgM2, coupleReferenceEt
    }]));
    const next = advance(ledger, inputs, tissueState);
    if (day.date === (peakRecovery ? '2021-08-07' : '2021-08-04')) {
      const resumed = restoreLedger(scenarioConfig, saveLedger(ledger));
      assert.deepEqual(resumed, ledger);
      assert.deepEqual(advance(resumed, inputs, structuredClone(tissueState)), next);
    }
    const clipped = day.date === harvestDate && harvestFraction > 0;
    const outcome = clipped ? harvestHerbAboveground(ledger, next, harvestFraction) : next;
    const byPatch = recordBudget ? Object.fromEntries(
      patches.map(patch => [patch, plantCarbonBudget(ledger, outcome.ledger, patch)])
    ) : null;
    if (byPatch) {
      for (const budget of Object.values(byPatch)) {
        for (const field of flowFields) carbonTotals[field] += budget[field];
        maxDailyBudgetResidualKgC = Math.max(maxDailyBudgetResidualKgC, Math.abs(budget.residualKgC));
      }
    }
    const gppLimits = traceGppLimits ? Object.fromEntries(patches.map(patch => {
      const { limitations, ledger: probeLedger } = next.references[patch];
      assert.equal(sum(Object.values(limitations.intervalsByLimit)), 1440);
      const { potentialKgCM2, actualKgCM2 } = limitations;
      assert.ok(Math.abs(actualKgCM2 - probeLedger.gppKgCM2) < 1e-12);
      assert.ok(actualKgCM2 <= potentialKgCM2 + 1e-12);
      if (!exclusions.has('without-gpp-cap')) {
        assert.ok(byPatch[patch].productionKgC <= actualKgCM2 * area + 1e-10);
      }
      return [patch, {
        ...limitations,
        rootZoneSaturation: next.columns[patch].rootZoneSaturation,
        incidentLightMJPerM2: day.lightMJPerM2,
      }];
    })) : null;
    if (coupleReferenceEt) {
      for (const patch of patches) {
        const et = sum(outcome.ledger.days.at(-1)
          .filter(row => row.source === patch + '/soilWater' && ['evaporation', 'transpiration'].includes(row.process))
          .map(row => row.amounts.waterKg));
        assert.ok(et <= referenceEtKgM2 * area + 1e-6, 'Ledger ET exceeds reference demand');
      }
    }
    ledger = outcome.ledger;
    tissueState = outcome.tissueState;
    for (const patch of patches) {
      if (herbOnly) {
        for (const element of Object.values(tissueState.patches[patch])) {
          assert.equal(element.woody_leaf + element.woody_root + element.woody_stem, 0);
        }
      }
      assert.equal(ledger.dailyBalance[patch].inbound.waterKg, inputs[patch].rainKg);
    }
    for (const book of [ledger.dailyBalance, ledger.cumulativeBalance]) {
      for (const { residual } of Object.values(book)) {
        for (const key of Object.keys(maxResidual)) maxResidual[key] = Math.max(maxResidual[key], Math.abs(residual[key]));
      }
    }
    const projections = patches.map(patch => projectPlant(ledger, patch, tissueState.patches[patch]));
    const harvestRecords = clipped ? ledger.days.at(-1).filter(record => record.process === 'harvest') : [];
    const harvest = clipped ? {
      preHarvestPlantKgC: sum(patches.map(patch => next.ledger.pools[patch + '/plant'].carbonKg)),
      preHarvestHerbAbovegroundKgC: sum(patches.map(patch =>
        projectPlant(next.ledger, patch, next.tissueState.patches[patch]).herbAbovegroundKgC)),
      exported: Object.fromEntries(['carbonKg', 'nitrogenKg', 'phosphorusKg'].map(element =>
        [element, sum(harvestRecords.map(record => record.amounts[element]))]))
    } : null;
    if (harvest) {
      assert.ok(Math.abs(harvest.exported.carbonKg -
        harvest.preHarvestHerbAbovegroundKgC * harvestFraction) < 1e-12);
      assert.ok(Math.abs(harvest.preHarvestHerbAbovegroundKgC - harvest.exported.carbonKg -
        sum(projections.map(result => result.herbAbovegroundKgC))) < 1e-12);
    }
    return {
      date: day.date,
      ...(useReferenceEt ? { referenceEtKgM2, evaporationKg: sum(Object.values(next.diagnostics).map(item => item.evaporationKg)),
        transpirationKg: sum(outcome.ledger.days.at(-1).filter(row => row.process === 'transpiration').map(row => row.amounts.waterKg)) } : {}),
      ...(harvest ? { harvest } : {}),
      ...(byPatch ? { plantCarbonByPatch: byPatch } : {}),
      ...(gppLimits ? { gppLimitsByPatch: gppLimits } : {}),
      stationRainMm: day.stationRainMm,
      appliedStationRainKg: sum(patches.map(patch => applied[patch].stationRainKg)),
      assumedIrrigationKg: sum(patches.map(patch => applied[patch].assumedIrrigationKg)),
      soilWaterKg: sum(patches.map(patch => ledger.pools[patch + '/soilWater'].waterKg)),
      ...Object.fromEntries(Object.keys(projections[0]).map(key => [key, sum(projections.map(result => result[key]))])),
    };
  });
  if (!recordBudget) return { scenario, ...(opening ? { opening } : {}), rows, maxResidual };
  const openingKgC = sum(opening.map(patch => patch.plantKgC));
  const closingKgC = rows.at(-1).plantKgC;
  const residualKgC = closingKgC - openingKgC - carbonNet(carbonTotals);
  assert.ok(Math.abs(residualKgC) < 1e-10, 'Cumulative plant carbon budget mismatch');
  const plantCarbonBudgetKg = { openingKgC, closingKgC, ...carbonTotals, residualKgC, maxDailyBudgetResidualKgC };
  return { scenario, opening, rows, maxResidual, plantCarbonBudgetKg };
}

const control = run('control'), drought = run('drought');
const dates = peakRecovery ? ['2021-08-06', '2021-09-22'] : ['2021-08-03', '2021-08-06', '2021-09-22'];
const comparison = dates.map(date => {
  const a = control.rows.find(row => row.date === date), b = drought.rows.find(row => row.date === date);
  assert.ok(a.herbAbovegroundKgC > 0 && a.plantKgC > 0);
  const beforeA = a.harvest?.preHarvestHerbAbovegroundKgC ?? a.herbAbovegroundKgC;
  const beforeB = b.harvest?.preHarvestHerbAbovegroundKgC ?? b.herbAbovegroundKgC;
  return { date, herbAbovegroundRatio: beforeB / beforeA,
    wholePlantRatio: (b.harvest?.preHarvestPlantKgC ?? b.plantKgC) / (a.harvest?.preHarvestPlantKgC ?? a.plantKgC) };
});
const report = { station: 11803, targetKgPerSyntheticPatch: targetKg, ...(peakRecovery ? { initialization: 'peak-observed-biomass', peakInput } : startAtTarget ? { initialization: 'target-at-shelter-start' } : {}), ...(harvestFraction > 0 ? { harvestFraction, harvestDate } : {}), ...(herbOnly ? { composition: 'herb-only' } : {}), ...(recordBudget ? { diagnostic } : {}), ...(useReferenceEt ? { etMode: composition.slice(2) } : {}), ...(mesocosm ? { mesocosm } : {}), weather, comparison, control, drought };
await writeFile(outputPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ comparison, controlResidual: control.maxResidual, droughtResidual: drought.maxResidual }));
