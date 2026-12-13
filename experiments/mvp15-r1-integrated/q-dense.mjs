// Separate immutable membership from dynamic columns. Only these bounded
// clock intercepts are read directly from the execution bank.
import {resident} from './q-columns.mjs'
const immutable=new Set(['lo','hi','home','profile'])
const intercept={hunger:'h',thirst:'w',fatigue:'f'}
export function encode(s,rows,put){
 const clocks=resident.get(s),keys=Object.keys(rows[0]).filter(k=>k!=='detail')
 const base={},values={}
 for(const name of keys){
  if(immutable.has(name)){base[name]=rows.map(g=>g[name]);continue}
  const c=intercept[name]
  const a=rows.map(g=>{
   if(!c)return g[name]
   const x=clocks?clocks[c][clocks.slots.get(g.lo)]:g[name]-g.last
   if(x+g.last!==g[name])throw Error('CLOCK_DRIFT')
   return x
  })
  values[name]=typeof a[0]==='number'?Float64Array.from(a):a
 }
 const detail=rows.map(g=>g.detail)
 return {dict:put({keys,base}),hash:put({values,detail})}
}
export function decode(data,dict){
 const {keys,base}=dict,{values,detail}=data
 return detail.map((d,i)=>{
  const row={}
  for(const k of keys){
   const x=(base[k]??values[k])[i]
   row[k]=intercept[k]?x+values.last[i]:x
  }
  if(d!==undefined)row.detail=d
  return row
 })
}
