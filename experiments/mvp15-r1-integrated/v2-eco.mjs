import fs from 'node:fs'
import assert from 'node:assert/strict'
import {create} from '../mvp15-cloud-dispatch/session.mjs'
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs'
import * as C from './coupled-world.mjs'
import * as O from '../mvp15-a3-hocf/engine.mjs'
const root='experiments/mvp15-r1-integrated/'
let r=fs.readFileSync(root+'v2-layers-runtime.generated.mjs','utf8').replaceAll('../mvp15-a3-hocf/engine.mjs','./region-engine.generated.mjs')
r=r.replace('const stats={','const stats={flux:s.regions.map(()=>({foodConsumed:0,waterConsumed:0,acceptedWork:0})),')
r=r.replaceAll(/layered\(s,g,(t|g.next),graph\);/g,`{
 const row=stats.flux[g.region],f=s.counts.foodConsumed,w=s.counts.waterConsumed,a=g.denied;
 layered(s,g,$1,graph);
 row.foodConsumed+=s.counts.foodConsumed-f;row.waterConsumed+=s.counts.waterConsumed-w;
 if(g.lastKind==='work'&&a===g.denied)row.acceptedWork+=k
}`)
fs.writeFileSync(root+'v2-flux.generated.mjs',r)
let c=fs.readFileSync(root+'coupled-world.mjs','utf8')
c="import * as V from './v2-flux.generated.mjs';\n"+c.replace("await D.advance(w.state,end,'scan',{pool})","await V.advance(w.state,end)")
c=c.replace('for(let i=0;i<w.cells.length;i++)post',`const pre=w.state.regions.map(r=>({...r}));
  for(let i=0;i<w.cells.length;i++)post`).replace('if(fail)throw',`console.log(JSON.stringify({end,pre,post:w.state.regions,flux:result.stats.flux,accepted:w.state.counts.accepted,denied:w.state.counts.denied}));if(fail)throw`)
fs.writeFileSync(root+'v2-world.generated.mjs',c)
const V=await import('./v2-world.generated.mjs')
const scenario=process.argv[2],seed=scenario==='normal'?37:29
const n=await create({n:100,scenario,seed}),a=await n.save()
for(let i=0;i<24;i++)n.advance(i)
const bundle=await sourceBundle(a,await n.save()),start=C.opening(1e6,scenario,seed,bundle)
const world=await V.advance(start,1440),ref=await C.advance(start,1440)
assert(await V.save(world)===await C.save(ref))
const control=O.advance(O.opening(1e6,scenario,seed,bundle,false),1440,'scan').state
console.log(JSON.stringify({exact:true,summary:C.summary(world),control:control.counts}))
assert.notEqual(world.state.counts.accepted,control.counts.accepted,'NO_CAUSAL_CHANGE')
