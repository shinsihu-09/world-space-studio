import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import * as fixed from '../human-h10/urban.mjs';
import {metrics as lifeMetrics} from '../human-h01/life.mjs';
import {enableCarbonPrecision} from './carbon-precision.mjs';
const [checkpoint,oldRoot]=process.argv.slice(2);
// Instrument the isolated old checkout for diagnostics only. Keep its rejection condition unchanged.
const p=path.resolve(oldRoot,'experiments/human-h01/life.mjs'),s=fs.readFileSync(p,'utf8'),anchor='const m=metrics(t);check(m.residual.population===0';
assert.equal(s.split(anchor).length,2);fs.writeFileSync(p,s.replace(anchor,"const m=metrics(t);if(!close(m.residual.water,0)||!close(m.residual.food,0))console.log('H11_OLD_BALANCE_DIAGNOSTIC',JSON.stringify({minute:t.revision,residual:m.residual}));check(m.residual.population===0"));
const old=await import(pathToFileURL(path.resolve(oldRoot,'experiments/human-h10/urban.mjs')).href);
const q=JSON.parse(fs.readFileSync(checkpoint,'utf8'));
assert.equal(q.identity.source,'d865e92165136b381623a414dc27a1f6ba016d90');assert.equal(q.identity.run,'47532267680');assert.equal(q.head,'5affe8263bdd977030e068519d66038f3ff6ce49201024361e7fd60b1bc92124');
assert.equal(createHash('sha256').update(q.raw).digest('hex'),'3a521560c2979c545c6be16ea8ede180514d098cf70d5cc20880ead602d3d684');
let a=old.load(q.raw),b=fixed.load(q.raw);assert.equal(a.life.revision,31680);assert.equal(fixed.save(b),q.raw);enableCarbonPrecision(b);
let failure=null;for(let i=31681;i<=33120;i++){
 if(!failure){try{a=old.advanceUrban(a);}catch(err){assert.equal(err.message,'H01_BALANCE');failure=i;console.log('H11_CARBON_REPRODUCED',JSON.stringify({minute:i,lastValid:a.life.revision}));}}
 b=fixed.advanceUrban(b);assert.equal(b.life.revision,i);
 if(i%360===0||failure===i){const life=lifeMetrics(b.life).residual,m=fixed.metrics(b);console.log('H11_CARBON_REPLAY',JSON.stringify({minute:i,population:m.population,life,physical:m.market.residual.physical}));}
}
assert.ok(failure);assert.equal(b.life.revision,33120);assert.deepEqual(fixed.advanceUrban(fixed.load(fixed.save(b))),fixed.advanceUrban(b));fs.mkdirSync('replay-evidence',{recursive:true});fs.writeFileSync('replay-evidence/day23-fixed.json',fixed.save(b));console.log('H11_CARBON_REPLAY_PASS',JSON.stringify({failure,minute:b.life.revision,population:fixed.metrics(b).population,life:lifeMetrics(b.life).residual}));
