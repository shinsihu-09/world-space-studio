import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';

const [,,pairedFile,trialFile,summaryFile]=process.argv;
const trial=JSON.parse(readFileSync(trialFile,'utf8'));
assert.equal(trial.observationScope,'temperature-only');
const [header,...lines]=readFileSync(pairedFile,'utf8').trim().split(/\r?\n/);
assert.equal(header,'utc,waterTemperatureC,dissolvedOxygenMgL');
const start=Date.parse(trial.startUtc);
const measurements=new Map();
for(const row of lines){
  const [utc,,oxygen]=row.split(',');
  const epoch=Date.parse(utc);
  assert.ok(Number.isFinite(epoch) && oxygen.length && Number.isFinite(Number(oxygen)) && Number(oxygen)>=0);
  assert.ok(!measurements.has(epoch),'duplicate oxygen timestamp');
  measurements.set(epoch,Number(oxygen));
}
const paired=trial.cases.observed.series.flatMap(row=>{
  const epoch=start+row.hour*3600000;
  if(!measurements.has(epoch)) return [];
  const measured=measurements.get(epoch);
  assert.ok(row.dissolvedOxygenMgL.every(Number.isFinite));
  return [{hour:row.hour,utc:new Date(epoch).toISOString(),measured,modeled:row.dissolvedOxygenMgL}];
});
assert.ok(paired.length>1);
const observed=paired.map(row=>row.measured);
const minimum=paired.reduce((a,b)=>b.measured<a.measured?b:a);
const patchMetrics=minimum.modeled.map((_,i)=>{
  const y=paired.map(row=>row.modeled[i]);
  const error=paired.map(row=>row.modeled[i]-row.measured);
  return {modeledRange:[Math.min(...y),Math.max(...y)],
    meanDifference:error.reduce((a,b)=>a+b,0)/error.length,
    rmse:Math.sqrt(error.reduce((total,e)=>total+e*e,0)/error.length)};
});
const diagnostic={scope:'Co-timed point observations and uncalibrated model patches; no spatial or depth match established',
  units:'mg/L',count:paired.length,start:paired[0].utc,end:paired.at(-1).utc,
  observedRange:[Math.min(...observed),Math.max(...observed)],minimum,patchMetrics};
writeFileSync(summaryFile,JSON.stringify(diagnostic,null,2)+'\n');
