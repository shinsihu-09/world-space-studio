// One bounded diagnostic replay from the archived exact day-7 checkpoint.
// No corrective change; never promote a failed state.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {serialize} from 'node:v8';
import {createHash} from 'node:crypto';
import * as B from '../w09-recovery/generated/world.mjs';
import * as D from '../w09-recovery/generated/world-p03-diagnostic.mjs';
const out='p03-evidence';mkdirSync(out,{recursive:true});
const sha=x=>createHash('sha256').update(x).digest('hex');
const write=(name,value)=>writeFileSync(out+'/'+name,JSON.stringify(value,null,2));
const DAY=1440, start=performance.now();
if(process.argv[2]==='smoke'){
 let b=B.createVillage(100),d=D.createVillage(100);
 for(let i=0;i<60;i++){b=B.advance(b);d=D.advance(d);assert.equal(await B.save(b),await D.save(d));}
 const raw=await D.save(d),bad=structuredClone(d);bad.initial.C+=1;
 assert.throws(()=>D.advance(bad),/W04_BALANCE/);
 const f=D.takeFailure();assert.equal(f.revision,d.revision);assert.equal(f.balance.C.pass,false);
 assert.equal(await D.save(d),raw);assert.equal(D.takeFailure(),null);
 console.log('P03_DIAGNOSTIC_SMOKE_PASS');process.exit(0);
}
const dir=process.argv[2];assert(dir,'checkpoint folder required');
const raw=readFileSync(dir+'/human-7.json','utf8'),daily=JSON.parse(readFileSync(dir+'/daily.json','utf8'));
assert.equal(Buffer.byteLength(raw),7889949,'P03_ARCHIVED_DAY7_SIZE');
assert.equal(daily.length,24,'P03_ARCHIVED_DAY_COUNT');
const old7=daily.find(x=>x.day===7),old24=daily.find(x=>x.day===24);
assert.equal(old24.population,1001);assert.equal(old24.trades,1388903);
let w=await D.restore(raw);assert.equal(w.revision,7*DAY);assert.equal(await D.save(w),raw);
assert.equal(await B.save(B.advance(await B.restore(raw))),await D.save(D.advance(w)));
const fields=['population','births','deaths','moves'];
function checkDay(m,old){
 for(const k of fields)assert.equal(m[k],old[k],'P03_ARCHIVE_'+k);
 assert.equal(m.economy.counts.trades,old.trades,'P03_ARCHIVE_TRADES');
 assert.deepEqual(m.balance,old.balance,'P03_ARCHIVE_BALANCE');
 assert.equal(m.production.harvestKgC,old.harvest,'P03_ARCHIVE_HARVEST');
}
checkDay(D.metrics(w),old7);
const rows=[];write('opening.json',{revision:w.revision,checkpointSha256:sha(raw),payloadSha256:JSON.parse(raw).sha256,archiveRun:48963044727,artifact:16615327074,balance:D.inspectBalance(w)});
const budget=85*60*1000,limit=2*1024**3;
let result=null;
while(w.revision<25*DAY){
 if(performance.now()-start>budget||process.memoryUsage().rss>limit){
  result={status:'BLOCKED_RESOURCE',revision:w.revision,wallMs:performance.now()-start};break;
 }
 const prev=w;
 try{w=D.advance(prev);}
 catch(e){
  const f=D.takeFailure();
  if(e.message!=='W04_BALANCE'||!f){result={status:'DIFFERENT_FAILURE',revision:prev.revision,message:e.message,stack:e.stack};break;}
  const good=await D.save(prev);
  writeFileSync(out+'/last-valid.json',good);
  // Invalid raw diagnostic snapshot: never accepted by public restore.
  writeFileSync(out+'/invalid-state.v8',serialize(f.state));
  write('failure.json',{error:e.message,stack:e.stack,previousRevision:prev.revision,failedRevision:f.revision,balance:f.balance,previousBalance:D.inspectBalance(prev),previousTerms:D.rawTerms(prev),failedTerms:f.terms,posts:f.posts,receipts:f.receipts,regional:f.regional,market:f.market,previousSha256:sha(good)});
  let originalError=null;try{B.advance(await B.restore(good));}catch(e2){originalError=e2.message;}
  assert.equal(originalError,'W04_BALANCE','P03_ORIGINAL_SINGLE_TICK');
  assert.equal(await D.save(prev),good,'P03_PREVIOUS_MUTATION');
  result={status:'REPRODUCED',revision:f.revision,previousRevision:prev.revision,failedElements:Object.entries(f.balance).filter(([,v])=>!v.pass).map(([k,v])=>({element:k,...v})),originalSingleTickError:originalError,previousSha256:sha(good),wallMs:performance.now()-start};break;
 }
 if(w.revision%DAY===0){
  const day=w.revision/DAY,m=D.metrics(w),old=daily.find(x=>x.day===day);
  if(old)checkDay(m,old);
  rows.push({day,revision:w.revision,population:m.population,trades:m.economy.counts.trades,balance:D.inspectBalance(w),matchedArchivedDaily:!!old,rss:process.memoryUsage().rss});
  write('daily.json',rows);console.log(JSON.stringify(rows.at(-1)));
 }
}
if(!result)result={status:'NOT_REPRODUCED_IN_BOUND',revision:w.revision};
if(result.status!=='REPRODUCED')writeFileSync(out+'/last-valid.json',await D.save(w));
write('result.json',result);console.log(JSON.stringify(result));
// Success means diagnostic evidence obtained, NOT repaired or long-run acceptance.
assert.equal(result.status,'REPRODUCED','P03_DIAGNOSTIC_INCOMPLETE');
