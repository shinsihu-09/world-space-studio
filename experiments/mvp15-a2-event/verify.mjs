import assert from 'node:assert/strict';import {mkdirSync,writeFileSync} from 'node:fs';import * as B from '../w09-recovery/generated/world-p03.mjs';
import {create,guard} from '../mvp15-cloud-dispatch/session.mjs';import {open} from '../mvp15-a1-d12/d12.mjs';import {openSession} from './session.generated.mjs';import {openScheduler} from './scheduler.mjs';
const n=Number(process.argv[2]),scenario=process.argv[3],seed=Number(process.argv[4]),ticks=n===1000?12:24,start=performance.now();
const candidate=x=>openSession(x.world,{mode:'sensed',sidecar:x.sidecar,spatial:{save:x.spatial},psychology:{save:x.psychology},planning:{save:x.planning},learning:{save:x.learning},cooperation:{save:x.cooperation},invention:{save:x.invention}});
const exact=await create({n,scenario,seed}),initial=await exact.save(),s=await candidate(initial),d=await open(initial),scheduler=openScheduler(d,initial);
const w0=await B.restore(initial.world),ids=w0.life.cognition.people.filter(x=>x.alive).map(x=>x.id),focus=ids[0],other=ids[1];
function move(id,cls,role,reason){const a=d.summary();d.move({expectedGeneration:a.generation,expectedRevision:a.revision,changes:[{id,cls,role,reason}]})}
move(other,'B-LE','citizen','independent test');let sums={},series=[],exactMs=0,candidateMs=0,reconcileMs=0,accepted=0,rejected=0,exactAccepted=0,exactRejected=0,changedActions=0,comparisons=0,transitions=0,regionMoves=0;
function ledger(w){const m=B.metrics(w);for(const k of ['water','C','N','P'])assert(Math.abs(m.balance[k])<1e-6);for(const v of [m.economy.currencyResidual,m.economy.creditResidual,m.city.materialResidual,m.city.energyResidualJ])assert.equal(v,0);return m}
function outcome(w){const live=w.life.cognition.people.filter(p=>p.alive),mean=k=>live.length?live.reduce((a,b)=>a+b[k],0)/live.length:null;return {population:live.length,health:mean('health'),hunger:mean('hunger'),thirst:mean('thirst'),wallet:live.reduce((a,b)=>a+w.economy.wallets[b.id],0),births:w.life.counts.births,deaths:w.life.counts.deaths,moves:w.life.counts.moves}}
let x=initial,y=initial;
for(let i=0;i<ticks;i++){
 if(i===2){move(focus,'S-VI','emergency','focus event');transitions++}
 if(i===6){move(focus,'B-L','citizen','release event');transitions++}
 let a;const go=()=>{const t=performance.now();a=scheduler.advance(d,()=>s.advance(i));candidateMs+=performance.now()-t},ref=()=>{const t=performance.now();exact.advance(i);exactMs+=performance.now()-t};
 if(i%2){go();ref()}else{ref();go()}
 x=await s.save();y=await exact.save();const w=await B.restore(x.world),v=await B.restore(y.world);ledger(w);ledger(v);
 const refs=new Map(v.life.last.map(q=>[q.agentId,q]));for(const q of w.life.last){q.accepted?accepted++:rejected++;const z=refs.get(q.agentId);if(z){comparisons++;changedActions+=Number(q.kind!==z.kind||q.amount!==z.amount&&q.accepted&&z.accepted||q.destination!==z.destination)}}for(const q of v.life.last)q.accepted?exactAccepted++:exactRejected++;
 for(const [k,val] of Object.entries(a.metrics))sums[k]=(sums[k]??0)+val;series.push({tick:i+1,...a.metrics});
 const t=performance.now(),delta=await d.reconcile(x,d.summary().generation);reconcileMs+=performance.now()-t;regionMoves+=delta.moved;guard(start)
}
assert(sums.groupPeople>0&&sums.groupRankCalls>0&&sums.heldGroups>0&&sums.individualPeople>0&&sums.guardedPeople>0);
assert(sums.rankCalls<sums.population,'NO_ACTUAL_RANK_REDUCTION');assert.equal(sums.population,accepted+rejected);assert.equal(sums.population,sums.groupRequests+sums.individualRequests);
const w=await B.restore(x.world),v=await B.restore(y.world),state=scheduler.checkpoint(d,x),mem=d.save();
assert.throws(()=>openScheduler(d,x,state.replace(/"sha256":"./,'sha256":"x')));assert.throws(()=>openScheduler(d,y,state));assert.throws(()=>scheduler.advance(d,()=>{throw Error('injected')}),/injected/);
assert.throws(()=>scheduler.advance(d,()=>s.advance(-1)),/STALE/);assert.equal(scheduler.checkpoint(d,x),state);assert.deepEqual(await s.save(),x);
const d2=await open(x,mem),restored=await candidate(x),s2=openScheduler(d2,x,state);
const a=scheduler.advance(d,()=>s.advance(ticks)),b=s2.advance(d2,()=>restored.advance(ticks));assert.deepEqual(a,b);
const next=await s.save();assert.deepEqual(next,await restored.save());await d.reconcile(next,d.summary().generation);await d2.reconcile(next,d2.summary().generation);assert.equal(scheduler.checkpoint(d,next),s2.checkpoint(d2,next));ledger(await B.restore(next.world));guard(start);
const result={status:'D12_EVENT_RESEARCH_PASS',n,scenario,seed,ticks,sums,series,accepted,rejected,exactAccepted,exactRejected,changedActions,comparisons,transitions,regionMoves,candidateOutcome:outcome(w),exactOutcome:outcome(v),candidateAdvanceMs:candidateMs,exactAdvanceMs:exactMs,reconcileMs,nextExact:true,faults:4,ledger:true,peakRSS:process.resourceUsage().maxRSS*1024,wallMs:performance.now()-start,scope:'Research-only collective policy; reduced actual H07 rank calls, still per-person observations/receipts/state, restricted LOW menu; not exact vs original, no approved tolerance or full-world speed acceptance'};
mkdirSync('d12-event-evidence',{recursive:true});writeFileSync('d12-event-evidence/report.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result))
