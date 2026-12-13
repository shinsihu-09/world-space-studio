// One writer per directory, content-addressed immutable generations. Runtime rows
// remain in their original representation. No lossy conversion or event replay.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {serialize,deserialize} from 'node:v8'
import {deflateRawSync,inflateRawSync} from 'node:zlib'
import {createHash,randomUUID} from 'node:crypto'
import {validate,CAPS} from '../mvp15-a3-hocf/engine.mjs'
const sha=b=>createHash('sha256').update(b).digest('hex')
const page=id=>Math.floor(id/128)
const write=(p,b)=>{
 const fd=fs.openSync(p,'wx')
 try{fs.writeFileSync(fd,b);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
export function store(dir){
 fs.mkdirSync(dir,{recursive:true})
 const path=k=>dir+'/'+k
 const sync=()=>{const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
 const head=()=>fs.existsSync(path('HEAD'))?JSON.parse(fs.readFileSync(path('HEAD'))):[]
 function lock(fn){
  fs.mkdirSync(path('writer'))
  try{return fn()}finally{fs.rmdirSync(path('writer'))}
 }
 function get(id){
  assert(/^[a-f0-9]{64}$/.test(id))
  const b=fs.readFileSync(path(id));assert.equal(sha(b),id,'PAGE_HASH')
  return deserialize(inflateRawSync(b,{maxOutputLength:64*1024*1024}))
 }
 function manifest(id){const x=get(id);assert.equal(x.version,'D12P2');return x}
 function restore(id=head()[0]){
  const m=manifest(id)
  const state={...m.meta,groups:m.refs.flatMap(r=>get(r.hash))}
  return validate(state)
 }
 function recover(){
  let error
  for(const id of head())try{return {id,state:restore(id)}}catch(e){error=e}
  throw error??Error('EMPTY')
 }
 function readPerson(id,index){
  const m=manifest(id),r=m.refs.find(x=>x.lo<=index&&index<x.hi)
  assert(r);const row=get(r.hash).find(x=>x.lo<=index&&index<x.hi)
  assert(row);return {...row,id:index}
 }
 function commit(s,expected,dirty=null,fail=false){
  return lock(()=>{
   const ids=head();assert.equal(ids[0]??null,expected,'STALE')
   validate(s)
   const old=new Map(expected?manifest(expected).refs.map(x=>[x.key,x]):[])
   const marked=dirty&&new Set(dirty.map(page))
   let bytes=0,changed=0,reused=0
   function put(x){
    const b=deflateRawSync(serialize(x),{level:1}),id=sha(b)
    if(fs.existsSync(path(id))&&sha(fs.readFileSync(path(id)))===id){reused++;return id}
    const temp=path(randomUUID());write(temp,b);fs.renameSync(temp,path(id))
    bytes+=b.length;changed++;return id
   }
   const buckets=new Map()
   for(const g of s.groups){const k=page(g.lo);if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(g)}
   const refs=[]
   for(const [key,rows] of buckets){
    const prev=old.get(key),lo=rows[0].lo,hi=rows.at(-1).hi
    if(marked&&!marked.has(key)&&prev?.lo===lo&&prev.hi===hi&&prev.n===rows.length){
     // Only a matching base and trusted write-set may use the incremental interface.
     refs.push(prev);reused++
    }else refs.push({key,lo,hi,n:rows.length,hash:put(rows)})
   }
   const id=put({version:'D12P2',meta:{...s,groups:null},refs})
   sync()
   if(fail)throw Error('BEFORE_HEAD')
   const tmp=path(randomUUID()),body=JSON.stringify([...new Set([id,...ids])].slice(0,3))
   write(tmp,body);fs.renameSync(tmp,path('HEAD'));sync()
   return {id,changed,reused,bytes:bytes+body.length,pages:refs.length}
  })
 }
 function gc(){return lock(()=>{
  const keep=new Set(head())
  for(const id of head())for(const r of manifest(id).refs)keep.add(r.hash)
  let bytes=0
  for(const file of fs.readdirSync(dir))if(/^[a-f0-9]{64}$/.test(file)&&!keep.has(file)){
   bytes+=fs.statSync(path(file)).size;fs.unlinkSync(path(file))
  }
  sync();return bytes
 })}
 return {commit,restore,recover,readPerson,gc,head}
}
// External evidence events are explicit inputs, not population quotas.
export function reclassify(s,id,{scale,importance,reason}){
 validate(s);assert(Number.isSafeInteger(id)&&id>=0&&id<s.population&&['risk','influence','relationship','uncertainty','release'].includes(reason))
 const i=s.groups.findIndex(g=>g.hi>id),g=s.groups[i],[a,b]=g.cls.split('-')
 const cls=(scale??a)+'-'+(importance??b);assert(Object.hasOwn(CAPS,cls))
 const role={L:'citizen',LE:'worker',I:'manager',VI:'leader'}[cls.split('-')[1]]
 const one={...g,lo:id,hi:id+1,cls,role,next:Math.min(g.next,s.time+1)}
 const groups=s.groups.slice()
 groups.splice(i,1,...[g.lo<id&&{...g,hi:id},one,id+1<g.hi&&{...g,lo:id+1}].filter(Boolean))
 const same=({lo,hi,...rest})=>JSON.stringify(rest)
 for(let j=groups.indexOf(one);j>=0&&j>=i-1;j--){
  const left=groups[j],right=groups[j+1]
  if(right&&left.cls.endsWith('-L')&&!left.detail&&right.hi-left.lo<=CAPS[left.cls]&&same(left)===same(right))
   groups.splice(j,2,{...left,hi:right.hi})
 }
 return validate({...s,groups,precisionEvents:[...(s.precisionEvents??[]),{time:s.time,id,from:g.cls,to:cls,reason}]})
}
