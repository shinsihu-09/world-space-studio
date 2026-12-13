import {lookup} from '../mvp15-p04-r05/identity-index.mjs';
// Actual P03 paid research receipts authorize a reversible bench loan and an additional energy debit.
// No new material pool, no new wage, no change to native W08 adoption or harvest.
import {createHash} from 'node:crypto';
import {evaluate,validDesign,BASE,TASKS} from './evaluator.mjs';
import {propose,choose} from './search.mjs';
const SCHEMA='ws-p12-bench-v1',MAX=2048,HISTORY=192,MAX_BYTES=16*1024*1024,ids=['A','B'];
const ok=(v,k)=>{if(!v)throw Error('P12_'+k)},nat=x=>Number.isSafeInteger(x)&&x>=0,hash=x=>createHash('sha256').update(x).digest('hex'),cmp=(a,b)=>a<b?-1:a>b?1:0,clone=structuredClone;
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const initial=()=>({trials:0,rejected:0,improved:0,failed:0,energyJ:0,loanKg:0,returnedKg:0,workMinutes:0,knowledgeSent:0,knowledgeReceived:0,best:{design:[...BASE],result:{...evaluate(BASE,TASKS.training)}},history:[]});
function validate(s,w){
 ok(s?.schema===SCHEMA&&s.worldId===w.life.cognition.worldId&&s.revision===w.revision&&nat(s.started)&&s.started<=s.revision&&nat(s.seed)&&typeof s.influence==='boolean'&&Array.isArray(s.people)&&s.people.length<=MAX,'BINDING');
 const minds=new Map(w.life.cognition.people.map(m=>[m.id,m]));ok(minds.size===s.people.length,'PEOPLE');let prev='';
 for(const p of s.people){ok(p.id>prev&&minds.has(p.id)&&minds.get(p.id).alive===p.alive&&nat(p.tests)&&nat(p.improvements)&&p.improvements<=p.tests&&(p.last===null||p.last.actor===p.id),'PERSON');prev=p.id}
 for(const id of ids){const z=s.zones[id];ok(['trials','rejected','improved','failed','energyJ','loanKg','returnedKg','workMinutes','knowledgeSent','knowledgeReceived'].every(k=>nat(z[k]))&&z.trials===z.workMinutes&&z.trials===z.improved+z.failed&&z.loanKg===z.returnedKg&&z.energyJ<=w.city.zones[id].dissipatedJ&&z.history.length<=HISTORY&&validDesign(z.best.design)&&JSON.stringify(z.best.result)===JSON.stringify(evaluate(z.best.design,TASKS.training)),'LEDGER');
  for(const h of z.history){ok(h.region===id&&nat(h.revision)&&h.revision<s.revision&&minds.has(h.actor)&&validDesign(h.design)&&JSON.stringify(h.result)===JSON.stringify(evaluate(h.design,TASKS.training))&&h.energyJ===30+h.result.energy&&h.loanKg===h.result.material&&h.returnedKg===h.loanKg&&h.workMinutes===1&&typeof h.improved==='boolean','EVENT')}
 }ok(ids.reduce((a,id)=>a+s.zones[id].trials,0)===s.people.reduce((a,p)=>a+p.tests,0)&&ids.reduce((a,id)=>a+s.zones[id].improved,0)===s.people.reduce((a,p)=>a+p.improvements,0)&&s.zones.A.knowledgeSent+s.zones.B.knowledgeSent===s.zones.A.knowledgeReceived+s.zones.B.knowledgeReceived,'RECONCILE');return freeze(s)
}
export function initializeLab(w,{seed=1,influence=true}={}){return validate({schema:SCHEMA,worldId:w.life.cognition.worldId,revision:w.revision,started:w.revision,seed,influence,zones:{A:initial(),B:initial()},people:w.life.cognition.people.map(m=>({id:m.id,alive:m.alive,tests:0,improvements:0,last:null})).sort((a,b)=>cmp(a.id,b.id))},w)}
export function advanceLab(s,previous,next){
 validate(s,previous);ok(next.revision===previous.revision+1,'CLOCK');
 const q=clone(s),old=new Map(q.people.map(p=>[p.id,p])),people=new Map(next.life.cognition.people.map(m=>[m.id,{...(old.get(m.id)??{id:m.id,tests:0,improvements:0,last:null}),alive:m.alive}]));
 if(s.influence){
  const research=next.technology.events.filter(e=>e.kind==='research'&&e.minute===s.revision);
  for(const id of ids)ok(research.filter(e=>e.region===id).length===next.technology.zones[id].attempts-previous.technology.zones[id].attempts,'RESEARCH_LEDGER');
  const receipts=new Map(next.life.last.map(r=>[r.agentId,r]));
  for(const event of research){
   const r=receipts.get(event.agentId),id=event.region,z=q.zones[id],city=next.city.zones[id],p=people.get(event.agentId);
   ok(p&&r?.accepted&&r.kind==='work'&&r.cellId===id&&r.expectedRevision===s.revision&&event.energyJ===500&&nat(event.wage),'RECEIPT');
   const design=propose(s.seed,id,z.trials,z.best.design,z.history);if(!design){z.rejected++;continue}
   const result=evaluate(design,TASKS.training),energyJ=30+result.energy,loanKg=result.material;
   // The research wage and one minute of research work were already posted by original authority.
   // Extra bench test energy is paid here on the unpublished draft; material is loaned and
   // returned in the same atomic experiment. No permanent stock, product or cash created.
   if(city.outage||city.energyJ<energyJ||city.rawKg<loanKg){z.rejected++;continue}
   const raw=city.rawKg,energy=city.energyJ,heat=city.dissipatedJ;city.rawKg-=loanKg;city.energyJ-=energyJ;city.dissipatedJ+=energyJ;city.rawKg+=loanKg;
   ok(city.rawKg===raw&&city.energyJ===energy-energyJ&&city.dissipatedJ===heat+energyJ,'DEBIT');
   const bestBefore=z.best.result.score,improved=result.score>bestBefore;
   const h={region:id,revision:s.revision,actor:r.agentId,design,result,energyJ,loanKg,returnedKg:loanKg,workMinutes:1,improved,bestBefore,source:event.success?'research_success':'research_failed',wage:event.wage,hypothesis:'mutate-observed-best'};
   z.trials++;z.workMinutes++;z.energyJ+=energyJ;z.loanKg+=loanKg;z.returnedKg+=loanKg;z[improved?'improved':'failed']++;z.best=choose(z.best,design,result);z.history.push(h);if(z.history.length>HISTORY)z.history.shift();
   p.tests++;p.improvements+=Number(improved);p.last=h;
  }
  // Transfer only a tested design report when existing paid W08 knowledge exchange occurred.
  // Recipient must re-evaluate under the same training task; no skill or real asset created.
  const diff=next.technology.infoSent-previous.technology.infoSent;ok(diff===0||diff===1,'DIFFUSION_CLOCK');
  if(diff===1){const event=next.technology.events.findLast(e=>e.kind==='knowledge_exchange');ok(event,'DIFFUSION_RECEIPT');
   const from=q.zones[event.from],to=q.zones[event.to];
   if(from.trials>0){from.knowledgeSent++;to.knowledgeReceived++;const report=from.best;const result=evaluate(report.design,TASKS.training);to.best=choose(to.best,report.design,result)}
  }
 }
 return validate({...q,revision:next.revision,people:[...people.values()].sort((a,b)=>cmp(a.id,b.id))},next)
}
export function labView(s,id){const p=lookup(s.people,id);ok(p,'ID');return freeze(clone(p))}
export function saveLab(raw,w,s){validate(s,w);const payload=JSON.stringify({worldSha:hash(raw),state:s}),x=JSON.stringify({payload,sha256:hash(payload)});ok(Buffer.byteLength(x)<=MAX_BYTES,'SIZE');return x}
export function restoreLab(raw,w,x){ok(typeof x==='string'&&Buffer.byteLength(x)<=MAX_BYTES,'SIZE');const e=JSON.parse(x);ok(typeof e.payload==='string'&&hash(e.payload)===e.sha256,'HASH');const p=JSON.parse(e.payload);ok(p.worldSha===hash(raw),'PAIR');return validate(p.state,w)}
