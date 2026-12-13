import assert from 'node:assert/strict';import * as B from '../w09-recovery/generated/world-p03.mjs';import * as W from './generated-causal/world-belief.mjs';import {prepare,pack,unpack} from './belief-memory.mjs';import {writeFileSync,readFileSync} from 'node:fs';import os from 'node:os';
const readNum=p=>{try{const v=readFileSync(p,'utf8').trim();return /^\d+$/.test(v)?Number(v):Infinity}catch{return Infinity}};
const cap=Math.min(2*1024**3,Math.floor(os.freemem()*.7),Math.floor((readNum('/sys/fs/cgroup/memory.max')-readNum('/sys/fs/cgroup/memory.current'))*.7)||Infinity);assert(cap>0);let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<cap&&process.resourceUsage().maxRSS*1024<cap,'P07_RESOURCE')}
const n=100,initial=B.createVillage(n,'shortage','normal','normal','infrastructure','adaptive','normal',1),raw=await B.save(initial);
function step(w,belief,options){let p;const next=W.advanceWithObservation(w,o=>{assert(!p,'CALL_COUNT');p=prepare(o,belief,options);return p.observation});assert(p);return {world:next,...p}}
function verify(w){const m=B.metrics(w);assert.equal(m.population,n+m.births-m.deaths);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const cell of ['A','B'])assert(Math.abs(m.regions.residual[cell][k])<1e-6)}}
const modes=['direct','memory','unverified','reported'],states=new Map(modes.map(m=>[m,{world:structuredClone(initial),belief:null}]));let baseline=structuredClone(initial);const rows=[],start=performance.now();let counterfactual=null;
for(let r=0;r<12;r++){
 guard();baseline=B.advance(baseline);
 for(const mode of modes){const s=states.get(mode),before=await W.save(s.world);const old=s.belief?JSON.stringify(s.belief):null;
 const reports=r===3&&['unverified','reported'].includes(mode)?s.belief.entries.filter(e=>e.cellId==='A'&&s.world.life.people.find(p=>p.id===e.id)?.cellId==='A').map(e=>({agentId:e.id,cellId:e.cellId,neighborId:e.neighborId,risk:0,source:mode==='reported'?'coordinatorReport':'unverifiedReport',revision:r})):[];
 const next=step(s.world,s.belief,{hideA:mode!=='direct'&&r>=1,reports});assert.equal(await W.save(s.world),before);assert.equal(s.belief?JSON.stringify(s.belief):null,old);verify(next.world);
 if(mode==='direct')assert.equal(await W.save(next.world),await B.save(baseline),'DIRECT_EXACT');
 const diag=next.diagnostics.filter(d=>d.cellId==='A'),sources={};for(const d of diag){const k=d.selected?.source??'unknown';sources[k]=(sources[k]??0)+1}
 const aMoves=next.world.life.last.filter(q=>q.cellId==='A'&&q.kind==='move');const accepted=aMoves.filter(q=>q.accepted).length;
 if(r>=3&&mode==='memory'||r>=3&&mode==='unverified')assert.equal(aMoves.length,0,'EXPIRED_MOVE');
 if(mode==='reported'&&r===3){const peer=states.get('unverified');const candidates=diag.filter(d=>d.selected?.source==='coordinatorReport');assert(candidates.length>0,'REPORT_FIXTURE');const moved=aMoves.find(q=>candidates.some(d=>d.id===q.agentId));assert(moved,'NO_REPORT_EFFECT');const other=peer.world.life.last.find(q=>q.agentId===moved.agentId);assert(other&&other.kind!=='move');counterfactual={id:moved.agentId,revision:r,reported:{kind:moved.kind,accepted:moved.accepted,reason:moved.reason},unverified:{kind:other.kind,accepted:other.accepted,reason:other.reason},selected:candidates.find(d=>d.id===moved.agentId).selected};}
 rows.push({revision:r,mode,sources,moveProposals:aMoves.length,moveAccepted:accepted,reportCount:reports.length});
 states.set(mode,next);guard();
 }
 if(r<3)assert.equal(await W.save(states.get('memory').world),await W.save(states.get('reported').world));
}
assert(counterfactual);const end=states.get('reported'),save=await W.save(end.world),encoded=pack(save,end.belief),restored=await W.restore(save),recovered=unpack(save,encoded,end.world.life.cognition.worldId,end.world.revision);
const a=step(end.world,end.belief,{hideA:true}),b=step(restored,recovered,{hideA:true});assert.equal(await W.save(a.world),await W.save(b.world));assert.deepEqual(a.belief,b.belief);
const result={status:'P07_BELIEF_PASS',n,ticks:12,fixture:'synthetic A-cell visibility loss at rev1, report delivery at rev3, TTL2 and threshold .5',rows,counterfactual,directExact:true,ledger:true,readOnly:true,pairRestoreExact:true,wallMs:performance.now()-start,peakSampledRssBytes:peak,capBytes:cap,node:process.version,cpu:os.cpus()[0].model};
writeFileSync('p07-evidence/belief-memory.json',JSON.stringify(result,null,2));console.log('P07_BELIEF_PASS',JSON.stringify(result));
