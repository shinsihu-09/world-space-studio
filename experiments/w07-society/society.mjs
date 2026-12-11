// W07 minimal society on the actual W06 city and W05 currency authority.
// H10 ballot, mandate, relation and mandate-limit algorithms are reused unmodified.
import {beginBallots,recordBallot,mandate,mandateAllows,completedProject,refreshRelations,validateGovernance} from '../human-h10/governance.mjs';
const ids=['A','B'],fields=['eligible','support','infrastructure','welfare'],services=['water','education','clinic','waste','sewer','production'];
const int=x=>Number.isSafeInteger(x)&&x>=0,check=(x,c)=>{if(!x)throw Error('W07_'+c)},sum=a=>a.reduce((x,y)=>x+y,0),clamp=x=>Math.max(0,Math.min(1000,x)),ballot=()=>Object.fromEntries(fields.map(k=>[k,0]));
const counts=()=>({elections:0,projects:0,formed:0,dissolved:0,welfarePayments:0,projectRejected:0,cooperation:0,grievances:0,propertyRejected:0,freightCooperation:0,freightConflict:0});
const living=w=>{const c=new Map(w.life.cognition.people.map(p=>[p.id,p]));return w.life.people.filter(p=>c.get(p.id)?.alive).map(p=>({p,c:c.get(p.id)}));};
function log(w,kind,data={}){const s=w.society;s.events.push({minute:w.life.revision,kind,...data});if(s.events.length>240)s.events.shift();}
export function opening(w,mode='infrastructure'){
 check(['infrastructure','welfare','fragmented'].includes(mode),'MODE');
 w.society={schema:'ws-w07-society-v1',mode,organization:'none',policy:null,lastElection:-1,vote:ballot(),trust:Object.fromEntries(w.life.people.map(p=>[p.id,mode==='fragmented'?200:650])),edges:[],counts:counts(),welfarePaid:0,projectSpend:0,householdTransfers:0,serial:0,projects:Object.fromEntries(ids.map(id=>[id,Object.fromEntries(services.map(k=>[k,0]))])),initialCapacity:Object.fromEntries(ids.map(id=>[id,{...w.city.zones[id].capacity}])),events:[]};
 w.h10={governance:{mode:'majority',initialTrust:'A650-B-quarter650-rest200-adults',term:-1,ballots:{A:ballot(),B:ballot()},elections:0,majorityWins:0,regionalVetoes:0,mandates:0,termProjects:0,projects:0,relationsAdded:0,relationsRemoved:0,relationInitial:0,relationMinute:0}};
 // H10's initialTrust marker is a legacy validation tag, not this scenario's actual distribution.
 refreshRelations(w);return validate(w);
}
export function validate(w){
 const s=w.society;check(s?.schema==='ws-w07-society-v1'&&['infrastructure','welfare','fragmented'].includes(s.mode)&&['none','council'].includes(s.organization)&&[null,'infrastructure','welfare'].includes(s.policy)&&((s.organization==='none')===(s.policy===null)),'STATE');
 check(Object.keys(counts()).every(k=>int(s.counts[k]))&&['welfarePaid','projectSpend','householdTransfers','serial'].every(k=>int(s[k]))&&s.serial===s.counts.projects&&s.projectSpend===20*s.counts.projects&&s.welfarePaid<=w.economy.counts.transfers&&s.welfarePaid+s.projectSpend===w.economy.counts.transfers,'FISCAL');
 const persons=new Set(w.life.people.map(p=>p.id));check(Object.keys(s.trust).length===persons.size&&[...persons].every(id=>int(s.trust[id])&&s.trust[id]<=1000)&&s.edges.length<=3*persons.size&&s.edges.every(x=>persons.has(x.a)&&persons.has(x.b)&&x.a!==x.b&&['household','neighbor'].includes(x.kind)&&int(x.trust)&&x.trust<=1000)&&Array.isArray(s.events)&&s.events.length<=240,'SOCIAL');
 let n=0;for(const id of ids){const z=w.city.zones[id];let ksum=0;for(const k of services){const q=s.projects[id][k];check(int(q)&&z.capacity[k]===s.initialCapacity[id][k]+q*2,'CAPACITY');ksum+=q;}check(z.facilityKg===ksum*5,'MATERIAL');n+=ksum;}check(n===s.counts.projects,'PROJECTS');validateGovernance(w);return w;
}
function elect(w){const s=w.society,v=ballot(),bs=beginBallots(w);for(const {p,c} of living(w)){if(p.ageDays<6570)continue;v.eligible++;if(s.trust[p.id]+Math.round((c.hunger+c.thirst)*100)<500){recordBallot(bs,p.cellId,null);continue;}const wealth=w.economy.wallets[p.id],ws=(s.mode==='welfare'?200:0)+(wealth<500?80:0)+Math.round(c.hunger*80),is=(s.mode==='infrastructure'?200:0)+Math.round((1-c.health)*100)+30;const choice=ws>is?'welfare':'infrastructure';v.support++;v[choice]++;recordBallot(bs,p.cellId,choice);}
 const old=s.organization;s.vote=v;s.lastElection=w.life.revision;s.counts.elections++;s.organization=mandate(w,v,bs)?'council':'none';s.policy=s.organization==='council'?(v.welfare>v.infrastructure?'welfare':'infrastructure'):null;if(old==='none'&&s.organization==='council')s.counts.formed++;if(old==='council'&&s.organization==='none')s.counts.dissolved++;log(w,'election',{...v,organization:s.organization,policy:s.policy});
}
export function privateTransfer(w,actor,from,to,amount){
 const s=w.society,e=w.economy;if(actor!==from||from===to||!Object.hasOwn(e.wallets,from)||!Object.hasOwn(e.wallets,to)||!int(amount)||amount===0||e.wallets[from]<amount){s.counts.propertyRejected++;return false;}
 e.wallets[from]-=amount;e.wallets[to]+=amount;s.householdTransfers+=amount;s.counts.cooperation++;return true;
}
export function begin(w){
 const s=w.society,e=w.economy,t=w.life.revision;if(t%60!==0)return;elect(w);
 if(s.organization==='council'&&s.policy==='welfare'&&mandateAllows(w,'welfare')){
  const ps=living(w).sort((a,b)=>e.wallets[a.p.id]-e.wallets[b.p.id]||a.p.id.localeCompare(b.p.id));for(const {p} of ps.slice(0,10)){const q=Math.min(4,e.government);if(!q)break;e.government-=q;e.wallets[p.id]+=q;e.counts.transfers+=q;s.welfarePaid+=q;s.counts.welfarePayments++;s.trust[p.id]=clamp(s.trust[p.id]+2);}
 }
 if(t>0&&t%1440===0){const groups=new Map();for(const {p} of living(w)){const a=groups.get(p.household)??[];a.push(p.id);groups.set(p.household,a);}for(const a of groups.values()){if(a.length<2)continue;a.sort((x,y)=>e.wallets[y]-e.wallets[x]||x.localeCompare(y));const from=a[0],to=a.at(-1);if(s.trust[from]>=600&&e.wallets[from]-e.wallets[to]>=40)privateTransfer(w,from,from,to,Math.min(4,e.wallets[from]));}}
}
export function project(w,r,p){
 const s=w.society,e=w.economy,z=w.city.zones[r.zone],f=e.firms[r.zone];
 if(r.actor!=='council'||r.revision!==w.life.revision||r.serial!==s.serial+1||!mandateAllows(w,'infrastructure')||!z||!services.includes(r.service)||!p||p.cellId!==r.zone||p.ageDays<6570||!w.life.cognition.people.some(x=>x.id===p.id&&x.alive)||e.government<20||z.rawKg<5||z.energyJ<100||z.outage||f.status!=='active'){s.counts.projectRejected++;return false;}
 // Public contract buys a real facility. Existing payroll pays the executing worker once.
 e.government-=20;f.cash+=20;e.counts.transfers+=20;s.projectSpend+=20;s.serial++;z.rawKg-=5;z.installedKg+=5;z.facilityKg+=5;z.energyJ-=100;z.dissipatedJ+=100;z.capacity[r.service]+=2;s.projects[r.zone][r.service]++;s.counts.projects++;completedProject(w);log(w,'project',{zone:r.zone,service:r.service,cost:20});return true;
}
export function tryProject(w,p,a){
 if(!mandateAllows(w,'infrastructure')||w.economy.government<20)return false;
 const s=w.society,z=w.city.zones[a.id];const k=services.filter(k=>z.services[k].denied>0&&s.projects[a.id][k]<8).sort((x,y)=>z.services[y].denied-z.services[x].denied||x.localeCompare(y))[0];
 if(!k)return false;return project(w,{actor:'council',revision:w.life.revision,serial:s.serial+1,zone:a.id,service:k},p);
}
export function freightAllowed(w,p,a,t){
 const b=t.sites.find(x=>x.id!==a.id),needed=(a.foodKgC-b.foodKgC)/2>.3||(a.waterM3-b.waterM3)/2>.003;
 if(!needed)return false;
 if(w.society.trust[p.id]<300){w.society.counts.freightConflict++;return false;}return true;
}
export function after(w){
 const s=w.society;for(const p of w.life.people)if(!Object.hasOwn(s.trust,p.id))s.trust[p.id]=500;
 for(const r of w.life.last){if(!['seekWater','seekFood','study','work','move'].includes(r.kind))continue;if(r.accepted){s.trust[r.agentId]=clamp(s.trust[r.agentId]+1);if(r.reason==='freight')s.counts.freightCooperation++;}else{s.counts.grievances++;s.trust[r.agentId]=clamp(s.trust[r.agentId]-1);}}
 if(w.life.revision%60===0){refreshRelations(w);for(const e of s.edges)e.trust=clamp(e.trust+(s.trust[e.a]>=500&&s.trust[e.b]>=500?5:-5));}
}
export function metrics(w){validate(w);const s=w.society,ps=living(w);return {mode:s.mode,organization:s.organization,policy:s.policy,vote:{...s.vote},trust:ps.length?sum(ps.map(({p})=>s.trust[p.id]))/ps.length/1000:null,relations:s.edges.length,budget:w.economy.government,welfarePaid:s.welfarePaid,projectSpend:s.projectSpend,householdTransfers:s.householdTransfers,counts:{...s.counts},mandates:w.h10.governance.mandates,events:s.events.slice(-12)};}
