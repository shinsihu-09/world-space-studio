import assert from 'node:assert/strict';import fs from 'node:fs';import {createHash} from 'node:crypto';import {create,reopen,check,guard} from '../mvp15-cloud-dispatch/session.mjs';import * as B from '../w09-recovery/generated/world-p03.mjs';import {sourceBundle,admit} from './profiles.mjs';import * as E from './engine.mjs';import {choose,project} from './detail.mjs';
const start=performance.now(),out='native-input-evidence',scenario=process.argv[2]??'normal',seed=Number(process.argv[3]??37);fs.mkdirSync(out,{recursive:true});const json=JSON.stringify,hash=x=>createHash('sha256').update(x).digest('hex');
const native=await create({n:100,scenario,seed}),initial=await native.save();await check(initial,0,100);
for(let t=0;t<24;t++){native.advance(t);guard(start)}
const later=await native.save();await check(later,24,100);
const restored=await reopen(later);assert.deepEqual(await restored.save(),later);
native.advance(24);restored.advance(24);assert.deepEqual(await native.save(),await restored.save());await check(await native.save(),25,100);
const bundle=await sourceBundle(initial,later),src=admit(bundle);assert.equal(src.profiles.length,100);assert.equal(src.finalRevision,24);assert.throws(()=>admit({...bundle,sha:'x'}));guard(start);
fs.writeFileSync(out+'/native-initial.json',json(initial));fs.writeFileSync(out+'/native-revision24.json',json(later));fs.writeFileSync(out+'/source-bundle.json',json(bundle));
const sourceWorld=await B.restore(later.world);assert.equal(sourceWorld.life.cognition.people.filter(x=>x.alive).length,100);
function run(n,method,feed=true){const a=performance.now(),s=E.opening(n,scenario,seed,bundle,feed),b=performance.now(),x=E.advance(s,1440,method),c=performance.now(),raw=E.save(x.state),d=performance.now();guard(start);return {x,raw,initMs:b-a,advanceMs:c-b,saveMs:d-c,totalMs:d-a}}
function row(z){return {initMs:z.initMs,advanceMs:z.advanceMs,saveMs:z.saveMs,totalMs:z.totalMs,bytes:Buffer.byteLength(z.raw),sha256:hash(z.raw),stats:z.x.stats,summary:E.summary(z.x.state)}}
const original=E.opening(1000,scenario,seed,bundle),young=original.groups.find(g=>g.profile.ageDays>=2190&&g.profile.ageDays<6570&&g.cls.endsWith('-VI'))??original.groups.find(g=>g.profile.ageDays>=2190&&g.profile.ageDays<6570);
const example={...young,lo:young.lo,hi:young.lo+1,cls:'S-VI',hunger:0,thirst:0,fatigue:0,skill:0,water:10,food:10,wallet:100};
const safe=original.regions.map(r=>({...r,school:true,risk:0,food:1000,water:1000,cash:1000}));
const yes=choose(example,safe,0),no=choose(example,safe.map(r=>({...r,school:false})),0);assert.equal(yes.nativeKind,'study');assert.notEqual(no.nativeKind,'study');
assert.equal(project(example,safe,0).p.health,example.profile.health);assert.equal(project(example,safe,0).o.ageDays,example.profile.ageDays);
const checkpoint=E.advance(original,23),signal=E.advance(checkpoint.state,24),whole=E.advance(original,1440);assert.equal(signal.state.counts.nativeSignals,8);assert.equal(E.save(E.advance(signal.state,1440).state),E.save(whole.state));assert.equal(checkpoint.state.counts.nativeSignals,0);assert.equal(whole.state.counts.focus,1);assert.equal(whole.state.counts.release,1);
const rows=[];
for(const n of [1000,10000,100000,1000000]){
 const a=run(n,'scan'),b=run(n,'heap'),v=E.summary(a.x.state);assert.equal(a.raw,b.raw);assert.equal(v.population,n);assert.equal(v.active,n);assert.equal(v.counts.nativeSignals,8);assert(v.profiles.minor>0&&v.profiles.adult>0&&v.counts.study>0);assert(v.profiles.detailMinors>0&&v.profiles.detailStudyEvents>0);assert.equal(v.profiles.studyEvents,v.counts.study);assert.equal(v.detail.calls,v.detail.learned);assert(v.detail.plans>0);
 const nextA=E.advance(E.restore(a.raw),1500,'heap'),nextB=E.advance(b.x.state,1500,'scan');assert.equal(E.save(nextA.state),E.save(nextB.state));assert.throws(()=>E.restore(a.raw.replace(/"sha256":"./,'"sha256":"x')));assert.throws(()=>E.advance(a.x.state,1440));assert.throws(()=>E.advance(a.x.state,1441,'heap',{fail:true}),/INJECTED/);assert.equal(E.save(a.x.state),a.raw);guard(start);
 // Causal control: only the actual source update is withheld; initial profiles and local events identical.
 let control=null;
 if(n===1000000){const c=run(n,'scan',false),z=E.summary(c.x.state);assert.deepEqual(v.ledger,z.ledger);assert.equal(z.counts.nativeSignals,0);
 const diff=Object.fromEntries(Object.keys(v.counts).filter(k=>k!=='nativeSignals').map(k=>[k,v.counts[k]-z.counts[k]]));
 const changed=src.openingSites.some((q,i)=>Math.round(q.risk*10)!==Math.round(src.finalSites[i].risk*10)||q.school!==src.finalSites[i].school);
 if(changed)assert(Object.values(diff).some(x=>x!==0),'NATIVE_SIGNAL_MUST_AFFECT_OUTCOME');
 control={sourceChanged:changed,delta:diff,summary:z,totalMs:c.totalMs}}
 rows.push({n,scan:row(a),heap:row(b),sameModelExact:true,nextExact:true,faults:3,control})
}
const result={status:'D12_NATIVE_INPUT_RESEARCH_PASS',scenario,seed,source:{worldId:src.worldId,sourcePopulation:src.profiles.length,sourceMinors:src.profiles.filter(p=>p.ageDays<6570).length,openingSites:src.openingSites,finalSites:src.finalSites,revision:src.finalRevision,sha:bundle.sha,initialSha:src.initialSha,finalSha:src.finalSha,nativeNextExact:true,sourceProjectionChecks:src.profiles.length,schoolOracle:{enabled:yes.nativeKind,disabled:no.nativeKind}},rows,peakRSS:process.resourceUsage().maxRSS*1024,wallMs:performance.now()-start,scope:'Native P03/P07–12 100-person exact reference runs separately; derived profiles and actual public site signal enter 1m research model. No shared material authority, no native private-state migration, no full-world speed acceptance.'};fs.writeFileSync(out+'/report.json',json(result));console.log(json(result));
