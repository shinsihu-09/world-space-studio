import {lookup} from '../mvp15-p04-r05/identity-index.mjs';
// P08 bounded persistent cognition extension. P03/H07 own physiology and receipts.
// No fabricated autobiographical history: extension starts at the current committed revision.
import {createHash} from 'node:crypto';
const SCHEMA='ws-p08-memory-v1',KINDS=['drink','eat','rest','work','seekWater','seekFood','shelter','observe','move','study'],FLEX=['work','rest','study','observe'];
const ok=(v,k)=>{if(!v)throw Error('P08_'+k)},nat=x=>Number.isSafeInteger(x)&&x>=0,ratio=x=>Number.isFinite(x)&&x>=0&&x<=1,finite=x=>Number.isFinite(x),clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),hash=x=>createHash('sha256').update(x).digest('hex');
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const copy=x=>structuredClone(x),cmp=(a,b)=>a<b?-1:a>b?1:0;
const EP=24,RECALL=4,TTL=60,MAX=2048,MAX_SAVE=32*1024*1024;
function profile(seed,id){const h=createHash('sha256').update(JSON.stringify([seed,id])).digest();return {industry:h[0]/255,restPreference:h[1]/255,curiosity:h[2]/255,studyPreference:h[3]/255}}
function init(p,seed,revision){return {id:p.id,alive:p.alive,started:revision,trait:profile(seed,p.id),affect:{stress:p.h07.stress,valence:p.h07.satisfaction},work:null,episodes:[],semantic:{},procedural:{},core:{first:null,last:null,death:null,accepted:0,denied:0,forgotten:0,corrections:0}}}
function validEpisode(e,r){return e&&nat(e.revision)&&e.revision<r&&KINDS.includes(e.kind)&&['A','B'].includes(e.cell)&&typeof e.accepted==='boolean'&&typeof e.reason==='string'&&e.reason.length<=128&&finite(e.reward)&&Math.abs(e.reward)<=2&&ratio(e.importance)&&e.source==='P03-receipt'}
function validate(s,w){
 ok(s?.schema===SCHEMA&&s.worldId===w.life.cognition.worldId&&s.revision===w.revision&&nat(s.seed)&&typeof s.influence==='boolean'&&nat(s.initializedAt)&&s.initializedAt<=w.revision&&Array.isArray(s.people)&&s.people.length<=MAX,'BINDING');
 const minds=new Map(w.life.cognition.people.map(p=>[p.id,p]));ok(s.people.length===minds.size,'COVERAGE');let prev='';
 for(const p of s.people){
  const m=minds.get(p.id);ok(m&&p.id>prev&&m.alive===p.alive&&nat(p.started)&&p.started>=s.initializedAt&&p.started<=s.revision&&JSON.stringify(p.trait)===JSON.stringify(profile(s.seed,p.id))&&ratio(p.affect.stress)&&ratio(p.affect.valence)&&p.affect.stress===m.h07.stress&&p.affect.valence===m.h07.satisfaction,'PERSON');prev=p.id;
  ok(Array.isArray(p.episodes)&&p.episodes.length<=EP&&p.episodes.every((e,i)=>validEpisode(e,s.revision)&&e.revision>=p.started&&(!i||p.episodes[i-1].revision<e.revision)),'EPISODES');
  const c=p.core;ok(['accepted','denied','forgotten','corrections'].every(k=>nat(c[k]))&&c.accepted+c.denied===p.episodes.length+c.forgotten&&[c.first,c.last].every(e=>e===null||validEpisode(e,s.revision))&&(c.death===null||!p.alive&&nat(c.death)&&c.death<=s.revision),'CORE');
  ok((c.accepted+c.denied===0)===(c.first===null&&c.last===null),'CORE_HISTORY');
  ok(Object.keys(p.semantic).length<=20&&Object.entries(p.semantic).every(([k,v])=>/^[AB]:/.test(k)&&KINDS.includes(k.slice(2))&&nat(v.success)&&nat(v.failure)&&v.success+v.failure>0&&nat(v.last)&&v.last<s.revision&&v.source==='P03-receipt-aggregate'),'SEMANTIC');
  ok(Object.keys(p.procedural).length<=10&&Object.entries(p.procedural).every(([k,v])=>KINDS.includes(k)&&nat(v.attempts)&&nat(v.successes)&&v.successes<=v.attempts&&nat(v.streak)&&v.streak<=v.successes&&nat(v.last)&&v.last<s.revision),'PROCEDURE');
  ok(Object.values(p.semantic).reduce((a,b)=>a+b.success+b.failure,0)===c.accepted+c.denied&&Object.values(p.procedural).reduce((a,b)=>a+b.attempts,0)===c.accepted+c.denied,'HISTORY_COUNT');
  if(p.work!==null)ok(nat(p.work.revision)&&p.work.revision<s.revision&&['A','B'].includes(p.work.cell)&&Array.isArray(p.work.recall)&&p.work.recall.length<=RECALL&&p.work.recall.every(e=>validEpisode(e,p.work.revision))&&p.work.source==='own-observation-and-recall'&&Object.keys(p.work.bias).length===4&&FLEX.every(k=>finite(p.work.bias[k])&&Math.abs(p.work.bias[k])<=.6),'WORK');
 }
 return freeze(s)
}
export function initializeMind(w,seed=1,influence=true){ok(nat(seed)&&typeof influence==='boolean','OPTIONS');return validate({schema:SCHEMA,worldId:w.life.cognition.worldId,revision:w.revision,seed,influence,initializedAt:w.revision,people:w.life.cognition.people.map(p=>init(p,seed,w.revision)).sort((a,b)=>cmp(a.id,b.id))},w)}
function get(s,id){const p=lookup(s.people,id);ok(p,'IDENTITY');return p}
export function decisionContext(s,id,o,r){
 ok(r===s.revision&&o.id===id,'CONTEXT');const p=get(s,id);ok(p.alive,'DEAD');
 const recall=p.episodes.filter(e=>e.cell===o.cellId&&r-e.revision<=TTL).toSorted((a,b)=>(b.importance-(r-b.revision)/240)-(a.importance-(r-a.revision)/240)||b.revision-a.revision).slice(0,RECALL);
 const stats=Object.fromEntries(FLEX.map(k=>{const v=p.semantic[o.cellId+':'+k];return [k,v?(1+v.success)/(2+v.success+v.failure):.5]}));
 const base={work:(p.trait.industry-.5)*.9,rest:(p.trait.restPreference-.5)*.9,study:(p.trait.studyPreference-.5)*.9,observe:(p.trait.curiosity-.5)*.5};
 const bias={};for(const k of FLEX){const recent=recall.filter(e=>e.kind===k),e=recent.length?recent.reduce((a,b)=>a+(b.accepted?.025:-.075),0):0,practice=p.procedural[k]?.streak??0,affect=k==='rest'?p.affect.stress*.10:k==='work'||k==='study'?-p.affect.stress*.10:0;
  bias[k]=s.influence?clamp(base[k]+.5*(stats[k]-.5)+e+Math.min(.04,practice*.002)+affect,-.6,.6):0;
 }
 return freeze({revision:r,cell:o.cellId,source:'own-observation-and-recall',recall:copy(recall),predictions:stats,bias})
}
// Only scores for already feasible non-essential alternatives may change. No new action or amount.
// Essential consumption/procurement/escape/shelter scores and physiology stay unchanged.
export function adjustOptions(options,o){
 if(o.p08===undefined)return options;
 const b=o.p08;ok(b&&Object.keys(b).length===4&&FLEX.every(k=>finite(b[k])&&Math.abs(b[k])<=.6),'BIAS');
 const critical=(o.risk??.5)>=.5||options.some(a=>['drink','eat','seekWater','seekFood','shelter','move'].includes(a.kind)&&a.score>=.8);
 return critical?options:options.map(a=>FLEX.includes(a.kind)?{...a,score:a.score+b[a.kind]}:a)
}
export function advanceMind(s,previous,next,contexts){
 validate(s,previous);ok(next.revision===s.revision+1&&next.life.cognition.worldId===s.worldId,'CLOCK');
 const old=new Map(s.people.map(p=>[p.id,p])),rs=new Map(next.life.last.map(r=>[r.agentId,r])),people=[];
 for(const m of next.life.cognition.people){const prior=old.get(m.id);
  if(!prior){ok(!rs.has(m.id),'BIRTH_RECEIPT');people.push(init(m,s.seed,next.revision));continue}
  const p=copy(prior);if(!p.alive){people.push(p);continue}
  const r=rs.get(p.id),c=contexts.get(p.id),h=m.h07.memory.at(-1);ok(r&&c&&c.revision===s.revision&&c.cell===r.cellId&&h?.kind===r.kind&&h.accepted===r.accepted&&h.tick===r.tick&&r.expectedRevision===s.revision,'RECEIPT');
  const e={revision:s.revision,kind:r.kind,cell:r.cellId,accepted:r.accepted,reason:r.reason,reward:h.reward,importance:clamp(.15+Math.abs(h.reward)*.25+(!r.accepted?.4:0)+(r.kind==='move'?.25:0)),source:'P03-receipt'};
  p.work=copy(c);p.affect={stress:m.h07.stress,valence:m.h07.satisfaction};p.alive=m.alive;if(!m.alive)p.core.death=next.revision;
  const k=e.cell+':'+e.kind,v=p.semantic[k]??{success:0,failure:0,last:0,source:'P03-receipt-aggregate'},pred=(1+v.success)/(2+v.success+v.failure);
  if((pred>=.65&&!e.accepted)||(pred<=.35&&e.accepted))p.core.corrections++;
  v[e.accepted?'success':'failure']++;v.last=e.revision;p.semantic[k]=v;
  const q=p.procedural[e.kind]??{attempts:0,successes:0,streak:0,last:0};q.attempts++;q.successes+=Number(e.accepted);q.streak=e.accepted?q.streak+1:0;q.last=e.revision;p.procedural[e.kind]=q;
  p.core[e.accepted?'accepted':'denied']++;if(!p.core.first)p.core.first=copy(e);p.core.last=copy(e);
  p.episodes.push(e);if(p.episodes.length>EP){const rank=p.episodes.map((x,i)=>({i,score:x.importance-(s.revision-x.revision)/240})).sort((a,b)=>a.score-b.score||a.i-b.i);p.episodes.splice(rank[0].i,1);p.core.forgotten++}
  people.push(p)
 }
 return validate({...s,revision:next.revision,people:people.sort((a,b)=>cmp(a.id,b.id))},next)
}
export function mindView(s,id){return freeze(copy(get(s,id)))}
export function saveMind(raw,w,s){validate(s,w);const payload=JSON.stringify({worldSha:hash(raw),state:s}),encoded=JSON.stringify({payload,sha256:hash(payload)});ok(Buffer.byteLength(encoded)<=MAX_SAVE,'SIZE');return encoded}
export function restoreMind(raw,w,encoded){ok(typeof encoded==='string'&&Buffer.byteLength(encoded)<=MAX_SAVE,'SIZE');const x=JSON.parse(encoded);ok(typeof x.payload==='string'&&hash(x.payload)===x.sha256,'HASH');const p=JSON.parse(x.payload);ok(p.worldSha===hash(raw),'PAIR');return validate(p.state,w)}
