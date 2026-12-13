import assert from 'node:assert/strict';import * as B from '../w09-recovery/generated/world-p03.mjs';import * as W from './generated-causal/world-belief.mjs';import {transform} from './fusion.mjs';import {pack,unpack} from './belief-memory.mjs';import {writeFileSync,readFileSync} from 'node:fs';import os from 'node:os';
const readNum=p=>{try{const v=readFileSync(p,'utf8').trim();return /^\d+$/.test(v)?Number(v):Infinity}catch{return Infinity}};
const free=os.freemem(),cg=readNum('/sys/fs/cgroup/memory.max'),used=readNum('/sys/fs/cgroup/memory.current'),cap=Math.min(2*1024**3,Math.floor(free*.7),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor((cg-used)*.7):Infinity);assert(cap>0);let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<cap&&process.resourceUsage().maxRSS*1024<cap,'P07_RESOURCE')}
function step(w,belief,options){let p;const next=W.advanceWithObservation(w,o=>{assert(!p);p=transform(o,belief,options);return p.observation});assert(p);return {world:next,...p}}
function verify(w,n){const m=B.metrics(w);assert.equal(m.population,n+m.births-m.deaths);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const cell of ['A','B'])assert(Math.abs(m.regions.residual[cell][k])<1e-6)}}
const rows=[],cases=[],start=performance.now();
for(const [n,ticks] of [[100,8],[1000,5]]){
 const initial=B.createVillage(n,'shortage','normal','normal','infrastructure','adaptive','normal',1);let common={world:initial,belief:null};
 // E0/E1: first run kept refreshing direct memory through revision2; the occluded
 // condition then legitimately reused age1 memory (27 A move proposals). Keep one
 // shared history: direct at rev0, hidden with valid memory rev1/2; at rev3 TTL2
 // expires in every arm. Independently retain direct-mode exact checks.
 for(let r=0;r<3;r++){guard();const direct=step(common.world,common.belief,{mode:'direct',hideA:false});assert.equal(await W.save(direct.world),await B.save(B.advance(common.world)));const x=r===0?direct:step(common.world,common.belief,{mode:'direct',hideA:true});verify(x.world,n);common=x}
 const aliveA=new Set(common.world.life.people.filter(p=>p.cellId==='A').map(p=>p.id));assert(aliveA.size>0);
 for(const e of common.belief.entries.filter(e=>aliveA.has(e.id)&&e.cellId==='A'))assert(!e.direct||e.direct.seen===0,'PRECONDITION_MEMORY_REFRESH');
 const modes=['direct','agree','conflict','occluded'];const states=new Map(modes.map(m=>[m,{world:common.world,belief:common.belief}]));let first=null,correction=0;
 for(let r=3;r<ticks;r++){
  for(const mode of modes){guard();const s=states.get(mode),before=await W.save(s.world),old=JSON.stringify(s.belief);
   const options={mode:mode==='conflict'&&r===4?'correction':mode,hideA:mode!=='direct'&&!(mode==='conflict'&&r>=4)};
   const x=step(s.world,s.belief,options);assert.equal(await W.save(s.world),before);assert.equal(JSON.stringify(s.belief),old);verify(x.world,n);
   if(mode==='direct')assert.equal(await W.save(x.world),await B.save(B.advance(s.world)));
   const counts={};for(const d of x.rows)counts[d.status]=(counts[d.status]??0)+1;
   const moves=x.world.life.last.filter(q=>q.cellId==='A'&&q.kind==='move');
   if(r===3&&(mode==='conflict'||mode==='occluded'))assert.equal(moves.length,0,'UNRESOLVED_MOVE');
   if(mode==='conflict'&&r===4)correction=x.rows.filter(d=>d.corrected&&d.status==='direct').length;
   rows.push({n,revision:r,mode,counts,moves:moves.length,accepted:moves.filter(q=>q.accepted).length,corrected:x.rows.filter(d=>d.corrected).length});states.set(mode,x);
  }
  if(r===3){const a=states.get('agree'),c=states.get('conflict'),oc=states.get('occluded'),moves=a.world.life.last.filter(q=>q.cellId==='A'&&q.kind==='move');assert(moves.length>0,'AGREE_EFFECT');const q=moves[0],other=c.world.life.last.find(x=>x.agentId===q.agentId),third=oc.world.life.last.find(x=>x.agentId===q.agentId);assert(other&&third&&other.kind!=='move'&&third.kind!=='move');first={id:q.agentId,revision:r,agree:q.kind,conflict:other.kind,occluded:third.kind,fusion:a.rows.find(x=>x.id===q.agentId)}}
 }
 assert(first&&correction>0,'CORRECTION');const end=states.get('conflict'),save=await W.save(end.world),side=pack(save,end.belief),restored=await W.restore(save),b=unpack(save,side,end.world.life.cognition.worldId,end.world.revision);
 const a=step(end.world,end.belief,{mode:'direct'}),c=step(restored,b,{mode:'direct'});assert.equal(await W.save(a.world),await W.save(c.world));assert.deepEqual(a.belief,c.belief);cases.push({n,ticks,first,correction,directExact:true,ledger:true,restoreExact:true,readOnly:true});
}
const result={status:'P07_FUSION_PASS',fixture:'synthetic sight/hearing, direct rev0, hidden shared history rev1/2, same-state split at expired memory rev3, direct correction at rev4; regional geometry unavailable',cases,rows,wallMs:performance.now()-start,peakSampledRssBytes:peak,processHighWaterBytes:process.resourceUsage().maxRSS*1024,capBytes:cap,node:process.version,cpu:os.cpus()[0].model};
writeFileSync('p07-evidence/fusion.json',JSON.stringify(result,null,2));console.log('P07_FUSION_PASS',JSON.stringify(result));
