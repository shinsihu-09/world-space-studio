// Independent D03 runtime comparator. No changes to engine sources.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const BASE='5aa3cffd6e78b3154f8802ea5a8162fbed5509a1';
const sha=x=>createHash('sha256').update(x).digest('hex');
const root=path.resolve(process.env.D_ENGINE_ROOT??'.');
const pin=(p,h)=>assert.equal(execFileSync('git',['-C',root,'hash-object',p],{encoding:'utf8'}).trim(),h,p);
assert.equal(execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),BASE);
pin('experiments/mvp15-p03-integrated/build.mjs','1d911743b9321c95127c6768977b51ef08cc9def');
pin('experiments/mvp15-p02-soa/kernel.mjs','d849056e7a66949078037952a321cffff710e78f');
const B=await import(pathToFileURL(path.join(root,'experiments/w09-recovery/generated/world-p03.mjs')));
const K=await import(pathToFileURL(path.join(root,'experiments/mvp15-p02-soa/out-p03/kernel.mjs')));
const out=path.resolve(process.env.D_OUTPUT??'d-runtime-evidence');mkdirSync(out,{recursive:true});
const [scenario='normal',size='100']=process.argv.slice(2),n=Number(size);
assert(['normal','shortage','shock','day90'].includes(scenario)&&[100,1000].includes(n));
const readLimit=p=>{if(!existsSync(p))return Infinity;const s=readFileSync(p,'utf8').trim();return s==='max'?Infinity:Number(s)};
const cgroup=readLimit('/sys/fs/cgroup/memory.max');
const available=Math.min(os.freemem(),cgroup);
const cap=Math.min(2**31,Math.floor(.7*available));
const start=performance.now();let peak=0,peakCgroup=0;
const guard=()=>{const rss=process.memoryUsage.rss();peak=Math.max(peak,rss);assert(rss<cap,'D03_RSS_CAP');const p='/sys/fs/cgroup/memory.current';if(existsSync(p)){const c=readLimit(p);peakCgroup=Math.max(peakCgroup,c);assert(c<cap,'D03_CGROUP_CAP')}assert(performance.now()-start<110000,'D03_TIME_CAP');};
const checkpoints=[],faults=[],ledgers=[];
function ledger(w){
 const m=B.metrics(w);assert.equal(m.population,n+m.births-m.deaths);
 assert.equal(m.regions.regions.A.population+m.regions.regions.B.population,m.population);
 for(const [name,value] of Object.entries({currency:m.economy.currencyResidual,credit:m.economy.creditResidual,material:m.city.materialResidual,energy:m.city.energyResidualJ}))assert.equal(value,0,name);
 for(const k of ['water','C','N','P']){
   assert(Number.isFinite(m.balance[k])&&Math.abs(m.balance[k])<1e-6,k);
   for(const r of ['A','B'])assert(Number.isFinite(m.regions.residual[r][k])&&Math.abs(m.regions.residual[r][k])<1e-6,r+k);
 }
 ledgers.push({revision:m.revision,population:m.population,balance:m.balance,regional:m.regions.residual,currency:m.economy.currencyResidual,credit:m.economy.creditResidual,material:m.city.materialResidual,energy:m.city.energyResidualJ});
}
let b,k,raw;
try{
 if(scenario==='day90'){
  assert.equal(n,1000);raw=readFileSync(path.resolve(process.env.D_DAY90),'utf8');
  assert.equal(sha(raw),'acc5e8dc7da92d4f0f1c573ac573982db8846eae6dded3cb1b91830c55761c4f');
 }else{
  // New seed, deliberately not re-running the old seed-1 smoke/90-day test.
  raw=await B.save(B.createVillage(n,scenario==='shortage'?'shortage':'normal','normal','normal','infrastructure','adaptive',scenario==='shock'?'shock':'normal',2));
 }
 b=await B.restore(raw);k=await K.restore(raw);
 assert.equal(k.summary().mode,'SoA Float64');assert.equal(await k.save(),raw);
 const exact=async label=>{const a=await B.save(b),c=await k.save();assert.equal(c,a,label);checkpoints.push({label,revision:k.summary().revision,reference:sha(a),candidate:sha(c)});ledger(k.snapshot());guard();};
 await exact('opening');
 // Alternate batch boundaries; each checkpoint is independently advanced by native engine.
 for(const count of [1,2,7,12,3,5]){for(let i=0;i<count;i++)b=B.advance(b);k.run(count);await exact('batch-'+count);}
 const opening=await k.save(),summary=k.summary(),dirty=k.dirty();
 for(const fail of [1,4,8]){
  assert.throws(()=>k.run(8,fail),/SOA_INJECTED/);
  assert.equal(await k.save(),opening);assert.deepEqual(k.summary(),summary);assert.deepEqual(k.dirty(),dirty);
  faults.push({kind:'rollback',at:fail,before:sha(opening),after:sha(await k.save())});guard();
 }
 for(const args of [[0],[241],[1,2],[1,-1],[1.5],[NaN]]){
  assert.throws(()=>k.run(...args),/SOA_(COUNT|FAULT)/);assert.equal(await k.save(),opening);
  faults.push({kind:'invalid-argument',args:args.map(String),unchanged:true});guard();
 }
 const s=k.snapshot();const person=s.life.people[0];const h=k.handle(person.id);const v=k.read(h,'waterM3');person.waterM3+=1;
 assert.equal(k.read(h,'waterM3'),v);assert.equal(await k.save(),opening);
 faults.push({kind:'detached-snapshot',unchanged:true});
 const d=k.dirty();if(d&&Array.isArray(d.sections))d.sections.push('D_FAKE');
 assert.deepEqual(k.dirty(),dirty);faults.push({kind:'detached-dirty',unchanged:true});
 for(const invalid of ['{',JSON.stringify({...JSON.parse(opening),sha256:'0'.repeat(64)}),JSON.stringify({...JSON.parse(opening),payload:JSON.parse(opening).payload+' '})]){
  await assert.rejects(async()=>K.restore(invalid));assert.equal(await k.save(),opening);
  faults.push({kind:'invalid-save',unchanged:true});
 }
 const r=await K.restore(opening);assert.equal(await r.save(),opening);
 b=B.advance(b);k.run(1);r.run(1);
 assert.throws(()=>k.read(h,'waterM3'),/SOA_STALE/);faults.push({kind:'stale-handle',rejected:true});
 assert.equal(await r.save(),await k.save());await exact('restore-next-and-recovery');
 const result={status:'PASS',scope:'D03_P03_RUNTIME_ONLY',base:BASE,scenario,n,seed:scenario==='day90'?1:2,openingHash:sha(raw),checkpoints,faults,ledgers,environment:{node:process.version,logicalCPU:os.availableParallelism(),cap,peak,peakCgroup,wallMs:performance.now()-start},limitations:['no performance comparison','no R04 execution','fresh shock case not asserted to have reached shock event']};
 writeFileSync(path.join(out,scenario+'-'+n+'.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({status:result.status,scenario,n,exact:checkpoints.length,faults:faults.length,final:checkpoints.at(-1),environment:result.environment}));
}catch(e){
 let lastValidHash=null;try{if(k)lastValidHash=sha(await k.save())}catch{}
 writeFileSync(path.join(out,scenario+'-'+n+'-failure.json'),JSON.stringify({status:'FAILED',scenario,n,error:String(e),stack:e.stack,checkpoints,faults,lastValidHash,peak,peakCgroup},null,2));throw e;
}
