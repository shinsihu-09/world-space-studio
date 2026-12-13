import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as B from '../w09-recovery/generated/world.mjs';
import * as A from '../w09-recovery/generated/world-p03-a.mjs';
import {opening,transfer} from './boundary-carry.mjs';
const out='p03-a-evidence';mkdirSync(out,{recursive:true});
const hash=x=>createHash('sha256').update(x).digest('hex');
const write=(name,v)=>writeFileSync(out+'/'+name,JSON.stringify(v,null,2));
const mode=process.argv[2];
async function restored(w){const raw=await A.save(w),r=await A.restore(raw);assert.equal(await A.save(r),raw);assert.equal(await A.save(A.advance(r)),await A.save(A.advance(w)));return raw;}
if(mode==='fixture'){
 const raw=readFileSync('archived/last-valid.json','utf8');
 assert.equal(hash(raw),'c810b230198f0595e3ae1cf689110341f0985bee71e250776a3dca093fb2dc99');
 const legacy=await B.restore(raw);assert.equal(legacy.revision,35286);
 assert.throws(()=>B.advance(legacy),/W04_BALANCE/);
 const w=await A.migrateLegacy(raw);assert.deepEqual(w.initial,legacy.initial);assert.deepEqual(w.cells,legacy.cells);assert.deepEqual(w.life,legacy.life);assert.deepEqual(w.economy,legacy.economy);
 const before=await A.save(w);let next;
 try{next=A.advance(w);}catch(e){write('fixture-failure.json',{error:e.message,stack:e.stack,revision:w.revision});throw e;}
 assert.equal(next.revision,35287);
 assert.equal(await A.save(w),before);
 const after=await restored(next),m=A.metrics(next);
 assert.deepEqual(next.initial,w.initial);assert.equal(m.population,1001);
 await assert.rejects(B.restore(after));await assert.rejects(A.restore(raw));
 const invalid=structuredClone(next);invalid.boundaryRoundoff.A['N:plant']=1;assert.throws(()=>A.advance(invalid),/P03_CARRY_VALUE/);
 const c=opening().A,p={x:1};c['N:plant']=Number.EPSILON;transfer(p,'x',-1,c,'N:plant');assert.equal(p.x,0);assert.equal(c['N:plant'],Number.EPSILON);
 assert.throws(()=>transfer(p,'x',-1,c,'N:plant'),/P03_TRANSFER/);
 const q={x:1000},d=opening().A;let old=1000;
 for(let i=0;i<10000;i++){transfer(q,'x',-.0001,d,'N:plant');old-=.0001;}
 assert(Math.abs(q.x-999)<Math.abs(old-999));
 writeFileSync(out+'/repaired-checkpoint.json',after);
 const result={kind:'P03_A_ACTUAL_FAILURE_FIXTURE',revision:next.revision,baselineRejected:true,candidatePassed:true,initialUnchanged:true,sourceUnchanged:true,restoreNextExact:true,migrationExplicit:true,invalidCarryRejected:true,boundaryGuard:true,balance:m.balance,carry:next.boundaryRoundoff,checkpointHash:hash(after),poolFixture:{old,compensated:q.x}};
 write('fixture.json',result);console.log(JSON.stringify(result));
}else if(mode==='fresh'){
 const n=Number(process.env.N),scenario=process.env.SCENARIO,steps=Number(process.env.STEPS);
 assert([100,1000].includes(n)&&['normal','shortage','shock'].includes(scenario)&&Number.isSafeInteger(steps));
 let w=A.createVillage(n,scenario==='shortage'?'shortage':'normal','normal','normal','infrastructure','adaptive',scenario==='shock'?'shock':'normal',1);
 const initial=structuredClone(w.initial),max={water:0,C:0,N:0,P:0},start=performance.now();let peak=0;
 const checkpoints=[];
 for(let i=0;i<steps;i++){
  w=A.advance(w);
  if(i%60===59||i===steps-1){
   const rss=process.memoryUsage().rss;peak=Math.max(peak,rss);if(rss>2*1024**3)throw Error('P03_RSS_LIMIT');
   const m=A.metrics(w);
   assert.equal(m.population,n+m.births-m.deaths);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.energyResidualJ,0);assert.deepEqual(w.initial,initial);
   for(const k of Object.keys(max))max[k]=Math.max(max[k],Math.abs(m.balance[k]));
  }
  if((i+1)%1440===0||i+1===steps){const raw=await restored(w);checkpoints.push({revision:w.revision,hash:hash(raw),bytes:Buffer.byteLength(raw)});writeFileSync(out+'/latest.json',raw);}
 }
 const m=A.metrics(w),result={kind:'P03_A_FRESH',n,scenario,steps,population:m.population,births:m.births,deaths:m.deaths,trades:m.economy.counts.trades,harvest:m.production.harvestKgC,maxResidual:max,finalBalance:m.balance,wallMs:performance.now()-start,peakSampledRss:peak,checkpoints};
 write('fresh.json',result);console.log(JSON.stringify(result));
}else throw Error('P03_MODE');
