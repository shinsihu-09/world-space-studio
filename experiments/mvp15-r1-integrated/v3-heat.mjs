// Probe in an isolated build, restore the generated module even on failure.
import fs from 'node:fs'
import assert from 'node:assert/strict'
const file='preview/w02-natural/planet-heat.js',s=fs.readFileSync(file,'utf8'),anchor='remove(\'longwave\',k,j);'
assert.equal(s.split(anchor).length,2)
try{
 fs.writeFileSync(file,s.replace(anchor,`console.log(JSON.stringify([k,temperature(k),temperature(k)**4,emissivity,a,DT,j]));`+anchor))
 const {create}=await import('../mvp15-cloud-dispatch/session.mjs')
 const world=await create({n:100,scenario:'normal',seed:37})
 for(let i=0;i<3;i++)world.advance(i)
}finally{fs.writeFileSync(file,s)}
