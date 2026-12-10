import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {run} from '../e-f08-erie-feed/run.mjs';

const slots=180;
const start='2025-10-14T06:00:00+00:00';
const end='2025-11-05T18:00:00+00:00';
const [, , inputPath, output]=process.argv;
const input=JSON.parse(fs.readFileSync(inputPath,'utf8'));
assert.equal(input.endUtc,end);
fs.mkdirSync(output,{recursive:true});
const r=run(input,output,start,slots);
assert.equal(Date.parse(r.endUtc),Date.parse(end));

function summarize({series,final}) {
  const moments=[168,336,540].map(hour=>{
    const row=series.find(r=>r.hour===hour);
    assert.ok(row);
    return {hour,herb:row.herb,pred:row.pred,demandG:row.demandUgC/1e6};
  });
  return {
    moments,
    firstZeroHerbHour:series.find(r=>r.herb===0)?.hour??null,
    firstZeroPredHour:series.find(r=>r.pred===0)?.hour??null,
    oxygenModelMgL:[Math.min(...series.flatMap(r=>r.dissolvedOxygenMgL)),
      Math.max(...series.flatMap(r=>r.dissolvedOxygenMgL))],
    final,
  };
}

const observed=summarize(r.cases.observed), fixed=summarize(r.cases.fixed);
const checks=[...r.tests];
for(const mode of ['observed','fixed']){
  const series=r.cases[mode].series;
  assert.equal(series.length,slots+1);
  assert.ok(series.every((row,i)=>row.hour===i*3 && Math.abs(row.waterExchangeM3-i*.72)<1e-8));
  checks.push(mode+' cumulative time and conservative water exchange');
}
const summary={schema:'erie-foodweb-continuous-comparison-v1',startUtc:start,endUtc:end,
  temperatureC:r.temperatureC,resultHours:slots*3,checks,observed,fixed,
  sourceHash:r.traceSha256, archiveSha256:r.archiveSha256,
  runReportSha256:createHash('sha256').update(fs.readFileSync(join(output,'report.json'))).digest('hex'),
  scope:'Independent 22.5-day synthetic freshwater pair driven by observed consumer temperature only.'};
fs.writeFileSync(join(output,'summary.json'),JSON.stringify(summary,null,2)+'\n');
fs.copyFileSync(new URL('../e-f08-erie-feed/lab.html',import.meta.url),join(output,'lab.html'));
console.log(JSON.stringify(summary,null,2));
