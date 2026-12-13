// Independent process for per-engine max RSS and uninstrumented wall timings.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as B from '../w09-recovery/generated/world-c02.mjs';
import * as C from '../w09-recovery/generated/world-p02.mjs';
const [label,path,limitText]=process.argv.slice(2),limit=Number(limitText);
assert(['baseline','candidate'].includes(label)&&Number.isSafeInteger(limit)&&limit>0);
const engine=label==='baseline'?B:C,raw=readFileSync(path,'utf8'),sha=s=>createHash('sha256').update(s).digest('hex');
function block(s){if(label==='candidate')return C.advanceBatch(s,12);for(let i=0;i<12;i++)s=B.advance(s);return s;}
function guard(){if(process.memoryUsage().rss>limit)throw Error('P02_RSS_LIMIT');}
let warm=await engine.restore(raw);warm=block(warm);guard();warm=null;
let s=await engine.restore(raw);const blocks=[],start=performance.now();
let peakHeap=process.memoryUsage().heapUsed;
for(let i=0;i<20;i++){const t=performance.now();s=block(s);blocks.push(performance.now()-t);guard();peakHeap=Math.max(peakHeap,process.memoryUsage().heapUsed);}
const wallMs=performance.now()-start,sorted=[...blocks].sort((a,b)=>a-b),peakRssBytes=process.resourceUsage().maxRSS*1024;
assert(peakRssBytes<=limit,'P02_MAX_RSS');
const saveStart=performance.now(),save=await engine.save(s),saveMs=performance.now()-saveStart;
const restoreStart=performance.now(),restored=await engine.restore(save),restoreMs=performance.now()-restoreStart;
assert.equal(await engine.save(restored),save);
const next=engine.advance(restored);
console.log(JSON.stringify({label,wallMs,blockSize:12,p50BlockMs:sorted[9],p95BlockMs:sorted[18],amortizedMsPerTick:wallMs/240,peakRssBytes,peakSampledHeapBytes:peakHeap,saveBytes:Buffer.byteLength(save),saveMs,restoreMs,hash:sha(save),nextHash:sha(await engine.save(next)),population:engine.metrics(s).population}));
