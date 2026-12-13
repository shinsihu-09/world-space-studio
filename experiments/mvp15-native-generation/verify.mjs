import assert from 'node:assert/strict';import {mkdirSync,readFileSync,writeFileSync,mkdtempSync,rmSync,readdirSync} from 'node:fs';import {join} from 'node:path';import os from 'node:os';import * as B from '../w09-recovery/generated/world-p03.mjs';import {openSession} from '../mvp15-p07-session/session.mjs';import {openStore} from './store.mjs';
const out='native-generation-evidence';mkdirSync(out,{recursive:true});const started=performance.now(),mode=process.argv[2],seed=Number(process.argv[3]??17),n=Number(process.argv[4]??100),scenario=process.argv[5]??'normal',ticks=n===1000?12:24;
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}},cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);
let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-started<115000)}
const options={mode:'sensed',spatial:{initialize:true,seed},psychology:{initialize:true,seed},planning:{initialize:true},learning:{initialize:true,seed},cooperation:{initialize:true},invention:{initialize:true,seed}};
const reopen=x=>openSession(x.world,{mode:'sensed',sidecar:x.sidecar,spatial:{save:x.spatial},psychology:{save:x.psychology},planning:{save:x.planning},learning:{save:x.learning},cooperation:{save:x.cooperation},invention:{save:x.invention}});
async function validate(x,id,rev){const w=await B.restore(x.world);assert.equal(w.revision,rev);assert.equal(w.life.cognition.worldId,id);const s=await reopen(x);assert.deepEqual(await s.save(),x)}
function ledger(w){const m=B.metrics(w);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P'])assert(Math.abs(m.balance[k])<1e-6)}
function locate(d,n){for(const e of readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory()){const f=locate(p,n);if(f)return f}else if(e.name===n)return p}}
const rows=[];
async function run(raw,steps,label){
 const root=mkdtempSync(join(os.tmpdir(),'native-generation-'));try{
 const store=openStore(root),s=await openSession(raw,options),world=await B.restore(raw),id=world.life.cognition.worldId,first=world.revision;
 let last=null,prev=null,checks=0,publications=0,records=0,reused=0,lastSet=new Set(),storageMs=0;
 for(let t=0;t<=steps;t++){if(t)s.advance(first+t-1);if(t%4!==0&&t!==steps)continue;
  const x=await s.save(),rev=first+t,a=performance.now(),p=await store.publish(x,{expected:last,worldId:id,revision:rev,validate});storageMs+=performance.now()-a;prev=last;last=p.id;publications++;
  const v=store.recover();assert.equal(v.id,last);assert.equal(v.fallback,false);assert.deepEqual(v.save,x);checks++;
  const w=await B.restore(v.save.world);ledger(w);
  const pageSet=new Set(Object.values(p.manifest.parts).flatMap(z=>z.pages.map(y=>y.hash)));for(const h of pageSet)if(lastSet.has(h))reused++;lastSet=pageSet;
  for(const k of ['psychology','planning','learning','cooperation','invention']){const all=JSON.parse(JSON.parse(x[k]).payload).state.people;assert.equal(p.manifest.parts[k].count,all.length);for(const row of all.slice(0,4)){assert.deepEqual(store.readRecord(last,k,row.id),row);records++}}
  assert.equal(store.readRecord(last,'psychology','missing-person'),null);guard()
 }
 const saved=await s.save();assert.deepEqual(store.restore(last).save,saved);
 await assert.rejects(()=>store.publish(saved,{expected:'bad',worldId:id,revision:first+steps+1,validate}),/CAS/);
 await assert.rejects(()=>store.publish(saved,{expected:last,worldId:id,revision:first+steps,validate}),/GENERATION/);
 await assert.rejects(()=>store.publish(saved,{expected:last,worldId:'foreign',revision:first+steps+1,validate}),/GENERATION/);
 await assert.rejects(()=>store.publish(saved,{expected:last,worldId:id,revision:first+steps+1,validate}),/Expected values/);
 assert.equal(store.current().current,last);assert.deepEqual(store.recover().save,saved);
 const restored=await reopen(store.recover().save);s.advance(first+steps);restored.advance(first+steps);assert.deepEqual(await restored.save(),await s.save());guard();
 // Corrupt only the newest manifest; explicit fallback to the prior good generation.
 assert(prev);const latest=join(root,'blobs',last);writeFileSync(latest,'corrupt');assert.throws(()=>store.restore(last),/CHECKSUM/);const fallback=store.recover();assert(fallback.fallback);assert.equal(fallback.id,prev);await validate(fallback.save,id,fallback.manifest.revision);
 rows.push({label,population:world.life.people.length,steps,publications,checks,records,reusedPages:reused,storageMs,nextExact:true,cas:true,corruptionFallback:true,revision:first+steps,previousRevision:fallback.manifest.revision,aggregateComputed:0,scope:'lossless storage only; all native agents still compute individually'});guard();
 }finally{rmSync(root,{recursive:true,force:true})}
}
if(mode==='archive'){for(const day of [1,7,45,90]){const p=locate('archived','human-'+day+'.json');assert(p);await run(readFileSync(p,'utf8'),1,'day '+day)}}
else if(mode==='live'){const w=B.createVillage(n,scenario,'normal','normal','infrastructure','adaptive','normal',seed);await run(await B.save(w),ticks,scenario+' / '+seed)}
else throw Error('MODE');
const result={status:'NATIVE_GENERATION_PASS',mode,rows,peakRSS:peak,wallMs:performance.now()-started};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
