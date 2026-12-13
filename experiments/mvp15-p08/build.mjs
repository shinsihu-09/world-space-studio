import fs from 'node:fs';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
const src='experiments/w09-recovery/generated',dst='experiments/mvp15-p07-parallel/generated-causal';
function patch(s,a,b){assert.equal(s.split(a).length,2,'P08_ANCHOR '+a);return s.replace(a,()=>b)}
function emit(p,s){assert(!fs.existsSync(p));fs.writeFileSync(p,s);return createHash('sha256').update(s).digest('hex')}
let p=fs.readFileSync(src+'/policy-c02.mjs','utf8'),l=fs.readFileSync(dst+'/life-belief.mjs','utf8'),w=fs.readFileSync(dst+'/world-belief.mjs','utf8');
p="import {adjustOptions} from '../../mvp15-p08/memory.mjs';\n"+patch(p,'  options.sort((a,b)=>b.score-a.score||compare(a.kind,b.kind));','  options=adjustOptions(options,o);\n  options.sort((a,b)=>b.score-a.score||compare(a.kind,b.kind));');
l=patch(l,"'../../w09-recovery/generated/policy-c02.mjs'","'../../w09-recovery/generated/policy-p08.mjs'");
w=patch(w,"'./life-belief.mjs'","'./life-p08.mjs'");
console.log('P08_BUILD_PASS',JSON.stringify({policy:emit(src+'/policy-p08.mjs',p),life:emit(dst+'/life-p08.mjs',l),world:emit(dst+'/world-p08.mjs',w)}));
