import assert from 'node:assert/strict';import {mkdirSync,writeFileSync} from 'node:fs';import * as B from '../w09-recovery/generated/world-p03.mjs';import {create,reopen,guard} from '../mvp15-cloud-dispatch/session.mjs';import {open} from '../mvp15-a1-d12/d12.mjs';import {openSession} from './session.generated.mjs';import {withDispatch} from './dispatch.mjs';
const n=Number(process.argv[2]),scenario=process.argv[3],seed=Number(process.argv[4]),ticks=n===1000?12:24,start=performance.now();
const openCandidate=x=>openSession(x.world,{mode:'sensed',sidecar:x.sidecar,spatial:{save:x.spatial},psychology:{save:x.psychology},planning:{save:x.planning},learning:{save:x.learning},cooperation:{save:x.cooperation},invention:{save:x.invention}});
const base=await create({n,scenario,seed}),initial=await base.save(),cand=await openCandidate(initial);let d=await open(initial),w=await B.restore(initial.world);
const ids=w.life.cognition.people.filter(x=>x.alive).map(x=>x.id),focus=ids[0],other=ids[1];
function move(id,cls,role,reason){const s=d.summary();d.move({expectedGeneration:s.generation,expectedRevision:s.revision,changes:[{id,cls,role,reason}]})}
move(other,'B-LE','citizen','initial independent');
const totals={population:0,collectiveUnits:0,collectivePeople:0,exceptionPeople:0,independentPeople:0,commonActionReuses:0,splitGroups:0,actionUnits:0,rankRequests:0,rankCalls:0,rankReuses:0},series=[];let exact=0,accepted=0,rejected=0,transitions=0,regionMoves=0;
for(let i=0;i<ticks;i++){
 // A bounded actual event changes assignment, not native state; stable event releases it.
 if(i===2){move(focus,'S-VI','emergency','explicit focus event');transitions++}
 if(i===6){move(focus,'B-L','citizen','explicit release event');transitions++}
 const before=d.summary();if(i===2)assert.equal(d.person(focus).assignment[1],'S-VI');if(i===6)assert.equal(d.person(focus).assignment[1],'B-L');
 const a=withDispatch(d,()=>cand.advance(i));base.advance(i);
 const x=await cand.save(),y=await base.save();assert.deepEqual(x,y,'A2_FULL_SESSION_EXACT');exact++;
 w=await B.restore(x.world);const m=B.metrics(w);for(const k of ['water','C','N','P'])assert(Math.abs(m.balance[k])<1e-6);
 for(const v of [m.economy.currencyResidual,m.economy.creditResidual,m.city.materialResidual,m.city.energyResidualJ])assert.equal(v,0);
 assert.equal(w.life.last.length,a.metrics.population);assert.equal(a.metrics.population,before.population);
 for(const q of w.life.last)q.accepted?accepted++:rejected++;
 for(const k of Object.keys(totals))totals[k]+=a.metrics[k];series.push({tick:i+1,...a.metrics});
 const delta=await d.reconcile(x,d.summary().generation);regionMoves+=delta.moved;guard(start);
}
assert(totals.collectiveUnits>0&&totals.collectivePeople>totals.collectiveUnits&&totals.independentPeople>0&&totals.commonActionReuses>0);
assert.equal(totals.population,accepted+rejected);assert.equal(totals.population,totals.actionUnits+totals.commonActionReuses);
const raw=await cand.save(),membership=d.save(),restored=await openCandidate(raw),d2=await open(raw,membership);
assert.throws(()=>withDispatch(d,()=>{throw Error('injected failure')}),/injected/);
assert.throws(()=>withDispatch(d,()=>cand.advance(-1)),/STALE/);
assert.equal(d.save(),membership);assert.deepEqual(await cand.save(),raw);
const a=withDispatch(d,()=>cand.advance(ticks)),b=withDispatch(d2,()=>restored.advance(ticks));base.advance(ticks);
assert.deepEqual(a,b);assert.deepEqual(await cand.save(),await restored.save());assert.deepEqual(await cand.save(),await base.save());guard(start);
const report={status:'D12_A2_EXACT_PASS',n,scenario,seed,ticks,exact,transitions,regionMoves,accepted,rejected,totals,series,nextExact:true,faults:2,ledger:true,peakRSS:process.resourceUsage().maxRSS*1024,wallMs:performance.now()-start,scope:'Actual native full P07–12 actions/receipts; LOW same-action subgroup dispatch, LESS independent; exact shared H07 ranking; all individual commits and observation passes remain; not full population aggregation or acceleration benchmark'};
mkdirSync('d12-action-evidence',{recursive:true});writeFileSync('d12-action-evidence/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report))
