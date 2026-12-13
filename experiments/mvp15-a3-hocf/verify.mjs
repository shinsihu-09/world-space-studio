import assert from 'node:assert/strict';import fs from 'node:fs';import {createHash} from 'node:crypto';import {Worker} from 'node:worker_threads';
import {create,check,guard} from '../mvp15-cloud-dispatch/session.mjs';
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs';
import * as old from '../mvp15-a2-native-input/engine.mjs';
import * as E from './engine.mjs';
import {Organization,Calendar,chooseRoute} from './organization.mjs';
const start=performance.now(),scenario=process.argv[2]??'normal',seed=Number(process.argv[3]??37),out='hocf-evidence';fs.mkdirSync(out,{recursive:true});
const hash=x=>createHash('sha256').update(x).digest('hex');
const n=1000000;
const native=await create({n:100,scenario,seed}),initial=await native.save();await check(initial,0,100);
for(let i=0;i<24;i++){native.advance(i);guard(start)}
const later=await native.save();await check(later,24,100);const bundle=await sourceBundle(initial,later);
function run(n,method,lib=E){const a=performance.now(),s=lib.opening(n,scenario,seed,bundle),b=performance.now(),x=lib.advance(s,1440,method),c=performance.now(),raw=lib.save(x.state),d=performance.now(),v=lib.summary(x.state);assert.equal(v.active,n);assert.equal(v.detail.calls,v.detail.learned);guard(start);return {raw,record:{n,method,initMs:b-a,advanceMs:c-b,saveMs:d-c,totalMs:d-a,bytes:Buffer.byteLength(raw),sha:hash(raw),stats:x.stats,summary:v}}}
let faults=0;
const org=new Organization('test');org.begin(1);assert.throws(()=>org.run('commit',()=>{}),/DEPENDENCY/);faults++;org.run('control',()=>1);assert.throws(()=>org.run('control',()=>{}),/DEPENDENCY/);faults++;org.run('select',()=>2);org.run('commit',()=>3);assert.equal(org.report().dependencyEdges,2);
const q=new Calendar();q.schedule(9,1);q.schedule(9,2);q.schedule(2,2);assert.deepEqual(q.take(1),[]);assert.deepEqual(q.take(2),[2,9]);assert.equal(q.report().pending,0);
const small=run(1000,'scan',old),smallNew=run(1000,'calendar');assert.equal(small.raw,smallNew.raw);
const smallState=E.restore(smallNew.raw);assert.throws(()=>E.advance(smallState,1441,'calendar',{fail:true}),/INJECTED/);faults++;assert.equal(E.save(smallState),smallNew.raw);
assert.throws(()=>E.restore(smallNew.raw.replace(/"sha256":"./,'"sha256":"x')));faults++;
// Same active 1m workload, original reference plus 3 alternating sequential repetitions of all routes.
let base=run(n,'scan',old),reference=base.raw,baseRecord=base.record;base=null;
const samples={scan:[],heap:[],calendar:[]},rows=[],order=[['scan','heap','calendar'],['heap','calendar','scan'],['calendar','scan','heap']];
for(let i=0;i<3;i++)for(const method of order[i]){const z=run(n,method);assert.equal(z.raw,reference,'FULL_STATE_EXACT');samples[method].push(z.record.totalMs);const o=z.record.stats.organization;assert(o.jobs.control===o.jobs.select&&o.jobs.select===o.jobs.commit&&o.jobs.commit>0&&o.dependencyEdges===2*o.jobs.commit&&o.errors===0&&o.reassignments>0);rows.push({repeat:i+1,...z.record});guard(start)}
const route=chooseRoute(samples),selected=run(n,route.selected);assert.equal(selected.raw,reference);
const state=E.restore(selected.raw),next=E.advance(state,1500,route.selected),oracle=old.advance(old.restore(reference),1500,'scan');assert.equal(E.save(next.state),old.save(oracle.state));guard(start);
const path=out+'/selected.json';fs.writeFileSync(path,selected.raw);const worker=await new Promise((resolve,reject)=>{const w=new Worker(new URL('./audit-worker.mjs',import.meta.url),{workerData:{path,sha:hash(selected.raw),n},resourceLimits:{maxOldGenerationSizeMb:384}});w.once('message',resolve);w.once('error',reject);w.once('exit',code=>{if(code!==0)reject(Error('AUDIT_EXIT '+code))})});
assert(worker.ok&&worker.threadId>0&&worker.n===n);guard(start);
const report={status:'D12_HOCF_PASS',scenario,seed,n,reference:baseRecord,rows,route,selected:selected.record,exact:9,nextExact:true,smallExact:true,faults,worker,peakRSS:process.resourceUsage().maxRSS*1024,wallMs:performance.now()-start,scope:'Existing 1m aggregate native-input research model, same-state scheduler exactness; real phase DAG, logical staff, separate read-only audit worker. Not full native P03 authority migration or P04 performance acceptance.'};
fs.writeFileSync(out+'/report.json',JSON.stringify(report));console.log(JSON.stringify(report));
