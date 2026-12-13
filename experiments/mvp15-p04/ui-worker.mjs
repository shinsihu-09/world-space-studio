import {restore} from '../mvp15-p02-soa/out-p03/kernel.mjs';
let k;
onmessage=async({data})=>{
 const {token,raw}=data;
 try{
  if(raw)k=await restore(raw);
  const start=performance.now();k.run(12);const ms=performance.now()-start;
  postMessage({token,ms,raw:await k.save(),summary:k.summary()});
 }catch(e){postMessage({token,error:e.message})}
};
