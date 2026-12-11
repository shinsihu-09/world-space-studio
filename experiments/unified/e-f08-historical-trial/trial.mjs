import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {run} from '../e-f08-erie-feed/run.mjs';

const [,,screenDirectory,output]=process.argv;
const screened=JSON.parse(readFileSync(join(screenDirectory,'screen.json'),'utf8'));
assert.ok(screened.every(row=>row.status!=='incomplete'),'Incomplete frozen screen');
const chosen=screened.reduce((best,row)=>row.slots>best.slots?row:best);
const slots=Math.min(chosen.slots,720);
assert.ok(slots>56,'No candidate long enough for this trial');
const temperatureOnly=chosen.observationScope==='temperature-only';
assert.ok(screened.every(row=>(row.observationScope==='temperature-only')===temperatureOnly));
const filename=chosen.name.replaceAll(' ','-')+'.csv';
const bytes=readFileSync(join(screenDirectory,filename));
const archiveSha256=createHash('sha256').update(bytes).digest('hex');
const [header,...lines]=bytes.toString('utf8').trim().split(/\r?\n/);
assert.equal(header,temperatureOnly?'utc,waterTemperatureC':'utc,waterTemperatureC,dissolvedOxygenMgL');
assert.equal(lines.length,chosen.slots*3+1);
const start=Date.parse(chosen.startUtc);
assert.equal(Date.parse(chosen.endUtc),start+chosen.hours*3600000);
const readings=lines.map((line,index)=>{
  const [utc,temp,oxygen]=line.split(',');
  assert.equal(Date.parse(utc),start+index*3600000);
  assert.ok(temp.length && Number(temp)>=10 && Number(temp)<=30);
  if(!temperatureOnly) assert.ok(oxygen.length && Number.isFinite(Number(oxygen)) && Number(oxygen)>=0);
  return {utc,temp:Number(temp)};
});
const rows=Array.from({length:slots},(_,i)=>({
  startUtc:readings[i*3].utc,waterC:readings.slice(i*3,i*3+4).map(x=>x.temp),
}));
const fixture={schema:'usgs-historical-water-temperature-v1',startUtc:chosen.startUtc,
  endUtc:readings[slots*3].utc,archiveSha256,site:chosen.site,rows};
if(temperatureOnly) fixture.observationScope='temperature-only';
mkdirSync(output,{recursive:true});
writeFileSync(join(output,'forcing.json'),JSON.stringify(fixture,null,2)+'\n');
const report=run(fixture,output,fixture.startUtc,slots,archiveSha256,fixture.schema);
assert.equal(Date.parse(report.endUtc),Date.parse(fixture.endUtc));
const cases={};
for(const [mode,result] of Object.entries(report.cases)){
  assert.equal(result.series.length,slots+1);
  assert.ok(result.series.every((row,i)=>row.hour===3*i && Math.abs(row.waterExchangeM3-.72*i)<1e-8));
  report.tests.push(mode+' continuity and water ledger');
  cases[mode]={final:result.final,
    firstHourNoHerb:result.series.find(row=>row.herb===0)?.hour??null,
    firstHourNoPred:result.series.find(row=>row.pred===0)?.hour??null};
}
report.schema='usgs-historical-foodweb-diagnostic-v1';
report.scope='Observed temperature only. Oxygen, biological stocks and water exchange are simulated.';
if(temperatureOnly) report.observationScope='temperature-only';
writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
const summary={schema:report.schema,scope:report.scope,name:chosen.name,site:chosen.site,slots,
  hours:slots*3,startUtc:fixture.startUtc,endUtc:fixture.endUtc,temperatureC:report.temperatureC,
  checks:report.tests,archiveSha256,cases};
if(temperatureOnly) summary.observationScope='temperature-only';
writeFileSync(join(output,'summary.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary,null,2));
