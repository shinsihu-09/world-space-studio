import {lookup} from '../mvp15-p04-r05/identity-index.mjs';
// P10 own receipt learning + bounded public demonstration observation.
// No hidden peer reward, skill, wallet, intention or private memory is copied.
import {createHash} from 'node:crypto';
import {sense} from '../mvp15-p07-parallel/observation.mjs';
import {initial,update,scoreBias,pickProbe} from './core.mjs';
const SCHEMA='ws-p10-learning-v1',MAX=2048,MAX_BYTES=24*1024*1024,PEERS=16,HINTS=4,TTL=6;
const ACTIONS=['drink','eat','rest','work','seekWater','seekFood','shelter','observe','move','study'],FLEX=['work','rest','study','observe'],DEMO=['work','study'],PHASES=['train','holdout','adapt'];
const nat=x=>Number.isSafeInteger(x)&&x>=0,ratio=x=>Number.isFinite(x)&&x>=0&&x<=1,ok=(v,k)=>{if(!v)throw Error('P10_'+k)},cmp=(a,b)=>a<b?-1:a>b?1:0,hash=x=>createHash('sha256').update(x).digest('hex'),copy=structuredClone;
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const stats=()=>({events:0,updates:0,heldout:0,corrections:0,explore:0,guarded:0,exposures:0,verified:0,trustChanges:0,skillWork:0,skillStudy:0});
const metrics=()=>Object.fromEntries(PHASES.map(k=>[k,{n:0,learnedLoss:0,baselineLoss:0,reward:0,accepted:0}]));
const phase=(s,r)=>r-s.started<s.trainTicks?'train':r-s.started<s.trainTicks+s.holdoutTicks?'holdout':'adapt';
function init(m,r){return {id:m.id,alive:m.alive,started:r,estimates:{},peers:{},hints:[],counters:stats(),metrics:metrics(),last:null}}
function validate(s,w){
 ok(s?.schema===SCHEMA&&s.worldId===w.life.cognition.worldId&&s.revision===w.revision&&nat(s.seed)&&nat(s.started)&&s.started<=s.revision&&nat(s.trainTicks)&&s.trainTicks<=1000000&&nat(s.holdoutTicks)&&s.holdoutTicks<=1000000&&typeof s.influence==='boolean'&&Array.isArray(s.people)&&s.people.length<=MAX,'BINDING');
 const minds=new Map(w.life.cognition.people.map(m=>[m.id,m]));ok(minds.size===s.people.length,'COVERAGE');let prev='';
 for(const p of s.people){const m=minds.get(p.id),c=p.counters;
  ok(m&&p.id>prev&&p.alive===m.alive&&nat(p.started)&&p.started>=s.started&&p.started<=s.revision&&Object.keys(stats()).every(k=>nat(c[k]))&&c.events===c.updates+c.heldout&&c.trustChanges<=c.verified&&Object.keys(p.estimates).length<=20&&Object.entries(p.estimates).every(([k,v])=>/^[AB]:/.test(k)&&ACTIONS.includes(k.slice(2))&&nat(v.n)&&v.n>0&&ratio(v.p)&&Number.isFinite(v.q)&&Math.abs(v.q)<=2&&nat(v.last)&&v.last<s.revision),'PERSON');prev=p.id;
  ok(Object.values(p.estimates).reduce((a,b)=>a+b.n,0)===c.updates&&Object.keys(p.peers).length<=PEERS&&Object.entries(p.peers).every(([id,v])=>id!==p.id&&minds.has(id)&&ratio(v.trust)&&nat(v.last)&&v.last<s.revision&&nat(v.checked)),'PEER');
  ok(Array.isArray(p.hints)&&p.hints.length<=HINTS&&new Set(p.hints.map(h=>h.actor)).size===p.hints.length&&p.hints.every(h=>h.actor!==p.id&&minds.has(h.actor)&&DEMO.includes(h.kind)&&['A','B'].includes(h.cell)&&nat(h.revision)&&h.revision<s.revision&&s.revision-h.revision<=TTL+1&&ratio(h.confidence)&&h.source==='modeled-public-demonstration'),'HINT');
  ok(PHASES.every(k=>{const x=p.metrics[k];return nat(x.n)&&nat(x.accepted)&&x.accepted<=x.n&&[x.learnedLoss,x.baselineLoss].every(v=>Number.isFinite(v)&&v>=0&&v<=x.n+1e-9)&&Number.isFinite(x.reward)&&Math.abs(x.reward)<=2*x.n+1e-9})&&PHASES.reduce((a,k)=>a+p.metrics[k].n,0)===c.events&&p.metrics.holdout.n===c.heldout,'METRIC');
  if(p.last)ok(nat(p.last.revision)&&p.last.revision<s.revision&&PHASES.includes(p.last.phase)&&ACTIONS.includes(p.last.kind)&&typeof p.last.accepted==='boolean'&&ratio(p.last.prediction)&&ratio(p.last.baseline)&&Number.isFinite(p.last.reward)&&Math.abs(p.last.reward)<=2&&Array.isArray(p.last.publicEvents)&&p.last.publicEvents.length<=HINTS,'LAST');
 }
 return freeze(s)
}
export function initializeLearning(w,{seed=1,influence=true,trainTicks=24,holdoutTicks=12}={}){return validate({schema:SCHEMA,worldId:w.life.cognition.worldId,revision:w.revision,seed,influence,started:w.revision,trainTicks,holdoutTicks,people:w.life.cognition.people.map(m=>init(m,w.revision)).sort((a,b)=>cmp(a.id,b.id))},w)}
function get(s,id){const p=lookup(s.people,id);ok(p,'ID');return p}
function estimate(p,cell,kind,r){
 const own=p.estimates[cell+':'+kind]??initial(),h=p.hints.filter(v=>v.cell===cell&&v.kind===kind&&r-v.revision<=TTL);
 const weight=h.length?Math.min(.15,.08*h.reduce((a,v)=>a+(p.peers[v.actor]?.trust??.5)*v.confidence,0)/h.length)/(1+own.n*.1):0;
 return {p:own.p*(1-weight)+weight,q:own.q,n:own.n,socialWeight:weight}
}
export function learningContext(s,psyche,id,cell,r){
 ok(s.revision===r&&psyche.revision===r,'CLOCK');const p=get(s,id),m=lookup(psyche.people,id);ok(p.alive&&m?.alive,'ALIVE');
 const estimates=Object.fromEntries(ACTIONS.map(k=>[k,estimate(p,cell,k,r)]));
 return freeze({revision:r,phase:phase(s,r),influence:s.influence,probe:phase(s,r)!=='holdout'&&parseInt(hash(JSON.stringify([s.seed,id,r])).slice(0,8),16)%7===0,estimates})
}
export function adjustLearningOptions(options,p,o){
 const c=o.p10;if(!c?.influence)return options;
 ok(nat(c.revision)&&PHASES.includes(c.phase)&&ACTIONS.every(k=>ratio(c.estimates[k]?.p)&&Number.isFinite(c.estimates[k]?.q)&&nat(c.estimates[k]?.n)),'CONTEXT');
 const top=[...options].sort((a,b)=>b.score-a.score||cmp(a.kind,b.kind))[0],guard=(o.risk??.5)>=.5||p.health<.5||p.hunger>=.7||p.thirst>=.7||options.some(a=>!FLEX.includes(a.kind)&&a.score>=.8);
 const possible=options.filter(a=>FLEX.includes(a.kind)&&top.score-a.score<=.35),probe=!guard&&c.probe?pickProbe(possible,Object.fromEntries(ACTIONS.map(k=>[k,c.estimates[k].n]))):null;
 return options.map(a=>{
  let delta=!guard&&FLEX.includes(a.kind)?scoreBias(c.estimates[a.kind].p,c.estimates[a.kind].q):0;
  if(a.kind===probe)delta=Math.max(delta,Math.min(.35,top.score-a.score+.000001));
  return {...a,score:a.score+delta,p10:{revision:c.revision,phase:c.phase,prediction:c.estimates[a.kind].p,baselineScore:a.score,delta,guarded:guard,probe:a.kind===probe}}
 })
}
// New explicit modeled public channel: only visible performance of an authorized work/study action.
// No accepted wage, recipe, skill value or private feedback is published. No social report is a command.
export function demonstrations(space,previous,next){
 const result=new Map();if(!space)return result;
 ok(space.worldId===previous.life.cognition.worldId&&space.revision===previous.revision&&next.revision===previous.revision+1,'SPACE');
 const positions=new Map(space.positions.map(x=>[x.id,x])),receipts=new Map(next.life.last.map(r=>[r.agentId,r])),cells=new Map();
 for(const r of next.life.last){if(!r.accepted||!DEMO.includes(r.kind))continue;const p=positions.get(r.agentId);ok(p&&p.cellId===r.cellId,'DEMO_RECEIPT');const key=p.cellId+':'+Math.floor(p.position[0]/10)+':'+Math.floor(p.position[1]/10),a=cells.get(key)??[];a.push({actor:p.id,kind:r.kind,cell:p.cellId,position:p.position});cells.set(key,a)}
 for(const p of space.positions){const receipt=receipts.get(p.id);if(!receipt||receipt.accepted&&receipt.kind==='move')continue;
  const x=Math.floor(p.position[0]/10),y=Math.floor(p.position[1]/10),targets=[];
  for(let a=x-1;a<=x+1;a++)for(let b=y-1;b<=y+1;b++)for(const q of cells.get(p.cellId+':'+a+':'+b)??[])if(q.actor!==p.id&&Math.hypot(q.position[0]-p.position[0],q.position[1]-p.position[1])<=10)targets.push(q);
  const by=new Map(targets.map(q=>[q.actor,q])),visible=[];
  for(let i=0;i<targets.length;i+=1024){const f=sense({worldId:space.worldId,agentId:p.id,revision:space.revision,origin:p.position,range:10,walls:[[[15,0],[15,35]]],targets:targets.slice(i,i+1024).map(q=>({id:q.actor,position:q.position,kind:'person',public:true,reliability:1}))});for(const fact of f.facts){const q=by.get(fact.key.slice(8));visible.push({actor:q.actor,kind:q.kind,cell:q.cell,revision:space.revision,confidence:fact.confidence,source:'modeled-public-demonstration'})}}
  visible.sort((a,b)=>b.confidence-a.confidence||cmp(a.actor,b.actor));if(visible.length)result.set(p.id,visible.slice(0,HINTS))
 }
 return result
}
export function advanceLearning(s,psyche,previous,next,space){
 validate(s,previous);ok(psyche.revision===s.revision&&next.revision===s.revision+1,'CLOCK');
 const old=new Map(s.people.map(p=>[p.id,p])),memory=new Map(psyche.people.map(p=>[p.id,p])),receipts=new Map(next.life.last.map(r=>[r.agentId,r])),obs=demonstrations(space,previous,next),people=[];
 for(const m of next.life.cognition.people){
  const prior=old.get(m.id);if(!prior){people.push(init(m,next.revision));continue}
  if(!prior.alive){people.push({...prior,hints:[]});continue}
  const p=copy(prior),r=receipts.get(p.id),h=m.h07.memory.at(-1),c=p.counters,ph=phase(s,s.revision);ok(r&&h?.tick===r.tick&&h.kind===r.kind&&h.accepted===r.accepted&&r.expectedRevision===s.revision,'RECEIPT');
  const key=r.cellId+':'+r.kind,oldQ=p.estimates[key]??initial(),prediction=estimate(prior,r.cellId,r.kind,s.revision).p,base=memory.get(p.id).semantic[key],baseline=base?(1+base.success)/(2+base.success+base.failure):.5,y=Number(r.accepted),a=r.alternatives[0].p10;
  if(s.influence)ok(a&&a.revision===s.revision&&a.phase===ph&&Math.abs(a.prediction-prediction)<1e-12,'PREDICTION');
  c.events++;const z=p.metrics[ph];z.n++;z.learnedLoss+=(prediction-y)**2;z.baselineLoss+=(baseline-y)**2;z.reward+=h.reward;z.accepted+=y;
  c.explore+=Number(a?.probe===true&&!a.guarded);c.guarded+=Number(a?.guarded===true);c.skillWork+=Number(r.accepted&&r.kind==='work');c.skillStudy+=Number(r.accepted&&r.kind==='study');
  const publicEvents=obs.get(p.id)??[];c.exposures+=publicEvents.length;
  if(ph==='holdout')c.heldout++;
  else{
   c.updates++;p.estimates[key]=update(oldQ,r.accepted,h.reward,s.revision);
   if((oldQ.p>=.65&&!r.accepted)||(oldQ.p<=.35&&r.accepted))c.corrections++;
   // A recipient can test the utility of an earlier public hint only through their own actual receipt.
   for(const hint of p.hints.filter(v=>v.cell===r.cellId&&v.kind===r.kind&&s.revision-v.revision<=TTL)){
    const peer=p.peers[hint.actor];if(!peer)continue;peer.trust+=.2*(y-peer.trust);peer.checked++;peer.last=s.revision;c.verified++;c.trustChanges++;
   }
   for(const hint of publicEvents){const peer=p.peers[hint.actor]??{trust:.5,checked:0,last:s.revision};peer.last=s.revision;p.peers[hint.actor]=peer}
   const ids=Object.keys(p.peers).sort((a,b)=>p.peers[b].last-p.peers[a].last||cmp(a,b));for(const id of ids.slice(PEERS))delete p.peers[id];
   // A new observation replaces earlier hint from same peer; bounded and no self-reinforcing retransmission.
   const by=new Map(p.hints.filter(v=>next.revision-v.revision<=TTL).map(v=>[v.actor,v]));for(const v of publicEvents)by.set(v.actor,v);
   p.hints=[...by.values()].sort((a,b)=>b.revision-a.revision||b.confidence-a.confidence||cmp(a.actor,b.actor)).slice(0,HINTS)
  }
  // Time expiry continues during held-out evaluation; no weight or model training on evaluation outcomes.
  p.hints=p.hints.filter(v=>next.revision-v.revision<=TTL);p.last={revision:s.revision,phase:ph,kind:r.kind,accepted:r.accepted,prediction,baseline,reward:h.reward,publicEvents};p.alive=m.alive;if(!p.alive)p.hints=[];people.push(p)
 }
 return validate({...s,revision:next.revision,people:people.sort((a,b)=>cmp(a.id,b.id))},next)
}
export function learningView(s,id){return freeze(copy(get(s,id)))}
export function saveLearning(raw,w,s){validate(s,w);const payload=JSON.stringify({worldSha:hash(raw),state:s}),v=JSON.stringify({payload,sha256:hash(payload)});ok(Buffer.byteLength(v)<=MAX_BYTES,'SIZE');return v}
export function restoreLearning(raw,w,v){ok(typeof v==='string'&&Buffer.byteLength(v)<=MAX_BYTES,'SIZE');const x=JSON.parse(v);ok(typeof x.payload==='string'&&hash(x.payload)===x.sha256,'HASH');const p=JSON.parse(x.payload);ok(p.worldSha===hash(raw),'PAIR');return validate(p.state,w)}
