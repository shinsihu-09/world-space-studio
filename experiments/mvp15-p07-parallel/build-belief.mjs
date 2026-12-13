import fs from 'node:fs';import {createHash} from 'node:crypto';
const dir='experiments/mvp15-p07-parallel/generated-causal';
function once(s,a,b){if(s.split(a).length!==2)throw Error('P07_MEMORY_ANCHOR '+a);return s.replace(a,()=>b)}
let life=fs.readFileSync(dir+'/life-transparent.mjs','utf8'),world=fs.readFileSync(dir+'/world-transparent.mjs','utf8');
life=once(life,'export function advanceOwnedLife(draft,market=null){return advance(draft,market,true);}','export function advanceOwnedLife(draft,market=null,transform=null){return advance(draft,market,true,transform);}');
life=once(life,'function advance(previous,market,owned){','function advance(previous,market,owned,transform=null){');
life=once(life,'const observation=restrictObservation(rawObservation,"transparent");','const observation=transform?transform(rawObservation):restrictObservation(rawObservation,"transparent");');
world=once(world,"import * as L from './life-transparent.mjs';","import * as L from './life-belief.mjs';");
world=once(world,'function step(w,owned){','function step(w,owned,transform=null){');
world=once(world,'next.life=L.advanceOwnedLife(life,market);','next.life=L.advanceOwnedLife(life,market,transform);');
world+="\nexport function advanceWithObservation(w,transform){if(typeof transform!=='function')throw Error('P07_TRANSFORM');return step(w,false,transform);}\n";
const output={};for(const [name,s] of [['life-belief.mjs',life],['world-belief.mjs',world]]){const p=dir+'/'+name;if(fs.existsSync(p))throw Error('P07_OUTPUT_EXISTS');fs.writeFileSync(p,s);output[name]=createHash('sha256').update(s).digest('hex')}
fs.writeFileSync('p07-evidence/belief-build.json',JSON.stringify(output,null,2));console.log('P07_BELIEF_BUILD_PASS');
