import {Pool,session,job,dag} from './pool.mjs';
import {B,K,read,assert,sha} from './base.mjs';
const pool=new Pool(2),raw=read('100-normal'),ref=await K.restore(raw);ref.run(3);const expected=await ref.save();
try{
 assert.deepEqual(await pool.batch([],1,'region'),[]);
 const j=job('x',1,'region',1);assert.throws(()=>dag([j,j],1),/DUPLICATE/);assert.throws(()=>dag([j],2),/STALE/);
 assert.throws(()=>dag([job('x',1,'region',1,['x'])],1),/CYCLE/);
 assert.throws(()=>dag(Array(17).fill(j),1),/QUEUE/);
 assert.throws(()=>j.reads.push('x'));
 for(const [fault,why] of Object.entries({duplicate:'DUPLICATE',stale:'STALE_OWNER',owner:'STALE_OWNER',malformed:'INVALID',invalid:'INVALID',missing:'TIMEOUT',crash:'EXIT',cancel:'CANCEL'})){
  const k=await session(raw,pool),ctrl=new AbortController();
  const attempt=k.run(3,{fault:fault==='cancel'?'delay':fault,signal:ctrl.signal,tick:2});
  assert.throws(()=>k.save(),/BUSY/);if(fault==='cancel')setTimeout(()=>ctrl.abort(),15);
  await assert.rejects(attempt,new RegExp(why));assert(await k.save()===raw);assert.equal(pool.slots.length,0);
  const snap=k.snapshot();snap.life.people[0].ageDays++;assert(await k.save()===raw);
  await k.run(3);assert(await k.save()===expected);
  console.log(JSON.stringify({fault,why,rollback:sha(raw),retry:sha(expected)}));
 }
 for(const fault of ['crash','delay']){
  const k=await session(raw,pool),reason=await k.run(3,{fault,retry:true,tick:2});
  assert.equal(reason,fault==='delay'?undefined:'EXIT');assert(await k.save()===expected);
 }
 console.log(JSON.stringify({automaticRetry:true,delayedA:true,stats:pool.stats}));
}finally{await pool.close()}
