// Separate instrumentation run. Timing probes are never used in paired estimates.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {create} from '../mvp15-cloud-dispatch/session.mjs';
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs';
import * as L from './layers-runtime.mjs';
import * as O from '../mvp15-a3-hocf/engine.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>hash(JSON.stringify(x));
const root='experiments/mvp15-r1-integrated/';
const path=root+'d12-probe.generated.mjs';
let code=fs.readFileSync(root+'layers-runtime.mjs','utf8');
function once(a,b){assert.equal(code.split(a).length,2);code=code.replace(a,()=>b)}
once('const groups=new Map()',`
 const probe=stats.probe={choice:0,receipt:0,simple:0,atomic:0,selection:0,controls:0};
 for(const [name,key] of [['choose','choice'],['receive','receipt'],['simple','simple']]){
  const fn=graph[name];graph[name]=(...args)=>{const start=performance.now();const q=fn(...args);probe[key]+=performance.now()-start;return q};
 }
 const groups=new Map()`);
once('layered(s,g,t,graph);','const ta=performance.now();layered(s,g,t,graph);probe.atomic+=performance.now()-ta;');
once("org.run('control',()=>{","const tc=performance.now();org.run('control',()=>{");
once("const due=org.run('select',()=>calendar.take(t));",`
 const ts=performance.now();probe.controls+=ts-tc;
 const due=org.run('select',()=>calendar.take(t));
 probe.selection+=performance.now()-ts;`);
fs.writeFileSync(path,code);
const P=await import('./d12-probe.generated.mjs');
const scenario=process.argv[2],seed=scenario==='normal'?37:29;
const native=await create({n:100,scenario,seed}),a=await native.save();
for(let i=0;i<24;i++)native.advance(i);
const b=await native.save(),bundle=await sourceBundle(a,b);
const parts=x=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,hash(v)]));
const state=L.opening(1e6,scenario,seed,bundle);
const result=P.advance(state,1440),s=result.state;
const sha=hash(O.save(s)),probe=result.stats.probe;
probe.settlementAndClock=probe.atomic-probe.choice-probe.receipt-probe.simple;
const signature={version:process.version,scenario,initialParts:parts(a),laterParts:parts(b),source:bundle.sha,
 sourceFields:Object.fromEntries(Object.entries(bundle.data).map(([k,v])=>[k,digest(v)])),final:sha,
 fields:Object.fromEntries(Object.entries(s).map(([k,v])=>[k,digest(v)])),probe,timing:result.stats.ms};
console.log(JSON.stringify(signature));
