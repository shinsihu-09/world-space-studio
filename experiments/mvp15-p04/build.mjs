import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
process.chdir(import.meta.dirname);
fs.mkdirSync('out',{recursive:true});
for(const line of fs.readFileSync('pins','utf8').trim().split('\n')){
 const [hash,name]=line.split(/ +/);let s=fs.readFileSync('../mvp15-p02-soa/out-p03/'+name,'utf8');
 assert.equal(createHash('sha256').update(s).digest('hex'),hash);
 function patch(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b)}
 if(name==='world-p02.mjs'){
  patch('function step(w,owned){','async function step(w,owned,dispatch){');
  patch('next.cells=Object.fromEntries','next.cells=dispatch?await dispatch(w.revision,ids.map(id=>({id,cell:w.cells[id],event:R.disruption(w,id)}))):Object.fromEntries');
  // No public use of the copied synchronous native entry points.
  patch('export function advance(w){return step(w,false);}',"function advance(){throw Error('PRIVATE_STEP')}");
  patch('draft=step(draft,true);',"draft=advance();");
 }
 if(name==='kernel.mjs'){
  patch('function run(count=1,failAfter=0){','async function run(count=1,failAfter=0,dispatch,guard=()=>{}){');
  patch('step(d,true);','guard();await step(d,true,dispatch);guard();');
  patch('w=d;dirty=changes;', 'guard();w=d;dirty=changes;');
 }
 fs.writeFileSync('out/'+name,s);
}
