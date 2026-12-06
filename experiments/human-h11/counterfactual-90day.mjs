// H11 research-only long-horizon paired sensitivity; engine unchanged.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {experiment,observe,step,save,load,SEEDS,ENV,POLICY} from './counterfactual.mjs';
const [seedArg,environment,policy,outDir,mode='full']=process.argv.slice(2),seed=Number(seedArg);
assert.ok(SEEDS.includes(seed)&&ENV.includes(environment)&&POLICY.includes(policy)&&outDir&&['full','smoke'].includes(mode),'H11_LONG_CF_INPUT');
const smoke=mode==='smoke',n=smoke?10:100,minutes=smoke?120:90*1440,interval=smoke?60:1440;
const hash=s=>createHash('sha256').update(s).digest('hex'),flat=o=>typeof o==='number'?[o]:Object.values(o).flatMap(flat);
const atomic=(name,raw)=>{const dest=path.join(outDir,name);fs.writeFileSync(dest+'.tmp',raw);fs.renameSync(dest+'.tmp',dest);};
fs.mkdirSync(outDir,{recursive:true});assert.ok(!fs.existsSync(path.join(outDir,'opening.json')),'H11_LONG_CF_EXISTING');
let e=experiment(n,seed,environment,policy),head=null;const opening=save(e),records=[];
const identity={schema:'ws-h11-long-cf-v1',source:process.env.GITHUB_SHA??'local',seed,environment,policy,n,minutes,openingHash:hash(opening)};
atomic('opening.json',opening);const started=performance.now();
for(let minute=0;minute<=minutes;minute++){
 assert.equal(e.life.revision,minute);
 if(minute%interval===0){
  const m=observe(e),raw=save(e),restored=load(raw);
  assert.ok(flat(m.residual).every(v=>Number.isFinite(v)&&Math.abs(v)<=1e-9),'H11_LONG_CF_LEDGER');
  assert.equal(m.population,n+m.births-m.deaths);assert.equal(save(restored),raw);assert.deepEqual(step(restored),step(e));
  const entry={...m,stateHash:hash(raw),previous:head};head=hash(JSON.stringify([identity,entry]));records.push({...entry,head});
  atomic('checkpoint.json',raw);atomic('chain.json',JSON.stringify({identity,head,records}));
  if(minute>0&&minute%(15*1440)===0)atomic('day-'+minute/1440+'.json',raw);
  console.log('H11_LONG_CF_DAY',JSON.stringify({identity,...records.at(-1),elapsedMs:performance.now()-started}));
 }
 if(minute<minutes)e=step(e);
}
assert.equal(records.length,minutes/interval+1);const result={identity,minute:e.life.revision,records:records.length,head,population:observe(e).population,elapsedMs:performance.now()-started};
atomic('result.json',JSON.stringify(result));console.log('H11_LONG_CF_PASS',JSON.stringify(result));
