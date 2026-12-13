import assert from 'node:assert/strict';import fs from 'node:fs';import {join} from 'node:path';import {createHash} from 'node:crypto';import {create,reopen,guard} from '../mvp15-cloud-dispatch/session.mjs';import * as B from '../w09-recovery/generated/world-p03.mjs';import {initial,open,unpack,store} from './coordinator.mjs';
const n=Number(process.argv[2]),scenario=process.argv[3],seed=Number(process.argv[4]),start=performance.now(),ticks=n===1000?4:12,out='native-authority-evidence';fs.mkdirSync(out,{recursive:true});const json=JSON.stringify,hash=x=>createHash('sha256').update(x).digest('hex');
const source=await create({n,scenario,seed}),raw=await source.save(),w=await B.restore(raw.world),ids=w.life.cognition.people.filter(p=>p.alive).map(p=>p.id),focus=ids[0],independent=ids[1];
const exactInitial=await initial(raw),researchInitial=await initial(raw,{mode:'research',allowResearch:true});
assert.equal(unpack(exactInitial).mode,'exact');await assert.rejects(()=>initial(raw,{mode:'research'}),/RESEARCH_NOT_APPROVED/);await assert.rejects(()=>open(researchInitial),/RESEARCH_NOT_APPROVED/);
const ex=await open(exactInitial),re=await open(researchInitial,{allowResearch:true});let exact=0,groupRequests=0,independentRequests=0,rankCalls=0,rankRequests=0,differences=0,receipts=0,accepted=0,denied=0,exTime=0,reTime=0,faults=2,transitions=0,series=[],sourceNextExact=0;
const change=(id,cls,role,reason)=>({id,cls,role,reason});
async function fault(c,changes,where){const before=c.checkpoint(),token=c.token();await assert.rejects(()=>c.advance({expected:token,changes,fail:where}),/D12_AUTH_INJECTED/);assert.equal(c.checkpoint(),before);assert.equal(c.token(),token);faults++}
if(n===100){
 const changes=[change(independent,'B-LE','citizen','independent')];
 for(const f of ['afterMove','afterNative','afterReconcile','beforeCommit']){await fault(re,changes,f);guard(start)}
 const before=re.checkpoint();await assert.rejects(()=>re.advance({expected:re.token(),changes:[change('missing-id','S-VI','leader','invalid')]}));assert.equal(re.checkpoint(),before);faults++;
}
let priorExact=exactInitial,priorResearch=researchInitial;
for(let i=0;i<ticks;i++){
 const changes=i===0?[change(independent,'B-LE','citizen','independent')]:i===1?[change(focus,'S-VI','emergency','focus')]:i===3?[change(focus,'B-L','citizen','release')]:[];
 transitions+=changes.length;priorExact=ex.checkpoint();priorResearch=re.checkpoint();
 let t=performance.now();const a=await ex.advance({expected:ex.token(),changes});exTime+=performance.now()-t;
 t=performance.now();const b=await re.advance({expected:re.token(),changes});reTime+=performance.now()-t;
 source.advance(i);const base=await source.save(),x=unpack(ex.checkpoint()),y=unpack(re.checkpoint());assert.deepEqual(x.native,base);exact++;
 assert.equal(x.parent,hash(priorExact));assert.equal(y.parent,hash(priorResearch));assert.equal(a.receipts,n);assert.equal(b.receipts,n);assert.equal(b.group+b.independent,n);
 const p=await B.restore(x.native.world),q=await B.restore(y.native.world),ref=new Map(p.life.last.map(z=>[z.agentId,z]));
 for(const z of q.life.last){const o=ref.get(z.agentId);assert(o);differences+=Number(z.kind!==o.kind||z.accepted!==o.accepted||z.amount!==o.amount||z.destination!==o.destination)}
 assert.equal(a.receiptSha,hash(json(p.life.last)));assert.equal(b.receiptSha,hash(json(q.life.last)));
 receipts+=b.receipts;accepted+=b.accepted;denied+=b.denied;groupRequests+=b.group;independentRequests+=b.independent;rankCalls+=b.rank.rankCalls;rankRequests+=b.rank.population;series.push({tick:i+1,...b});
 const old=priorResearch;await assert.rejects(()=>re.advance({expected:hash(old)}),/STALE/);faults++;
 assert.equal(re.token(),hash(re.checkpoint()));guard(start)
}
assert(groupRequests>0&&independentRequests>0&&receipts===accepted+denied&&groupRequests+independentRequests===receipts);
const final=re.checkpoint(),finalExact=ex.checkpoint(),v=await re.view(),q=await ex.view();assert.equal(v.revision,ticks);assert.equal(q.revision,ticks);assert.equal(v.membership.population,n);
const resumed=await open(final,{allowResearch:true});const a=await re.advance({expected:re.token()}),b=await resumed.advance({expected:resumed.token()});assert.deepEqual(a,b);assert.equal(re.checkpoint(),resumed.checkpoint());sourceNextExact++;guard(start);
// Durable atomic publication: test actual chain, pre-HEAD fault, stale CAS, corrupt newest generation and previous fallback.
// Publish last two generations from a new root only after replaying the original chain; keep test short.
const s=store(join(out,'store'),{allowResearch:true});let id=await s.publish(researchInitial,{expected:null});assert.equal(await s.load(id),researchInitial);
const disk=await open(researchInitial,{allowResearch:true});await disk.advance({expected:id,changes:[change(independent,'B-LE','citizen','independent')]});
const next=disk.checkpoint();
await assert.rejects(()=>s.publish(next,{expected:id,fail:true}),/INJECTED_PUBLISH/);faults++;assert.equal(s.current().current,id);assert.equal((await s.recover()).raw,researchInitial);
const nextId=await s.publish(next,{expected:id});assert.equal(s.current().current,nextId);assert.equal(await s.load(nextId),next);assert.equal((await s.recover()).fallback,false);
await assert.rejects(()=>s.publish(next,{expected:id}),/STORE_CAS/);faults++;
// Reject deliberately forged receipt hash even if outer envelope is rehashed.
const env=JSON.parse(next),payload=JSON.parse(env.payload);payload.audit.receiptSha='0'.repeat(64);const tampered=json({payload:json(payload),sha256:hash(json(payload))});
await assert.rejects(()=>open(tampered,{allowResearch:true}),/RECEIPT_HASH/);faults++;
fs.writeFileSync(join(out,'store','generations',nextId),'corrupted');const recovered=await s.recover();assert.equal(recovered.fallback,true);assert.equal(recovered.id,id);assert.equal(recovered.raw,researchInitial);assert.equal(s.current().current,nextId);faults++;guard(start);
fs.writeFileSync(join(out,'exact-final.json'),finalExact);fs.writeFileSync(join(out,'research-final.json'),final);
const result={status:'D12_NATIVE_AUTH_RESEARCH_PASS',n,scenario,seed,ticks,exact,sourceNextExact,receipts,accepted,denied,groupRequests,independentRequests,rankCalls,rankRequests,differences,transitions,faults,series,exactStageMs:exTime,researchStageMs:reTime,exactBytes:Buffer.byteLength(finalExact),researchBytes:Buffer.byteLength(final),durableFallback:true,peakRSS:process.resourceUsage().maxRSS*1024,wallMs:performance.now()-start,scope:'Actual native full P03/P07–12 authority with D12 membership/schedule atomic generation; exact reference and explicit alternative research policy. No approved accuracy/speed or population scale acceptance.'};
fs.writeFileSync(join(out,'report.json'),json(result));console.log(json(result));
