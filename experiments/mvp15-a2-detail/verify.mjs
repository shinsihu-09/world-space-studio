import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {createHash} from 'node:crypto';
import {opening,advance,summary,person,save,restore} from './engine.mjs';
import * as old from '../mvp15-a2-eventtime/engine.mjs';
import {choose,project} from './detail.mjs';
import {rankH07} from '../human-h07/cognition.mjs';
import {planOptions} from '../mvp15-p09/planner.mjs';
const start=performance.now(),out='d12-detail-evidence';fs.mkdirSync(out,{recursive:true});
const num=p=>{try{const x=fs.readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}},cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);
function guard(){assert(process.resourceUsage().maxRSS*1024<cap,'MEMORY_CAP');assert(performance.now()-start<115000,'TIME_CAP')}
const scenario=process.argv[2]??'normal',seed=Number(process.argv[3]??37),rows=[];
const digest=s=>createHash('sha256').update(s).digest('hex');
function run(n,method,lib){const a=performance.now(),s=lib.opening(n,scenario,seed),b=performance.now(),x=lib.advance(s,1440,method),c=performance.now(),raw=lib.save(x.state),d=performance.now();guard();return {x,raw,initialMs:b-a,advanceMs:c-b,saveMs:d-c,totalMs:d-a}}
function record(z,lib){return {initialMs:z.initialMs,advanceMs:z.advanceMs,saveMs:z.saveMs,totalMs:z.totalMs,bytes:Buffer.byteLength(z.raw),sha256:digest(z.raw),stats:z.x.stats,summary:lib.summary(z.x.state)}}
function detailAudit(s){const d=summary(s).detail;assert(d.identities>0&&d.calls>0&&d.plans>0&&d.expanded>0,JSON.stringify(d));assert.equal(d.calls,d.accepted+d.denied);assert.equal(d.calls,d.learned);assert(d.byClass['B-I']>0&&d.byClass['M-I']>0&&d.byClass['S-I']>0&&d.byClass['B-VI']>0&&d.byClass['M-VI']>0&&d.byClass['S-VI']>0);
 assert(s.groups.some(g=>g.detail&&g.detail.memory.length>0));assert.equal(person(s,5).cls,'B-L');assert(person(s,5).detail.calls>0);
 return d
}
function audit(n,a,b,prior){assert.equal(a.raw,b.raw,'SCHEDULER_ORACLE');const s=a.x.state,v=summary(s),p=old.summary(prior.x.state);assert.equal(v.active,n);assert.equal(v.population,n);assert(Object.values(v.classes).every(c=>c.population>0&&c.active===c.population));assert.deepEqual(v.ledger,p.ledger);assert(v.counts.moves>0&&v.counts.foodConsumed>0&&v.counts.waterConsumed>0);assert.equal(v.counts.focus,1);assert.equal(v.counts.release,1);assert.equal(v.counts.shocks,2);assert.equal(a.x.stats.personActions,v.counts.accepted+v.counts.denied);
 const d=detailAudit(s);assert.notDeepEqual(v.counts,p.counts,'DETAIL_MUST_AFFECT_WORLD');
 const restored=restore(a.raw);assert.equal(save(restored),a.raw);
 const nextA=advance(restored,1500,'heap'),nextB=advance(s,1500,'scan');assert.equal(save(nextA.state),save(nextB.state));
 assert.throws(()=>restore(a.raw.replace(/"sha256":"./,'sha256":"x')));assert.throws(()=>restore(prior.raw));assert.throws(()=>advance(s,s.time));assert.throws(()=>advance(s,s.time+1,'heap',{fail:true}),/INJECTED/);assert.equal(save(s),a.raw);
 guard();return {detail:d,delta:Object.fromEntries(Object.keys(v.counts).map(k=>[k,v.counts[k]-p.counts[k]]))}
}
function directOracle(){const s=opening(1000,scenario,seed),g=s.groups.find(x=>x.cls==='B-I'),z=project(g,s.regions,0),a=choose(g,s.regions,0);
 const kinds=['work','study','rest','drink','eat','seekWater','seekFood','move','shelter'];const by=(a,b)=>b.score-a.score||(a.kind<b.kind?-1:a.kind>b.kind?1:0);
 const native=rankH07(z.p,z.o,'adaptive').filter(x=>kinds.includes(x.kind)).sort(by)[0];assert.equal(a.nativeKind,native.kind);
 const h=s.groups.find(x=>x.cls==='B-VI'),w=project(h,s.regions,0),b=choose(h,s.regions,0);w.o.p09={revision:0,influence:true,budget:12,goal:null,blocked:{},semantic:{},trait:{industry:.5,studyPreference:.5}};
 const native2=planOptions(rankH07(w.p,w.o,'adaptive').filter(x=>kinds.includes(x.kind)),w.p,w.o).sort(by)[0];assert.equal(b.nativeKind,native2.kind);assert.deepEqual(b.trace,native2.p09);
 const fixture={...h,hunger:0,thirst:0,fatigue:0,food:1,water:4,wallet:100};const market=s.regions.map(r=>({...r,food:1000,water:1000,cash:1000,risk:0}));const plan=choose(fixture,market,0);assert.equal(plan.trace.status,'planned');assert(plan.trace.expanded>0&&plan.quantity>=1);
 const a0=advance(s,179),a1=advance(a0.state,180),a2=advance(a1.state,720),end=advance(a2.state,1440),whole=advance(s,1440);
 assert.equal(person(a0.state,5).cls,'B-L');assert.equal(person(a1.state,5).cls,'S-VI');assert.equal(person(a2.state,5).cls,'B-L');assert(person(a2.state,5).detail.calls>0);assert.equal(save(end.state),save(whole.state));guard();return {nativeDecisionOracle:2,boundaryExact:true}}
const oracle=directOracle();
// Prior same-model lower scale checks bundled. Scale trial remains research only.
for(const n of [1000,10000,100000,1000000]){
 const prior=run(n,'scan',old),a=run(n,'scan',{opening,advance,save}),b=run(n,'heap',{opening,advance,save});
 const check=audit(n,a,b,prior);rows.push({n,scan:record(a,{summary}),heap:record(b,{summary}),prior:record(prior,old),...check,exact:true,nextExact:true,faults:4});guard()
}
const report={status:'D12_DETAIL_RESEARCH_PASS',scenario,seed,oracle,rows,wallMs:performance.now()-start,peakRSS:process.resourceUsage().maxRSS*1024,memoryCap:cap,logicalCPU:os.availableParallelism(),scope:'Actual original H07 rank and P09 planOptions/P10 update & scoreBias in isolated mapped aggregate model. Not full native state; same-rule scheduler equality only.'};
fs.writeFileSync(out+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
