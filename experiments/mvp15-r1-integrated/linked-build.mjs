// Isolated coupling adapter. Use the unchanged W02 boundary and its stricter
// ledger/clock checks, with a flux observer on the same atomic D12 transaction.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
const p='experiments/mvp15-r1-integrated/';
function source(name,hash){
 const path=p+name+'.mjs';
 assert.equal(execFileSync('git',['hash-object',path],{encoding:'utf8'}).trim(),hash);
 return fs.readFileSync(path,'utf8');
}
function replace(s,k,v){assert.equal(s.split(k).length,2,k);return s.replace(k,()=>v)}
const save=(n,s)=>fs.writeFileSync(p+n+'.generated.mjs',s,{flag:'wx'});
source('region-build','db707a247430aec218887a253a4b5e8b340219e2');
let r=source('layers-runtime','c6dfd4bb9b6002c6cefab450212205f81db23beb');
r=r.replaceAll('../mvp15-a3-hocf/engine.mjs','./region-engine.generated.mjs');
r=replace(r,'const stats={groupTransitions','const stats={flux:s.regions.map(()=>({foodConsumed:0,waterConsumed:0,acceptedWork:0})),groupTransitions');
r=replace(r,'layered(s,g,t,graph);',`
    const f=s.counts.foodConsumed,w=s.counts.waterConsumed;
    layered(s,g,t,graph);
    const row=stats.flux[old];
    row.foodConsumed+=s.counts.foodConsumed-f;
    row.waterConsumed+=s.counts.waterConsumed-w;
    if(g.lastKind==='work'&&g.denied===denied)row.acceptedWork+=k;
`);
save('linked-runtime',r);
let c=source('coupled-world','2a2c345d69d7b7de928190d952a4ccec629f5090');
c="import * as Layers from './linked-runtime.generated.mjs';\n"+c;
c=replace(c,"result=await D.advance(w.state,end,'scan',{pool})","result=pool?await D.advance(w.state,end,'scan',{pool}):await Layers.advance(w.state,end)");
save('linked-world',c);
