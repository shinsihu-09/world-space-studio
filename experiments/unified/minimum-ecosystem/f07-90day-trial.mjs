import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { openLedger, restoreLedger, saveLedger } from './ledger.mjs';
import { syntheticWeather } from './plant-cycle.mjs';
import { stepWithF05Probe } from './f05-link.mjs';
import { stepWithF07Opening } from './f07-state-link.mjs';

const output = process.argv[2];
const diagnostics = process.argv[3];
if (diagnostics !== undefined && !['--ablations','--limitations','--tissues'].includes(diagnostics)) throw new Error('Unknown trial option');
if (!output) throw new Error('Usage: node f07-90day-trial.mjs OUTPUT_DIRECTORY');
const config = JSON.parse(await readFile(new URL('./trial-config.json', import.meta.url), 'utf8'));
const f05 = new URL('../f05-soil.js', import.meta.url).href;
const f07 = new URL('../e-f07-bgc.js', import.meta.url).href;
const native = new URL('../../../preview/engine/', import.meta.url);
const hooks = registerHooks({ resolve(specifier, context, next) {
  if ([f05, f07].includes(context.parentURL) && specifier !== './f04-column.js' && specifier.startsWith('.')) {
    return next(new URL(specifier, native).href, context);
  }
  return next(specifier, context);
} });
let soil, vegetation;
try {
  soil = (await import(f05)).simulateSoil;
  vegetation = (await import(f07)).probeBGCOpening;
} finally { hooks.deregister(); }

const patches = Object.keys(config.initialPoolsPerPatch);
const elements = ['waterKg', 'carbonKg', 'nitrogenKg', 'phosphorusKg'];
const groups = ['plant','herbivore','predator','decomposer'];
const sum = values => values.reduce((a,b) => a+b, 0);
const stock = (ledger, group, element) => sum(patches.map(p => ledger.pools[p+'/'+group][element]));
function dayInput(day, scenario) {
  return Object.fromEntries(patches.map(p => [p, {
    ...syntheticWeather(day, scenario, config), depthM: 0.3, cover: 0.45
  }]));
}

function run(mode, scenario, diagnostic = 'baseline') {
  const carryTissues = diagnostics === '--tissues';
  let tissueState;
  const advance = (ledger, inputs, previousTissues) => mode === 'linked' ?
    stepWithF07Opening(ledger, inputs, soil, vegetation, diagnostic, { collectLimitations: diagnostics==='--limitations',carryTissues,previousTissues }) : stepWithF05Probe(ledger, inputs, soil);
  let ledger = openLedger(config, scenario);
  function row(result) {
    const records = ledger.days.at(-1) ?? [];
    const flux = name => sum(records.filter(r=>r.process===name).map(r=>r.amounts.carbonKg));
    return {
      day: ledger.day,
      ...Object.fromEntries(groups.map(group=>[group+'KgC',stock(ledger,group,'carbonKg')])),
      soilWaterKg: stock(ledger,'soilWater','waterKg'),
      rainKg: sum(records.filter(r=>r.process==='rain').map(r=>r.amounts.waterKg)),
      grossKgC: flux('photosynthesis'), respirationKgC: flux('plant-respiration'),
      senescenceKgC: flux('senescence'),
      grazedKgC: result ? sum(Object.values(result.diagnostics).map(d=>d.herbivore.eatenKgC)) : 0,
      huntedKgC: result ? sum(Object.values(result.diagnostics).map(d=>d.predator.eatenKgC)) : 0
    };
  }
  const rows = [row()];
  const checkpointDays = [];
  const limitationRows = [];
  const tissueRows = [];
  const maxResidual = Object.fromEntries(elements.map(e=>[e,0]));
  const maxF07ResidualKgM2 = { C:0,N:0,P:0,water:0 };
  let maxF05ResidualMm = 0;
  let maxPlantClosureKgC = 0;
  for (let day=1;day<=config.runDays;day++) {
    const input = dayInput(day, scenario);
    const next = advance(ledger, input, tissueState);
    if (config.checkpointsDays.includes(day-1)) {
      const resumed = restoreLedger(config, saveLedger(ledger));
      assert.deepEqual(resumed, ledger);
      assert.deepEqual(advance(resumed,input,tissueState && JSON.parse(JSON.stringify(tissueState))), next);
      checkpointDays.push(day-1);
    }
    if (diagnostics === '--limitations') {
      for (const [patch, reference] of Object.entries(next.references)) {
        const x=reference.limitations;
        assert.equal(sum(Object.values(x.intervalsByLimit)),1440);
        assert.ok(Math.abs(x.actualKgCM2-reference.ledger.gppKgCM2)<1e-12);
        limitationRows.push({day,patch,...x});
      }
    }
    if (carryTissues) {
      for(const [patch,ref] of Object.entries(next.references)){
        const stock=ledger.pools[patch+'/plant'];
        for(const [symbol,key] of [['C','carbonKg'],['N','nitrogenKg'],['P','phosphorusKg']]){
          const opening=sum(Object.values(ref.openingTissues[symbol]))*config.patchAreaM2;
          assert.ok(Math.abs(opening-stock[key])<1e-10);
        }
        tissueRows.push({day,patch,opening:ref.openingTissues,closing:ref.closingTissues});
      }
      tissueState=next.tissueState;
    }
    ledger = next.ledger;
    for (const [p,column] of Object.entries(next.columns)) {
      assert.equal(ledger.dailyBalance[p].inbound.waterKg,input[p].rainKg);
      maxF05ResidualMm=Math.max(maxF05ResidualMm,Math.abs(column.waterResidualMm));
    }
    for (const reference of Object.values(next.references ?? {})) {
      for (const e of Object.keys(maxF07ResidualKgM2)) {
        maxF07ResidualKgM2[e]=Math.max(maxF07ResidualKgM2[e],reference.maxResiduals[e]);
      }
    }
    for (const balance of [ledger.dailyBalance,ledger.cumulativeBalance]) {
      for (const {residual} of Object.values(balance)) {
        for (const e of elements) maxResidual[e]=Math.max(maxResidual[e],Math.abs(residual[e]));
      }
    }
    const current = row(next);
    const prev = rows.at(-1);
    const expected = prev.plantKgC+current.grossKgC-current.respirationKgC-current.senescenceKgC-current.grazedKgC;
    maxPlantClosureKgC=Math.max(maxPlantClosureKgC,Math.abs(current.plantKgC-expected));
    assert.ok(maxPlantClosureKgC<1e-10);
    rows.push(current);
  }
  const period = (start,end) => {
    const block=rows.slice(start,end+1);
    return Object.fromEntries(['rainKg','grossKgC','respirationKgC','senescenceKgC','grazedKgC','huntedKgC']
      .map(k=>[k,sum(block.map(row=>row[k]))]));
  };
  const firstBelowIndividual = Object.fromEntries(['herbivore','predator'].map(group=>[group,
    rows.find(r=>r[group+'KgC']<config.kgCPerIndividual[group])?.day??null]));
  const {fromDay,throughDay}=config.scenarios.drought;
  const summary = { mode, scenario, diagnostic, checkpointDays, maxResidual, maxF05ResidualMm,
    maxF07ResidualKgM2: mode==='linked'?maxF07ResidualKgM2:null,
    maxPlantClosureKgC, firstBelowIndividual,
    beforeDrought:period(1,fromDay-1), droughtWindow:period(fromDay,throughDay),
    afterDrought:period(throughDay+1,config.runDays), total:period(1,config.runDays),
    final:rows.at(-1) };
  console.log(JSON.stringify(summary));
  return { summary, rows, ...(limitationRows.length ? { limitationRows } : {}), ...(carryTissues?{tissueRows}:{}) };
}

const results = diagnostics === '--ablations' ?
  ['baseline','without-gpp-cap','without-plant-respiration','without-senescence','without-grazing']
    .map(item=>run('linked','control',item)) :
  (['--limitations','--tissues'].includes(diagnostics) ? ['linked'] : ['f05','linked']).flatMap(mode=>['control','drought'].map(scenario=>run(mode,scenario)));
if (diagnostics === '--ablations') {
  const [baseline, noCap, noRespiration, noSenescence, noGrazing] = results.map(result=>result.summary);
  assert.ok(noCap.total.grossKgC > baseline.total.grossKgC);
  assert.equal(noRespiration.total.respirationKgC,0);
  assert.equal(noSenescence.total.senescenceKgC,0);
  assert.equal(noGrazing.total.grazedKgC,0);
}
await mkdir(output,{recursive:true});
await writeFile(join(output,'trial.json'),JSON.stringify({ source:config.forcing.source,
  scope:'synthetic two-plot diagnostic; observation validation excluded',
  drought:config.scenarios.drought, individualMassKgC:config.kgCPerIndividual, results },null,2)+'\n');
const fields=Object.keys(results[0].rows[0]);
await writeFile(join(output,'daily.csv'),['mode,scenario,diagnostic,'+fields.join(','),
  ...results.flatMap(({summary,rows})=>rows.map(row=>[summary.mode,summary.scenario,summary.diagnostic,...fields.map(key=>row[key])].join(',')))
].join('\n')+'\n');
