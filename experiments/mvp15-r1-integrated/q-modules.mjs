// Collect the real arguments at the boundary of each kernel. These frames are
// for differential measurement only; no frame is fed to the coupled benchmark.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {create} from '../mvp15-cloud-dispatch/session.mjs'
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs'
import * as baseWater from '../../preview/w02-natural/planet-water.js'
import * as baseBGC from '../../preview/w02-natural/biogeochemistry.js'
import * as water from '../../preview/q-natural/planet-water.js'
const root='experiments/mvp15-r1-integrated/'
const original='preview/w02-natural/',capture='preview/q-capture/'
fs.cpSync(original,capture,{recursive:true})
// Keep the lower heat and water implementation unchanged for isolated BGC.
fs.copyFileSync('preview/q-natural/biogeochemistry.js',original+'q-only.js')
const bio=await import('../../preview/w02-natural/q-only.js')
globalThis.waterFrames=[];globalThis.bioFrames=[]
for(const [file,anchor,name] of [['planet-water','export function advancePlanetWater(state,options={}){','waterFrames'],['biogeochemistry','export function advanceBiogeochemistry(state,{rainFraction=.001}={}){','bioFrames']]){
 const path=capture+file+'.js',s=fs.readFileSync(path,'utf8')
 assert.equal(s.split(anchor).length,2)
 fs.writeFileSync(path,s.replace(anchor,anchor+'globalThis.'+name+'.push([state,arguments[1]]);'))
}
fs.writeFileSync(root+'q-trace.generated.mjs',fs.readFileSync(root+'coupled-world.mjs','utf8').replaceAll('w02-natural','q-capture'))
const C=await import('./q-trace.generated.mjs')
const scenario=process.argv[2],seed=scenario==='normal'?37:29
const n=await create({n:100,scenario,seed}),a=await n.save()
for(let i=0;i<24;i++)n.advance(i)
const s=C.opening(1e6,scenario,seed,await sourceBundle(a,await n.save()))
waterFrames.length=bioFrames.length=0
const world=await C.advance(s,1440)
assert.equal(C.summary(world).active,1e6)
function check(name,frames,base,compiled){
 assert.equal(frames.length,11520)
 let hash
 const samples=[]
 for(let i=0;i<3;i++)for(const mode of i%2?['compiled','base']:['base','compiled']){
  const fn=mode==='base'?base:compiled,t=performance.now(),cpu=process.cpuUsage()
  const out=frames.map(([state,options])=>fn(state,options))
  const ms=performance.now()-t,used=process.cpuUsage(cpu),rss=process.memoryUsage().rss
  const digest=createHash('sha256')
  for(const row of out)digest.update(JSON.stringify(row,(_,v)=>typeof v==='bigint'?v+'n':v))
  const value=digest.digest('hex');hash??=value;assert.equal(hash,value)
  samples.push({mode,ms,used,rss})
 }
 console.log(JSON.stringify({scenario,name,samples,hash,rows:frames.length}))
}
check('water',waterFrames,baseWater.advancePlanetWater,water.advancePlanetWater)
check('bio',bioFrames,baseBGC.advanceBiogeochemistry,bio.advanceBiogeochemistry)
