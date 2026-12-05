import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import * as fixed from '../human-h10/urban.mjs';
import {enableWaterPrecision,metrics as lifeMetrics} from '../human-h01/life.mjs';
const [checkpoint,oldRoot]=process.argv.slice(2);
// Instrument the isolated old checkout for diagnostics only. Keep its rejection condition unchanged.
const p=path.resolve(oldRoot,'experiments/human-h01/life.mjs'),s=fs.readFileSync(p,'utf8'),anchor='const m=metrics(t);check(m.residual.population===0';
assert.equal(s.split(anchor).length,2);fs.writeFileSync(p,s.replace(anchor,"const m=metrics(t);if(!close(m.residual.water,0)||!close(m.residual.food,0))console.log('H11_OLD_BALANCE_DIAGNOSTIC',JSON.stringify({minute:t.revision,residual:m.residual}));check(m.residual.population===0"));
const old=await import(pathToFileURL(path.resolve(oldRoot,'experiments/human-h10/urban.mjs')).href);
const q=JSON.parse(fs.readFileSync(checkpoint,'utf8'));
assert.equal(q.identity.source,'359abc79b6754f2272a6f37ecd91e421b9a5d412');assert.equal(q.identity.run,'47518203102');assert.equal(q.head,'9a7ffca66c825c383e10e6c8e91d232530eba2f48975736e762f72827e42184a');
assert.equal(createHash('sha256').update(q.raw).digest('hex'),'8b3ee74fc0ecd8947fa09930f14b996d7948c1c793471ff57699ff7402f70e2c');
let a=old.load(q.raw),b=fixed.load(q.raw);assert.equal(a.life.revision,10080);assert.equal(fixed.save(b),q.raw);enableWaterPrecision(b.life);
let failure=null;for(let i=10081;i<=11520;i++){
 if(!failure){try{a=old.advanceUrban(a);}catch(err){assert.equal(err.message,'H01_BALANCE');failure=i;console.log('H11_WATER_REPRODUCED',JSON.stringify({minute:i,lastValid:a.life.revision}));}}
 b=fixed.advanceUrban(b);assert.equal(b.life.revision,i);
 if(i%360===0||failure===i){const life=lifeMetrics(b.life).residual,m=fixed.metrics(b);console.log('H11_WATER_REPLAY',JSON.stringify({minute:i,population:m.population,life,physical:m.market.residual.physical}));}
}
assert.ok(failure);assert.equal(b.life.revision,11520);assert.deepEqual(fixed.advanceUrban(fixed.load(fixed.save(b))),fixed.advanceUrban(b));fs.mkdirSync('replay-evidence',{recursive:true});fs.writeFileSync('replay-evidence/day8-fixed.json',fixed.save(b));console.log('H11_WATER_REPLAY_PASS',JSON.stringify({failure,minute:b.life.revision,population:fixed.metrics(b).population,life:lifeMetrics(b.life).residual}));
