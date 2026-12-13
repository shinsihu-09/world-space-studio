// Immutable generation handles. A control may split or coalesce ID ranges.
// Only direct descendants of a restored checkpoint can inherit references.
const indexes=new WeakMap()
export function attach(s,id,refs){
 const ranges=[];let offset=0
 for(const r of refs){ranges.push([r.key,offset,offset+r.n]);offset+=r.n}
 indexes.set(s,{id,ranges})
}
export function track(previous,s,dirty,controls){
 const origin=indexes.get(previous)
 if(!origin||controls||origin.dirty||previous.groups.length!==s.groups.length)return
 const pages=new Set()
 for(const id of dirty)pages.add(id>>>7)
 indexes.set(s,{...origin,dirty:pages})
}
export function rangesFor(s,base){
 const x=indexes.get(s)
 return x?.dirty&&x.id===base?x:null
}
