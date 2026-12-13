// Capture actual P09/P10 arguments at decision time, outside timed kernels.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {create} from '../mvp15-cloud-dispatch/session.mjs'
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs'
import {opening} from './v2-layers-source.generated.generated.mjs'
import {form} from './layers-plan.generated.mjs'
import {form as reduce} from './v3-plan.generated.mjs'
import {update,initial} from '../mvp15-p10/core.mjs'
import {createHash} from 'node:crypto'
const root='experiments/mvp15-r1-integrated/'
function derive(src,dest,changes){
 let s=fs.readFileSync(root+src+'.mjs','utf8')
 for(const [a,b] of changes){assert.equal(s.split(a).length,2);s=s.replace(a,()=>b)}
 fs.writeFileSync(root+dest+'.generated.mjs',s)
}
derive('v3-graph.generated','trace-graph',[
 ['const goal=form','globalThis.forms.push([p,o,{goal:c.goal,revision:t,trait:c.trait},x]);const goal=form'],
 ['stats.learningNodes++;','globalThis.learning.push([old??root,accepted,t]);stats.learningNodes++;']
])
derive('v3-runtime.generated','trace-run',[['v3-graph.generated','trace-graph.generated']])
const engine=await import('./trace-run.generated.mjs')
const scenario=process.argv[2],seed=scenario==='normal'?37:29
const native=await create({n:100,scenario,seed}),a=await native.save()
for(let i=0;i<24;i++)native.advance(i)
const bundle=await sourceBundle(a,await native.save())
globalThis.forms=[];globalThis.learning=[]
const s=opening(1e6,scenario,seed,bundle);s.distribution='W-D12-02/v1'
const r=engine.advance(s,1440)
assert.equal(r.stats.decisions,learning.length)
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
function measure(name,input,base,candidate){
 const ref=hash(input.map(base)),samples=[]
 for(let i=0;i<3;i++)for(const mode of i%2?['candidate','base']:['base','candidate']){
  const begin=performance.now(),values=input.map(mode==='base'?base:candidate),ms=performance.now()-begin
  assert.equal(hash(values),ref)
  samples.push({mode,ms,rss:process.memoryUsage().rss})
 }
 console.log(JSON.stringify({scenario,name,rows:input.length,ref,samples}))
}
measure('P09',forms,x=>form(...x),x=>reduce(...x))
// Compare graph-based learning used by the second engine with the actual
// independent P10 update. Reconstruct input dependencies by output identity.
derive('v3-graph.generated','trace-learn',[['return update(old??root,accepted,accepted?1:-1,t)','const out=update(old??root,accepted,accepted?1:-1,t);globalThis.ops.push([globalThis.numbers.get(old)??-1,old,accepted,t]);globalThis.numbers.set(out,globalThis.ops.length-1);return out']])
derive('v3-runtime.generated','trace-learn-run',[['v3-graph.generated','trace-learn.generated']])
globalThis.numbers=new WeakMap();globalThis.ops=[]
const replay=await import('./trace-learn-run.generated.mjs')
assert.equal(hash(replay.advance(s,1440).state),hash(r.state))
function learner(fast){
 const root=initial(),edges=new WeakMap(),states=new WeakMap(),out=[]
 return ([i,old,ok,t],j)=>{
  const prev=i<0?old:out[i]
  if(fast)return out[j]=update(prev??root,ok,ok?1:-1,t)
  const key=prev?(states.get(prev)??prev):root
  let pair=edges.get(key);if(!pair){pair=[];edges.set(key,pair)}
  const node=pair[+ok]??=update(key,ok,ok?1:-1,0)
  const value={n:node.n,p:node.p,q:node.q,last:t};states.set(value,node);return out[j]=value
 }
}
function fresh(fast){let fn;return (x,j)=>{if(!j)fn=learner(fast);return fn(x,j)}}
measure('P10',ops,fresh(false),fresh(true))
console.log(JSON.stringify({scenario,name:'IR',stats:{...r.stats,dirty:undefined},counts:r.state.counts}))
