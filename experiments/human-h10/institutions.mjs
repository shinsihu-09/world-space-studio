// Optional consent-based mediation and peer learning. No new money or physical stock.
import {mandateAllows} from './governance.mjs';
const ids=['A','B'],modes=['community','council'],reasons=['trust','budget','price'],int=x=>Number.isSafeInteger(x)&&x>=0,nn=x=>Number.isFinite(x)&&x>=0,check=(x,c)=>{if(!x)throw Error('H10_INSTITUTION_'+c);};
const row=()=>({claims:0,upheld:0,noAuthority:0,noCapacity:0,learningRequests:0,learned:0,learningDenied:0,skillGain:0});
export function initInstitutions(e,mode){check(e.life.revision===0&&modes.includes(mode)&&e.h10&&!e.h10.institutions,'OPENING');e.h10.institutions={mode,learningMinute:0,zones:{A:row(),B:row()},cases:[]};return e;}
function slot(z){const s=z.service.communication;s.demand++;if(!z.outage&&z.powerOn&&z.used.communication<z.capacity.communication){s.served++;z.used.communication++;return true;}s.denied++;return false;}
// Authentic contemporaneous receipt, only the requesting buyer may bring the case; lawful refusal never transfers property.
export function verifyClaim(e,claim){const q=e.h10?.exchange?.receipts.find(r=>r.minute===claim?.minute&&r.buyer===claim?.actor&&r.seller===claim?.owner&&r.zone===claim?.zone);return !!q&&q.minute===e.life.revision&&reasons.includes(q.reason)&&q.lots===0&&q.paid===0;}
export function recordDispute(e,q,edge,buyer){const x=e.h10?.institutions;if(!x||!q.reason||buyer.hunger<.25)return;
 const claim={minute:q.minute,actor:q.buyer,owner:q.seller,zone:q.zone,reason:q.reason};check(verifyClaim(e,claim),'CLAIM');const z=e.city.zones.find(z=>z.id===q.zone),r=x.zones[q.zone];
 r.claims++;const authority=x.mode==='community'?edge.trust>=500:e.society.organization==='council'&&mandateAllows(e,null);
 const result=!authority?'noAuthority':!slot(z)?'noCapacity':'upheld';r[result]++;
 // Synthetic feedback: a buyer who received a reasoned review gains one trust point; no seller penalty or compulsory transfer.
 if(result==='upheld')e.society.trust[q.buyer]=Math.min(1000,e.society.trust[q.buyer]+1);
 x.cases.push({...claim,result});if(x.cases.length>120)x.cases.shift();
}
// Contact-based transmission of useful skill; the existing skill affects work and study decisions.
export function peerLearning(e){const x=e.h10?.institutions,m=e.life.revision;if(!x||!m||m%60!==0)return;check(x.learningMinute===m-60,'CLOCK');x.learningMinute=m;
 const ps=new Map(e.life.people.map(p=>[p.id,p])),cs=new Map(e.life.cognition.people.map(c=>[c.id,c])),used=new Set(),edges=e.society.edges,offset=edges.length?(m/60)%edges.length:0;
 for(let i=0;i<edges.length;i++){const edge=edges[(i+offset)%edges.length],a=ps.get(edge.a),b=ps.get(edge.b),ca=cs.get(edge.a),cb=cs.get(edge.b);
 if(!a||!b||!ca?.alive||!cb?.alive||a.cellId!==b.cellId||used.has(a.id)||used.has(b.id)||edge.trust<500||ca.health<.25||cb.health<.25||ca.fatigue>.9||cb.fatigue>.9)continue;
 const [teacher,learner]=ca.skill>cb.skill?[ca,cb]:[cb,ca],gap=teacher.skill-learner.skill;if(gap<1e-6)continue;
 used.add(a.id);used.add(b.id);const r=x.zones[a.cellId],z=e.city.zones.find(z=>z.id===a.cellId);r.learningRequests++;
 if(!slot(z)){r.learningDenied++;continue;}const before=learner.skill;learner.skill=Math.min(teacher.skill,before+Math.min(.005,gap*.1));r.skillGain+=learner.skill-before;r.learned++;edge.trust=Math.min(1000,edge.trust+1);
 }
}
export function validateInstitutions(e){const x=e.h10?.institutions;if(!x)return e;check(modes.includes(x.mode)&&x.learningMinute===Math.floor(e.life.revision/60)*60&&Object.keys(x.zones??{}).sort().join(',')==='A,B'&&Array.isArray(x.cases)&&x.cases.length<=120,'STATE');
 const persons=new Set(e.life.people.map(p=>p.id));for(const id of ids){const r=x.zones[id];check(['claims','upheld','noAuthority','noCapacity','learningRequests','learned','learningDenied'].every(k=>int(r?.[k]))&&r.claims===r.upheld+r.noAuthority+r.noCapacity&&r.learningRequests===r.learned+r.learningDenied&&nn(r.skillGain)&&r.skillGain<=r.learned*.005+1e-9,'LEDGER');const cases=x.cases.filter(c=>c.zone===id);check(cases.length<=r.claims&&['upheld','noAuthority','noCapacity'].every(k=>cases.filter(c=>c.result===k).length<=r[k]),'CASES');}
 let last=0;const seen=new Set();for(const c of x.cases){const key=c.minute+':'+c.actor;check(int(c.minute)&&c.minute>0&&c.minute%10===0&&c.minute>=last&&c.minute<=e.life.revision&&ids.includes(c.zone)&&persons.has(c.actor)&&persons.has(c.owner)&&c.actor!==c.owner&&reasons.includes(c.reason)&&['upheld','noAuthority','noCapacity'].includes(c.result)&&!seen.has(key),'CASE');seen.add(key);last=c.minute;}return e;}
export function institutionMetrics(e){validateInstitutions(e);const x=e.h10?.institutions;return x?structuredClone(x):null;}
