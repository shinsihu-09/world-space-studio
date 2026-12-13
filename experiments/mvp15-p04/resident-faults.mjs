import {residentSession} from './resident.mjs';
import {K,read,assert,sha} from './base.mjs';

const raw=read('100-normal');
const baseline=await K.restore(raw);
baseline.run(4);
const expected=await baseline.save();
for(const n of [1,2]){
  for(const fault of ['crash','missing','stale','owner','invalid','malformed','duplicate','partial','mutation','corrupt']){
    const k=await residentSession(raw,n);
    try{
      await assert.rejects(k.run(4,{fault,tick:3}));
      assert.equal(await k.save(),raw,fault);
      assert.equal(k.diagnostics().committedEpoch,null);
      await k.run(4);
      assert.equal(await k.save(),expected,fault+' resync');
      console.log(JSON.stringify({n,fault,rollback:true,resync:true,hash:sha(expected)}));
    }finally{await k.close();}
  }
  const k=await residentSession(raw,n);
  try{
    const abort=new AbortController();
    const running=k.run(4,{signal:abort.signal});
    assert.throws(()=>k.save(),/BUSY/);
    abort.abort();
    await assert.rejects(running,/CANCEL/);
    assert.equal(await k.save(),raw);
    await k.run(4,{fault:'invalid',tick:3,retry:true});
    assert.equal(await k.save(),expected);
    assert.equal(k.diagnostics().route,'serial fallback');
    console.log(JSON.stringify({n,cancel:true,saveWhileRunning:'rejected',fallback:'exact'}));
  }finally{await k.close();}
}
