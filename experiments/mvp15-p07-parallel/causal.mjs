import assert from 'node:assert/strict';import * as B from '../w09-recovery/generated/world-p03.mjs';import * as T from './generated-causal/world-transparent.mjs';import * as L from './generated-causal/world-limited.mjs';import {createAuthorityChannel} from './channel.mjs';import {readFileSync,writeFileSync} from 'node:fs';import os from 'node:os';
const readNum=p=>{try{const v=readFileSync(p,'utf8').trim();return /^\d+$/.test(v)?Number(v):Infinity}catch{return Infinity}};
const cap=Math.min(2*1024**3,Math.floor(os.freemem()*.7),Math.floor((readNum('/sys/fs/cgroup/memory.max')-readNum('/sys/fs/cgroup/memory.current'))*.7)||Infinity);assert(cap>0);
let peak=0;const guard=()=>{peak=Math.max(peak,process.memoryUsage().rss);assert(peak<cap&&process.resourceUsage().maxRSS*1024<cap,'P07_CAUSAL_RESOURCE')};
function verify(w,n){const m=B.metrics(w);assert.equal(m.population,n+m.births-m.deaths);assert.equal(m.economy.currencyResidual,0);assert.equal(m.economy.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);for(const k of ['water','C','N','P']){assert(Math.abs(m.balance[k])<1e-6);for(const cell of ['A','B'])assert(Math.abs(m.regions.residual[cell][k])<1e-6)}}
const n=100,ticks=24;let b=B.createVillage(n,'shortage','normal','normal','infrastructure','adaptive','normal',1);const initial=await B.save(b);let t=await T.restore(initial),l=await L.restore(initial);assert.equal(await T.save(t),initial);assert.equal(await L.save(l),initial);
const chan=createAuthorityChannel(l,{maxObservers:100});const observer=new Map(l.life.cognition.people.filter(p=>p.alive).map(p=>[p.id,chan.bind(p.id)]));for(const a of observer.values())a.read();
const rows=[],sums={controlAMove:0,limitedAMove:0,controlAMoveAccepted:0,limitedAMoveAccepted:0,differentActions:0};let example=null;const start=performance.now();
for(let i=0;i<ticks;i++){
 guard();const prior=await B.save(b),priorL=await L.save(l);
 const bn=B.advance(b),tn=T.advance(t),ln=L.advance(l);
 assert.equal(await B.save(b),prior,'CONTROL_INPUT');assert.equal(await L.save(l),priorL,'LIMITED_INPUT');assert.equal(await B.save(bn),await T.save(tn),'TRANSPARENT_EXACT');
 const raw=await L.save(ln);chan.advance(ln);for(const a of observer.values())a.read();assert.equal(await L.save(ln),raw,'CHANNEL_READONLY');
 for(const w of [bn,tn,ln])verify(w,n);
 const control=new Map(bn.life.last.map(r=>[r.agentId,r]));let dif=0,am=0,lm=0,aa=0,la=0;
 for(const r of bn.life.last)if(r.cellId==='A'&&r.kind==='move'){am++;aa+=r.accepted?1:0}
 for(const r of ln.life.last){if(r.cellId==='A'&&r.kind==='move'){lm++;la+=r.accepted?1:0}
 const old=control.get(r.agentId);if(old&&old.kind!==r.kind){dif++;if(i===0&&!example&&old.cellId==='A'&&old.kind==='move'&&r.cellId==='A'){const f=observer.get(r.agentId).read();example={agentId:r.agentId,revision:i+1,control:{kind:old.kind,accepted:old.accepted,reason:old.reason},limited:{kind:r.kind,accepted:r.accepted,reason:r.reason},observation:f.observation,belief:f.belief,feedback:f.feedback}}}}
 assert.equal(lm,0,'MASKED_MOVE');sums.controlAMove+=am;sums.limitedAMove+=lm;sums.controlAMoveAccepted+=aa;sums.limitedAMoveAccepted+=la;sums.differentActions+=dif;rows.push({revision:i+1,controlAMove:am,limitedAMove:lm,controlAMoveAccepted:aa,limitedAMoveAccepted:la,differentActions:dif});
 b=bn;t=tn;l=ln;guard();
}
assert(example&&sums.controlAMove>0&&sums.differentActions>0,'NO_CAUSAL_EFFECT');
const raw=await L.save(l),restored=await L.restore(raw);assert.equal(await L.save(restored),raw);assert.equal(await L.save(L.advance(restored)),await L.save(L.advance(l)));
const result={status:'P07_CAUSAL_PASS',n,ticks,scenario:'shortage',intervention:'A-cell neighbor observation withheld; synthetic information access fixture',transparentExact:true,ledger:true,readOnly:true,restoreNextExact:true,sums,rows,example,wallMs:performance.now()-start,peakSampledRssBytes:peak,processHighWaterBytes:process.resourceUsage().maxRSS*1024,capBytes:cap,node:process.version,cpu:os.cpus()[0].model};
writeFileSync('p07-evidence/causal.json',JSON.stringify(result,null,2));console.log('P07_CAUSAL_PASS',JSON.stringify(result));
