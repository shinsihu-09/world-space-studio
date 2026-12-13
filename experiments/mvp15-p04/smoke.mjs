import {Pool,session} from './pool.mjs';
import {K,read,assert,sha} from './base.mjs';
const p=new Pool(2);
try{
 const raw=read('100-normal'),k=await session(raw,p),r=await K.restore(raw);r.run(12);await k.run(12);assert(await k.save()===await r.save());console.log(sha(await k.save()),p.stats);
}finally{await p.close()}
