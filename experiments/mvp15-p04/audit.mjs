import {read,K,assert,sha,os} from './base.mjs';
import {route,compute} from './route.mjs';
import {Pool} from './pool.mjs';
const raw=read('100-normal'),k=await K.restore(raw);k.run(12);
const result=await compute(raw,'100-normal',12);
assert.equal(result.decision.mode,'serial');assert(result.value===await k.save());
assert.equal(route('unknown',12).workers,0);
const rows=[1,12,3,7,2].map((count,i)=>({id:'branch'+i,cost:count,raw,count}));
const p=new Pool(2);
try{
 const values=await p.batch(rows,60,'scenario');
 for(const [i,row] of rows.entries()){
  const ref=await K.restore(raw);ref.run(row.count);assert(await ref.save()===values[i].raw);
 }
 console.log(JSON.stringify({allocation:p.stats.assign,decision:result.decision,hash:sha(result.value)}));
}finally{await p.close()}
// Minimal f64 subtraction/addition fragment of compensated transfers: (x+(d-c)).
const bytes=Uint8Array.from(Buffer.from('0061736d0100000001080160037c7c7c017c03020100070501016600000a0c010a00200020012002a1a00b','hex'));
const {instance}=await WebAssembly.instantiate(bytes);
const f=instance.exports.f;
for(const x of [0,-0,0.1,100,1e10])for(const d of [-0.012,1e-9,0])for(const c of [-1e-13,0,1e-13])assert(Object.is(f(x,d,c),x+(d-c)));
console.log(JSON.stringify({wasmF64:45,webGPU:!!navigator.gpu,cpus:os.availableParallelism(),note:'scalar probe only; no canonical ownership or receipt kernel, not enabled'}));
