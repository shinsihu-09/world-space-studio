import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {create} from '../mvp15-cloud-dispatch/session.mjs'
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs'
import * as O from '../mvp15-a3-hocf/engine.mjs'
import * as N from './v2-layers-source.generated.generated.mjs'
import * as V from './v2-layers-runtime.generated.mjs'
import {store,reclassify} from './v2-pages.mjs'
const seed=+process.argv[2],scenario=seed===37?'normal':'shortage'
const native=await create({n:100,scenario,seed}),a=await native.save()
for(let i=0;i<24;i++)native.advance(i)
const bundle=await sourceBundle(a,await native.save())
let s=N.opening(1e6,scenario,seed,bundle);s.distribution='W-D12-02/v1'
if(seed===53){
 s.controls.push({time:121,kind:'shock',region:2,risk:9},{time:612,kind:'shock',region:2,risk:0})
 s.controls.sort((a,b)=>a.time-b.time)
}
const root=fs.mkdtempSync(os.tmpdir()+'/d12-'),db=store(root)
const log=[],time=()=>performance.now()
let head=null,oracle=0
function save(dirty){
 const t=time(),v=db.commit(s,head,dirty),end=time()
 head=v.id
 const person=db.readPerson(head,5),lazy=time(),restored=db.restore(head),full=time()
 assert.deepEqual(person,O.person(s,5));assert(O.save(restored)===O.save(s))
 log.push({...v,time:s.time,ms:end-t,lazy:lazy-end,restore:full-lazy})
 s=restored
}
save()
for(const t of [417,418,720,1440,1500]){
 if(seed===53&&t===418){
  s=reclassify(s,42,{scale:'M',reason:'relationship'})
  s=reclassify(s,42,{importance:'VI',reason:'risk'})
  assert.equal(O.person(s,42).cls,'M-VI')
 }
 if(seed===53&&t===720){
  s=reclassify(s,42,{importance:'LE',reason:'release'})
  s=reclassify(s,42,{scale:'B',reason:'influence'})
  assert(O.person(s,42).detail.calls>0)
 }
 const before=O.save(s),ref=O.advance(s,t,'scan'),r=V.advance(s,t,{audit:true})
 assert(O.save(s)===before);assert(O.save(r.state)===O.save(ref.state));oracle+=r.stats.oracle
 s=r.state
 if(t===418){
  assert.throws(()=>db.commit(s,'wrong'),/STALE/)
  const fault=store(root+'/fault')
  const token=fault.commit(db.restore(head),null).id
  assert.throws(()=>fault.commit(s,token,null,true),/BEFORE_HEAD/)
  assert.equal(fault.recover().id,token)
  assert.equal(db.recover().id,head)
 }
 save(r.stats.controlEvents||seed===53?null:r.stats.dirty)
}
const start=time(),gc=db.gc(),gcMs=time()-start
const prior=db.head()[1]
fs.truncateSync(root+'/'+head,11)
assert.equal(db.recover().id,prior)
assert.equal(db.restore(prior).time,1440)
console.log(JSON.stringify({seed,log,oracle,gc,gcMs,events:s.precisionEvents,rollback:true,counts:s.counts,rss:process.resourceUsage().maxRSS*1024}))
fs.rmSync(root,{recursive:true})
