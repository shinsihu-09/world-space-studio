import fs from 'node:fs'
import assert from 'node:assert/strict'
const root='experiments/mvp15-r1-integrated/'
let s=fs.readFileSync(root+'v2-eco.mjs','utf8')
function edit(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b)}
// Same W02 shocks and risk, same initial stocks. Keep returns but remove
// harvest by passing zero work budget in the counterfactual only.
edit("fs.writeFileSync(root+'v2-world.generated.mjs',c)",`fs.writeFileSync(root+'v3-world.generated.mjs',c)
fs.writeFileSync(root+'v3-off.generated.mjs',c.replace('let work=flux.acceptedWork','let work=0'))
const Off=await import('./v3-off.generated.mjs')`)
edit("import('./v2-world.generated.mjs')","import('./v3-world.generated.mjs')")
edit('const row=stats.flux[g.region],',`const reg=s.regions[g.region],row=stats.flux[g.region],`)
edit('row.foodConsumed+=',`row.minFood=Math.min(row.minFood??Infinity,reg.food);row.minWater=Math.min(row.minWater??Infinity,reg.water);
 if(g.denied>a&&['buyWater','buyFood'].includes(g.lastKind))row.denials=(row.denials??0)+1;
 row.foodConsumed+=`)
edit('const control=O.advance',`const same=await Off.advance(start,1440)
console.log(JSON.stringify({case:'harvest',on:world.state.counts,off:same.state.counts}))
if(scenario==='normal'){
 const scarce=structuredClone(start)
 for(const r of scarce.state.regions)r.water=Math.floor(r.water/10)
 const delta=start.state.regions.reduce((n,r,i)=>n+r.water-scarce.state.regions[i].water,0)
 scarce.state.initial.water-=delta
 scarce.initial.water-=delta*.0001
 const on=await V.advance(scarce,1440),off=await Off.advance(scarce,1440)
 console.log(JSON.stringify({case:'water10pct',on:on.state.counts,off:off.state.counts}))
}
const control=O.advance`)
fs.writeFileSync(root+'v3-eco-run.generated.mjs',s)
await import('./v3-eco-run.generated.mjs')
