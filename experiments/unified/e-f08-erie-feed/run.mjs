import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {model} from '../e-f08-freshweb/model.mjs';

const slotMs = 3 * 3600 * 1000;
const pinned = '7af08d91a972c8a4deeec223287eba8209cc73c5ae00f8f5393620c34445f46b';
const firstWeek = '2025-05-14T00:00:00+00:00';
const config = {habitat:'fresh', scenario:'baseline', regime:'exchange'};
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sum = values => values.reduce((a,b)=>a+b,0);

export function forcing(input, expectedStart=firstWeek, slots=56, expectedArchive=pinned, sourceSchema) {
  assert.ok(Number.isSafeInteger(slots)&&slots>=2&&slots<=model.ticks);
  const weekly=slots===56;
  assert.equal(input.schema,sourceSchema??(weekly?'erie-45005-water-7d-v1':'erie-45005-water-continuous-v1'));
  assert.equal(input.archiveSha256,expectedArchive);
  assert.equal(weekly?input.firstWeekUtc:input.startUtc,expectedStart);
  assert.equal(input.rows.length,slots);
  const start = Date.parse(expectedStart);
  const samples = input.rows.map(({startUtc,waterC},i)=>{
    assert.equal(Date.parse(startUtc),start+i*slotMs);
    assert.equal(waterC.length,4);
    assert.ok(waterC.every(t=>Number.isFinite(t)&&t>=10&&t<=30));
    if(i) assert.equal(input.rows[i-1].waterC[3],waterC[0],'adjacent observed endpoint');
    const [a,b,c,d]=waterC;
    return (a+2*b+2*c+d)/6;
  });
  return {start,samples,sourceHash:digest(input)};
}

function observe(state) {
  const m=model.metrics(state);
  return {hour:state.tick*3,herb:m.herb,pred:m.pred,producerKgC:m.producerC,
    totalCNPkg:m.totalCNP,demandUgC:sum(m.patches.flatMap(p=>p.maintenance.demand)),
    dissolvedOxygenMgL:m.patches.map(p=>p.oxygenMgL),waterExchangeM3:m.waterExchangeM3};
}

function session(trace,mode,saved) {
  assert.ok(mode==='observed'||mode==='fixed');
  const version='erie-foodweb-checkpoint-v1';
  let state=model.init(config.habitat,config.scenario,config.regime);
  if(saved){
    assert.equal(saved.version,version);
    assert.equal(saved.sourceHash,trace.sourceHash);
    assert.equal(saved.mode,mode);
    assert.deepEqual(saved.config,config);
    model.validate(saved.state);
    assert.ok(saved.state.tick<=trace.samples.length);
    assert.deepEqual(
      [saved.state.habitat,saved.state.scenario,saved.state.regime],
      [config.habitat,config.scenario,config.regime],
    );
    // Verify the saved biological state matches its complete forcing history.
    while(state.tick<saved.state.tick) state=model.step(state,mode==='observed'?trace.samples[state.tick]:20);
    assert.deepEqual(state,saved.state);
  }
  return {
    step(){
      assert.ok(state.tick<trace.samples.length,'End of observed forcing');
      const tempC=mode==='observed'?trace.samples[state.tick]:20;
      state=model.step(state,tempC);
      return {...observe(state),tempC};
    },
    checkpoint(){return {version,sourceHash:trace.sourceHash,mode,config:{...config},state:structuredClone(state)}},
    metrics(){return observe(state)},
  };
}

export function run(input,output,expectedStart=firstWeek,slots=56,expectedArchive=pinned,sourceSchema) {
  const trace=forcing(input,expectedStart,slots,expectedArchive,sourceSchema),cases={},tests=[];
  const half=Math.floor(slots/2),hours=slots*3;
  const test=(name,fn)=>{fn();tests.push(name)};
  for(const mode of ['observed','fixed']){
    const active=session(trace,mode), series=[{...active.metrics(),tempC:null}];
    let middle;
    for(let i=0;i<slots;i++){
      series.push(active.step());
      if(i===half-1) middle=active.checkpoint();
    }
    const end=active.checkpoint();
    test(mode+' '+hours+'h, exact state and carbon/nitrogen/phosphorus',()=>{
      assert.equal(end.state.tick,slots);
      assert.ok(series.every(m=>m.totalCNPkg.every((v,i)=>v===series[0].totalCNPkg[i])));
      assert.ok(model.validate(end.state)); // Includes organism count, water exchange, oxygen and energy ledgers.
      assert.throws(()=>active.step(),/End of observed forcing/);
      assert.deepEqual(active.checkpoint(),end);
    });
    test(mode+' midpoint restore and replay',()=>{
      const copy=session(trace,mode,JSON.parse(JSON.stringify(middle)));
      for(let i=half;i<slots;i++) assert.deepEqual(copy.step(),series[i+1]);
      assert.deepEqual(copy.checkpoint(),end);
    });
    cases[mode]={series,initial:series[0],final:series.at(-1),stateHash:digest(end.state)};
    fs.writeFileSync(join(output,mode+'-midpoint.json'),JSON.stringify(middle));
    fs.writeFileSync(join(output,mode+'-final.json'),JSON.stringify(end));
  }
  test('fixed default and explicit 20°C are equivalent',()=>{
    const seed=model.init('fresh','baseline','exchange');
    assert.deepEqual(model.step(seed),model.step(seed,20));
    assert.throws(()=>model.step(seed,9.99),/FRESH_TEMPERATURE/);
    assert.throws(()=>model.step(model.init('land'),18),/FRESH_TEMPERATURE/);
  });
  test('invalid or altered observation and checkpoints are rejected',()=>{
    const bad=structuredClone(input);bad.rows[0].waterC[0]=31;
    assert.throws(()=>forcing(bad,expectedStart,slots,expectedArchive,sourceSchema));
    const gap=structuredClone(input);gap.rows.splice(2,1);
    assert.throws(()=>forcing(gap,expectedStart,slots,expectedArchive,sourceSchema));
    const saved=session(trace,'observed').checkpoint();
    assert.throws(()=>session({...trace,sourceHash:'0'},'observed',saved));
    assert.throws(()=>session(trace,'fixed',saved));
    saved.state.patches[0].oxygen++;
    assert.throws(()=>session(trace,'observed',saved));
  });
  test('observations change the model outcome with other inputs fixed',()=>{
    assert.deepEqual(cases.observed.initial,cases.fixed.initial);
    assert.notEqual(cases.observed.stateHash,cases.fixed.stateHash);
    assert.notEqual(cases.observed.final.demandUgC,cases.fixed.final.demandUgC);
  });
  const report={schema:slots===56?'erie-foodweb-7d-v1':'erie-foodweb-continuous-v1',startUtc:expectedStart,
    endUtc:new Date(trace.start+slots*slotMs).toISOString(),traceSha256:trace.sourceHash,
    archiveSha256:expectedArchive,config,tests,temperatureC:[Math.min(...trace.samples),Math.max(...trace.samples)],cases};
  fs.writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  return report;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [, , input, output]=process.argv;
  fs.mkdirSync(output,{recursive:true});
  const report=run(JSON.parse(fs.readFileSync(input,'utf8')),output);
  console.log(JSON.stringify({startUtc:report.startUtc,endUtc:report.endUtc,temperatureC:report.temperatureC,
    tests:report.tests,observed:report.cases.observed.final,fixed:report.cases.fixed.final},null,2));
}
