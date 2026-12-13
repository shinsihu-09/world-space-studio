// Compile posting topology, never amounts. Each direction retains source order.
import {column} from './q-columns.mjs'
export function segments(field){
 let plan
 return rows=>{
  if(!plan||plan.n!==rows.length||rows.some((r,i)=>plan.from[i]!==r.from||plan.to[i]!==r.to||plan.element[i]!==r.element)){
   const bins=Object.create(null)
   for(const [i,r] of rows.entries()){
    const e=bins[r.element]??=Object.create(null)
    for(const key of ['from','to'])((e[r[key]]??={from:[],to:[]})[key]).push(i)
   }
   for(const e of Object.values(bins))for(const pair of Object.values(e))for(const k of ['from','to']){
    const ids=pair[k]
    pair[k]=column(ids.length,i=>ids[i])
   }
   plan={bins,n:rows.length,from:rows.map(r=>r.from),to:rows.map(r=>r.to),element:rows.map(r=>r.element)}
  }
  const bins=plan.bins
  return (element,key,direction)=>{
   const ids=bins[element]?.[key]?.[direction]
   if(!ids)return 0
   let s=0,c=0
   for(let i=0;i<ids.length;i++){
    const x=rows[ids[i]][field],t=s+x
    c+=Math.abs(s)>=Math.abs(x)?(s-t)+x:(x-t)+s
    s=t
   }
   return s+c
  }
 }
}
