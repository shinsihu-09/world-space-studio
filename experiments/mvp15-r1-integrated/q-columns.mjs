// A finite exact domain, evaluated once per input value, not once per actor.
// Ordered floating point operations in the pinned H07 projection are significant.
export function column(n,f){
 const a=new Float64Array(n)
 for(let i=0;i<n;i++)a[i]=f(i)
 return a
}
export function features(){
 const scale=[.55,.8,1],clamp=x=>Math.min(1,Math.max(0,x))
 return {h:column(91,i=>i/90),w:column(61,i=>i/60),f:column(181,i=>i/180),
 e:scale.map(k=>column(91,i=>clamp(i/90*2000*k/(2000*k)))),
 d:scale.map(k=>column(61,i=>clamp(i/60*1.5*k/(1.5*k))))}
}
export const resident=new WeakMap()
export class Clocks{
 constructor(n){
  this.h=new Float64Array(n);this.w=new Float64Array(n);this.f=new Float64Array(n)
  this.rows=new Array(n);this.used=0;this.slots=new Map()
 }
 bind(g){
  const i=this.slots.get(g.lo)??this.used++
  if(i>=this.h.length)throw Error('CLOCK_CAPACITY')
  this.slots.set(g.lo,i);this.rows[i]=g;this.write(i,g)
 }
 write(i,g){
  this.h[i]=g.hunger-g.last;this.w[i]=g.thirst-g.last;this.f[i]=g.fatigue-g.last
 }
 // Clock slopes are identical until the next personal reset. No inventory
 // or region reads allowed in the vector stage. Saturation is applied later.
 project(ids,t,out){
  const {h,w,f,slots,rows}=this
  for(let j=0;j<ids.length;j++){
   const i=slots.get(ids[j]),g=rows[i]
   g.hunger=h[i]+t;g.thirst=w[i]+t;g.fatigue=f[i]+t
   if(!Number.isSafeInteger(g.hunger)||!Number.isSafeInteger(g.thirst)||!Number.isSafeInteger(g.fatigue))throw Error('D12_TIME_OVERFLOW')
   out[j]=i
  }
 }
}
