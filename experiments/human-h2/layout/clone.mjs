import {types} from "node:util";
// Exact plain-data clone; native fallback for anything outside our state domain.
const unsupported=Symbol('native required');
export function cloneState(root){
 const seen=new Map();
 function copy(x){
  if(x===null||typeof x==='undefined'||typeof x==='number'||typeof x==='string'||typeof x==='boolean'||typeof x==='bigint')return x;
  if(typeof x!=='object')throw unsupported;
  const cached=seen.get(x);if(cached!==undefined)return cached;
  if(types.isProxy(x))throw unsupported;
  const arr=Array.isArray(x),proto=Object.getPrototypeOf(x);
  if(arr?proto!==Array.prototype:proto!==Object.prototype)throw unsupported;
  const out=arr?new Array(x.length):{};seen.set(x,out);
  // State properties are ordinary enumerable data fields. Accessors and unusual
  // descriptors are delegated to native clone without invoking any getter here.
  for(const k of Object.keys(x)){
   const d=Object.getOwnPropertyDescriptor(x,k);if(!d||!Object.hasOwn(d,'value'))throw unsupported;
   const v=copy(d.value);if(k==='__proto__')Object.defineProperty(out,k,{value:v,writable:true,enumerable:true,configurable:true});else out[k]=v;
  }
  return out;
 }
 try{return copy(root);}catch(e){if(e!==unsupported)throw e;return structuredClone(root);}
}
