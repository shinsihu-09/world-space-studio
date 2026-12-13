// In the pinned policy only the current region writes inventory. The
// neighbor risk is immutable between controls. Join all possible move edges.
import {Worker,parentPort,threadId} from 'node:worker_threads'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import * as Q from './q-runtime.generated.mjs'
import {create} from '../mvp15-cloud-dispatch/session.mjs'
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs'
import {opening} from './v2-layers-source.generated.generated.mjs'
const root='experiments/mvp15-r1-integrated/',now=()=>performance.now()
function partition(s,n){
 const labels=s.regions.map((_,i)=>i)
 for(let i=0;i<8;i++){
  const j=(i+1)%8,a=s.regions[i].risk,b=s.regions[j].risk
  if(a>=7||a/10>b/10+.2){
   const from=labels[j],to=labels[i]
   for(let k=0;k<8;k++)if(labels[k]===from)labels[k]=to
  }
 }
 const owners=labels.map(l=>l%n)
 return Array.from({length:n},(_,i)=>({owned:owners.flatMap((v,j)=>v===i?[j]:[]),
  part:{time:s.time,groups:s.groups.filter(g=>owners[g.region]===i),regions:s.regions,controls:[],counts:Object.fromEntries(Object.keys(s.counts).map(k=>[k,0]))}}))
}
if(parentPort){
 const {advance}=await import('./q-part.generated.mjs')
 parentPort.on('message',({owned,part,end})=>{
  const begin=now(),{state,stats}=advance(part,end)
  assert(state.groups.every(g=>owned.includes(g.region)))
  for(let j=0;j<8;j++)if(!owned.includes(j))assert.deepEqual(part.regions[j],state.regions[j])
  parentPort.postMessage({owned,state,threadId,ms:now()-begin,localTimes:stats.eventInstants})
 })
}else{
 // The global ledger validator is called before splitting and after every
 // atomic join. Shards instead verify local clock, membership and delta totals.
 const code=fs.readFileSync(root+'q-runtime.generated.mjs','utf8')
 assert.equal(code.split('original.validate(').length,3)
 fs.writeFileSync(root+'q-part.generated.mjs',code.replace('original.validate(previous);','assert(!previous.controls.length);').replace('original.validate(s);','assert(s.groups.every(g=>g.last<=target&&g.next>target));'))
 const [scenario,size]=process.argv.slice(2),n=+size,seed=scenario==='normal'?37:29
 const native=await create({n:100,scenario,seed}),a=await native.save()
 for(let i=0;i<24;i++)native.advance(i)
 let s=opening(1e6,scenario,seed,await sourceBundle(a,await native.save()))
 s.distribution='W-D12-02/v1'
 const baseline=Q.advance(s,1440),expect=Q.save(baseline.state)
 const start=now(),cpu=process.cpuUsage(),workers=Array.from({length:n},()=>new Worker(new URL(import.meta.url)))
 const ids=new Set(),blocks=[]
 try{
  while(s.time<1440){
   Q.validate(s)
   const end=Math.min(1440,(s.controls[0]?.time??Infinity)-1)
   if(end===s.time){s=Q.advance(s,end+1).state;continue}
   const begin=now(),tasks=partition(s,n),dispatch=now()
   const results=await Promise.all(tasks.map(async(task,i)=>{
    const w=workers[i];w.postMessage({...task,end});return (await once(w,'message'))[0]
   }))
   const joined=now(),regions=s.regions.slice(),counts={...s.counts}
   for(const x of results){
    ids.add(x.threadId)
    for(const j of x.owned)regions[j]=x.state.regions[j]
    for(const k in counts)counts[k]+=x.state.counts[k]
   }
   const groups=results.flatMap(x=>x.state.groups).sort((a,b)=>a.lo-b.lo)
   assert.equal(groups.length,s.groups.length)
   s={...s,groups,counts,regions,time:end};Q.validate(s)
   blocks.push({end,partition:dispatch-begin,wait:joined-dispatch,join:now()-joined,span:Math.max(...results.map(x=>x.ms)),localTimes:results.map(x=>x.localTimes)})
  }
 }finally{await Promise.all(workers.map(w=>w.terminate()))}
 const ms=now()-start,used=process.cpuUsage(cpu),raw=Q.save(s),full=now()-start
 assert(raw===expect);assert.equal(Q.summary(s).active,1e6);assert.equal(ids.size,n)
 assert(Q.save(Q.advance(Q.restore(raw),1500).state)===Q.save(Q.advance(baseline.state,1500).state))
 console.log(JSON.stringify({scenario,n,ms,full,used,rss:process.resourceUsage().maxRSS*1024,threads:[...ids],blocks,digest:createHash('sha256').update(raw).digest('hex')}))
}
