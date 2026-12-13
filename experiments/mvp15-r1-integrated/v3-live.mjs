// Benchmark the original coupled path with a barrier at each hourly posting.
// Split by contiguous cell ID. No private inventory crosses threads.
import {Worker,parentPort,threadId} from 'node:worker_threads'
import {once} from 'node:events'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {advanceWorldManager} from '../../preview/w02-natural/world-manager.js'
if(parentPort){
 parentPort.on('message',({cells,start,end,offset})=>{
  const t0=performance.now()
  for(let t=start;t<end;t++)for(let i=0;i<cells.length;i++)
   cells[i]=advanceWorldManager(cells[i],{event:i+offset===0&&t>=360&&t<540?'drought':'none'})
  parentPort.postMessage({cells,threadId,dt:performance.now()-t0})
 })
}else{
 const root='experiments/mvp15-r1-integrated/',name=root+'coupled-world.mjs'
 const s=fs.readFileSync(name,'utf8'),loop=s.slice(s.indexOf('  for(let t=w.state.time;'),s.indexOf('  w.state=result.state;'))
 assert(loop.includes('advanceWorldManager')&&s.split(loop).length===2)
 fs.writeFileSync(root+'live.generated.mjs',s.replace(loop,`  if(pool?.batch){
   w.cells=await pool.batch(w.cells,w.state.time,end)
   w.stats.natureSteps+=(end-w.state.time)*w.cells.length
  }else{${loop}}
`).replace("end,'scan',{pool}","end,'scan',{pool:null}"))
 const C=await import('./live.generated.mjs')
 const {create}=await import('../mvp15-cloud-dispatch/session.mjs')
 const {sourceBundle}=await import('../mvp15-a2-native-input/profiles.mjs')
 const [scenario,size]=process.argv.slice(2),count=Number(size),seed=scenario==='normal'?37:29
 assert([1,2,4].includes(count))
 const n=await create({n:100,scenario,seed}),a=await n.save()
 for(let i=0;i<24;i++)n.advance(i)
 const start=C.opening(1e6,scenario,seed,await sourceBundle(a,await n.save()))
 const cpu=process.cpuUsage(),t0=performance.now(),threads=new Set()
 let critical=0,barrier=0
 const workers=count===1?[]:Array.from({length:count},()=>new Worker(new URL(import.meta.url)))
 const pool={async batch(cells,start,end){
  const now=performance.now()
  const results=await Promise.all(workers.map(async(w,j)=>{
   const offset=j*8/count
   w.postMessage({cells:cells.slice(offset,offset+8/count),start,end,offset})
   return (await once(w,'message'))[0]
  }))
  for(const x of results)threads.add(x.threadId)
  critical+=Math.max(...results.map(x=>x.dt));barrier+=performance.now()-now
  return results.flatMap(x=>x.cells)
 }}
 let world
 try{world=await C.advance(start,1440,{pool:count===1?null:pool})}
 finally{await Promise.all(workers.map(w=>w.terminate()))}
 const wall=performance.now()-t0,usage=process.cpuUsage(cpu),saved=await C.save(world)
 const full=performance.now()-t0
 assert.equal((await C.save(await C.restore(saved))),saved)
 const summary=C.summary(world)
 assert.equal(summary.active,1e6)
 console.log(JSON.stringify({scenario,count,wall,full,usage,critical,barrier,threads:[...threads],summary,digest:createHash('sha256').update(saved).digest('hex')}))
}
