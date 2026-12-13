// R01: eliminate discarded legacy scoring when H07 is active. No cached
// proposal, no skipped validation, no change to receipt/commit order.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const src='experiments/mvp15-p02-soa/out-p03',dst='experiments/mvp15-p02-soa/out-p04-r01';
assert(!fs.existsSync(dst));
for(const line of fs.readFileSync('experiments/mvp15-p04/pins','utf8').trim().split('\n')){
 const [hash,name]=line.split(/ +/);
 assert.equal(createHash('sha256').update(fs.readFileSync(src+'/'+name)).digest('hex'),hash,name);
}
fs.cpSync(src,dst,{recursive:true});
const path=dst+'/policy-c02.mjs';let s=fs.readFileSync(path,'utf8');
function once(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b);}
once('  const recentFailure=k=>','  let options=[];\n  if(!s.h07){\n  const recentFailure=k=>');
once('  let options=[];\n  const offer=','  const offer=');
const checkObs="check(Number.isSafeInteger(o.ageDays)&&o.ageDays>=0&&typeof o.school==='boolean'&&(o.neighbor===null||(id(o.neighbor?.cellId)&&finite(o.neighbor.risk)&&o.neighbor.risk<=1)),'H01_OBS');";
once("  if(s.h07){if(cache)", "  }else if(observation.mode==='h01'){"+checkObs+"}\n  if(s.h07){if(cache)");
fs.writeFileSync(path,s);
// Precompute exact same local memory counts once per rank rather than scanning
// separately for every possible action. Do not change FP expression order.
const cpath=dst+'/cognition.mjs';s=fs.readFileSync(cpath,'utf8');
once(' return options.map(x=>{const b=h.belief[x.kind],prob=b.success/(b.success+b.failure),size=h.memory.length;let recent=0,localCount=0,success=0;for(let i=0;i<size;i++){const m=h.memory[i];if(m.kind===x.kind&&m.site===o.cellId){localCount++;if(m.accepted)success++;else if(i>=size-5)recent++;}}',' const localCounts=Object.create(null),size=h.memory.length;let observes=0;for(let i=0;i<size;i++){const m=h.memory[i];if(i>=size-3&&m.kind==="observe")observes++;if(m.site!==o.cellId)continue;const a=localCounts[m.kind]??(localCounts[m.kind]=[0,0,0]);a[0]++;if(m.accepted)a[1]++;else if(i>=size-5)a[2]++;}\n return options.map(x=>{const b=h.belief[x.kind],prob=b.success/(b.success+b.failure),a=localCounts[x.kind],localCount=a?.[0]??0,success=a?.[1]??0,recent=a?.[2]??0;');
once("h.memory.slice(-3).filter(m=>m.kind==='observe').length","observes");
fs.writeFileSync(cpath,s);
console.log('P04_R01_BUILD_PASS');
