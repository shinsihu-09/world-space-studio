import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const root='experiments/mvp15-r1-integrated/'
function read(name,pin){
 const path=root+name+'.mjs'
 if(pin)assert.equal(execFileSync('git',['hash-object',path],{encoding:'utf8'}).trim(),pin)
 return fs.readFileSync(path,'utf8')
}
function swap(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b)}
const emit=(name,s)=>fs.writeFileSync(root+'v3-'+name+'.generated.mjs',s)
const plan=read('layers-plan.generated')
emit('plan',"import {argmax} from './v3-ir.mjs'\n"+swap(plan,'candidates.sort((a,b)=>b.u-a.u||cmp(a.g.type,b.g.type))[0]?.g??null','argmax(candidates)'))
let graph=read('layers-graph','aa5aceb4fcc755369bb5121ea006588fdb5dc495')
graph=swap(graph,'./layers-plan.generated.mjs','./v3-plan.generated.mjs')
// Independent P10 affine updates retain their original rounding order.
// No dependency graph allocation for a single four-scalar update.
graph=swap(graph,graph.slice(graph.indexOf(' const root=initial'),graph.indexOf(' function view')), ` const root=initial()
 function learn(old,accepted,t){stats.learningNodes++;return update(old??root,accepted,accepted?1:-1,t)}
`)
emit('graph',graph)
let run=read('v2-layers-runtime.generated','578bb9744cb7da7da651d7c3fdf47ddd314b8177')
read('layers-kernel.generated','291ee991f8d1b1e02ab30017132e64be6577efe9')
run="import {compose,route} from './v3-ir.mjs'\n"+swap(run,'./layers-graph.mjs','./v3-graph.generated.mjs')
run=swap(run,'privateSteps:0','powers:0,guards:0,layeredCalls:0,routes:Array(12).fill(0),risk:0,goals:0,uncertain:0,privateSteps:0')
run=swap(run,'layered(s,g,t,graph);','stats.layeredCalls++;layered(s,g,t,graph);')
run=swap(run,run.slice(run.indexOf('    if(!g.cls.endsWith'),run.indexOf('    schedule(g,g.next);')), `    const safe=route(g,s.regions[g.region],stats)
    if(safe||(!g.water&&g.thirst>=60&&g.hunger>=90&&g.fatigue>=180))
     compose(s,g,limit,stats)
`)
emit('runtime',run)
for(const name of ['trial','audit']){
 let s=swap(read('v2-'+name),'./v2-layers-runtime.generated.mjs','./v3-runtime.generated.mjs')
 if(name==='audit')s=swap(s,'./v2-pages.mjs','./v3-pages.generated.mjs')
 emit(name,s)
}
// Optional resident storage path. Independent of canonical benchmark.
let pages=read('v2-pages','9a0d88c6d97dc8d1f7166078881d35cd9c011d85')
pages="import {attach,rangesFor} from './v3-index.mjs'\n"+swap(pages,'return validate(state)','attach(state,id,m.refs);return validate(state)')
pages=swap(pages,'const marked=dirty&&new Set(dirty.map(page))','const index=rangesFor(s,expected),marked=index?.dirty')
pages=swap(pages,'for(const g of s.groups){const k=page(g.lo);',`if(index){
    for(const [key,l,h] of index.ranges)buckets.set(key,marked.has(key)?s.groups.slice(l,h):null)
   }else for(const g of s.groups){const k=page(g.lo);`)
pages=swap(pages,'const prev=old.get(key),lo=',`if(!rows){assert(old.has(key));refs.push(old.get(key));reused++;continue}
    const prev=old.get(key),lo=`)
pages=swap(pages,'return {id,changed,reused,bytes:', 'return {id,resident:!!index,changed,reused,bytes:')
emit('pages',pages)
emit('resident',"import {track} from './v3-index.mjs'\n"+swap(run,'return {state:s,stats};','track(previous,s,dirty,stats.controlEvents);return {state:s,stats};'))
let audit=read('v3-audit.generated')
audit=swap(audit,'./v3-runtime.generated.mjs','./v3-resident.generated.mjs')
audit=swap(audit,'s=r.state',`assert.equal(r.stats.layeredCalls+r.stats.privateSteps,r.stats.individualTransitions+r.stats.groupTransitions)
 s=r.state`)
emit('audit',audit)
const trial=swap(read('v3-trial.generated'),':V.advance(s,t)',":mode==='second'?Second.advance(s,t):V.advance(s,t)")
emit('trial',"import * as Second from './v2-layers-runtime.generated.mjs'\n"+trial+
 "\nassert(['individual','first','second','third'].includes(mode));assert.equal('layeredCalls' in stats,mode==='third')\n")
