import fs from 'node:fs';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
const own='experiments/mvp15-a2-d12',src='experiments/w09-recovery/generated',dst='experiments/mvp15-p07-parallel/generated-causal';
const read=p=>fs.readFileSync(p,'utf8'),sha=s=>createHash('sha256').update(s).digest('hex');
function once(s,a,b){assert.equal(s.split(a).length,2,'A2_ANCHOR '+a);return s.replace(a,()=>b)}
function emit(p,s){assert(!fs.existsSync(p),'A2_EXISTS');fs.writeFileSync(p,s);return sha(s)}
assert.equal(execFileSync('git',['hash-object','experiments/mvp15-p07-session/session.mjs'],{encoding:'utf8'}).trim(),'9493d0df2bd75656b0549eaaec91dac5c3793acd');
let p=read(src+'/policy-p11.mjs');
p="import {beginPass,sharedRank,finishPass} from '../../mvp15-a2-d12/dispatch.mjs';\n"+once(p,' const intents=[],cache=s.h11Cohort?new Map():null;',' beginPass(s,observation);\n const intents=[],cache=s.h11Cohort?new Map():null;');
// Existing exact H11 cache retains its original counters, with no cross-cohort alteration.
p=once(p,'else options=rankH07(p,o,s.h07.mode);','else options=sharedRank(p,o,s.h07.mode,rankH07);');
p=once(p,' return intents;',' return finishPass(intents);');
let l=once(read(dst+'/life-p11.mjs'),"'../../w09-recovery/generated/policy-p11.mjs'","'../../w09-recovery/generated/policy-d12.mjs'");
let w=once(read(dst+'/world-p11.mjs'),"'./life-p11.mjs'","'./life-d12.mjs'");
let s=once(read('experiments/mvp15-p07-session/session.mjs'),"'../mvp15-p07-parallel/generated-causal/world-p11.mjs'","'../mvp15-p07-parallel/generated-causal/world-d12.mjs'");
const hashes={policy:emit(src+'/policy-d12.mjs',p),life:emit(dst+'/life-d12.mjs',l),world:emit(dst+'/world-d12.mjs',w),session:emit(own+'/session.generated.mjs',s)};
console.log('A2_BUILD_PASS',JSON.stringify(hashes));
