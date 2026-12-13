import {lookup} from '../mvp15-p04-r05/identity-index.mjs';
// P11 voluntary, local, conditional work sponsorship. No separate asset authority.
// The world draft is owned by the coordinator. Only the original W07 privateTransfer settles.
// Offers/acceptance are model policies; no claim of human consent or real contracts.
import {createHash} from 'node:crypto';
import {privateTransfer} from '../w07-society/society.mjs';
const SCHEMA='ws-p11-cooperation-v1',MAX=2048,HISTORY=128,MAX_BYTES=12*1024*1024;
const nat=x=>Number.isSafeInteger(x)&&x>=0,ok=(v,k)=>{if(!v)throw Error('P11_'+k)},cmp=(a,b)=>a<b?-1:a>b?1:0,hash=x=>createHash('sha256').update(x).digest('hex'),clamp=x=>Math.max(0,Math.min(1,x)),copy=structuredClone;
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const counters=()=>({proposed:0,received:0,settled:0,declined:0,failed:0,paid:0,earned:0});
function init(m){return {id:m.id,alive:m.alive,trust:.5,cooldown:0,last:null,counters:counters()}}
function validOffer(o,r){return o&&typeof o.id==='string'&&o.id===o.sponsor+':'+o.worker+':'+o.issued&&o.sponsor!==o.worker&&['A','B'].includes(o.cell)&&nat(o.issued)&&o.issued===r&&o.expires===r+1&&nat(o.price)&&o.price>=1&&o.price<=3&&o.task==='work'&&o.source==='public-demonstration'}
function validate(s,w){
 ok(s?.schema===SCHEMA&&s.worldId===w.life.cognition.worldId&&s.revision===w.revision&&typeof s.influence==='boolean'&&nat(s.started)&&s.started<=s.revision&&Array.isArray(s.people)&&s.people.length<=MAX&&Array.isArray(s.offers)&&s.offers.length<=MAX/2&&Array.isArray(s.history)&&s.history.length<=HISTORY,'BINDING');
 const minds=new Map(w.life.cognition.people.map(p=>[p.id,p])),ps=new Map(w.life.people.map(p=>[p.id,p])),seen=new Set();let prev='';
 ok(s.people.length===minds.size,'COVERAGE');
 for(const p of s.people){ok(minds.has(p.id)&&p.id>prev&&p.alive===minds.get(p.id).alive&&Number.isFinite(p.trust)&&p.trust>=0&&p.trust<=1&&nat(p.cooldown)&&Object.keys(counters()).every(k=>nat(p.counters[k])),'PERSON');prev=p.id}
 for(const o of s.offers){ok(validOffer(o,s.revision)&&minds.get(o.sponsor)?.alive&&minds.get(o.worker)?.alive&&ps.get(o.sponsor).cellId===o.cell&&ps.get(o.worker).cellId===o.cell&&!seen.has(o.sponsor)&&!seen.has(o.worker),'OFFER');seen.add(o.sponsor);seen.add(o.worker)}
 const c=s.people.reduce((a,p)=>{for(const k of Object.keys(a))a[k]+=p.counters[k];return a},counters());ok(c.proposed===c.received&&c.proposed===s.offers.length+c.settled+c.declined+c.failed&&c.paid===c.earned,'CONTRACT_LEDGER');
 for(const h of s.history){ok(validOffer(h.offer,h.offer.issued)&&h.revision===h.offer.expires&&h.revision<=s.revision&&['settled','declined','failed'].includes(h.status)&&nat(h.paid)&&h.paid===(h.status==='settled'?h.offer.price:0),'HISTORY')}
 return freeze(s)
}
export function initializeContracts(w,{influence=true}={}){return validate({schema:SCHEMA,worldId:w.life.cognition.worldId,revision:w.revision,started:w.revision,influence,people:w.life.cognition.people.map(init).sort((a,b)=>cmp(a.id,b.id)),offers:[],history:[]},w)}
export function contractContext(s,id,r){ok(s.revision===r,'CLOCK');const p=lookup(s.people,id);ok(p?.alive,'ALIVE');const offer=lookup(s.offers,id,'worker')??null;return freeze({revision:r,influence:s.influence,offer,trust:p.trust})}
// First score an offer using the same current feasible candidates; the P09 planner sees this
// incentive as part of its opportunity cost. After planning, finalize consent against the actual
// winner. Never change a selected P09 trace, never modify essential scores or action amounts.
export function contractBid(options,p,o){
 const c=o.p11;if(!c?.influence||!c.offer)return options;const f=c.offer;ok(validOffer(f,c.revision)&&f.worker===p.id&&o.cellId===f.cell,'CONTEXT');
 const top=[...options].sort((a,b)=>b.score-a.score||cmp(a.kind,b.kind))[0],work=options.find(a=>a.kind==='work'),guard=(o.risk??.5)>=.5||p.health<.5||p.hunger>=.7||p.thirst>=.7||options.some(a=>!['work','rest','study','observe'].includes(a.kind)&&a.score>=1.4),gap=work?Math.max(0,top.score-work.score):null,utility=.12*f.price+.10*c.trust;
 const eligible=!guard&&o.ageDays>=6570&&!!work&&gap<=utility;
 const bid=freeze({id:f.id,revision:c.revision,worker:p.id,eligible,baseline:top.kind,gap,utility,reason:eligible?'eligible':guard?'critical':!work?'unavailable':'opportunity'});
 // One immutable offer and one bounded incentive, with an auditable original score.
 return options.map(a=>({...a,score:a.score+(a.kind==='work'&&eligible?utility:0),p11Bid:bid}))
}
export function contractOptions(options,p,o){
 const c=o.p11;if(!c?.influence||!c.offer)return options;
 const top=[...options].sort((a,b)=>b.score-a.score||cmp(a.kind,b.kind))[0],bid=top.p11Bid;
 ok(bid?.id===c.offer.id&&bid.worker===p.id,'BID');
 const accepted=bid.eligible&&top.kind==='work';
 const trace=freeze({id:bid.id,revision:c.revision,worker:p.id,accepted,baseline:bid.baseline,gap:bid.gap,utility:bid.utility,reason:accepted?'consent':bid.eligible?'plan-conflict':bid.reason});
 return options.map(a=>a.kind===top.kind?{...a,p11:trace}:a)
}
export function settleContracts(s,previous,next){
 validate(s,previous);ok(next.revision===previous.revision+1,'CLOCK');
 const rows=[],minds=new Map(next.life.cognition.people.map(p=>[p.id,p])),bodies=new Map(next.life.people.map(p=>[p.id,p])),receipts=new Map(next.life.last.map(r=>[r.agentId,r]));
 const before=next.society.householdTransfers,coopBefore=next.society.counts.cooperation;let paid=0;
 for(const o of s.offers){const r=receipts.get(o.worker),tr=r?.alternatives[0]?.p11;let status='declined',reason=tr?.reason??'no-consent',amount=0;
  if(tr?.accepted){ok(tr.id===o.id&&tr.worker===o.worker&&tr.revision===s.revision&&r.kind==='work','CONSENT');status='failed';reason=r.reason;
   if(r.accepted&&minds.get(o.worker)?.alive&&minds.get(o.sponsor)?.alive&&bodies.get(o.worker).cellId===o.cell&&bodies.get(o.sponsor).cellId===o.cell&&next.economy.wallets[o.sponsor]>=o.price){
    const from=next.economy.wallets[o.sponsor],to=next.economy.wallets[o.worker];ok(privateTransfer(next,o.sponsor,o.sponsor,o.worker,o.price),'TRANSFER');ok(next.economy.wallets[o.sponsor]===from-o.price&&next.economy.wallets[o.worker]===to+o.price,'PAYMENT');status='settled';reason='authorized-work-receipt';amount=o.price;paid+=amount;
   }else if(r.accepted)reason='party-or-budget-changed';
  }
  rows.push({offer:o,revision:next.revision,status,reason,paid:amount,receiptAccepted:r?.accepted??false,receiptKind:r?.kind??null})
 }
 ok(next.society.householdTransfers===before+paid&&next.society.counts.cooperation===coopBefore+rows.filter(x=>x.status==='settled').length,'W07_LEDGER');
 return freeze({rows,paid,before,after:next.society.householdTransfers,coopBefore,coopAfter:next.society.counts.cooperation})
}
export function advanceContracts(s,previous,next,learned,settled){
 validate(s,previous);ok(next.revision===s.revision+1&&learned.revision===next.revision&&settled.rows.length===s.offers.length,'CLOCK');
 const old=new Map(s.people.map(p=>[p.id,p])),people=new Map(next.life.cognition.people.map(m=>[m.id,{...(old.has(m.id)?copy(old.get(m.id)):init(m)),alive:m.alive}])),bodies=new Map(next.life.people.map(p=>[p.id,p])),events=new Map(learned.people.map(p=>[p.id,p.last?.publicEvents??[]])),receipts=new Map(next.life.last.map(r=>[r.agentId,r])),offers=[],used=new Set();
 for(const row of settled.rows){const {offer:o,status,paid}=row,a=people.get(o.sponsor),b=people.get(o.worker);a.counters[status]++;a.counters.paid+=paid;b.counters.earned+=paid;a.trust=clamp(a.trust+.05*(Number(status==='settled')-a.trust));b.trust=clamp(b.trust+.05*(Number(status==='settled')-b.trust));a.last=row;b.last=row;a.cooldown=next.revision+3;b.cooldown=next.revision+2}
 if(s.influence)for(const [id,p] of [...people].sort((a,b)=>cmp(a[0],b[0]))){
  const body=bodies.get(id),r=receipts.get(id);if(!p.alive||used.has(id)||p.cooldown>next.revision||body.ageDays<6570||!r||r.accepted||!['seekFood','seekWater','work'].includes(r.kind)||next.economy.wallets[id]<20)continue;
  // Sponsor uses only own outcome and observed peer demonstrations; no peer cash/skill access.
  const candidates=events.get(id).filter(e=>e.kind==='work'&&e.cell===body.cellId).sort((a,b)=>b.confidence-a.confidence||cmp(a.actor,b.actor));
  const witness=candidates.find(e=>people.get(e.actor)?.alive&&!used.has(e.actor)&&bodies.get(e.actor).cellId===body.cellId&&people.get(e.actor).cooldown<=next.revision);if(!witness)continue;
  const worker=witness.actor,price=p.last&&p.last.offer.sponsor===id&&p.last.status!=='settled'?Math.min(3,p.last.offer.price+1):1;
  const o={id:id+':'+worker+':'+next.revision,sponsor:id,worker,cell:body.cellId,issued:next.revision,expires:next.revision+1,price,task:'work',source:'public-demonstration'};
  offers.push(o);used.add(id);used.add(worker);p.counters.proposed++;people.get(worker).counters.received++;
 }
 return validate({...s,revision:next.revision,people:[...people.values()].sort((a,b)=>cmp(a.id,b.id)),offers,history:[...s.history,...settled.rows].slice(-HISTORY)},next)
}
export function contractView(s,id){const p=lookup(s.people,id);ok(p,'ID');return freeze({...copy(p),offers:copy(s.offers.filter(o=>o.sponsor===id||o.worker===id))})}
export function saveContracts(raw,w,s){validate(s,w);const payload=JSON.stringify({worldSha:hash(raw),state:s}),v=JSON.stringify({payload,sha256:hash(payload)});ok(Buffer.byteLength(v)<=MAX_BYTES,'SIZE');return v}
export function restoreContracts(raw,w,v){ok(typeof v==='string'&&Buffer.byteLength(v)<=MAX_BYTES,'SIZE');const e=JSON.parse(v);ok(typeof e.payload==='string'&&hash(e.payload)===e.sha256,'HASH');const p=JSON.parse(e.payload);ok(p.worldSha===hash(raw),'PAIR');return validate(p.state,w)}
