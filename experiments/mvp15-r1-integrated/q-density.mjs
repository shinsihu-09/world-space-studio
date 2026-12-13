import fs from 'node:fs'
import assert from 'node:assert/strict'
const root='experiments/mvp15-r1-integrated/'
const source=fs.readFileSync(root+'q-pages.generated.mjs','utf8')
assert.equal(source.split('{level:6}').length,2)
fs.writeFileSync(root+'q-fast.generated.mjs',source.replace('{level:6}','{level:1}'))
let s=fs.readFileSync(root+'q-audit.generated.mjs','utf8')
s=s.slice(0,s.indexOf('const root=fs.mkdtempSync')).replace("./q-pages.generated.mjs","./q-fast.generated.mjs")
s+=`
const paths=['field-pages','q-fast','q-pages']
const stores=[]
for(const name of paths){
 const mod=await import('./'+name+'.generated.mjs')
 const root=fs.mkdtempSync(os.tmpdir()+'/q-density-')
 stores.push({root,db:mod.store(root),head:null,name})
}
const samples=[]
for(const t of [0,417,418,720,1440,1500,2880,4320]){
 const begin=performance.now()
 const r=t?V.advance(s,t):null
 if(r)s=r.state
 const advance=performance.now()-begin,raw=O.save(s)
 for(const entry of stores){
  const {db,name}=entry
  const a=performance.now(),commit=db.commit(s,entry.head),b=performance.now()
  entry.head=commit.id
  const one=db.readPerson(entry.head,999999),c=performance.now(),state=db.restore(entry.head),d=performance.now()
  assert.deepEqual(one,O.person(s,999999));assert(O.save(state)===raw)
  const e=performance.now(),removed=db.gc(),f=performance.now()
  assert(O.save(db.recover().state)===raw)
  samples.push({t,name,advance,commit:b-a,query:c-b,restore:d-c,gc:f-e,removed,bytes:commit.bytes,volume:fs.readdirSync(entry.root).reduce((v,k)=>v+fs.statSync(entry.root+'/'+k).size,0)})
  if(name==='q-fast')entry.restored=state
 }
 s=stores[1].restored
}
console.log(JSON.stringify({seed,samples}))
for(const x of stores)fs.rmSync(x.root,{recursive:true})
`
fs.writeFileSync(root+'q-density-run.generated.mjs',s)
await import('./q-density-run.generated.mjs')
