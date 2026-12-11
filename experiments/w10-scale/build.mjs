// W10 reproducible isolated build: preserve exact rules, remove one redundant life clone
// after the world has already been copied, and index clinic recipient lookup.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const pins={'experiments/w09-regions/world.mjs':'962882b447d40264527e5887bb297b4a1c2ac5e3','experiments/human-h01/life-w04.mjs':'642494ce9de4fcc65b3f710f8ac859f466c3b2c4'};
for(const [file,sha] of Object.entries(pins))if(execFileSync('git',['hash-object',file],{encoding:'utf8'}).trim()!==sha)throw Error('W10_SOURCE_PIN '+file);
const out='experiments/w10-scale/generated';if(existsSync(out))throw Error('W10_OUTPUT_EXISTS');mkdirSync(out,{recursive:true});
function replace(s,a,b){if(s.split(a).length!==2)throw Error('W10_ANCHOR '+a);return s.replace(a,b);}
const life=readFileSync('experiments/human-h01/life-w04.mjs','utf8');
let owned=replace(life,'export function advanceLife(previous,market=null){\n validate(previous);const t=structuredClone(previous),','export function advanceLife(previous,market=null){return advance(previous,market,false);}\n// Only called on the private unpublished W10 world draft.\nexport function advanceOwnedLife(draft,market=null){return advance(draft,market,true);}\nfunction advance(previous,market,owned){\n validate(previous);const t=owned?previous:structuredClone(previous),');
for(const [a,b] of [["'../human-h11/","'../../human-h11/"],["'../human-h07/","'../../human-h07/"],["'../human-f10/","'../../human-f10/"]])owned=owned.replaceAll(a,b);
writeFileSync(out+'/life.mjs',owned);
let base=readFileSync('experiments/w09-regions/world.mjs','utf8').replaceAll("'../../preview/","'../../../preview/").replaceAll("'../w07-society/","'../../w07-society/").replaceAll("'../w08-technology/","'../../w08-technology/").replaceAll("'../human-","'../../human-").replace("'./regions.mjs'","'../../w09-regions/regions.mjs'");
base=replace(base,"[10,100].includes(n)","[10,100,1000].includes(n)");
base=replace(base,"ws-w09-world-v1","ws-w10-world-v1");
writeFileSync(out+'/reference.mjs',base);
let fast=replace(base,"import * as L from '../../human-h01/life-w04.mjs';","import * as L from './life.mjs';");
fast=replace(fast,'next.life=L.advanceLife(life,market);','next.life=L.advanceOwnedLife(life,market);');
fast=replace(fast,'const byId=new Map(next.life.people.map(p=>[p.id,p]));','const byId=new Map(next.life.people.map(p=>[p.id,p])),cognitionById=new Map(next.life.cognition.people.map(p=>[p.id,p]));');
fast=replace(fast,'next.life.cognition.people.find(v=>v.id===r.agentId)','cognitionById.get(r.agentId)');
writeFileSync(out+'/world.mjs',fast);
console.log('W10_BUILD_PASS');
