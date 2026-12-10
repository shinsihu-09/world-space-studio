import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {run} from '../e-f08-erie-feed/run.mjs';

const start='2024-05-19T06:00:00+00:00';
const end='2024-06-20T18:00:00+00:00';
const archive='98c90d2f54575f2c95c3f4f96eb1867ba214a32be5fe1fa1dea0112d9b0d116f';
const [,,inputPath,output]=process.argv;
const fixture=JSON.parse(fs.readFileSync(inputPath,'utf8'));
assert.equal(fixture.endUtc,end);
fs.mkdirSync(output,{recursive:true});
const reports=run(fixture,output,start,260,archive);
assert.equal(Date.parse(reports.endUtc),Date.parse(end));
const checks=[...reports.tests];
for(const mode of ['observed','fixed']){
  const s=reports.cases[mode].series;
  assert.equal(s.length,261);
  assert.ok(s.every((row,i)=>row.hour===3*i && Math.abs(row.waterExchangeM3-.72*i)<1e-8));
  checks.push(mode+' 780h continuity and water ledger');
}
const cases=Object.fromEntries(Object.entries(reports.cases).map(([mode,c])=>[mode,{
  initial:c.initial,final:c.final,
  firstHourWithNoHerbivores:c.series.find(r=>r.herb===0)?.hour??null,
  firstHourWithNoPredators:c.series.find(r=>r.pred===0)?.hour??null,
}]));
const summary={schema:'erie-foodweb-32d-v1',startUtc:start,endUtc:end,temperatureC:reports.temperatureC,
  hours:780,checks,cases,archiveSha256:archive,
  scope:'Early 2024 West Erie temperature-only forcing with synthetic freshwater ecology'};
fs.writeFileSync(join(output,'summary.json'),JSON.stringify(summary,null,2)+'\n');
fs.copyFileSync(new URL('../e-f08-erie-feed/lab.html',import.meta.url),join(output,'lab.html'));
console.log(JSON.stringify(summary,null,2));
