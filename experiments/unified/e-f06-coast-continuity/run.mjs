import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const output=resolve(process.argv[2]);
const legacy=process.argv[3]==='--legacy';
const climatePath=process.argv[3]==='--noaa30'?resolve(process.argv[4]):null;
const useOceanFlux=process.argv[5]==='--heat';
assert.ok(!useOceanFlux||climatePath);
const extraArgs=process.argv.slice(6);
assert.ok(extraArgs.length===0||(
  extraArgs.length===2&&extraArgs[0]==='--initial'&&useOceanFlux
),'Use --noaa30 INPUT --heat --initial PROFILE for the initialized trial');
const initialPath=extraArgs.length===2?resolve(extraArgs[1]):null;
const root=fileURLToPath(new URL('../../../',import.meta.url));
const sources=join(root,'experiments/unified');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const close=(a,b,scale)=>Math.abs(a-b)<=1e-8+1e-9*Math.max(1,Math.abs(a),Math.abs(b),scale);
const DAY=86400;
const SOURCE_DAYS=climatePath?30:5;
const temporary=await mkdtemp(join(tmpdir(),'ws-coast-audit-'));
const patches={
  'e-f05-catchment.js':[
    ['export function advanceChain(old,base){','export function advanceChain(old,base,{onInterval=null}={}){'],
    ['old.seconds<DAY','old.seconds<Number(GLOBAL_CLIMATE_END_TICKS-BigInt(old.sourceTick))/1000000'],
    ['  interval(s,f);','  interval(s,f);if(onInterval)onInterval(s);'],
    [" check(close(next.waterM3,sum([s.initial.waterM3,s.ledger.rainM3,-s.ledger.evapM3,-s.ledger.transpirationM3,-s.ledger.outletM3]))&&close(next.mineralKg,s.initial.mineralKg-s.ledger.outletKg),'CUMULATIVE_BALANCE');",
      " const expectedWater=sum([s.initial.waterM3,s.ledger.rainM3,-s.ledger.evapM3,-s.ledger.transpirationM3,-s.ledger.outletM3]),expectedMineral=s.initial.mineralKg-s.ledger.outletKg;check(close(next.waterM3,expectedWater)&&close(next.mineralKg,expectedMineral),'CUMULATIVE_BALANCE '+JSON.stringify({seconds:s.seconds,waterResidual:next.waterM3-expectedWater,waterTolerance:1e-8+1e-12*Math.max(1,Math.abs(next.waterM3),Math.abs(expectedWater)),mineralResidual:next.mineralKg-expectedMineral,mineralTolerance:1e-8+1e-12*Math.max(1,Math.abs(next.mineralKg),Math.abs(expectedMineral))}));"],
  ],
  'e-f06-ocean.js':[
    ['function step(s){','function step(s,{riverKg=null}={}){'],
    ['const river=s.landArea*.25*DT/DAY,riverH=river*CP*2;',
     'const river=riverKg??s.landArea*.25*DT/DAY,riverH=river*CP*2;check(Number.isFinite(river)&&river>=0,"RIVER_INPUT");'],
    ['export function runOceanExperiment(','export {initialize as initializeOcean,step as stepOcean,view as oceanView,total as oceanTotal};\nexport function runOceanExperiment('],
  ],
};
async function importAt(path){
  return import(pathToFileURL(join(temporary,'preview',path)).href);
}
try{
  await cp(join(root,'preview'),join(temporary,'preview'),{recursive:true});
  await writeFile(join(temporary,'package.json'),'{"type":"module"}');
  if(!legacy) patches['e-f05-catchment.js'].push([
    ' for(const [k,v] of Object.entries(f))s.ledger[k]+=v;',
    ' s.ledgerCompensation??={};for(const [k,v] of Object.entries(f)){const corrected=v-(s.ledgerCompensation[k]??0),next=s.ledger[k]+corrected;s.ledgerCompensation[k]=(next-s.ledger[k])-corrected;s.ledger[k]=next;}',
  ]);
  const climate=climatePath?await (await import('../e-f06-coast-30d/profile.mjs')).installProfile(join(temporary,'preview'),climatePath):null;
  if(useOceanFlux) patches['e-f06-ocean.js'].push(
    ['function step(s,{riverKg=null}={}){','function step(s,{riverKg=null,oceanFlux=null}={}){'],
    ['const q=(.5*(1-albedo)*1361*solar(sec,c.lat,c.lon,day)-180)*c.area*DT;',
     'const q=(oceanFlux===null?(.5*(1-albedo)*1361*solar(sec,c.lat,c.lon,day)-180):oceanFlux[s.cells.indexOf(c)])*c.area*DT;'],
  );
  const sourceHashes={};
  for(const name of ['e-f05-catchment.js','e-f06-ocean.js','f04-column.js','e-f06-coast.js']){
    let source=await readFile(join(sources,name),'utf8');
    sourceHashes[name]=sha(source);
    for(const [before,after] of patches[name]??[]){
      assert.equal(source.split(before).length,2,name+' profile anchor');
      source=source.replace(before,after);
    }
    await writeFile(join(temporary,'preview','engine',name),source);
  }
  const {loadPublicEarth,describeTimeWindow}=await importAt('unified-core.js');
  const {createChain,advanceChain,chainView}=await importAt('engine/e-f05-catchment.js');
  const {initializeOcean,stepOcean,oceanView,oceanTotal}=await importAt('engine/e-f06-ocean.js');
  const {runCoastTrial}=await importAt('engine/e-f06-coast.js');
  const base=climate?await (await importAt('earth-model.js')).createEarth(climate.files):await loadPublicEarth();
  const initialBytes=initialPath?await readFile(initialPath):null;
  const initialProfile=initialBytes?JSON.parse(initialBytes):null;
  const initializeMarine=initialProfile
    ?(await import('../e-f06-coast-initial/initial-state.mjs')).initializeMarine
    :null;
  assert.equal(base.clock.ticks,0n);
  const time=describeTimeWindow(base.clock.ticks);
  assert.equal(time.remainingSeconds,DAY*SOURCE_DAYS);
  const fingerprint=()=>{
    const hash=createHash('sha256');
    hash.update(String(base.clock.ticks)+':'+base.revision+':'+JSON.stringify(base.ledger));
    for(const key of Object.keys(base.fields).sort()){
      const field=base.fields[key];
      hash.update(Buffer.from(field.buffer,field.byteOffset,field.byteLength));
    }
    return hash.digest('hex');
  };
  const before=fingerprint();

  function open(){
    const land=createChain(base,'NZ/7/51/111','historical');
    const sea=initializeOcean(base,'summer');
    if(initializeMarine) initializeMarine(sea,initialProfile,time.startUtc,oceanTotal,oceanView);
    assert.equal(land.terminal,sea.cells[0].id);
    assert.equal(land.cells.at(-1).id,sea.landId);
    return {land,sea,deliveredKg:0,sedimentKg:0,steps:0,maxWaterResidualKg:0,
      startWaterKg:1000*chainView(land).totals.waterM3+oceanTotal(sea).water};
  }
  function hour(s){
    assert.equal(s.land.seconds,s.sea.seconds);
    const prior=s.land.ledger;
    let lastWater=prior.outletM3,lastSediment=prior.outletKg;
    s.land=advanceChain(s.land,base,{onInterval:land=>{
      assert.equal(land.seconds,s.sea.seconds+60);
      const l=land.ledger,w=l.outletM3-lastWater,m=l.outletKg-lastSediment;
      assert.ok(w>=0&&m>=0);
      lastWater=l.outletM3;
      lastSediment=l.outletKg;
      const oceanFlux=useOceanFlux?climate.heatAt(s.sea.cells,s.sea.seconds):null;
      stepOcean(s.sea,{riverKg:w*1000,oceanFlux});
      s.deliveredKg+=w*1000;
      s.sedimentKg+=m;
      s.steps++;
      const expected=s.startWaterKg+1000*(l.rainM3-l.evapM3-l.transpirationM3)+s.sea.ledger.snowfallKg;
      const combined=1000*chainView(land).totals.waterM3+oceanTotal(s.sea).water;
      const residual=combined-expected;
      assert.ok(close(combined,expected,s.startWaterKg));
      s.maxWaterResidualKg=Math.max(s.maxWaterResidualKg,Math.abs(residual));
    }});
  }
  function sample(s){
    return {seconds:s.sea.seconds,deliveredKg:s.deliveredKg,sedimentKg:s.sedimentKg,sea:oceanView(s.sea.cells[0])};
  }
  function budget(s){
    const land=chainView(s.land),o=oceanTotal(s.sea),l=s.sea.ledger,i=s.sea.initial;
    const residuals={
      waterKg:1000*land.totals.waterM3+o.water-(s.startWaterKg+1000*(s.land.ledger.rainM3-s.land.ledger.evapM3-s.land.ledger.transpirationM3)+l.snowfallKg),
      saltKg:o.salt-i.salt,
      mineralKg:land.totals.mineralKg+s.sedimentKg-s.land.initial.mineralKg,
      seaHeatJ:o.H-(i.H+l.riverHeatJ+l.snowfallHeatJ+l.landHeatJ+l.oceanHeatJ),
    };
    const scales={waterKg:s.startWaterKg,saltKg:i.salt,mineralKg:s.land.initial.mineralKg,
      seaHeatJ:Math.abs(i.H)+Math.abs(l.oceanHeatJ)+Math.abs(l.riverHeatJ)+Math.abs(l.landHeatJ)};
    for(const [key,residual] of Object.entries(residuals)) assert.ok(close(residual,0,scales[key]),key);
    assert.ok(close(s.deliveredKg,s.land.ledger.outletM3*1000,s.deliveredKg));
    assert.equal(l.riverKg,s.deliveredKg);
    assert.ok(close(s.sedimentKg,s.land.ledger.outletKg,s.sedimentKg));
    return residuals;
  }
  const s=open(),daily=[sample(s)],dailyBudgets=[],old=runCoastTrial(base,'historical');
  let checkpoint;
  const dailyMeanCoastTempC=[];
  let hourlyTempSum=0;
  const checkpointHour=climate?360:48;
  await mkdir(output,{recursive:true});
  await writeFile(join(output,'first-day-control.json'),JSON.stringify(old.series.at(-1),null,2)+'\n');
  for(let h=1;h<=SOURCE_DAYS*24;h++){
    hour(s);
    hourlyTempSum+=oceanView(s.sea.cells[0]).temperatureC;
    if(h%24===0){
      daily.push(sample(s));dailyBudgets.push(budget(s));
      dailyMeanCoastTempC.push(hourlyTempSum/24);
      hourlyTempSum=0;
    }
    if(h===24&&!useOceanFlux) assert.deepEqual(sample(s),old.series.at(-1),'24h original regression');
    if(h===checkpointHour) checkpoint=JSON.stringify(s);
  }
  assert.equal(s.steps,SOURCE_DAYS*1440);
  const restored=JSON.parse(checkpoint);
  for(let h=checkpointHour;h<SOURCE_DAYS*24;h++) hour(restored);
  assert.deepEqual(restored,s,'checkpoint restore exact');
  const finished=JSON.stringify(s);
  assert.throws(()=>hour(s),/E_F05_CHAIN_LIMIT/);
  assert.equal(JSON.stringify(s),finished);
  assert.equal(fingerprint(),before,'native state unchanged');
  const schema=initialProfile?'F09-ENTRY-061-coastal-initial-state-evidence-v1'
    :climate?'F09-ENTRY-060-coastal-technical-evidence-v1':'F09-ENTRY-059-coastal-technical-evidence-v1';
  const result={schema,humanCount:0,source:time,sourceHashes,
    checkedMinutes:s.steps,replayedMinutes:(SOURCE_DAYS*24-checkpointHour)*60,checkpointHour,dailyMeanCoastTempC,
    noaaOverlapCellsPerVariable:climate?.matchedCellsPerVariable??null,oceanHeat:useOceanFlux?'NOAA R2 coarse-grid net surface flux':'existing synthetic seasonal',compensatedLandLedger:!legacy,landWaterResidualM3:chainView(s.land).waterResidualM3,deliveredKg:s.deliveredKg,sedimentKg:s.sedimentKg,
    maxWaterResidualKg:s.maxWaterResidualKg,finalResiduals:budget(s),daily,dailyBudgets,
    checks:[...(!useOceanFlux?['original 24h result exact']:[]),'transfer and ledgers','checkpoint exact',
      'input boundary refuses next step','native state unchanged'],
    scope:initialProfile
      ?'Isolated coastal initialization diagnostic with unchanged river temperature and land snow assumptions. Site observations are evaluated separately.'
      :'Isolated river/coast candidate with atmospheric reanalysis on land and assumed river temperature and ocean initial stocks. Site observations are evaluated separately. F09 and formal F06 remain blocked.'};
  if(initialProfile) result.initialMarine={
    profile:initialProfile,sha256:sha(initialBytes),cells:s.sea.cells.map(c=>c.id),initialBudget:s.sea.initial,
  };
  await mkdir(output,{recursive:true});
  await writeFile(join(output,'summary.json'),JSON.stringify(result,null,2)+'\n');
  await writeFile(join(output,'checkpoint-'+checkpointHour+'h.json'),checkpoint+'\n');
  console.log(JSON.stringify({checkedMinutes:s.steps,deliveredKg:s.deliveredKg,finalResiduals:result.finalResiduals,checks:result.checks}));
}finally{
  await rm(temporary,{recursive:true,force:true});
}
