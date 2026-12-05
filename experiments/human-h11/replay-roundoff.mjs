import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import * as fixed from '../human-h10/urban.mjs';
const [checkpoint,oldRoot]=process.argv.slice(2);
const old=await import(pathToFileURL(path.resolve(oldRoot,'experiments/human-h10/urban.mjs')).href);
const oldMarket=await import(pathToFileURL(path.resolve(oldRoot,'experiments/human-h09/market.mjs')).href);
const q=JSON.parse(fs.readFileSync(checkpoint,'utf8'));
assert.equal(q.identity.source,'e9e6b297855ba26cbc9804275fa1b4d040b06c5a');assert.equal(q.identity.run,'47513682647');
assert.equal(q.head,'7b5439aa4842826ab02133b7b92135de2225d5fac787f4975c97b1a952a1f3a9');
assert.equal(createHash('sha256').update(q.raw).digest('hex'),'84e39182519ccd1fe4e5528dcf54ffe1ae8f6fe5964e153b3f5616852ac7ed70');
let a=old.load(q.raw),b=fixed.load(q.raw);assert.equal(a.life.revision,5760);assert.equal(fixed.save(b),q.raw);
const residuals=e=>Object.fromEntries(Object.entries(e.h10.utility.zones).flatMap(([id,z])=>['waste','sewer'].map(k=>[id+':'+k,z[k].generated-(z[k].processed+z[k].backlog)])));
function strip(e){const t=structuredClone(e);for(const z of Object.values(t.h10.utility.zones))for(const k of ['waste','sewer'])for(const f of ['generated','processed','roundoff'])delete z[k][f];return t;}
let failure=null;for(let i=5761;i<=7200;i++){
 if(!failure){try{a=old.advanceUrban(a);}catch(err){assert.equal(err.message,'H10_UTILITY_FLOW');const candidate=oldMarket.advanceMarket(a);assert.equal(candidate.life.revision,i);failure={minute:i,residual:residuals(candidate)};assert.ok(Object.values(failure.residual).some(x=>Math.abs(x)>1e-9));a=candidate;console.log('H11_ROUNDOFF_REPRODUCED',JSON.stringify(failure));}}
 b=fixed.advanceUrban(b);assert.equal(b.life.revision,i);
 if(!failure||failure.minute===i)assert.deepEqual(strip(a),strip(b));
 if(i%360===0||failure?.minute===i)console.log('H11_ROUNDOFF_REPLAY',JSON.stringify({minute:i,population:fixed.metrics(b).population,flow:residuals(b),residual:fixed.metrics(b).market.residual}));
}
assert.ok(failure);assert.equal(b.life.revision,7200);assert.deepEqual(fixed.advanceUrban(fixed.load(fixed.save(b))),fixed.advanceUrban(b));fs.mkdirSync('replay-evidence',{recursive:true});fs.writeFileSync('replay-evidence/day5-fixed.json',fixed.save(b));console.log('H11_ROUNDOFF_REPLAY_PASS',JSON.stringify({failure,minute:b.life.revision,population:fixed.metrics(b).population,flow:residuals(b)}));
