import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {create} from '../mvp15-cloud-dispatch/session.mjs';
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs';
import * as I from './ablation.generated.mjs';
import * as F from './factor-engine.generated.mjs';
import * as L from './layers-runtime.mjs';
import {pack,unpackState} from './layers-store.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),now=()=>performance.now();
const [scenario,mode,trialArg]=process.argv.slice(2),trial=+trialArg;
assert(['normal','shortage'].includes(scenario)&&['individual','factor','layers'].includes(mode)&&[1,2,3].includes(trial));
const seed=scenario==='normal'?37:29;
const cpu=os.availableParallelism();assert(cpu<=4);
const limit=Math.min(2**31,.7*os.freemem());
const start=now(),native=await create({n:100,scenario,seed}),a=await native.save();
for(let i=0;i<24;i++)native.advance(i);
const bundle=await sourceBundle(a,await native.save());
const E={individual:I,factor:F,layers:L}[mode],expanded=mode==='individual';
const step=(s,t)=>mode==='layers'?L.advance(s,t):E.advance(s,t,'scan',{expanded});
// Historical end-to-end includes D12 initialization, validation, simulation and canonical save.
// Also report upstream preparation and an alternate compact save for *all* methods.
const t0=now(),s=E.opening(1e6,scenario,seed,bundle),t1=now(),r=step(s,1440),t2=now();
const canonical=E.save(r.state),t3=now(),runRSS=process.resourceUsage().maxRSS*1024;
const t4=now(),compact=pack(r.state),t5=now(),restored=unpackState(compact),t6=now();
const canonicalRestored=E.restore(canonical),t7=now();
assert(E.save(restored)===canonical,'COMPACT_MISMATCH');
assert(E.save(canonicalRestored)===canonical,'RESTORE_MISMATCH');
const v=E.summary(restored),stats=r.stats;
assert.equal(v.active,1e6);assert.equal(stats.personActions,v.counts.accepted+v.counts.denied);
if(expanded){assert.equal(stats.transitionCalls,stats.personActions);assert.equal(stats.individualStateBytes,120000000);assert(stats.individualAudit)}
assert.deepEqual(v.ledger,s.initial);
const initialSha=sha(E.save(s)),finalSha=sha(canonical);
const t8=now(),continued=step(restored,1500),t9=now(),nextSha=sha(E.save(continued.state));
const peak=process.resourceUsage().maxRSS*1024;assert(peak<limit);
const record={scenario,mode,trial,seed,host:sha(os.hostname()).slice(0,16),cpu,model:os.cpus()[0].model,node:process.version,
 prep:t0-start,init:t1-t0,compute:t2-t1,save:t3-t2,total:t3-t0,includingInput:t3-start,pack:t5-t4,compactTotal:t2-t0+t5-t4,
 restore:t7-t6,unpack:t6-t5,verify:t8-t7,continueMs:t9-t8,all:now()-start,runRSS,peak,limit,
 canonicalBytes:Buffer.byteLength(canonical),compactBytes:compact.length,initialSha,finalSha,nextSha,source:bundle.sha,
 ledger:v.ledger,classes:v.classes,active:v.active,counts:v.counts,detail:v.detail,stats,rank:mode==='factor'?F.factorReport():null};
fs.mkdirSync('layers-evidence',{recursive:true});
fs.writeFileSync('layers-evidence/'+[scenario,trial,mode].join('-')+'.json',JSON.stringify(record,null,2));
console.log(JSON.stringify([scenario,trial,mode,record.compute,record.total,record.pack,record.finalSha,record.nextSha]));
