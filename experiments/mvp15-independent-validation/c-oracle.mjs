// D06: independent oracle, C007 pinned candidate. No performance or real cognition claim.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import os from 'node:os';
const root=path.resolve('candidate'),pin='d1a9d45fcfd8e487924f8a08dd29e54b99dcaf5d';
assert.equal(execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),pin);
const dir=path.join(root,'experiments/mvp15-p07-parallel');
const load=n=>import(pathToFileURL(path.join(dir,n+'.mjs')));
const {createSocialChannel}=await load('social');
const {sense,project}=await load('observation');
const {sample,fuse}=await load('fusion');
const {prepare,pack,unpack}=await load('belief-memory');
const B=await import(pathToFileURL(path.join(root,'experiments/w09-recovery/generated/world-p03.mjs')));
mkdirSync('d06-evidence',{recursive:true});
const rows=[],findings=[],start=performance.now();let peak=0;
const guard=()=>{peak=Math.max(peak,process.memoryUsage.rss());assert(peak<Math.min(1.5*2**30,.7*os.freemem()));assert(performance.now()-start<100000)};
function test(name,f){f();rows.push({name,status:'PASS'});guard()}
const obs=(r,cell='A',neighbor={cellId:'B',risk:.2})=>({worldId:'w',revision:r,people:[{id:'a',cellId:cell,neighbor}]});
test('belief exact confidence and expiry at age 3',()=>{let p=prepare(obs(0),null);for(let r=1;r<=3;r++){p=prepare(obs(r),p.belief,{hideA:true});assert.equal(p.diagnostics[0].selected?.confidence??null,r<3?.8**r:null);assert.equal(p.observation.people[0].neighbor?.risk??null,r<3?.2:null)}});
test('low-trust report not converted to confident action input',()=>{let p=prepare(obs(0),null);for(let r=1;r<=3;r++)p=prepare(obs(r),p.belief,{hideA:true});p=prepare(obs(4),p.belief,{hideA:true,reports:[{agentId:'a',cellId:'A',neighborId:'B',risk:0,revision:4,source:'unverifiedReport'}]});assert.equal(p.observation.people[0].neighbor,null);assert.equal(p.diagnostics[0].selected,null)});
test('foreign route, stale report, unknown actor rejected',()=>{const p=prepare(obs(0),null);for(const x of [{neighborId:'C'},{revision:0},{agentId:'foreign'}])assert.throws(()=>prepare(obs(1),p.belief,{hideA:true,reports:[{agentId:'a',cellId:'A',neighborId:'B',risk:0,revision:1,source:'coordinatorReport',...x}]}))});
test('location change discards prior route',()=>{const p=prepare(obs(0),null),q=prepare(obs(1,'B',null),p.belief);assert.equal(q.belief.entries.length,0)});
test('paired checkpoint binding',()=>{const p=prepare(obs(0),null),raw=pack('worldA',p.belief);assert.deepEqual(unpack('worldA',raw,'w',1),p.belief);assert.throws(()=>unpack('worldB',raw,'w',1));assert.throws(()=>unpack('worldA',raw,'w',2))});
const env={worldId:'w',agentId:'a',revision:0,origin:[0,0],range:10};
test('closed sight range and barrier intersection',()=>{const targets=[{id:'near',position:[3,0],kind:'person',public:true,reliability:1},{id:'edge',position:[10,0],kind:'person',public:true,reliability:1},{id:'far',position:[10.01,0],kind:'person',public:true,reliability:1},{id:'secret',position:[1,0],kind:'person',public:false,reliability:1}];assert.deepEqual(sense({...env,targets}).facts.map(f=>f.key),['visible:near','visible:edge']);assert.equal(sense({...env,targets,walls:[[[2,-1],[2,1]]]}).facts.length,0)});
const f=(id,group,modality,risk,confidence)=>({id,group,modality,risk,confidence,revision:5,cellId:'A',neighborId:'B'});
const envelope=facts=>({worldId:'w',agentId:'a',revision:5,cellId:'A',neighborId:'B',facts});
test('fusion invariant to ordering and confidence upper bound',()=>{const a=f('1','x','sight',.3,.9),b=f('2','y','hearing',.4,.8),c=f('3','x','hearing',.3,.7);const p=fuse(envelope([a,b,c]));assert.deepEqual(p,fuse(envelope([c,b,a])));assert.equal(p.independentGroups,2);assert.equal(p.confidence,.9);assert(Math.abs(p.risk-(.3*.9+.4*.8)/1.7)<1e-12)});
test('contradiction boundary and direct correction',()=>{const a=f('1','x','sight',0,.8),b=f('2','y','hearing',.25,.8);assert.equal(fuse(envelope([a,b])).status,'conflict');assert.equal(fuse(envelope([a,b]),{direct:.9}).corrected,true)});
test('same-source repetition not independent corroboration',()=>{const a=f('1','x','sight',.3,.7),b=f('2','x','hearing',.3,.7);assert.equal(fuse(envelope([a,b])).status,'unknown')});
test('synthetic sensory privacy and physical range',()=>{const signals=[{id:'private',group:'p',modality:'sight',position:[0,0],risk:1,reliability:1,public:false},{id:'far',group:'f',modality:'hearing',position:[20.01,0],risk:0,reliability:1,public:true}];assert.equal(sample({worldId:'w',agentId:'a',revision:0,cellId:'A',neighborId:'B',origin:[0,0],signals}).facts.length,0)});
const live=[];
for(const seed of [2,3]){
 let w=B.createVillage(100,'shortage','normal','normal','infrastructure','adaptive','normal',seed),q=createSocialChannel(w,{maxObservers:100,limit:5}),other=createSocialChannel(w,{maxObservers:100,limit:5});
 const subs=new Map(w.life.people.map(p=>[p.id,q.bind(p.id)])), altSubs=new Map(w.life.people.map(p=>[p.id,other.bind(p.id)]));
 let reads=0,events=0,moves=0,capHits=0,projections=0;
 for(let tick=0;tick<8;tick++){
  const before=await B.save(w),next=B.advance(w),after=await B.save(next);
  const alt=structuredClone(next);
  for(const x of alt.life.cognition.people){x.privateGoal='D06_SECRET';x.hunger=.123}
  for(const x of alt.life.people)x.privateNote='D06_SECRET';
  for(const r of alt.life.last){r.reason='D06_SECRET';r.alternatives=[]}
  q.advance(next);other.advance(alt);
  const old=new Map(w.life.people.map(p=>[p.id,p.cellId])),now=new Map(next.life.people.map(p=>[p.id,p.cellId]));
  const departures=next.life.last.filter(r=>r.accepted&&r.kind==='move');moves+=departures.length;
  assert.equal(q.summary().publicDepartures,departures.length);
  for(const [id,sub] of subs){
   const x=sub.read(),y=altSubs.get(id).read();assert.deepEqual(x,y);assert(!JSON.stringify(x).includes('D06_SECRET'));
   const expected=old.get(id)===now.get(id)?departures.filter(r=>r.cellId===old.get(id)&&r.agentId!==id).map(r=>r.agentId).sort().slice(0,5):[];
   assert.deepEqual(x.events.map(e=>e.subjectId),expected);assert.equal(x.hypotheses.length,expected.length);
   for(const h of x.hypotheses){assert.equal(h.knownIntent,false);assert.equal(h.confidence,.35);assert.equal(h.validUntilRevision,next.revision+1)}
   assert(Object.isFrozen(x)&&Object.isFrozen(x.events));reads++;events+=expected.length;if(expected.length===5)capHits++;
   const p=project(next,id),body=next.life.people.find(a=>a.id===id),mind=next.life.cognition.people.find(a=>a.id===id);
   assert.equal(p.agentId,id);assert.equal(p.cellId,body.cellId);assert.equal(p.facts.length,9);assert.equal(p.facts.find(f=>f.key==='hunger').value,mind.hunger);assert.equal(p.facts.find(f=>f.key==='waterM3').value,body.waterM3);projections++;
  }
  assert.equal(await B.save(w),before);assert.equal(await B.save(next),after);
  const m=B.metrics(next);for(const k of ['water','C','N','P'])assert(Math.abs(m.balance[k])<1e-6);assert.equal(m.economy.currencyResidual,0);
  w=next;guard();
 }
 assert(moves>0&&events>0);live.push({seed,ticks:8,reads,events,moves,capHits,projections});
}
// Explicitly documented trust boundary: this public inference helper validates shape,
// not provenance. Fabricated event accepted is a scope limitation, not agent permission.
const {infer}=await load('social');
findings.push({kind:'inference provenance',fabricatedShapeAccepted:infer({subjectId:'nonexistent',kind:'observedDeparture',from:'A',to:'B',revision:1,source:'public movement fixture'}).knownIntent===false,scope:'coordinator trust boundary; not authentication'});
const result={status:'PASS_BOUNDED_D06',candidate:pin,rows,live,findings,peakRSS:peak,node:process.version,scope:'synthetic geometry and regional visibility, no real cognition/cryptographic security or whole-world performance'};
writeFileSync('d06-evidence/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
