import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile,readFile} from 'node:fs/promises';
import {createJournalManager,inspectCheckpoint} from '../../preview/unified-checkpoint.js';
const hash=x=>createHash('sha256').update(x).digest('hex');
const m=createJournalManager();let id=0,worldId=null,revision=0,r;
const accept=async(kind,extra={})=>{r=await m.dispatch({kind,requestId:++id,worldId,expectedRevision:revision,...extra});worldId=r.snapshot.worldId;revision=r.snapshot.revision;return r;};
const rows=[];
function sample(){const s=r.snapshot;assert.ok(s.conserved);
 const fields=Object.fromEntries(['terrain','depth','rain','soil','change'].map(k=>[k,hash(Buffer.from(r.frame[k].buffer,r.frame[k].byteOffset,r.frame[k].byteLength))]));
 const physical={tick:s.tick,revision:s.revision,waterM3:s.waterM3,coupling:s.coupling,ecology:s.ecology,economy:s.economy,history:s.history,idsHash:hash(JSON.stringify(r.frame.ids)),fields};
 rows.push({tick:s.tick,digest:hash(JSON.stringify(physical,(k,v)=>['processingMs','computeMs'].includes(k)?undefined:v))});
}
await accept('initialize',{source:'public'});sample();await accept('step');sample();
const foodCellId='PX/7/0/21',waterCellId='PX/7/0/6';
await accept('defineRegions',{regions:[{id:'r',cellIds:[foodCellId,waterCellId]}]});
await accept('enableEcology');await accept('enableVillage',{regionId:'r',foodCellId,waterCellId});
for(let i=0;i<3;i++){await accept('step');sample();}
assert.equal(r.snapshot.economy.cumulative.trades,15);
const cp=await inspectCheckpoint(await m.exportCheckpoint()),result={rows,tick:cp.tick,historyDigest:cp.historyDigest,scope:'common first four physical intervals, coupled ecology and village; excludes differing forcing provenance, not entire five days'};
if(process.argv[2]==='baseline'){await writeFile('f01-prefix-baseline.json',JSON.stringify(result));console.log('F01_PREFIX_BASELINE',JSON.stringify(result));}
else if(process.argv[2]==='compare'){assert.deepEqual(result,JSON.parse(await readFile('f01-prefix-baseline.json','utf8')));console.log('F01_PREFIX_EQUIVALENCE_PASS',JSON.stringify(result));}
else throw Error('Select baseline or compare');
