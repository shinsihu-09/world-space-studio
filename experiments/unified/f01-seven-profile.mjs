// Materialize a separate, unpublished seven-day profile in a disposable checkout.
// Never run this against an active production checkout.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {publicEarthInputs} from '../../preview/earth-public-inputs.js';
const sha=x=>createHash('sha256').update(x).digest('hex');
assert.equal(process.env.WS_DISPOSABLE_PROFILE,'7day','Explicit disposable profile required');
const manifest=JSON.parse(await readFile('standalone/assets-manifest.json','utf8'));
for(const [p,h] of Object.entries(manifest))assert.equal(sha(await readFile('preview/'+p)),h,p);
const raw=await readFile(process.argv[2]??'f01-source-evidence/seven-day-candidate.json');
assert.equal(sha(raw),'60b23c68db7103ef0f1265bc3f0c8be353cc168256d21cc04e362e8b9587e482');
const c=JSON.parse(raw),files=await publicEarthInputs(),oldFile=files.find(f=>f.name==='global-climate-noaa-r2-20200701-05.json');
assert.ok(oldFile);
const old=JSON.parse(new TextDecoder().decode(oldFile.bytes));
const N=94*192,fields=['precipitationRateKgM2S','upwardLatentHeatFluxWm2'];
assert.deepEqual(c.grid,old.grid);assert.equal(c.intervals.length,7);
assert.deepEqual(c.intervals.slice(0,5),old.intervals.map(({start,end,durationHours})=>({start,end,durationHours})));
for(const k of fields){assert.equal(c.fields[k].length,7*N);assert.ok(c.fields[k].every(Number.isFinite));assert.deepEqual(c.fields[k].slice(0,5*N),old.fields[k].values);}
const id='noaa-ncep-r2-global-daily-20200701-07-v1',name='global-climate-noaa-r2-20200701-07.json';
const asset={schemaVersion:1,id,grid:c.grid,intervals:c.intervals,fields:Object.fromEntries(fields.map(k=>[k,{values:c.fields[k]}]))};
const bytes=Buffer.from(JSON.stringify(asset)),assetHash=sha(bytes),seriesHash=sha(JSON.stringify(['time-major-latitude-major-longitude-minor-v1',c.grid.latitudes,c.grid.longitudes,Array.from({length:7},(_,i)=>String(BigInt(i)*86400000000n)),Array.from({length:7},(_,i)=>String(BigInt(i+1)*86400000000n)),...fields.map(k=>c.fields[k])]));
const changed=[];
async function patch(p,pairs){let s=await readFile('preview/'+p,'utf8');for(const [a,b] of pairs){assert.ok(s.includes(a),p+': missing '+a);s=s.split(a).join(b);}await writeFile('preview/'+p,s);changed.push(p);}
const datasetPairs=[['noaa-ncep-r2-global-daily-20200701-05-v1',id],['global-climate-noaa-r2-20200701-05.json',name],['2864383',String(bytes.length)],['7f6256a7d304cb1a82699903e1aff0ae326999a6eeacd8f0656ff607f1a007dc',assetHash]];
await patch('engine/global-input-contract.js',datasetPairs);
await patch('engine/global-climate-contract.js',[...datasetPairs,['2a61500c1b21c93866f068be815342ece8e81748f0d2466456ef07f17c9146fd',seriesHash],['432000000000','604800000000'],['2020-07-01–05','2020-07-01–07'],['2020-07-06T00:00:00Z','2020-07-08T00:00:00Z'],['b5334bb514fc661b658effe5c83d9d7e806a9bea60cd8a63d0b7a64de6f03a4f','7ad66e0bdb0dfaf00c97bf5f8322503140c15dd66f6705975ad1e21a74c62c94'],['16ec95f8a9df0e8f0c06d5bdee5a871893a95b74b8ebe6cc92d682d552d59ad5','57edc4669b262f403271ebf7bb0d73eaf3bb92ff574da4d986a69b07bfd13b80'],['intervalCount: 5','intervalCount: 7'],['series.intervalStartTicks, 5','series.intervalStartTicks, 7'],['series.intervalEndTicks, 5','series.intervalEndTicks, 7'],['i < 5; i++','i < 7; i++'],['90240','126336'],['d < 5 &&','d < 7 &&']]);
await patch('engine/global-climate-forcing.js',[['text.length > 4_000_000','text.length > 5_000_000'],['source.intervals.length !== 5','source.intervals.length !== 7'],['i < 5; i++','i < 7; i++'],['length: 5','length: 7'],['180480','252672'],['d < 5 &&','d < 7 &&'],['periodHours: 120','periodHours: 168'],['sourceIntervalCount: 5','sourceIntervalCount: 7'],['rows.length!==5','rows.length!==7']]);
await patch('unified-checkpoint.js',[['u05-native-ecology-village-v1','u05-native-ecology-village-noaa7d-v1'],['MAX_COMMANDS=8192','MAX_COMMANDS=16384']]);
await patch('unified-store.js',[['world-space-studio:unified-v2','world-space-studio:unified-noaa7d-v1']]);
await patch('unified-workspace.js',[["['1440','24시간']","['1440','24시간'],['10080','7일(자료 범위 내)']"]]);
await patch('unified.html',[['V6 F01 후보','V6 F01 · 7일 실험판'],['공개 자료로 초기화','7일 공개 자료로 초기화'],['기기 전용 저장','7일판 독립 기기 저장(5일판과 호환되지 않음)']]);
const bundle=Buffer.concat([Buffer.from('WSEARTH1'),...files.map(f=>f===oldFile?bytes:Buffer.from(f.bytes))]),base64=gzipSync(bundle,{level:9}).toString('base64');
for(let i=0;i<5;i++){const p='data/earth-public-'+i+'.js';await writeFile('preview/'+p,'export default '+JSON.stringify(base64.slice(Math.floor(i*base64.length/5),Math.floor((i+1)*base64.length/5)))+';\n');changed.push(p);}
for(const p of changed)manifest[p]=sha(await readFile('preview/'+p));
await writeFile('standalone/assets-manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log('F01_SEVEN_PROFILE_BUILT',JSON.stringify({id,assetHash,assetBytes:bytes.length,seriesHash,bundleBytes:bundle.length,changed,assets:Object.keys(manifest).length,scope:'isolated profile only; five-day main unchanged'}));
