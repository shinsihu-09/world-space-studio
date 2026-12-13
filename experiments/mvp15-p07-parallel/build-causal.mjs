import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
const src='experiments/w09-recovery/generated',dst='experiments/mvp15-p07-parallel/generated-causal';
const pins={'experiments/mvp15-p03-integrated/build.mjs':'1d911743b9321c95127c6768977b51ef08cc9def','experiments/mvp15-c02/build.mjs':'198e4180923cd14bbe191cf60ee7002ed2e00c58','experiments/human-h01/life-w04.mjs':'642494ce9de4fcc65b3f710f8ac859f466c3b2c4'};
for(const [p,h] of Object.entries(pins))if(execFileSync('git',['hash-object',p],{encoding:'utf8'}).trim()!==h)throw Error('P07_PIN '+p);
if(fs.existsSync(dst))throw Error('P07_OUTPUT_EXISTS');fs.mkdirSync(dst,{recursive:true});
const read=p=>fs.readFileSync(src+'/'+p,'utf8'),sha=s=>createHash('sha256').update(s).digest('hex');
function rebase(s){return s.replace(/(['"])(\.{1,2}\/[^'"\n]+)\1/g,(all,q,spec)=>{let rel=path.posix.relative(dst,path.posix.normalize(path.posix.join(src,spec)));return q+(rel.startsWith('.')?rel:'./'+rel)+q})}
function once(s,a,b){if(s.split(a).length!==2)throw Error('P07_ANCHOR '+a);return s.replace(a,()=>b)}
const life=read('life-c02.mjs'),world=read('world-p03.mjs'),manifest={input:{life:sha(life),world:sha(world)},output:{}};
for(const [tag,mode] of [['transparent','transparent'],['limited','withhold-A-neighbor']]){
 let l=rebase(life);
 l="import {restrictObservation} from '../restriction.mjs';\n"+once(l,'const observation={mode:', 'const rawObservation={mode:');
 l=once(l,'const intents=propose(s,observation),event=[];', 'const observation=restrictObservation(rawObservation,'+JSON.stringify(mode)+');\n const intents=propose(s,observation),event=[];');
 const w=once(rebase(world),"import * as L from '../../w09-recovery/generated/life-c02.mjs';","import * as L from './life-"+tag+".mjs';");
 for(const [name,s] of [['life-'+tag+'.mjs',l],['world-'+tag+'.mjs',w]]){fs.writeFileSync(dst+'/'+name,s);manifest.output[name]=sha(s)}
}
fs.mkdirSync('p07-evidence',{recursive:true});fs.writeFileSync('p07-evidence/causal-build.json',JSON.stringify(manifest,null,2));console.log('P07_CAUSAL_BUILD_PASS');
