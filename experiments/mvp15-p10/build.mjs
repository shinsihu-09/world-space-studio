import fs from 'node:fs';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
const src='experiments/w09-recovery/generated',dst='experiments/mvp15-p07-parallel/generated-causal';
function patch(s,a,b){assert.equal(s.split(a).length,2,'P10_ANCHOR '+a);return s.replace(a,()=>b)}
function emit(p,s){assert(!fs.existsSync(p));fs.writeFileSync(p,s);return createHash('sha256').update(s).digest('hex')}
let p=fs.readFileSync(src+'/policy-p09.mjs','utf8'),l=fs.readFileSync(dst+'/life-p09.mjs','utf8'),w=fs.readFileSync(dst+'/world-p09.mjs','utf8');
p="import {adjustLearningOptions} from '../../mvp15-p10/learning.mjs';\n"+patch(p,'  options=planOptions(options,p,o);','  options=adjustLearningOptions(options,p,o);\n  options=planOptions(options,p,o);');
l=patch(l,"'../../w09-recovery/generated/policy-p09.mjs'","'../../w09-recovery/generated/policy-p10.mjs'");
w=patch(w,"'./life-p09.mjs'","'./life-p10.mjs'");
console.log('P10_BUILD_PASS',JSON.stringify({policy:emit(src+'/policy-p10.mjs',p),life:emit(dst+'/life-p10.mjs',l),world:emit(dst+'/world-p10.mjs',w)}));
