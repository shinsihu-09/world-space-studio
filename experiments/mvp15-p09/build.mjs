import fs from 'node:fs';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
const src='experiments/w09-recovery/generated',dst='experiments/mvp15-p07-parallel/generated-causal';
function patch(s,a,b){assert.equal(s.split(a).length,2,'P09_ANCHOR '+a);return s.replace(a,()=>b)}
function emit(p,s){assert(!fs.existsSync(p));fs.writeFileSync(p,s);return createHash('sha256').update(s).digest('hex')}
let p=fs.readFileSync(src+'/policy-p08.mjs','utf8'),l=fs.readFileSync(dst+'/life-p08.mjs','utf8'),w=fs.readFileSync(dst+'/world-p08.mjs','utf8');
p="import {planOptions} from '../../mvp15-p09/planner.mjs';\n"+patch(p,'  options=adjustOptions(options,o);','  options=adjustOptions(options,o);\n  options=planOptions(options,p,o);');
l=patch(l,"'../../w09-recovery/generated/policy-p08.mjs'","'../../w09-recovery/generated/policy-p09.mjs'");
w=patch(w,"'./life-p08.mjs'","'./life-p09.mjs'");
console.log('P09_BUILD_PASS',JSON.stringify({policy:emit(src+'/policy-p09.mjs',p),life:emit(dst+'/life-p09.mjs',l),world:emit(dst+'/world-p09.mjs',w)}));
