import fs from 'node:fs';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {experiment,observe,step,save,load} from './counterfactual.mjs';
const [seedArg,environment,policy]=process.argv.slice(2),seed=Number(seedArg),n=100,days=15,minutes=days*1440;
const flat=o=>typeof o==='number'?[o]:Object.values(o).flatMap(flat),hash=s=>createHash('sha256').update(s).digest('hex');
let e=experiment(n,seed,environment,policy),start=performance.now();
fs.mkdirSync('cf-evidence',{recursive:true});const opening=save(e);fs.writeFileSync('cf-evidence/opening.json',opening);
const identity={seed,environment,policy,n,days,source:process.env.GITHUB_SHA??'local',openingHash:hash(opening)};
for(let i=0;i<=minutes;i++){
 if(i%1440===0){assert.equal(e.life.revision,i);const m=observe(e);assert.ok(flat(m.residual).every(x=>Number.isFinite(x)&&Math.abs(x)<=1e-9));const raw=save(e);assert.equal(save(load(raw)),raw);assert.deepEqual(step(load(raw)),step(e));const report={identity,...m,stateHash:hash(raw),elapsedMs:performance.now()-start};console.log('H11_CF_DAY',JSON.stringify(report));fs.writeFileSync('cf-evidence/checkpoint.tmp',raw);fs.renameSync('cf-evidence/checkpoint.tmp','cf-evidence/checkpoint.json');}
 if(i<minutes)e=step(e);
}
console.log('H11_CF_PASS',JSON.stringify({identity,minute:e.life.revision,population:observe(e).population,elapsedMs:performance.now()-start}));
