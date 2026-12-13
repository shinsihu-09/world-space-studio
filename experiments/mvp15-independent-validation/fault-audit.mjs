// D04: independent adversarial checkpoint / transaction audit of pinned P03.
// Semantic corruptions are rehashed deliberately: checksum alone is not validation.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const base='5aa3cffd6e78b3154f8802ea5a8162fbed5509a1',root=path.resolve(process.env.D_ENGINE_ROOT??'engine');
assert.equal(execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),base);
const B=await import(pathToFileURL(path.join(root,'experiments/w09-recovery/generated/world-p03.mjs')));
const K=await import(pathToFileURL(path.join(root,'experiments/mvp15-p02-soa/out-p03/kernel.mjs')));
const sha=x=>createHash('sha256').update(x).digest('hex');
const out=path.resolve('d04-evidence');fs.mkdirSync(out,{recursive:true});
const name=process.argv[2];assert(['fresh','day90'].includes(name));
const rows=[],findings=[],start=performance.now(),limitFiles=['/sys/fs/cgroup/memory.max','/sys/fs/cgroup/memory/memory.limit_in_bytes'],usageFiles=['/sys/fs/cgroup/memory.current','/sys/fs/cgroup/memory/memory.usage_in_bytes'];
const num=p=>{try{const v=Number(fs.readFileSync(p,'utf8').trim());return Number.isFinite(v)&&v>0?v:null}catch{return null}};
const limits=limitFiles.map(num).filter(x=>x!==null),cap=Math.min(2**31,.7*os.freemem(),...limits.map(x=>.7*x));
let peak=0,peakGroup=null;
function guard(){const rss=process.memoryUsage.rss();peak=Math.max(peak,rss);assert(rss<cap,'D04_RSS');for(const p of usageFiles){const v=num(p);if(v!==null){peakGroup=Math.max(peakGroup??0,v);if(limits.length)assert(v<.7*Math.min(...limits),'D04_CGROUP')}}assert(performance.now()-start<110000,'D04_TIME')}
function envelope(raw,change){const x=JSON.parse(raw),s=JSON.parse(x.payload);const encodedLife=typeof s.life==='string';if(encodedLife)s.life=JSON.parse(s.life);change(s);if(encodedLife)s.life=JSON.stringify(s.life);const payload=JSON.stringify(s);return JSON.stringify({...x,payload,sha256:sha(payload)})}
const write=(status,error=null)=>fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify({base,name,status,error,rows,findings,resource:{node:process.version,cpu:os.availableParallelism(),cap,peak,peakGroup,cgroupLimits:limits,wallMs:performance.now()-start}},null,2));
try{
 let raw=name==='day90'?fs.readFileSync(process.env.D_DAY90,'utf8'):await B.save(B.createVillage(100,'normal','normal','normal','infrastructure','adaptive','normal',3));
 if(name==='day90')assert.equal(sha(raw),'acc5e8dc7da92d4f0f1c573ac573982db8846eae6dded3cb1b91830c55761c4f');
 const k=await K.restore(raw);assert.equal(await k.save(),raw);
 const mutations=[
 ['missing-carry',s=>delete s.boundaryRoundoff],
 ['extra-carry-region',s=>s.boundaryRoundoff.C={...s.boundaryRoundoff.A}],
 ['missing-carry-key',s=>delete s.boundaryRoundoff.A['N:plant']],
 ['carry-overflow',s=>s.boundaryRoundoff.A['N:plant']=1],
 ['carry-null',s=>s.boundaryRoundoff.A['N:plant']=null],
 ['negative-initial-nitrogen',s=>s.initial.N=-1],
 ['initial-nitrogen-drift',s=>s.initial.N+=1],
 ['negative-person-water',s=>s.life.people[0].waterM3=-1],
 ['duplicate-person-id',s=>s.life.people[1].id=s.life.people[0].id],
 ['duplicate-cognition-id',s=>s.life.cognition.people[1].id=s.life.cognition.people[0].id],
 ['missing-cognition-row',s=>s.life.cognition.people.pop()],
 ['negative-revision',s=>s.revision=-1],
 ['fractional-revision',s=>s.revision+=.5]
 ];
 for(const [id,mutate] of mutations){
  const bad=envelope(raw,mutate);assert.notEqual(bad,raw,id);
  const engines={};for(const [label,api] of [['native',B],['soa',K]]){
   try{await api.restore(bad);engines[label]={rejected:false};}
   catch(e){engines[label]={rejected:true,error:String(e)}}
  }
  const result={kind:'semantic-corruption',id,mutatedHash:sha(bad),engines};rows.push(result);
  if(!engines.native.rejected||!engines.soa.rejected)findings.push(result);
  assert.equal(await k.save(),raw,'valid session changed');guard();
 }
 // Different transaction boundaries and repeated failure/recovery. Not a throughput benchmark.
 let ref=await B.restore(raw);
 for(const count of [2,5,9]){
  const opening=await k.save(),id=k.snapshot().life.people[0].id,h=k.handle(id),value=k.read(h,'waterM3'),sum=k.summary(),dirty=k.dirty();
  for(const at of [...new Set([1,Math.ceil(count/2),count])]){
   assert.throws(()=>k.run(count,at),/SOA_INJECTED/);
   assert.equal(await k.save(),opening);assert.deepEqual(k.summary(),sum);assert.deepEqual(k.dirty(),dirty);assert.equal(k.read(h,'waterM3'),value);
   rows.push({kind:'transaction-fault',count,at,hash:sha(opening),rejected:true});guard();
  }
  k.run(count);for(let i=0;i<count;i++)ref=B.advance(ref);
  const save=await k.save(),expected=await B.save(ref);assert.equal(save,expected);
  assert.throws(()=>k.read(h,'waterM3'),/SOA_STALE/);
  const restored=await K.restore(save);restored.run(1);k.run(1);ref=B.advance(ref);
  assert.equal(await restored.save(),await k.save());assert.equal(await k.save(),await B.save(ref));
  rows.push({kind:'recovery',count,revision:k.summary().revision,hash:sha(await k.save()),exact:true});guard();
 }
 write(findings.length?'AUDIT_FINDINGS':'PASS');
 console.log(JSON.stringify({name,status:findings.length?'AUDIT_FINDINGS':'PASS',tests:rows.length,findings,peak,peakGroup,cap,wallMs:performance.now()-start}));
 // Audit execution success is distinct from candidate acceptance.
}catch(e){write('HARNESS_FAILURE',String(e));throw e}
