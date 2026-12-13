import assert from 'node:assert/strict';import * as B from '../w09-recovery/generated/world-p03.mjs';import * as K from '../mvp15-p02-soa/out-p03/kernel.mjs';
import {createAuthorityChannel} from './channel.mjs';import {project,restore} from './observation.mjs';import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';import os from 'node:os';
const readNum=p=>{try{const v=readFileSync(p,'utf8').trim();return /^\d+$/.test(v)?Number(v):Infinity}catch{return Infinity}};
const cap=Math.min(2*1024**3,Math.floor(os.freemem()*.7),Math.floor((readNum('/sys/fs/cgroup/memory.max')-readNum('/sys/fs/cgroup/memory.current'))*.7)||Infinity);
assert(cap>0,'P07_RESOURCE_CAP');
let peak=0;const guard=()=>{const rss=process.memoryUsage().rss;peak=Math.max(peak,rss);assert(rss<cap&&process.resourceUsage().maxRSS*1024<cap,'P07_RESOURCE_RSS')};
const cases=[],ui=[];mkdirSync('p07-evidence',{recursive:true});
for(const [n,scenario,ticks] of [[100,'normal',24],[100,'shortage',24],[1000,'normal',6]]){
 guard();let b=B.createVillage(n,scenario,'normal','normal','infrastructure','adaptive','normal',1),k=await K.restore(await B.save(b));
 const initial=k.snapshot(),c=createAuthorityChannel(initial,{maxObservers:Math.min(n,128)}),ids=initial.life.cognition.people.filter(p=>p.alive).slice(0,Math.min(n,128)).map(p=>p.id),observers=ids.map(id=>c.bind(id));
 const start=performance.now(),opening=await k.save();for(const [i,a] of observers.entries()){assert.deepEqual(a.read().observation,project(initial,ids[i]));assert.deepEqual(restore(a.saveBelief()),a.read().belief)}
 assert.equal(await k.save(),opening);
 const tally={},timing=[],examples=[];let receipts=0,denials=0;const sample=observers[0];sample.report({key:'risk',value:1});
 for(let i=0;i<ticks;i++){
  guard();b=B.advance(b);k.run(1);const raw=await k.save();assert.equal(raw,await B.save(b),'P03_EXACT');
  const snap=k.snapshot(),t=performance.now();c.advance(snap);for(const a of observers){const x=a.read();assert(x.feedback&&x.revision===i+1);assert.equal(x.observation.revision,x.revision)}
  timing.push(performance.now()-t);assert.equal(await k.save(),raw,'AUTHORITY_UNCHANGED');
  for(const r of snap.life.last){receipts++;denials+=r.accepted?0:1;tally[r.kind]=(tally[r.kind]??0)+1}
  const m=B.metrics(snap);assert.equal(m.population,n+m.births-m.deaths);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);
  for(const key of ['water','C','N','P']){assert(Math.abs(m.balance[key])<1e-6);for(const cell of ['A','B'])assert(Math.abs(m.regions.residual[cell][key])<1e-6)}
  if(i===0||i===ticks-1)examples.push(sample.read());
  guard();
 }
 const save=await k.save(),replay=await K.restore(save);assert.equal(await replay.save(),save);assert.deepEqual(restore(sample.saveBelief()),sample.read().belief);
 timing.sort((a,b)=>a-b);const row={n,scenario,ticks,receipts,denials,tally,observers:observers.length,exact:true,authorityUnchanged:true,ledger:true,checkpoint:true,medianChannelMs:timing[Math.floor(timing.length/2)],p95ChannelMs:timing[Math.ceil(timing.length*.95)-1],wallMs:performance.now()-start,summary:c.summary(),examples};cases.push(row);ui.push({n,scenario,ticks,receipts,denials,tally,...sample.read()});console.log(JSON.stringify(row));
}
const result={status:'P07_FEEDBACK_PASS',cases,peakSampledRssBytes:peak,processHighWaterBytes:process.resourceUsage().maxRSS*1024,capBytes:cap,node:process.version,cpu:os.cpus()[0].model,ui};
writeFileSync('p07-evidence/feedback.json',JSON.stringify(result,null,2));console.log('P07_FEEDBACK_PASS',JSON.stringify({cases:cases.map(({examples,...c})=>c),peak,cap}));
