import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { openLedger, restoreLedger, saveLedger } from './ledger.mjs';
import { syntheticWeather } from './plant-cycle.mjs';
import { stepFoodWeb } from './food-web.mjs';
import { stepWithF05Probe } from './f05-link.mjs';
import { stepWithF07Opening } from './f07-state-link.mjs';
import { prepareF07GrowthCeilings } from './f07-link.mjs';

const f05 = new URL('../f05-soil.js', import.meta.url).href;
const f07 = new URL('../e-f07-bgc.js', import.meta.url).href;
const native = new URL('../../../preview/engine/', import.meta.url);
const hooks = registerHooks({ resolve(specifier, context, next) {
  if ([f05, f07].includes(context.parentURL) && specifier !== './f04-column.js' && specifier.startsWith('.')) {
    return next(new URL(specifier, native).href, context);
  }
  return next(specifier, context);
} });
let soil, bgc, openingProbe;
try {
  soil = (await import(f05)).simulateSoil;
  ({runBGCWithWeather:bgc, probeBGCOpening:openingProbe} = await import(f07));
} finally { hooks.deregister(); }

const config = JSON.parse(readFileSync(new URL('./trial-config.json', import.meta.url)));
const inputsFor = (scenario, days) => Array.from({length:days}, (_, i) =>
  Object.fromEntries(['A','B'].map(p => [p, { ...syntheticWeather(i+1, scenario, config), depthM:0.3,cover:0.45 }])));

test('F05/F07-linked scenarios retain separate budgets and replay', () => {
  for (const scenario of ['control','drought']) {
    const original = inputsFor(scenario, 30);
    const { inputs, references } = prepareF07GrowthCeilings(config, original, bgc);
    let linked = openLedger(config, scenario);
    let control = linked;
    let refUptakeN = 0, refUptakeP = 0, positiveReferenceDays = 0, negativeNppDays = 0, growth = 0, baseGrowth = 0;
    for (let i=0; i<inputs.length; i++) {
      const next = stepWithF05Probe(linked, inputs[i], soil);
      const ref = stepWithF05Probe(control, original[i], soil);
      linked = next.ledger;
      control = ref.ledger;
      for (const p of ['A','B']) {
        const row = references[p].days[i];
        const cap = inputs[i][p].maxPlantGainKgC;
        assert.equal(cap, row.gppKgCM2 * config.patchAreaM2);
        assert.ok(next.diagnostics[p].growthKgC <= cap);
        assert.ok(Math.abs(row.rainKgM2 * config.patchAreaM2 - original[i][p].rainKg) < 1e-8);
        assert.equal(linked.dailyBalance[p].inbound.waterKg, original[i][p].rainKg);
        refUptakeN += row.nUptakeKgM2 * config.patchAreaM2;
        refUptakeP += row.pUptakeKgM2 * config.patchAreaM2;
        positiveReferenceDays += Number(cap > 0);
        negativeNppDays += Number(row.nppKgCM2 < 0);
        growth += next.diagnostics[p].growthKgC;
        baseGrowth += ref.diagnostics[p].growthKgC;
      }
      if (i===14) {
        const restored = restoreLedger(config, saveLedger(linked));
        assert.deepEqual(restored, linked);
        assert.deepEqual(stepWithF05Probe(restored, inputs[i+1], soil), stepWithF05Probe(linked, inputs[i+1], soil));
      }
    }
    const residual = linked.cumulativeBalance.world.residual;
    const f07Worst = Math.max(...Object.values(references).flatMap(x => Object.values(x.maxResiduals)));
    assert.ok(Object.values(residual).every(n => Math.abs(n)<1e-8) && f07Worst<1e-8);
    assert.ok(refUptakeN > 0 && refUptakeP > 0 && growth > 0 && growth < baseGrowth);
    for (const element of ['nitrogenKg','phosphorusKg']) {
      assert.equal(linked.cumulativeBalance.world.inbound[element], 0);
      assert.equal(linked.cumulativeBalance.world.outbound[element], 0);
    }
    console.log(JSON.stringify({scenario, days:linked.day, growth, baseGrowth, positiveReferenceDays, negativeNppDays, refUptakeN, refUptakeP, f07Worst, residual}));
  }
});

test('F07 forcing or daily output mismatches are rejected', () => {
  const daily = inputsFor('control',1);
  const before = structuredClone(daily);
  assert.throws(() => prepareF07GrowthCeilings(config,daily,()=>({days:[]})),/Incomplete/);
  assert.throws(() => prepareF07GrowthCeilings(config,daily,()=>({days:[{day:2,nppKgCM2:0}]})),/daily output/);
  assert.throws(() => prepareF07GrowthCeilings(config,[{A:daily[0].A}],bgc),/B\/1/);
  const opening = openLedger(config);
  assert.throws(() => stepFoodWeb(opening,{A:{...daily[0].A,maxPlantGainKgC:-1}}),/plant gain/);
  assert.deepEqual(daily,before);
  assert.equal(opening.day,0);
});

test('shared opening stocks and F05 water signal preserve the drought response', () => {
  const results = {};
  for (const scenario of ['control','drought']) {
    const inputs = inputsFor(scenario, 30);
    let ledger = openLedger(config, scenario);
    let gross = 0, respiration = 0, droughtGross = 0, residual = 0;
    for (const [i, input] of inputs.entries()) {
      const before = ledger;
      const next = stepWithF07Opening(before, input, soil, openingProbe);
      ledger = next.ledger;
      for (const patch of ['A','B']) {
        const { growthKgC, plantRespirationKgC } = next.diagnostics[patch];
        assert.equal(ledger.dailyBalance[patch].inbound.waterKg, input[patch].rainKg);
        assert.equal(next.references[patch].initial.water,
          before.pools[patch+'/soilWater'].waterKg/config.patchAreaM2);
        assert.ok(growthKgC <= next.references[patch].ledger.gppKgCM2*config.patchAreaM2);
        assert.ok(ledger.days.at(-1).some(r=>r.id===patch+'/plant-respiration' &&
          r.amounts.carbonKg===plantRespirationKgC));
        gross += growthKgC;
        respiration += plantRespirationKgC;
        if (i>=20) droughtGross += growthKgC;
      }
      residual = Math.max(residual,...Object.values(ledger.cumulativeBalance.world.residual).map(Math.abs));
      if (i===14) {
        const replay = restoreLedger(config,saveLedger(ledger));
        assert.deepEqual(stepWithF07Opening(replay,inputs[i+1],soil,openingProbe),
          stepWithF07Opening(ledger,inputs[i+1],soil,openingProbe));
      }
    }
    results[scenario] = {gross,respiration,netBeforeSenescenceAndGrazing:gross-respiration,droughtGross,residual};
  }
  console.log('F07_OPENING_RESULT',JSON.stringify(results));
  assert.ok(results.drought.droughtGross < results.control.droughtGross);
  assert.ok(results.control.respiration > 0 && results.drought.respiration > 0);
});

test('limitation tracing preserves the ledger and responds to an isolated demand change', () => {
  const args = {
    capacityKgM2: 25,
    opening: { waterKgM2: 12, plant: { C:.12,N:.0036,P:.00036 },
      litter: { C:.02,N:.0008,P:.00008 }, mineral: { N:.004,P:.0008 } },
    weather: { rainKgM2:0,radiationMJPerM2:15,temperatureC:18,rootZoneSaturation:.4,evapDemandKgM2:.09 }
  };
  const original = openingProbe(args);
  const { limitations, ...traced } = openingProbe({ ...args, collectLimitations:true });
  assert.deepEqual(traced, original);
  assert.equal(Object.values(limitations.intervalsByLimit).reduce((a,b)=>a+b,0),1440);
  assert.ok(Math.abs(limitations.actualKgCM2-original.ledger.gppKgCM2)<1e-12);
  assert.equal(limitations.intervalsByLimit.evapDemand,1440);
  const { sensitivity } = limitations;
  assert.deepEqual(Object.keys(sensitivity),['leafArea','absorbedLight','lightUseEfficiency','moisture','temperature']);
  assert.ok(Math.abs(sensitivity.lightUseEfficiency.potentialKgCM2 / limitations.potentialKgCM2 - 1.25)<1e-12);
  assert.ok(sensitivity.leafArea.potentialKgCM2 < sensitivity.absorbedLight.potentialKgCM2);
  for(const result of Object.values(sensitivity)){
    assert.ok(result.potentialKgCM2 >= limitations.potentialKgCM2);
    assert.ok(result.actualKgCM2 <= result.potentialKgCM2);
    assert.ok(result.actualKgCM2 + 1e-12 >= limitations.actualKgCM2);
  }
  const doubled = openingProbe({ ...args, collectLimitations:true,
    weather:{...args.weather,evapDemandKgM2:2*args.weather.evapDemandKgM2} });
  assert.ok(doubled.ledger.gppKgCM2>original.ledger.gppKgCM2);
  const dark = openingProbe({ ...args, collectLimitations:true,
    weather:{...args.weather,radiationMJPerM2:0} });
  assert.equal(dark.limitations.intervalsByLimit.noPotential,1440);
  assert.equal(dark.ledger.gppKgCM2,0);
  assert.ok(Object.values(dark.limitations.sensitivity).every(result=>result.actualKgCM2===0));
  console.log('F07_DEMAND_PULSE',JSON.stringify({ base:original.ledger.gppKgCM2, doubled:doubled.ledger.gppKgCM2,
    dailyDemandKgM2:args.weather.evapDemandKgM2, unconstrainedNeedKgM2:limitations.unconstrainedWaterNeedKgM2 }));
});

test('tissue checkpoint retains composition without creating opening mass', () => {
  const [day1,day2]=inputsFor('control',2);
  const first=stepWithF07Opening(openLedger(config),day1,soil,openingProbe,'baseline',{carryTissues:true});
  assert.throws(()=>stepWithF07Opening(first.ledger,day2,soil,openingProbe,'baseline',{carryTissues:true}),
    /Missing tissue checkpoint/);
  const saved=JSON.parse(JSON.stringify(first.tissueState));
  const replayed=restoreLedger(config,saveLedger(first.ledger));
  const run=(ledger,previousTissues)=>stepWithF07Opening(ledger,day2,soil,openingProbe,'baseline',
    {carryTissues:true,previousTissues});
  assert.throws(()=>run(replayed,{...saved,day:0}),/Invalid tissue checkpoint/);
  const next=run(replayed,saved);
  assert.deepEqual(next,run(first.ledger,first.tissueState));
  const prior=saved.patches.A.C;
  const opening=next.references.A.openingTissues.C;
  const sum=values=>Object.values(values).reduce((a,b)=>a+b,0);
  assert.ok(Math.abs(opening.herb_leaf/sum(opening)-prior.herb_leaf/sum(prior))<1e-12);
  assert.ok(Math.abs(sum(opening)*config.patchAreaM2-first.ledger.pools['A/plant'].carbonKg)<1e-10);
});
