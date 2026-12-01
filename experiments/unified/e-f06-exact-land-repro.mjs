import {loadPublicEarth} from './public-build/unified-core.js';
import {createExactLand,exactInterval,exactView,exact,number} from './public-build/engine/e-f06-exact-land.js';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
for(const x of [0,Number.MIN_VALUE,1e-100,.1,1,123456789.123456,1e18,Number.MAX_VALUE])assert.equal(number(exact(x)),x);
const b=await loadPublicEarth(),s=createExactLand(b),l=JSON.parse(await readFile('e-f06-30day-input/land.json')),t=performance.now(),samples=[];
for(let day=0;day<30;day++)for(let k=0;k<1440;k++){const d=k<720?day:day+1;exactInterval(s,l.sites.map(c=>({rain:c.daily[d].rainKgM2S*60,demand:Math.max(0,c.daily[d].upLatentWm2)*60/2.45e6})));if([180360,233460,2592000].includes(s.seconds))samples.push(exactView(s));}
console.log(JSON.stringify({samples,ms:performance.now()-t}));await writeFile('exact-land-result.json',JSON.stringify({samples,ms:performance.now()-t},null,2));
