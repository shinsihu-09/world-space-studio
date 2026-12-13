// C02 isolated owned-cognition experiment. No changes to published MVP.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const pins={'experiments/human-f10/policy.mjs':'585d88171cb29b4a6ea832d8b4aebb383ba63972','experiments/human-h01/life-w04.mjs':'642494ce9de4fcc65b3f710f8ac859f466c3b2c4'};
for(const [p,h] of Object.entries(pins))if(execFileSync('git',['hash-object',p],{encoding:'utf8'}).trim()!==h)throw Error('C02_PIN '+p);
const out='experiments/w09-recovery/generated';
function replace(s,a,b){if(s.split(a).length!==2)throw Error('C02_ANCHOR '+a);return s.replace(a,b);}
function emit(name,s){const p=out+'/'+name;if(existsSync(p))throw Error('C02_EXISTS '+p);writeFileSync(p,s);}
let policy=readFileSync('experiments/human-f10/policy.mjs','utf8').replaceAll("'../human-","'../../human-");
policy=replace(policy,'export function applyReceipts(s,observation,receipts){','export function applyReceipts(s,observation,receipts){return apply(s,observation,receipts,false);}\n// Exclusive unpublished world draft only. Cohort history needs distinct previous state; retain original path.\nexport function applyOwnedReceipts(s,observation,receipts){return apply(s,observation,receipts,!s.h11Cohort);}\nfunction apply(s,observation,receipts,owned){');
policy=replace(policy,'const result=structuredClone(s);result.tick=String(BigInt(s.tick)+STEP);','const result=owned?s:structuredClone(s),nextTick=String(BigInt(s.tick)+STEP);');
policy=replace(policy,'if(s.h11Cohort)finishCohort(s,result,groups,observation.revision+1);','result.tick=nextTick;\n if(s.h11Cohort)finishCohort(s,result,groups,observation.revision+1);');
emit('policy-c02.mjs',policy);
let life=readFileSync(out+'/life.mjs','utf8');
life=replace(life,"import {STEP,SCHEMA,createCognition,migrateVillageObservation,propose,applyReceipts} from '../../human-f10/policy.mjs';","import {STEP,SCHEMA,createCognition,migrateVillageObservation,propose,applyReceipts,applyOwnedReceipts} from './policy-c02.mjs';");
life=replace(life,'t.cognition=applyReceipts(s,observation,receipts);t.revision++;\n const old=new Map(s.people.map(p=>[p.id,p])),live=new Map(t.cognition.people.map(p=>[p.id,p]));','const old=new Map(s.people.map(p=>[p.id,p.alive]));\n t.cognition=owned?applyOwnedReceipts(s,observation,receipts):applyReceipts(s,observation,receipts);t.revision++;\n const live=new Map(t.cognition.people.map(p=>[p.id,p]));');
life=replace(life,'if(old.get(p.id).alive&&!p.alive)','if(old.get(p.id)&&!p.alive)');
emit('life-c02.mjs',life);
let world=readFileSync(out+'/world-c01.mjs','utf8');
world=replace(world,"import * as L from './life.mjs';","import * as L from './life-c02.mjs';");
emit('world-c02.mjs',world);
console.log('C02_BUILD_PASS');
