import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const hash=x=>createHash('sha256').update(x).digest('hex');
const DAYS=30, POINTS=94*192;
const fields={precipitationRateKgM2S:'prate',upwardLatentHeatFluxWm2:'lhtfl'};
const names=['dswrf','uswrf','dlwrf','ulwrf','shtfl','lhtfl'];
const sha256='7f6256a7d304cb1a82699903e1aff0ae326999a6eeacd8f0656ff607f1a007dc';
export async function installProfile(preview,source){
  const {publicEarthInputs}=await import('../../../preview/earth-public-inputs.js');
  const input=JSON.parse(await readFile(source,'utf8'));
  const files=new Map((await publicEarthInputs()).map(f=>[f.name,new Uint8Array(f.bytes)]));
  const original='global-climate-noaa-r2-20200701-05.json';
  const archived=files.get(original);
  assert.equal(hash(archived),sha256);
  const old=JSON.parse(Buffer.from(archived));
  assert.deepEqual(input.grid.latitudes,old.grid.latitudes);
  assert.deepEqual(input.grid.longitudes,old.grid.longitudes);
  assert.deepEqual(input.intervals.slice(0,5),old.intervals);
  assert.equal(input.intervals.length,DAYS);
  const data=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,input.fields[v]]));
  for(const [key,values] of Object.entries(data)){
    assert.equal(values.length,DAYS*POINTS);
    assert.deepEqual(values.slice(0,5*POINTS),old.fields[key].values);
  }

  const id='noaa-ncep-r2-global-daily-20200701-30-v1';
  const name='global-climate-noaa-r2-20200701-30.json';
  const bytes=Buffer.from(JSON.stringify({schemaVersion:1,id,grid:old.grid,intervals:input.intervals,
    fields:Object.fromEntries(Object.entries(data).map(([k,values])=>[k,{values}]))}));
  const seriesHash=hash(JSON.stringify(['time-major-latitude-major-longitude-minor-v1',
    old.grid.latitudes,old.grid.longitudes,
    Array.from({length:DAYS},(_,i)=>String(BigInt(i)*86400000000n)),
    Array.from({length:DAYS},(_,i)=>String(BigInt(i+1)*86400000000n)),...Object.values(data)]));
  async function patch(file,pairs){
    const path=join(preview,'engine',file);
    let s=await readFile(path,'utf8');
    for(const [a,b] of pairs){assert.ok(s.includes(a),file+' missing '+a);s=s.replaceAll(a,b);}
    await writeFile(path,s);
  }
  const dataset=[['noaa-ncep-r2-global-daily-20200701-05-v1',id],[original,name],
    ['2864383',String(bytes.length)],[sha256,hash(bytes)]];
  await patch('global-input-contract.js',dataset);
  await patch('global-climate-contract.js',[...dataset,
    ['2a61500c1b21c93866f068be815342ece8e81748f0d2466456ef07f17c9146fd',seriesHash],
    ['432000000000','2592000000000'],['2020-07-01–05','2020-07-01–30'],
    ['2020-07-06T00:00:00Z','2020-07-31T00:00:00Z'],
    ['b5334bb514fc661b658effe5c83d9d7e806a9bea60cd8a63d0b7a64de6f03a4f',input.source.prate.sha256],
    ['16ec95f8a9df0e8f0c06d5bdee5a871893a95b74b8ebe6cc92d682d552d59ad5',input.source.lhtfl.sha256],
    ['intervalCount: 5','intervalCount: 30'],['series.intervalStartTicks, 5','series.intervalStartTicks, 30'],
    ['series.intervalEndTicks, 5','series.intervalEndTicks, 30'],['i < 5; i++','i < 30; i++'],
    ['90240','541440'],['d < 5 &&','d < 30 &&']]);
  await patch('global-climate-forcing.js',[
    ['text.length > 4_000_000',`text.length > ${bytes.length}`],
    ['source.intervals.length !== 5','source.intervals.length !== 30'],['i < 5; i++','i < 30; i++'],
    ['length: 5','length: 30'],['180480','1082880'],['d < 5 &&','d < 30 &&'],
    ['periodHours: 120','periodHours: 720'],['sourceIntervalCount: 5','sourceIntervalCount: 30'],
    ['rows.length!==5','rows.length!==30']]);
  files.delete(original);
  files.set(name,bytes);
  function heatAt(cells,seconds){
    const day=Math.floor(seconds/86400);
    assert.ok(day>=0&&day<DAYS);
    return cells.map(cell=>{
      const site=input.coastalHeat[cell.id];
      assert.equal(site.modelLat,cell.lat);
      assert.equal(site.modelLon,cell.lon);
      const [downShort,upShort,downLong,upLong,sensible,latent]=names.map(v=>site.fields[v][day]);
      const result=downShort-upShort+downLong-upLong-sensible-latent;
      assert.ok(Number.isFinite(result));
      return result;
    });
  }
  return {files,heatAt,source:input.source,matchedCellsPerVariable:5*POINTS};
}
