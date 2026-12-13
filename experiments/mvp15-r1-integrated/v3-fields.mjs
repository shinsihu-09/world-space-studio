// Optional single-hop field overlays. The prior full page remains reachable
// for GC until all three retained generations stop referencing it.
import fs from 'node:fs'
import assert from 'node:assert/strict'
const dir='experiments/mvp15-r1-integrated/'
const read=n=>fs.readFileSync(dir+'v3-'+n+'.mjs','utf8')
const emit=(n,s)=>fs.writeFileSync(dir+'field-'+n+'.generated.mjs',s)
function change(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b)}
const imports=s=>change(s,"'./v3-index.mjs'","'./field-index.generated.mjs'")
let index=change(read('index'),"indexes.set(s,{...origin,dirty:pages})",`
 const fields=new Map()
 for(const [key,l,h] of origin.ranges){
  if(!pages.has(key))continue
  const slots=[],delta=[]
  for(let j=l;j<h;j++){
   const row=s.groups[j],old=previous.groups[j]
   if(!dirty.has(row.lo))continue
   if(row.lo!==old.lo||row.hi!==old.hi)return
   const patch={}
   for(const name of Object.keys(row))if(name!=='profile'&&row[name]!==old[name])patch[name]=row[name]
   slots.push(j-l);delta.push(patch)
  }
  if(slots.length&&slots.length*2<h-l)fields.set(key,{slots:Uint8Array.from(slots),delta})
 }
 indexes.set(s,{...origin,dirty:pages,fields})`)
emit('index',index)
emit('runtime',imports(read('resident.generated')))
let s=imports(read('pages.generated')).replaceAll('D12P2','D12F3')
s=change(s,' function restore(',` function rowsOf(ref){
  const data=get(ref.hash)
  if(!ref.base)return data
  const rows=get(ref.base)
  assert.equal(rows.length,ref.n);assert.equal(data.slots.length,data.delta.length)
  for(let j=0;j<data.slots.length;j++)Object.assign(rows[data.slots[j]],data.delta[j])
  return rows
 }
 function restore(`)
s=change(s,'flatMap(r=>get(r.hash))','flatMap(rowsOf)')
s=change(s,'const row=get(r.hash)','const row=rowsOf(r)')
s=change(s,'if(marked&&!marked.has(key)',`if(prev&&!prev.base&&index?.fields.has(key)){
     refs.push({key,lo,hi,n:rows.length,base:prev.hash,hash:put(index.fields.get(key))})
     continue
    }
    if(marked&&!marked.has(key)`)
s=change(s,'keep.add(r.hash)','{keep.add(r.hash);if(r.base)keep.add(r.base)}')
s=change(s,'resident:!!index,','resident:!!index,overlays:refs.filter(r=>r.base).length,')
emit('pages',s)
let audit=read('audit.generated').replace('./v3-resident.generated','./field-runtime.generated').replace('./v3-pages.generated','./field-pages.generated')
audit=change(audit,'s=restored',`if(s.time===418){
   const ids=new Set([5,42,999999,...s.groups.filter(x=>x.detail).slice(-5).map(x=>x.lo)])
   for(const i of ids)assert.deepEqual(db.readPerson(head,i),O.person(s,i))
   db.gc();assert(O.save(db.restore(head))===O.save(s))
  }
  s=restored`)
emit('audit',audit)
