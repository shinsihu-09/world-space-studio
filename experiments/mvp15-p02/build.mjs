// P02 exact owned-batch candidate: no changes to original public single-tick API.
// Private transaction: one detached world per batch, same per-tick validation and commit order.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const pins={'experiments/w09-regions/world.mjs':'962882b447d40264527e5887bb297b4a1c2ac5e3','experiments/mvp15-c02/build.mjs':'198e4180923cd14bbe191cf60ee7002ed2e00c58'};
for(const [path,sha] of Object.entries(pins))if(execFileSync('git',['hash-object',path],{encoding:'utf8'}).trim()!==sha)throw Error('P02_PIN '+path);
const dir='experiments/w09-recovery/generated';
const src=readFileSync(dir+'/world-c02.mjs','utf8'),out=dir+'/world-p02.mjs';
if(existsSync(out))throw Error('P02_EXISTS');
function once(s,a,b){if(s.split(a).length!==2)throw Error('P02_ANCHOR '+a);return s.replace(a,b);}
let s=once(src,'export function advance(w){\n validate(w);\n const next=structuredClone(w);','export function advance(w){return step(w,false);}\n// step() is private: owned mode is reachable only after a detached batch clone.\nfunction step(w,owned){\n validate(w);\n const next=owned?w:structuredClone(w);');
s=once(s,'export function metrics(w){','// Atomic batch: no external callback, intermediate state or mutable reference escapes.\n// All ticks still execute the original validators and ordered actions. If any throws, the input remains unchanged.\nexport function advanceBatch(w,count){\n if(!Number.isSafeInteger(count)||count<1||count>240)throw Error("P02_BATCH_COUNT");\n validate(w);let draft=structuredClone(w);\n for(let i=0;i<count;i++)draft=step(draft,true);\n return draft;\n}\nexport function metrics(w){');
writeFileSync(out,s);console.log('P02_BATCH_BUILD_PASS');
