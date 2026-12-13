import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import * as K from '../mvp15-p02-soa/out-p03/kernel.mjs';
import * as N from '../w11-integrated/control.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const out='p03-integrated-evidence';mkdirSync(out,{recursive:true});
const write=(n,v)=>writeFileSync(out+'/'+n,JSON.stringify(v,null,2));
const DAY=1440,keys=['water','C','N','P'];
function make(n,scenario){return B.createVillage(n,scenario==='shortage'?'shortage':'normal','normal','normal','infrastructure','adaptive',scenario==='shock'?'shock':'normal',1)}
function checks(w,n){
 const m=B.metrics(w);
 assert.equal(m.population,n+m.births-m.deaths);assert.equal(m.regions.regions.A.population+m.regions.regions.B.population,m.population);
 assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);
 for(const k of keys){assert(Math.abs(m.balance[k])<1e-6);for(const id of ['A','B'])assert(Math.abs(m.regions.residual[id][k])<1e-6);}
 return m;
}
const mode=process.argv[2];
if(mode==='fixture'){
 const raw=readFileSync('archived/repaired-checkpoint.json','utf8');
 assert.equal(sha(raw),'84d4b8ada80cb6ce8529da97637c44d414cad241a2406c67d510c412dc13ce28');
 const x=JSON.parse(raw);assert.equal(x.schema,'ws-p03-boundary-a-v1');assert.equal(sha(x.payload),x.sha256);
 const state=JSON.parse(x.payload);assert.equal(state.revision,35287);
 state.schema='ws-p03-soa-boundary-a-v1';
 const payload=JSON.stringify(state),migrated=JSON.stringify({schema:state.schema,sha256:sha(payload),payload});
 const b=await B.restore(migrated),k=await K.restore(migrated);
 assert.equal(await B.save(b),await k.save());assert.equal(k.summary().mode,'SoA Float64');
 const before=await k.save();assert.throws(()=>k.run(1,1),/SOA_INJECTED/);assert.equal(await k.save(),before);
 k.run(1);const ref=B.advance(b);assert.equal(await k.save(),await B.save(ref));
 const result={kind:'P03_SOA_FIXTURE',revision:ref.revision,hash:sha(await k.save()),balance:checks(ref,1000).balance,exact:true,rollback:true};
 write('fixture.json',result);console.log(JSON.stringify(result));
}else if(mode==='smoke'){
 const n=Number(process.env.N),scenario=process.env.SCENARIO;
 assert([100,1000].includes(n)&&['normal','shortage','shock'].includes(scenario));
 let b=make(n,scenario);for(let i=0;i<(scenario==='shock'?2880:60);i++)b=B.advance(b);
 const raw=await B.save(b),k=await K.restore(raw);
 assert.equal(k.summary().mode,'SoA Float64');
 for(let i=0;i<60;i++){b=B.advance(b);k.run(1);assert.equal(await k.save(),await B.save(b));}
 const initial=await k.save();assert.throws(()=>k.run(12,7),/SOA_INJECTED/);assert.equal(await k.save(),initial);
 for(let i=0;i<20;i++){b=B.advanceBatch(b,12);k.run(12);assert.equal(await k.save(),await B.save(b));}
 const save=await k.save(),r=await K.restore(save);assert.equal(await r.save(),save);r.run(1);k.run(1);assert.equal(await r.save(),await k.save());
 const m=checks(k.snapshot(),n);
 const result={kind:'P03_SOA_SMOKE',n,scenario,revision:m.revision,population:m.population,exactConsecutive:60,exactBlocks:20,rollback:true,restoreNextExact:true,finalBalance:m.balance,hash:sha(await k.save())};
 write('smoke.json',result);console.log(JSON.stringify(result));
}else if(mode==='long'){
 const n=1000,start=performance.now(),deadline=320*60*1000;
 let initial=make(n,'normal'),c=N.opening(initial),k=await K.restore(await B.save(initial));const initialMass=structuredClone(initial.initial);initial=null;
 const rows=[],checkpoints=[],max={water:0,C:0,N:0,P:0};
 const cap=Math.min(2*1024**3,Math.floor((await import('node:os')).totalmem()*.7));let peak=0;
 for(let day=1;day<=90;day++){
  const t=performance.now(),blockTimes=[];
  for(let block=0;block<120;block++){
   if(performance.now()-start>deadline||process.memoryUsage().rss>cap){
    writeFileSync(out+'/last-valid.json',await k.save());write('failure.json',{status:'BLOCKED_RESOURCE',revision:k.summary().revision,wallMs:performance.now()-start});throw Error('P03_RESOURCE');
   }
   const bt=performance.now();
   try{k.run(12);}catch(e){
    writeFileSync(out+'/last-valid.json',await k.save());write('failure.json',{status:'FAILED',lastValidRevision:k.summary().revision,error:e.message,stack:e.stack,evidence:e.evidence??null});throw e;
   }
   blockTimes.push(performance.now()-bt);
   for(let i=0;i<12;i++)c=N.advance(c);
   peak=Math.max(peak,process.memoryUsage().rss);
  }
  const w=k.snapshot(),m=checks(w,n),control=N.metrics(c);
  assert.deepEqual(w.initial,initialMass);assert.equal(w.revision,day*DAY);assert.equal(control.revision,w.revision);assert(m.population>0,'P03_EXTINCTION');
  for(const key of keys){max[key]=Math.max(max[key],Math.abs(m.balance[key]));for(const id of ['A','B'])assert(Math.abs(control.cells[id].residual[key])<1e-6);}
  const e=m.economy,tech=Object.values(m.technology.zones),cities=Object.values(m.city.zones);
  blockTimes.sort((a,b)=>a-b);
  const row={day,revision:w.revision,population:m.population,births:m.births,deaths:m.deaths,trades:e.counts.trades,wages:e.counts.wages,dividends:e.counts.dividends,harvest:m.production.harvestKgC,foodConsumed:m.consumed.foodKgC,returnedFood:m.production.foodReturnedKgC,elections:m.society.counts.elections,research:tech.reduce((s,z)=>s+z.attempts,0),knowledgeTransfer:m.technology.infoSent,solarAcceptedJ:cities.reduce((s,z)=>s+z.solar.acceptedJ,0),balance:m.balance,regionalBalance:m.regions.residual,controlBalance:Object.fromEntries(['A','B'].map(id=>[id,control.cells[id].residual])),plantDeltaKgC:Object.fromEntries(['A','B'].map(id=>[id,m.cells[id].plantKgC-control.cells[id].plantKgC])),p50BlockMs:blockTimes[59],p95BlockMs:blockTimes[113],wallMs:performance.now()-t,peakSampledRss:peak};
  rows.push(row);write('daily.json',rows);console.log(JSON.stringify(row));
  if([1,7,45,90].includes(day)){
   const hs=await k.save(),cs=await N.save(c),r=await K.restore(hs),cr=await N.restore(cs);
   assert.equal(await r.save(),hs);assert.equal(await N.save(cr),cs);
   if(day<90){r.run(1);const ref=B.advance(w);assert.equal(await r.save(),await B.save(ref));assert.equal(await N.save(N.advance(cr)),await N.save(N.advance(c)));}
   writeFileSync(out+'/human-'+day+'.json',hs);writeFileSync(out+'/control-'+day+'.json',cs);
   checkpoints.push({day,humanHash:sha(hs),controlHash:sha(cs),humanBytes:Buffer.byteLength(hs),controlBytes:Buffer.byteLength(cs)});
  }
 }
 const e=rows.at(-1);assert.equal(e.revision,129600);assert(e.trades>0&&e.wages>0&&e.dividends>0&&e.harvest>0&&e.foodConsumed>0&&e.returnedFood>0&&e.elections>0&&e.research>0&&e.knowledgeTransfer>0&&e.solarAcceptedJ>0);assert(rows.some(r=>Object.values(r.plantDeltaKgC).some(x=>Math.abs(x)>1e-8)));assert.equal(checkpoints.length,4);
 const result={kind:'P03_SOA_LONG_PASS',n,days:90,revision:e.revision,population:e.population,births:e.births,deaths:e.deaths,maxDailyResidual:max,checkpoints,wallMs:performance.now()-start,peakSampledRss:peak,final:e};write('summary.json',result);console.log(JSON.stringify(result));
}else throw Error('P03_MODE');
