import fs from 'node:fs'
import os from 'node:os'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {create} from '../mvp15-cloud-dispatch/session.mjs'
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs'
import * as I from './ablation.generated.mjs'
import * as L from './layers-runtime.mjs'
import * as N from './v2-layers-source.generated.generated.mjs'
import * as V from './v2-layers-runtime.generated.mjs'
const [scenario,profile,mode,trial]=process.argv.slice(2),seed=scenario==='normal'?37:29
const hash=x=>createHash('sha256').update(x).digest('hex'),now=()=>performance.now()
assert(os.availableParallelism()<=4)
let tick=Infinity
for(let i=0;i<10000;i++){const t=now(),dt=now()-t;if(dt>0)tick=Math.min(tick,dt)}
const begin=now(),native=await create({n:100,scenario,seed}),a=await native.save()
for(let i=0;i<24;i++)native.advance(i)
const bundle=await sourceBundle(a,await native.save())
function step(s,t){return mode==='individual'?I.advance(s,t,'scan',{expanded:true}):mode==='first'?L.advance(s,t):V.advance(s,t)}
const t0=now(),s=(profile==='legacy'?L:N).opening(1e6,scenario,seed,bundle)
if(profile!=='legacy')s.distribution='W-D12-02/v1'
const t1=now(),r=step(s,1440),t2=now(),raw=L.save(r.state),t3=now()
const path='results/'+[scenario,profile,mode,trial].join('-')
const fd=fs.openSync(path+'.tmp','w');fs.writeFileSync(fd,raw);fs.fsyncSync(fd);fs.closeSync(fd)
fs.renameSync(path+'.tmp',path+'.save');const dir=fs.openSync('results','r');fs.fsyncSync(dir);fs.closeSync(dir)
const t4=now(),restored=L.restore(fs.readFileSync(path+'.save','utf8')),t5=now()
assert(L.save(restored)===raw);fs.unlinkSync(path+'.save')
const summary=L.summary(restored);assert.equal(summary.active,1e6);assert.deepEqual(summary.ledger,s.initial)
if(mode==='individual')assert(r.stats.individualAudit&&r.stats.transitionCalls===r.stats.personActions)
const next=hash(L.save(step(restored,1500).state))
const {dirty,...stats}=r.stats
const row={scenario,profile,mode,trial,host:hash(os.hostname()),node:process.version,cpu:os.availableParallelism(),tick,prep:t0-begin,init:t1-t0,compute:t2-t1,save:t3-t2,total:t3-t0,disk:t4-t3,durable:t4-t0,withInput:t4-begin,restore:t5-t4,verify:now()-t5,rss:process.resourceUsage().maxRSS*1024,bytes:Buffer.byteLength(raw),initial:hash(L.save(s)),final:hash(raw),next,stats,summary}
assert(row.rss<2**31);fs.writeFileSync(path+'.json',JSON.stringify(row));console.log(path,row.compute,row.total,row.final,next)
