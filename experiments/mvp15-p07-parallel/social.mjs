// C007: independent coordinator-owned public movement projection.
// Regional visibility is a conservative synthetic access fixture, not metric sight or real privacy security.
const check=(x,k)=>{if(!x)throw Error('P07_SOCIAL_'+k)};
const str=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const rev=x=>Number.isSafeInteger(x)&&x>=0;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
function index(w){
 check(w?.schema==='ws-p03-soa-boundary-a-v1'&&rev(w.revision)&&w.life?.revision===w.revision,'WORLD');
 const l=w.life,c=l.cognition;check(str(c?.worldId)&&typeof c.tick==='string'&&/^\d+$/.test(c.tick)&&BigInt(c.tick)===BigInt(w.revision)*60000000n,'CLOCK');
 check(Array.isArray(l.people)&&Array.isArray(c.people)&&l.people.length===c.people.length&&l.people.length<=2048&&Array.isArray(l.sites)&&Array.isArray(l.last)&&l.last.length<=2048,'SHAPE');
 const bodies=new Map(),live=new Set(),seen=new Set(),sites=new Set(l.sites.map(s=>s.id));
 for(const b of l.people){check(str(b.id)&&!bodies.has(b.id)&&sites.has(b.cellId),'BODY');bodies.set(b.id,b.cellId)}
 for(const m of c.people){check(bodies.has(m.id)&&!seen.has(m.id)&&typeof m.alive==='boolean','MIND');seen.add(m.id);if(m.alive)live.add(m.id)}
 return {worldId:c.worldId,tick:c.tick,revision:w.revision,bodies,live};
}
// Only an accepted movement witnessed at the origin may become a public event.
// A label of possible travel is a hypothesis; no access to true goal, plans or motives.
function project(g,next,receipts){
 const events=new Map(),seen=new Set();
 for(const r of receipts){
  check(r&&str(r.agentId)&&g.live.has(r.agentId)&&!seen.has(r.agentId)&&r.worldId===g.worldId&&r.expectedRevision===g.revision&&r.tick===g.tick&&r.id===r.agentId+':'+g.tick&&r.cellId===g.bodies.get(r.agentId)&&typeof r.accepted==='boolean'&&str(r.kind),'RECEIPT');
  seen.add(r.agentId);
  check(next.bodies.has(r.agentId),'ACTOR');
  const moved=r.accepted&&r.kind==='move';
  check(next.bodies.get(r.agentId)===(moved?r.destination:r.cellId),'POSITION');
  if(!moved)continue;
  check(str(r.destination)&&r.destination!==r.cellId&&r.amount===1&&r.unit==='edge','MOVE');
  if(!events.has(r.cellId))events.set(r.cellId,[]);
  events.get(r.cellId).push(freeze({subjectId:r.agentId,kind:'observedDeparture',from:r.cellId,to:r.destination,revision:next.revision,source:'public movement fixture'}));
 }
 check(seen.size===g.live.size,'RECEIPT_COUNT');
 for(const e of events.values())e.sort((a,b)=>cmp(a.subjectId,b.subjectId));
 return events;
}
export function infer(event){
 check(event&&Object.keys(event).length===6&&str(event.subjectId)&&event.kind==='observedDeparture'&&str(event.from)&&str(event.to)&&event.from!==event.to&&rev(event.revision)&&event.source==='public movement fixture','EVENT');
 return freeze({subjectId:event.subjectId,hypothesis:'possible travel toward '+event.to,confidence:.35,source:'inference from observed departure',observedAtRevision:event.revision,validUntilRevision:event.revision+1,knownIntent:false});
}
export function createSocialChannel(initial,{maxObservers=128,limit=32}={}){
 check(Number.isInteger(maxObservers)&&maxObservers>=1&&maxObservers<=2048&&Number.isInteger(limit)&&limit>=1&&limit<=32,'CAP');
 let g=index(initial),previous=g,events=new Map();const sessions=new Map();
 function bind(id){
  check(g.live.has(id)&&!sessions.has(id)&&sessions.size<maxObservers,'BIND');
  const born=g.revision;let revoked=false;
  const api=Object.freeze({read(){
   check(!revoked&&sessions.get(id)?.api===api&&g.live.has(id),'REVOKED');
   const cellId=g.bodies.get(id);
   const visible=g.revision>born&&previous.live.has(id)&&previous.bodies.get(id)===cellId?(events.get(cellId)??[]).filter(e=>e.subjectId!==id).slice(0,limit):[];
   return freeze({worldId:g.worldId,agentId:id,cellId,revision:g.revision,events:visible,hypotheses:visible.map(infer)});
  }});
  sessions.set(id,{api,revoke:()=>{revoked=true}});return api;
 }
 function revoke(id){const s=sessions.get(id);check(s,'SESSION');s.revoke();sessions.delete(id)}
 function advance(w){
  const next=index(w);check(next.worldId===g.worldId&&next.revision===g.revision+1,'REVISION');
  const e=project(g,next,w.life.last); // all validation before publication
  previous=g;g=next;events=e;
  for(const id of [...sessions.keys()])if(!g.live.has(id))revoke(id);
 }
 return Object.freeze({bind,revoke,advance,summary:()=>freeze({revision:g.revision,activeObservers:sessions.size,publicDepartures:[...events.values()].reduce((a,b)=>a+b.length,0)})});
}
