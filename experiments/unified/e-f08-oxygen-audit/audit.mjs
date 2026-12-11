import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {model} from '../e-f08-freshweb/model.mjs';
import {forcing} from '../e-f08-erie-feed/run.mjs';

const [,, prior,out]=process.argv;
const pinned={
  'temperature-only/trial/forcing.json':'bb200600f71edf0042c19b07771bf14b307f2bceb553b51cc40d219d5bda7702',
  'temperature-only/trial/observed-final.json':'027555e86ca5b496f162c5d0202e5af888d71d381c0135e7f0273d96c06d2559',
  'temperature-only/trial/report.json':'e242f2d0721c411b0a16228b2a2650404a0eb12490488fd3929a4907e7a027ee',
  'results/Taneycomo-2020.csv':'863a2fdec28daade05f4cbdba025542be9bb609eee19e1b480f27927c837a419',
};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function verified(name){
  const bytes=await readFile(join(prior,name));
  assert.equal(digest(bytes),pinned[name],name);
  return bytes;
}
const fixture=JSON.parse(await verified('temperature-only/trial/forcing.json'));
const final=JSON.parse(await verified('temperature-only/trial/observed-final.json'));
const reference=JSON.parse(await verified('temperature-only/trial/report.json'));
assert.equal(fixture.observationScope,'temperature-only');
const trace=forcing(fixture,fixture.startUtc,720,fixture.archiveSha256,fixture.schema);
assert.equal(trace.sourceHash,final.sourceHash);
const [header,...lines]=(await verified('results/Taneycomo-2020.csv')).toString().trim().split(/\r?\n/);
assert.equal(header,'utc,waterTemperatureC,dissolvedOxygenMgL');
const field=new Map(lines.map(line=>{
  const [utc,,o2]=line.split(',');
  return [(Date.parse(utc)-trace.start)/3600000,Number(o2)];
}).filter(([hour])=>hour%3===0));
assert.equal(field.size,635);
const lowHour=[...field].reduce((a,b)=>b[1]<a[1]?b:a)[0];
const startHour=lowHour-24;
const fluxTerms=['photo','resp','airIn','airOut','lateral'];
const net=c=>c.photo-c.resp+c.airIn-c.airOut+c.lateral;
const sum=(items)=>items.reduce((a,b)=>a+b,0);

function run(engine, fraction){
  let state=engine.init('fresh','baseline','exchange');
  const initialPatches=engine.metrics(state).patches;
  const rows=[];
  for(let t=0;t<=trace.samples.length;t++){
    const hour=t*3, measured=field.get(hour)??null;
    const priorState=state;
    if(t) state=engine.step(state,trace.samples[t-1]);
    const patches=state.patches.map((p,i)=>{
      const before=priorState.patches[i];
      const divisor=3000000*initialPatches[i].geometry;
      const delta=Object.fromEntries(fluxTerms.slice(0,-1).map(k=>[k,p.oxygenLedger[k]-before.oxygenLedger[k]]));
      delta.lateral=p.migration.oxygen-before.migration.oxygen;
      assert.equal(net(delta),p.oxygen-before.oxygen,'patch oxygen ledger residual');
      return {id:initialPatches[i].id,oxygen:p.oxygen/divisor,
        flux:Object.fromEntries(fluxTerms.map(k=>[k,delta[k]/divisor])),lateralRaw:delta.lateral};
    });
    assert.equal(sum(patches.map(p=>p.lateralRaw)),0,'internal exchange cancels');
    if(fraction===.25){
      assert.deepEqual(patches.map(p=>p.oxygen),reference.cases.observed.series[t].dissolvedOxygenMgL);
    }
    rows.push({hour,measured,patches});
  }
  if(fraction===.25) assert.deepEqual(state,final.state);
  if(fraction===0) assert.ok(rows.every(r=>r.patches.every(p=>p.flux.airIn===0&&p.flux.airOut===0)));
  const trough=rows[lowHour/3];
  const matched=rows.filter(row=>row.measured!==null);
  const eventWindow=rows.filter(row=>row.hour>startHour&&row.hour<=lowHour);
  const patches=trough.patches.map((p,i)=>{
    const errors=matched.map(r=>r.patches[i].oxygen-r.measured);
    const budget24h=Object.fromEntries(fluxTerms.map(k=>[k,sum(eventWindow.map(r=>r.patches[i].flux[k]))]));
    const oxygenStart=rows[startHour/3].patches[i].oxygen;
    assert.ok(Math.abs(oxygenStart+net(budget24h)-p.oxygen)<1e-10);
    const concentrations=rows.map(r=>r.patches[i].oxygen);
    return {id:p.id,volumeM3:initialPatches[i].geometry,rangeMgL:[Math.min(...concentrations),Math.max(...concentrations)],
      atObservedMinimumMgL:p.oxygen,matchedRmseMgL:Math.sqrt(sum(errors.map(e=>e*e))/errors.length),
      oxygen24hBeforeMgL:oxygenStart,budget24hMgLEquivalent:budget24h,finalStepMgLEquivalent:p.flux};
  });
  return {fraction,patches,rows};
}

const modelPath=new URL('../e-f08-freshweb/model.mjs',import.meta.url);
const source=await readFile(modelPath,'utf8');
const anchor='*geometry(s.habitat)-s.oxygen)*.25)';
assert.equal(source.split(anchor).length,2);
const temporary=await mkdtemp(fileURLToPath(new URL('../.f08-oxygen-audit-',import.meta.url)));
const scenarios=[];
try {
  scenarios.push(run(model,.25));
  for(const exchange of [.05,0]){
    // Use the same module layout and vary just the atmosphere exchange fraction.
    const path=join(temporary,'variant-'+exchange+'.mjs');
    await writeFile(path,source.replace(anchor,anchor.replace('*.25','*'+exchange)));
    const {model:variant}=await import(pathToFileURL(path).href);
    scenarios.push(run(variant,exchange));
  }
} finally {
  await rm(temporary,{recursive:true,force:true});
}
await mkdir(out,{recursive:true});
const summary={hours:720*3,baselineModelSha256:digest(source),pinned,
  eventUtc:new Date(trace.start+lowHour*3600000).toISOString(),observedMinimumMgL:field.get(lowHour),
  comparisonCount:field.size,windowHours:24,observed24hBeforeMgL:field.get(startHour),baselineTargetMgL:9.1,
  scope:'Same model and temperature series, synthetic freshwater patches without site or depth calibration',
  scenarios:scenarios.map(({rows,...result})=>result)};
for(const {fraction,rows} of scenarios){
  await writeFile(join(out,'exchange-'+fraction+'.json'),JSON.stringify(rows)+'\n');
}
await writeFile(join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary,null,2));
