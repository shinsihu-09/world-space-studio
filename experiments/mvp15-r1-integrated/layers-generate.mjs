// The policy and settlement remain owned by the checked-in engines. Refuse source drift.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const root='experiments/mvp15-r1-integrated/';
function pin(file,hash){
 const path='experiments/'+file+'.mjs';
 assert.equal(execFileSync('git',['hash-object',path],{encoding:'utf8'}).trim(),hash,file);
 return readFileSync(path,'utf8');
}
function once(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b)}
const emit=(name,s)=>writeFileSync(root+'layers-'+name+'.generated.mjs',s,{flag:'wx'});
pin('mvp15-p10/core','d025061cff5a3d2ef7a93c8c749a7dcf527e2bd4');
pin('mvp15-p09/search','631c514e0c64838564bf751e678bbe57ea8cae0a');
pin('mvp15-a2-native-input/profiles','466949c46b8ac6a781a1b0b4e0aaab35d68ab4ec');
pin('mvp15-a3-hocf/organization','d9b104d95ff0eb41d56e85db48c639cecf2648a7');
pin('human-h07/cognition','0b22642a3f940dd045a811eb440d485b87d20e65');
let p=pin('mvp15-p09/planner','188c36139d73cc0c55b3b49baa73aa4a3476230c');
emit('plan',once(p,"from './search.mjs'","from '../mvp15-p09/search.mjs'")+'\nexport {form,achieved,makeEdges,search};\n');
let d=pin('mvp15-a2-native-input/detail','6a42660ee20412457656ff307900902727ebd92d');
emit('detail',d+'\nexport {init};\n');
let e=pin('mvp15-a3-hocf/engine','d05f9f68d733d5b958f4ffe2d5981f37d33fe253');
e=once(e,"from './organization.mjs'","from '../mvp15-a3-hocf/organization.mjs'");
e=once(e,'function transition(s,g,t){','export function transition(s,g,t,graph){');
e=once(e,'q=choose(g,s.regions,t);','q=graph?graph.choose(g,s.regions,t):choose(g,s.regions,t);');
e=once(e,'if(q)receipt(g,q,accepted,t);','if(q){if(graph)graph.receive(g,q,accepted,t);else receipt(g,q,accepted,t)}');
// Extract the pinned invalidation/split/merge rules. Scheduling and controls stay synchronous.
const ctrl=e.slice(e.indexOf(' function locate(id)'),e.indexOf(' function execute(g,t)'));
assert(ctrl.includes('nativeSignal')&&ctrl.includes('RELEASE_CLASS'));
emit('source',e+'\nexport function bindControl({groups,regionIndex,schedule,stats,s,remove,add}){\n'+ctrl+'\nreturn control}\n');
// Derive a finite partition of the original non-detailed branch.
// Detailed decisions and the original atomic transaction body are not replaced.
let l=e.slice(e.indexOf('export function transition('),e.indexOf('const before='));
l=once(l,'export function transition','export function layered');
l=once(l,'else if(r.risk>=7)', 'else if(graph)action=graph.simple(g,r,s.regions[target],t);else if(r.risk>=7)');
emit('kernel',e.slice(0,e.indexOf('export function transition('))+l);
