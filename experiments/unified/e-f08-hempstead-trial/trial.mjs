import assert from 'node:assert/strict';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {run} from '../e-f08-erie-feed/run.mjs';

const [,,source,out]=process.argv;
const archive='45973f0eb6853523ad815cb869f6e188917550a375a57cf4d9a1350152ec481e';
const start='2025-07-31T21:00:00+00:00';
const end='2025-10-01T12:00:00+00:00';
const slots=493;
const fixture=JSON.parse(readFileSync(source,'utf8'));
assert.equal(fixture.endUtc,end);
mkdirSync(out,{recursive:true});
const report=run(fixture,out,start,slots,archive,'usgs-hempstead-water-continuous-v1');
assert.equal(Date.parse(report.endUtc),Date.parse(end));
const cases={};
for(const [mode,measurement] of Object.entries(report.cases)){
  assert.equal(measurement.series.length,slots+1);
  assert.ok(measurement.series.every((row,i)=>row.hour===3*i && Math.abs(row.waterExchangeM3-.72*i)<1e-8));
  report.tests.push(mode+' continuity and water exchange');
  cases[mode]={
    initial:measurement.initial,
    final:measurement.final,
    firstHourWithNoHerbivores:measurement.series.find(row=>row.herb===0)?.hour??null,
    firstHourWithNoPredators:measurement.series.find(row=>row.pred===0)?.hour??null,
  };
}
// The shared runner uses legacy Erie report labels. This wrapper owns provenance.
report.schema='hempstead-foodweb-temperature-diagnostic-v1';
report.scope='Observed Hempstead temperature only. Oxygen, biology, water exchange and initial states are simulated.';
writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
const summary={schema:report.schema,start,end,slots,hours:slots*3,temperatureC:report.temperatureC,
  checks:report.tests,cases,archiveSha256:archive,scope:report.scope};
writeFileSync(join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary,null,2));
