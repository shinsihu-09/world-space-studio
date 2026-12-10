import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {run,forcing} from '../e-f08-erie-feed/run.mjs';

const weekStarts=[
  '2025-05-14','2025-07-09','2025-07-30','2025-08-20',
  '2025-09-17','2025-10-15','2025-10-22','2025-10-29',
].map(day=>day+'T00:00:00+00:00');
const lab=new URL('../e-f08-erie-feed/lab.html',import.meta.url);
const summaryPage=new URL('./lab.html',import.meta.url);
const demandG=row=>row.demandUgC/1e6;

function compare(report, week) {
  const observed=report.cases.observed, fixed=report.cases.fixed;
  return {
    week, rangeC:report.temperatureC,
    finalHerbObserved:observed.final.herb,finalHerbFixed:fixed.final.herb,
    finalPredObserved:observed.final.pred,finalPredFixed:fixed.final.pred,
    demandObservedG:demandG(observed.final),demandFixedG:demandG(fixed.final),
    demandChangePct:(observed.final.demandUgC/fixed.final.demandUgC-1)*100,
    totalCNPkg:observed.final.totalCNPkg, waterExchangeM3:observed.final.waterExchangeM3,
    observedStateHash:observed.stateHash, fixedStateHash:fixed.stateHash,
    traceHash:report.traceSha256, checks:report.tests.length,
  };
}

const [,,input,output]=process.argv;
const fixtures=JSON.parse(fs.readFileSync(input,'utf8'));
assert.deepEqual(fixtures.map(f=>f.firstWeekUtc),weekStarts,'frozen eligible weeks and order');
const traces=fixtures.map((f,i)=>forcing(f,weekStarts[i]));
assert.equal(new Set(traces.map(t=>t.sourceHash)).size,weekStarts.length);
fs.mkdirSync(output,{recursive:true});
const rows=[];
for(const [i,input] of fixtures.entries()){
  const week=weekStarts[i].slice(0,10);
  const caseFolder=join(output,week);
  fs.mkdirSync(caseFolder,{recursive:true});
  const result=run(input,caseFolder,weekStarts[i]);
  assert.equal(result.tests.length,7);
  fs.copyFileSync(lab,join(caseFolder,'lab.html'));
  rows.push(compare(result,week));
}

// The fixed control must produce the same state across all eight traces.
assert.equal(new Set(rows.map(r=>r.fixedStateHash)).size,1);
const original=rows[0];
const tests=[
  'Frozen ordered and unique observed dates',
  'Fixed control state identical across all weeks',
];
assert.equal(original.finalHerbObserved,210);
assert.equal(original.finalHerbFixed,150);
assert.equal(original.demandObservedG,14.43105);
assert.equal(original.demandFixedG,23.90418);
tests.push('Previous one-week results reproduced');
for(const row of rows){
  assert.deepEqual(row.totalCNPkg,original.totalCNPkg);
  assert.equal(row.waterExchangeM3,original.waterExchangeM3);
}
tests.push('Carbon, nitrogen, phosphorus and water exchange identical across weeks');
const report={schema:'erie-foodweb-season-v1', archiveSha256:fixtures[0].archiveSha256,
  scope:'Eight non-overlapping admissible sampled weeks, each reset to the same synthetic freshwater state',
  runs:rows, checks:tests,
  totals:{weeks:rows.length,newWeeks:rows.length-1,conditions:rows.length*2,
    mainSteps:rows.length*112,restarts:rows.length*2,
    checks:tests.length+rows.reduce((total,row)=>total+row.checks,0)}};
fs.writeFileSync(join(output,'season.json'),JSON.stringify(report,null,2)+'\n');
fs.copyFileSync(summaryPage,join(output,'lab.html'));
console.log(JSON.stringify(report,null,2));
