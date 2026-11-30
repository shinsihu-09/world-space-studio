import assert from 'node:assert/strict';
import {loadPublicEarth} from '../../preview/unified-core.js';
import {stepEarth} from '../../preview/earth-model.js';
import {encodeEarth,validateEarthText} from '../../preview/earth-persistence.js';
import {createHash} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
function canonical(text){const p=JSON.parse(text);return JSON.stringify(p,(k,v)=>k==='processingMs'||k==='integrity'?undefined:v);}
let s=await loadPublicEarth();
for(let i=0;i<60;i++)s=stepEarth(s);
const t0=performance.now(),text=await encodeEarth(s),saveMs=performance.now()-t0;
const t1=performance.now(),restored=await validateEarthText(text),restoreMs=performance.now()-t1;
assert.equal(restored.clock.ticks,s.clock.ticks);assert.equal(digest(canonical(await encodeEarth(restored))),digest(canonical(text)));
const a=stepEarth(s),b=stepEarth(restored);assert.equal(digest(canonical(await encodeEarth(a))),digest(canonical(await encodeEarth(b))));
console.log('F01_NATIVE_CP36_ANCHOR_PASS',JSON.stringify({cells:s.grid.cellCount,modelSeconds:Number(s.clock.ticks)/1e6,bytes:Buffer.byteLength(text),saveMs,restoreMs,continuationTick:String(a.clock.ticks),scope:'native Earth state only; excludes unified ecology, economy, journal and observation history; not external import authorization'}));
