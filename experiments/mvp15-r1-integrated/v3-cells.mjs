import {Worker,parentPort,threadId} from 'node:worker_threads'
import {once} from 'node:events'
import {advanceWorldManager} from '../../preview/w02-natural/world-manager.js'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import assert from 'node:assert/strict'
function block({cells,start,offset}){
 const begin=performance.now()
 for(let t=start;t<start+60;t++)for(let j=0;j<cells.length;j++)
  cells[j]=advanceWorldManager(cells[j],{event:offset+j===0&&t>=360&&t<540?'drought':'none'})
 return {cells,ms:performance.now()-begin,threadId}
}
if(parentPort)parentPort.on('message',x=>parentPort.postMessage(block(x)))
else{
 const root='experiments/mvp15-r1-integrated/'
 let code=fs.readFileSync(root+'coupled-world.mjs','utf8')
 const anchor='for(let t=w.state.time;t<end;t++)'
 assert.equal(code.split(anchor).length,2)
 code=code.replace(anchor,'globalThis.frames.push(structuredClone(w.cells));'+anchor)
 fs.writeFileSync(root+'frames.generated.mjs',code)
 const C=await import('./frames.generated.mjs')
 const {create}=await import('../mvp15-cloud-dispatch/session.mjs')
 const {sourceBundle}=await import('../mvp15-a2-native-input/profiles.mjs')
 const scenario=process.argv[2],seed=scenario==='normal'?37:29
 const n=await create({n:100,scenario,seed}),a=await n.save()
 for(let i=0;i<24;i++)n.advance(i)
 const start=C.opening(1e6,scenario,seed,await sourceBundle(a,await n.save()))
 globalThis.frames=[]
 const world=await C.advance(start,1440)
 assert.equal(world.stats.natureSteps,11520)
 const hash=x=>createHash('sha256').update(JSON.stringify(x,(_,v)=>typeof v==='bigint'?v+'n':v)).digest('hex')
 let ref
 for(let i=0;i<3;i++)for(const count of i%2?[4,2,1]:[1,2,4]){
  const before=process.cpuUsage(),t0=performance.now()
  const pool=count===1?[]:Array.from({length:count},()=>new Worker(new URL(import.meta.url)))
  const values=[],threads=new Set();let critical=0
  for(let j=0;j<frames.length;j++){
   const cells=frames[j],start=j*60
   const result=count===1?[block({cells:structuredClone(cells),start,offset:0})]:
    await Promise.all(pool.map(async(w,k)=>{
     const offset=k*8/count
     w.postMessage({cells:cells.slice(offset,offset+8/count),start,offset})
     return (await once(w,'message'))[0]
    }))
   critical+=Math.max(...result.map(x=>x.ms))
   result.forEach(x=>threads.add(x.threadId));values.push(result.flatMap(x=>x.cells))
  }
  await Promise.all(pool.map(w=>w.terminate()))
  const wall=performance.now()-t0,cpu=process.cpuUsage(before),digest=hash(values)
  ref??=digest;assert.equal(digest,ref);assert.equal(threads.size,count)
  console.log(JSON.stringify({scenario,count,wall,critical,overhead:wall-critical,cpu,threads:[...threads],digest,rss:process.resourceUsage().maxRSS*1024}))
 }
}
