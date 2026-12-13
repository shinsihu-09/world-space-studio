import assert from 'node:assert/strict';import os from 'node:os';import {readFileSync} from 'node:fs';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import {openSession} from '../mvp15-p07-session/session.mjs';
export const create=async j=>{const w=B.createVillage(j.n,j.scenario,'normal','normal','infrastructure','adaptive','normal',j.seed);return openSession(await B.save(w),{mode:'sensed',spatial:{initialize:true,seed:j.seed},psychology:{initialize:true,seed:j.seed},planning:{initialize:true},learning:{initialize:true,seed:j.seed},cooperation:{initialize:true},invention:{initialize:true,seed:j.seed}})};
export const reopen=x=>openSession(x.world,{mode:'sensed',sidecar:x.sidecar,spatial:{save:x.spatial},psychology:{save:x.psychology},planning:{save:x.planning},learning:{save:x.learning},cooperation:{save:x.cooperation},invention:{save:x.invention}});
export async function check(save,rev,n){
 const w=await B.restore(save.world);assert.equal(w.revision,rev);assert.equal(w.life.people.length,n);const m=B.metrics(w);
 for(const k of ['water','C','N','P'])assert(Math.abs(m.balance[k])<1e-6);
 assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);
}
export function guard(start){const n=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
 const max=n('/sys/fs/cgroup/memory.max'),used=n('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(max)&&Number.isFinite(used)?Math.floor(.7*(max-used)):Infinity);
 const rss=process.memoryUsage().rss;assert(rss<Math.min(cap,1.5*2**30));assert(process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000);return rss;
}
