import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const root='experiments/mvp15-r1-integrated/'
function read(name,pin){
 const path=root+name+'.mjs'
 if(pin)assert.equal(execFileSync('git',['hash-object',path],{encoding:'utf8'}).trim(),pin)
 return fs.readFileSync(path,'utf8')
}
function swap(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b)}
const emit=(name,s)=>fs.writeFileSync(root+'q-'+name+'.generated.mjs',s)
let p=read('field-pages.generated').replaceAll('D12F3','Q4C1')
p=swap(p,'if(!ref.base)return data','if(!ref.base)return decode(data,get(ref.dict))')
p=swap(p,'const rows=get(ref.base)','const rows=decode(get(ref.base),get(ref.dict))')
p=swap(p,'base:prev.hash','dict:prev.dict,base:prev.hash')
p=swap(p,'hash:put(rows)','...encode(s,rows,put)')
p=swap(p,'keep.add(r.hash)','keep.add(r.dict);keep.add(r.hash)')
p=swap(p,'{level:1}','{level:6}')
emit('pages',"import {encode,decode} from './q-dense.mjs'\n"+p)
let r=read('q-runtime.generated')
r=swap(r,'resident.set(s,clocks)','resident.set(s,clocks)')
r=swap(r,'return {state:s,stats};','track(previous,s,dirty,stats.controlEvents);return {state:s,stats};')
emit('resident',"import {track} from './field-index.generated.mjs'\n"+r)
let a=read('field-audit.generated').replace('./field-runtime.generated','./q-resident.generated').replace('./field-pages.generated','./q-pages.generated')
a=swap(a,'const before=O.save(s),ref=O.advance(s,t,\'scan\'),r=',"const before=O.save(s),ref=O.advance(s,t,'scan'),begin=time(),r=")
a=swap(a,' s=r.state',' s=r.state')
a=swap(a,'assert(O.save(s)===before);','const elapsed=time()-begin;assert(O.save(s)===before);')
a=swap(a,'save(r.stats.controlEvents||seed===53?null:r.stats.dirty)','save(r.stats.controlEvents||seed===53?null:r.stats.dirty);log.at(-1).auditAdvance=elapsed;log.at(-1).volume=fs.readdirSync(root).reduce((n,f)=>n+fs.statSync(root+"/"+f).size,0)')
emit('audit',a)
