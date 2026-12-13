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
const emit=(name,s)=>fs.writeFileSync(root+'q-'+name+'.generated.mjs',s)
let kernel=read('layers-kernel.generated','291ee991f8d1b1e02ab30017132e64be6577efe9')
kernel=swap(kernel,'g.hunger=safe(g.hunger,dt);g.thirst=safe(g.thirst,dt);g.fatigue=safe(g.fatigue,dt);','// projected by Clocks')
emit('kernel',kernel)
let graph=read('v3-graph.generated','6ece32001c5e7a6eea1f5325ecf9f94119705382')
graph=swap(graph,'const root=initial()','const lut=features();const root=initial()')
graph=swap(graph,'common={age,scale','common={band:scale===1?2:scale===.8?1:0,age,scale')
graph=swap(graph,graph.slice(graph.indexOf('  const hunger=clamp'),graph.indexOf('  const skill=clamp')),`  const hi=Math.min(g.hunger,90),wi=Math.min(g.thirst,60)
  const hunger=lut.h[hi],thirst=lut.w[wi],fatigue=lut.f[Math.min(g.fatigue,180)]
  const energy=lut.e[common.band][hi],water=lut.d[common.band][wi]
`)
emit('graph',"import {features} from './q-columns.mjs'\n"+graph)
let run=read('v3-runtime.generated','a392d05d24c9f2dbcfcf1da4ab2f257dd91a379c')
run=swap(swap(run,'layers-kernel.generated','q-kernel.generated'),'v3-graph.generated','q-graph.generated')
run=swap(run,'const graph=createGraph',`const clocks=new Clocks(s.groups.length+2*s.controls.length),lanes=new Uint32Array(clocks.h.length)
 stats.vectorRows=0;stats.vectorBatches=0;stats.maxWidth=0
 const graph=createGraph`)
run=swap(run,'function add(g){','function add(g){clocks.bind(g);')
run=swap(run,'for(const id of due){',`clocks.project(due,t,lanes)
   stats.vectorRows+=due.length;stats.vectorBatches++;stats.maxWidth=Math.max(stats.maxWidth,due.length)
   for(let j=0;j<due.length;j++){const id=due[j]`)
run=swap(run,'    schedule(g,g.next);','    clocks.write(lanes[j],g);schedule(g,g.next);')
run=swap(run,'const end=performance.now();',`resident.set(s,clocks)
 stats.featureLookups=stats.decisions*5;stats.compiledValues=91+61+181+3*(91+61)
 stats.columnBytes=clocks.h.byteLength*3+lanes.byteLength
 const end=performance.now();`)
run="import {Clocks,resident} from './q-columns.mjs'\n"+run
emit('runtime',run)
let trial=read('v3-trial.generated')
trial=swap(trial,"mode==='first'?L.advance(s,t)","mode==='fourth'?Q.advance(s,t)")
trial=swap(trial,'const t1=now(),r=step(s,1440),t2=now(),raw=',"const cpu0=process.cpuUsage(),t1=now(),r=step(s,1440),t2=now(),cpuTime=process.cpuUsage(cpu0),raw=")
trial=swap(trial,'const row={scenario','const row={cpuTime,scenario')
trial=trial.slice(0,trial.indexOf("assert(['individual'"))+`
assert(['individual','second','third','fourth'].includes(mode))
assert.equal('vectorRows' in stats,mode==='fourth')
assert.equal('layeredCalls' in stats,['third','fourth'].includes(mode))
assert.equal('privateSteps' in stats,mode!=='individual')
`
emit('trial',"import * as Q from './q-runtime.generated.mjs'\n"+trial)
