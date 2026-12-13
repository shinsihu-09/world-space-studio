import fs from 'node:fs';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
const src='experiments/w09-recovery/generated',dst='experiments/mvp15-p07-parallel/generated-causal';
function patch(s,a,b){assert.equal(s.split(a).length,2,'P11_ANCHOR '+a);return s.replace(a,()=>b)}
function emit(p,s){assert(!fs.existsSync(p));fs.writeFileSync(p,s);return createHash('sha256').update(s).digest('hex')}
let p=fs.readFileSync(src+'/policy-p10.mjs','utf8'),l=fs.readFileSync(dst+'/life-p10.mjs','utf8'),w=fs.readFileSync(dst+'/world-p10.mjs','utf8');
p="import {contractBid,contractOptions} from '../../mvp15-p11/contracts.mjs';\n"+patch(p,'  options=planOptions(options,p,o);','  options=contractBid(options,p,o);\n  options=planOptions(options,p,o);\n  options=contractOptions(options,p,o);');
l=patch(l,"'../../w09-recovery/generated/policy-p10.mjs'","'../../w09-recovery/generated/policy-p11.mjs'");
w=patch(w,"'./life-p10.mjs'","'./life-p11.mjs'");
console.log('P11_BUILD_PASS',JSON.stringify({policy:emit(src+'/policy-p11.mjs',p),life:emit(dst+'/life-p11.mjs',l),world:emit(dst+'/world-p11.mjs',w)}));
