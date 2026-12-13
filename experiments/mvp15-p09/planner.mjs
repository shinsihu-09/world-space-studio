import {lookup} from '../mvp15-p04-r05/identity-index.mjs';
// P09: planning is advisory, the original P03 intent/receipt authority owns all actual effects.
// Local quote/stock forecasts are conditional, not known future facts.
import {createHash} from 'node:crypto';
import {search} from './search.mjs';
const SCHEMA='ws-p09-plans-v1',MAX=2048,MAX_BYTES=16*1024*1024,GOALS=['food','water','reserve','study'],KINDS=['drink','eat','rest','work','seekWater','seekFood','shelter','observe','move','study'];
const ok=(v,k)=>{if(!v)throw Error('P09_'+k)},nat=x=>Number.isSafeInteger(x)&&x>=0,finite=x=>Number.isFinite(x),cmp=(a,b)=>a<b?-1:a>b?1:0,hash=x=>createHash('sha256').update(x).digest('hex');
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x},clone=structuredClone;
const counts=()=>({ticks:0,planned:0,fallback:0,changed:0,denied:0,completed:0,expired:0,replans:0,expanded:0,budget:0});
const lots=(v,unit)=>Math.max(0,Math.floor((v??0)/unit+1e-10));
function init(m,r){return {id:m.id,alive:m.alive,started:r,goal:null,blocked:{},last:null,counters:counts()}}
function validGoal(g,r){return g===null||GOALS.includes(g.type)&&nat(g.target)&&g.target>0&&nat(g.created)&&g.created<=r&&g.deadline===g.created+12}
function validate(s,w){
 ok(s?.schema===SCHEMA&&s.worldId===w.life.cognition.worldId&&s.revision===w.revision&&typeof s.influence==='boolean'&&nat(s.budget)&&s.budget<=48&&Array.isArray(s.people)&&s.people.length<=MAX,'BINDING');
 const minds=new Map(w.life.cognition.people.map(m=>[m.id,m]));ok(minds.size===s.people.length,'COVERAGE');let prev='';
 for(const p of s.people){const m=minds.get(p.id),c=p.counters;ok(m&&p.id>prev&&m.alive===p.alive&&nat(p.started)&&p.started<=s.revision&&validGoal(p.goal,s.revision)&&Object.keys(p.blocked).length<=20&&Object.entries(p.blocked).every(([k,v])=>/^[AB]:/.test(k)&&KINDS.includes(k.slice(2))&&nat(v)&&v<=s.revision+3&&v>s.revision)&&Object.keys(counts()).every(k=>nat(c[k]))&&c.planned+c.fallback===c.ticks&&c.changed<=c.planned&&c.denied<=c.ticks&&c.budget<=c.fallback,'PERSON');prev=p.id;
 if(p.last!==null){const a=p.last;ok(nat(a.revision)&&a.revision<s.revision&&KINDS.includes(a.selected)&&KINDS.includes(a.baseline)&&typeof a.accepted==='boolean'&&validGoal(a.goal,a.revision)&&Array.isArray(a.path)&&a.path.length<=4&&a.path.every(k=>KINDS.includes(k))&&nat(a.expanded)&&a.expanded<=s.budget&&nat(a.generated)&&a.generated<=s.budget*16&&finite(a.opportunity)&&a.opportunity>=0&&['planned','critical','budget','horizon','unreachable','no-goal','disabled'].includes(a.status),'TRACE')}
 }return freeze(s)
}
export function initializePlans(w,{influence=true,budget=48}={}){return validate({schema:SCHEMA,worldId:w.life.cognition.worldId,revision:w.revision,influence,budget,people:w.life.cognition.people.map(m=>init(m,w.revision)).sort((a,b)=>cmp(a.id,b.id))},w)}
function get(s,id){const p=lookup(s.people,id);ok(p,'IDENTITY');return p}
export function planContext(s,psyche,id,r){ok(s.revision===r&&psyche.revision===r,'CLOCK');const p=get(s,id),m=lookup(psyche.people,id);ok(p.alive&&m?.alive,'DEAD');
 return freeze({revision:r,influence:s.influence,budget:s.budget,goal:p.goal,blocked:p.blocked,semantic:m.semantic,trait:m.trait})}
function current(p,o){return {cash:o.cash??0,food:lots(o.foodKgC,.0002),water:lots(o.waterM3,.0001),skill:Math.floor(p.skill*10000+1e-9),localFood:lots(o.localFoodKgC,.0002),localWater:lots(o.localWaterM3,.0001)}}
function achieved(s,g){return g.type==='reserve'?s.cash>=g.target:s[g.type==='study'?'skill':g.type]>=g.target}
function form(p,o,c,x){
 if(c.goal&&c.revision<c.goal.deadline&&!achieved(x,c.goal))return c.goal;
 const target=(type,value)=>({type,target:value,created:c.revision,deadline:c.revision+12});
 const reserve=Math.max(6,Math.min(100,5*(o.foodLotPrice??1)+(o.fee??1)+1));
 // competing immediate and longer term goals derived from observed deficit/traits.
 const candidates=[];
 if(x.water<2)candidates.push({g:target('water',3),u:.45+p.thirst*1.2});
 if(x.food<4)candidates.push({g:target('food',Math.min(12,Math.max(4,Math.ceil(p.hunger*12)))),u:.45+p.hunger*1.2});
 if(x.cash<reserve&&o.ageDays>=6570)candidates.push({g:target('reserve',reserve),u:.5+c.trait.industry*.4});
 if(o.school&&o.ageDays>=2190&&o.ageDays<6570&&x.skill<9990)candidates.push({g:target('study',Math.min(10000,x.skill+10)),u:.35+c.trait.studyPreference*.5});
 return candidates.sort((a,b)=>b.u-a.u||cmp(a.g.type,b.g.type))[0]?.g??null
}
function makeEdges(o,c,options,baseline){
 const fee=o.fee??1,price=o.foodLotPrice??1,wage=o.jobOffer?.wage??0,work=o.ageDays>=6570&&o.jobOffer?.open&&wage>0,study=o.school&&o.ageDays>=2190&&o.ageDays<6570;
 const by=new Map(options.map(a=>[a.kind,a]));
 return (x,depth)=>{
  const out=[];
  function add(kind,state){
   const a=by.get(kind);if(depth===0&&!a)return;
   if((c.blocked[o.cellId+':'+kind]??0)>c.revision)return;
   const hist=c.semantic[o.cellId+':'+kind],prob=hist?(1+hist.success)/(2+hist.success+hist.failure):.5;
   const cost=1+(1-prob)*1.5+(depth===0?Math.max(0,baseline.score-a.score):0);
   out.push({action:kind,state,cost})
  }
  if(work)add('work',{...x,cash:x.cash+wage});
  if(study&&x.skill<10000)add('study',{...x,skill:Math.min(10000,x.skill+5)});
  const food=depth===0?lots(by.get('seekFood')?.amount,.0002):Math.min(15,Math.max(0,15-x.food),x.localFood,Math.floor(Math.max(0,x.cash-fee)/price));
  if(food>0&&food<=x.localFood&&x.cash>=food*price+fee)add('seekFood',{...x,food:x.food+food,cash:x.cash-food*price-fee,localFood:x.localFood-food});
  const water=depth===0?lots(by.get('seekWater')?.amount,.0001):Math.min(3,Math.max(0,3-x.water),x.localWater);
  if(water>0&&water<=x.localWater&&x.cash>=1)add('seekWater',{...x,water:x.water+water,cash:x.cash-1,localWater:x.localWater-water});
  return out
 }
}
export function planOptions(options,p,o){
 if(o.p09===undefined||!o.p09.influence)return options;
 const c=o.p09;ok(nat(c.revision)&&nat(c.budget)&&c.budget<=48&&options.length>0&&p.alive===true,'CONTEXT');
 const sorted=[...options].sort((a,b)=>b.score-a.score||cmp(a.kind,b.kind)),baseline=sorted[0],x=current(p,o),g=form(p,o,c,x);
 const critical=(o.risk??.5)>=.5||p.health<.5||p.hunger>=.7||p.thirst>=.7||options.some(a=>['drink','eat','seekWater','seekFood','shelter','move'].includes(a.kind)&&a.score>=1.4);
 let result={status:critical?'critical':'no-goal',path:[],cost:null,expanded:0,generated:0};
 if(!critical&&g)result=search({start:x,goal:y=>achieved(y,g),edges:makeEdges(o,c,options,baseline),budget:c.budget,depth:4});
 let chosen=result.status==='planned'&&result.path.length?options.find(a=>a.kind===result.path[0]):baseline;
 ok(chosen,'FEASIBLE');if(result.status==='planned'&&!result.path.length)result={...result,status:'no-goal'};
 const trace=freeze({revision:c.revision,goal:g,status:result.status,path:result.path,cost:result.cost,expanded:result.expanded,generated:result.generated,baseline:baseline.kind,selected:chosen.kind,opportunity:Math.max(0,baseline.score-chosen.score),source:'bounded-local-forecast'});
 // Preserve original amount/unit/destination. Both actual proposal and receipt validation execute this same pure path.
 return options.map(a=>a.kind===chosen.kind?{...a,score:chosen.kind===baseline.kind?a.score:baseline.score+1e-6,p09:trace}:a)
}
export function advancePlans(s,previous,next){
 validate(s,previous);ok(next.revision===s.revision+1,'CLOCK');
 const old=new Map(s.people.map(p=>[p.id,p])),rs=new Map(next.life.last.map(r=>[r.agentId,r])),body=new Map(next.life.people.map(p=>[p.id,p])),people=[];
 for(const m of next.life.cognition.people){const prior=old.get(m.id);if(!prior){people.push(init(m,next.revision));continue}if(!prior.alive){people.push({...prior,blocked:{}});continue}
  const p=clone(prior),r=rs.get(p.id);ok(r&&r.expectedRevision===s.revision&&r.alternatives[0].kind===r.kind,'RECEIPT');
  const tr=r.alternatives[0].p09??{revision:s.revision,goal:null,status:'disabled',path:[],cost:null,expanded:0,generated:0,baseline:r.kind,selected:r.kind,opportunity:0,source:'existing-policy'};
  ok(tr.revision===s.revision&&tr.selected===r.kind&&(tr.status!=='planned'||tr.path[0]===r.kind),'TRACE_RECEIPT');
  const c=p.counters;c.ticks++;c[tr.status==='planned'?'planned':'fallback']++;c.changed+=Number(tr.status==='planned'&&tr.selected!==tr.baseline);c.denied+=Number(!r.accepted);c.expanded+=tr.expanded;c.budget+=Number(tr.status==='budget');
  if(prior.goal&&s.revision>=prior.goal.deadline)c.expired++;
  if(prior.last&&!prior.last.accepted&&prior.last.goal&&tr.goal?.type===prior.last.goal.type&&tr.selected!==prior.last.selected)c.replans++;
  const b=body.get(m.id),actual={cash:next.economy.wallets[m.id],food:lots(b.foodKgC,.0002),water:lots(b.waterM3,.0001),skill:Math.floor(m.skill*10000+1e-9)};
  p.goal=tr.goal;if(p.goal&&achieved(actual,p.goal)){c.completed++;p.goal=null}
  p.blocked=Object.fromEntries(Object.entries(p.blocked).filter(([,v])=>v>next.revision));
  if(!r.accepted)p.blocked[r.cellId+':'+r.kind]=next.revision+3;
  p.last={...tr,accepted:r.accepted,reason:r.reason};p.alive=m.alive;if(!m.alive){p.goal=null;p.blocked={}}people.push(p)
 }
 return validate({...s,revision:next.revision,people:people.sort((a,b)=>cmp(a.id,b.id))},next)
}
export function planView(s,id){return freeze(clone(get(s,id)))}
export function savePlans(raw,w,s){validate(s,w);const payload=JSON.stringify({worldSha:hash(raw),state:s}),x=JSON.stringify({payload,sha256:hash(payload)});ok(Buffer.byteLength(x)<=MAX_BYTES,'SIZE');return x}
export function restorePlans(raw,w,x){ok(typeof x==='string'&&Buffer.byteLength(x)<=MAX_BYTES,'SIZE');const a=JSON.parse(x);ok(typeof a.payload==='string'&&hash(a.payload)===a.sha256,'HASH');const p=JSON.parse(a.payload);ok(p.worldSha===hash(raw),'PAIR');return validate(p.state,w)}
