import {createCity,advanceCity,validate as validateCity,metrics as cityMetrics} from '../human-h04/city.mjs';
export const SCHEMA='ws-h05-society-v1';
const modes=['infrastructure','welfare','fragmented'],keys=['water','sewer','waste','power','health','education','communication'],base={water:8,sewer:8,waste:8,power:1,health:4,education:5,communication:12};
const int=x=>Number.isSafeInteger(x)&&x>=0,check=(x,c)=>{if(!x)throw Error('H05_'+c);},sum=a=>a.reduce((x,y)=>x+y,0),clamp=x=>Math.min(1000,Math.max(0,x));
const counts=()=>({elections:0,formed:0,dissolved:0,taxPaid:0,taxRejected:0,donations:0,transfers:0,projects:0,projectRejected:0,grievances:0,cooperation:0,normReject:0});
function living(e){const c=new Map(e.life.cognition.people.map(p=>[p.id,p]));return e.life.people.filter(p=>c.get(p.id).alive).map(p=>({p,c:c.get(p.id)}));}
function log(e,kind,fields={}){const a=e.society.events;a.push({minute:e.life.revision,kind,...fields});if(a.length>240)a.shift();}
function edges(e){const a=[];const group=new Map();for(const p of e.life.people){const prior=group.get(p.household);if(prior)a.push({a:prior,b:p.id,kind:'household',trust:500});else group.set(p.household,p.id);}
 for(const id of ['A','B']){const ps=e.life.people.filter(p=>p.cellId===id);for(let i=1;i<ps.length;i++)if(!a.some(x=>x.a===ps[i-1].id&&x.b===ps[i].id||x.b===ps[i-1].id&&x.a===ps[i].id))a.push({a:ps[i-1].id,b:ps[i].id,kind:'neighbor',trust:500});}return a;}
function residual(e){const s=e.society;return {cash:s.cash-s.tax-s.donation+s.transfer+s.projectSpend,projects:s.projectSpend-80*s.counts.projects,material:sum(e.city.zones.map(z=>z.facilityKg))-5*s.counts.projects,capacity:sum(e.city.zones.map(z=>sum(keys.map(k=>z.capacity[k]-(z.initialCapacity?.[k]??base[k])))))-2*s.counts.projects};}
export function validate(e){validateCity(e);const s=e.society;check(s?.schema===SCHEMA&&modes.includes(s.mode)&&['none','council'].includes(s.organization)&&[null,'infrastructure','welfare'].includes(s.policy)&&((s.organization==='none')===(s.policy===null)),'STATE');
 check(['cash','tax','donation','transfer','projectSpend','serial'].every(k=>int(s[k]))&&Object.keys(counts()).every(k=>int(s.counts[k]))&&s.lastElection>=-1&&Number.isSafeInteger(s.lastElection)&&s.lastElection<=e.life.revision&&Array.isArray(s.events)&&s.events.length<=240&&Array.isArray(s.history)&&s.history.length<=2160,'LEDGER');
 const persons=e.life.people.map(p=>p.id),personSet=new Set(persons);check(Object.keys(s.trust).length===persons.length&&persons.every(id=>int(s.trust[id])&&s.trust[id]<=1000)&&s.edges.length<=3*persons.length&&s.edges.every(x=>personSet.has(x.a)&&personSet.has(x.b)&&x.a!==x.b&&['household','neighbor'].includes(x.kind)&&int(x.trust)&&x.trust<=1000),'SOCIAL');
 check(e.city.zones.every(z=>int(z.facilityKg)&&keys.every(k=>z.capacity[k]>=(z.initialCapacity?.[k]??base[k])))&&Object.values(residual(e)).every(x=>x===0),'BALANCE');return e;}
export function createSociety(n=100,mode='infrastructure'){check(modes.includes(mode),'MODE');const e=createCity(n);for(const z of e.city.zones){z.facilityKg=0;if(n>100)z.initialCapacity={...z.capacity};}
 e.society={schema:SCHEMA,mode,organization:'none',policy:null,cash:0,tax:0,donation:0,transfer:0,projectSpend:0,serial:0,lastElection:-1,trust:Object.fromEntries(e.life.people.map(p=>[p.id,mode==='fragmented'?200:650])),edges:edges(e),vote:{eligible:0,support:0,infrastructure:0,welfare:0},counts:counts(),events:[],history:[],source:'illustrative bounded trust, consent and fiscal policies; no externally calibrated political behavior'};return validate(e);}
function elect(e){const s=e.society,v={eligible:0,support:0,infrastructure:0,welfare:0};for(const {p,c} of living(e)){if(p.ageDays<6570)continue;v.eligible++;const willingness=s.trust[p.id]+Math.round((c.hunger+c.thirst)*100);if(willingness<500)continue;v.support++;
 // Policy framing differs; individual low cash/high need also affects the choice.
 const wealth=e.wallets[p.id]+e.finance.bank.deposits[p.id],welfareScore=(s.mode==='welfare'?200:0)+(wealth<180?80:0)+Math.round(c.hunger*80);
 const infrastructureScore=(s.mode==='infrastructure'?200:0)+Math.round((1-c.health)*100)+30;
 v[welfareScore>infrastructureScore?'welfare':'infrastructure']++;
 }const old=s.organization;s.vote=v;s.lastElection=e.life.revision;s.counts.elections++;
 s.organization=v.eligible>0&&v.support*2>v.eligible?'council':'none';s.policy=s.organization==='none'?null:v.welfare>v.infrastructure?'welfare':'infrastructure';
 if(old==='none'&&s.organization==='council')s.counts.formed++;if(old==='council'&&s.organization==='none')s.counts.dissolved++;log(e,'election',{...v,organization:s.organization,policy:s.policy});}
function collect(e,id,amount,kind){const s=e.society;if(s.organization!=='council'||!int(amount)||amount===0||e.wallets[id]<amount){if(kind==='tax')s.counts.taxRejected++;return false;}e.wallets[id]-=amount;e.treasury+=amount;s.cash+=amount;s[kind]+=amount;s.counts[kind==='tax'?'taxPaid':'donations']++;if(kind==='donation'){s.counts.cooperation++;s.trust[id]=clamp(s.trust[id]+2);}return true;}
function welfare(e,id,amount){const s=e.society;if(s.organization!=='council'||s.policy!=='welfare'||!int(amount)||!amount||s.cash<amount)return false;s.cash-=amount;s.transfer+=amount;e.treasury-=amount;e.wallets[id]+=amount;s.counts.transfers++;s.trust[id]=clamp(s.trust[id]+15);return true;}
function project(e,r){const s=e.society,z=e.city.zones.find(z=>z.id===r.zone),i=r.zone==='A'?0:1,f=e.finance.firms[r.zone];
 // Authority, revision, replay, scope and funds checked before any asset mutation.
 if(s.organization!=='council'||s.policy!=='infrastructure'||r.actor!=='council'||r.revision!==e.life.revision||r.serial!==s.serial+1||!z||!keys.includes(r.service)||r.service==='power'||s.cash<80||z.materialKg<5||e.labor[i]<5||f.status!=='active')return false;
 s.cash-=80;s.projectSpend+=80;s.serial++;f.cash+=80;f.revenue+=80;e.labor[i]-=5;z.paidLabor+=5;z.materialKg-=5;z.facilityKg+=5;z.capacity[r.service]+=2;s.counts.projects++;log(e,'project',{zone:r.zone,service:r.service,cost:80});return true;}
function auditProject(e,r){const ok=project(e,r);if(!ok){e.society.counts.projectRejected++;e.society.counts.normReject++;log(e,'reject',{actor:r.actor,zone:r.zone});}return ok;}
const ext={
 before(e){const s=e.society,m=e.life.revision;if(m%60!==0)return;elect(e);if(s.organization!=='council')return;
 for(const {p} of living(e)){if(p.ageDays<6570)continue;const tax=e.civil?(m%1440===0?3:e.wallets[p.id]>200?1:0):3;if(tax)collect(e,p.id,tax,'tax');if(s.trust[p.id]>=650&&e.wallets[p.id]>=220)collect(e,p.id,1,'donation');}
 if(s.policy==='welfare'){const ps=living(e).sort((a,b)=>e.wallets[a.p.id]-e.wallets[b.p.id]||(a.p.id<b.p.id?-1:1));for(const {p} of ps){if(e.wallets[p.id]>=250||s.cash<4)break;welfare(e,p.id,4);}}
 },
 projects(e){const s=e.society,m=e.life.revision;if(m%60!==0||s.policy!=='infrastructure')return;
 const candidates=e.city.zones.flatMap(z=>keys.filter(k=>k!=='power').map(k=>({zone:z.id,service:k,need:z.service[k].denied}))).filter(x=>x.need>0).sort((a,b)=>b.need-a.need||(a.zone+a.service<b.zone+b.service?-1:1));
 for(const r of candidates.slice(0,2))auditProject(e,{...r,actor:'council',revision:m,serial:s.serial+1});
 },
 after(e,prev){const s=e.society;for(const p of e.life.people)if(!Object.hasOwn(s.trust,p.id))s.trust[p.id]=500;
 // Individual feedback from actual accepted/denied access and employment receipts.
 for(const r of e.life.last){if(!['seekWater','seekFood','study','work'].includes(r.kind))continue;if(r.accepted)s.trust[r.agentId]=clamp(s.trust[r.agentId]+1);else{s.counts.grievances++;s.trust[r.agentId]=clamp(s.trust[r.agentId]-1);}}
 if(e.life.revision%60===0){for(const t of s.edges){const a=s.trust[t.a],b=s.trust[t.b];t.trust=clamp(t.trust+(a>=500&&b>=500?5:-5));}}
 }
};
export function advanceSociety(previous,extension=null){validate(previous);if(previous.civil&&!extension)throw Error('H05_CIVIL_ADAPTER_REQUIRED');const combined=extension?{...ext,before(e){ext.before(e);extension.before(e);},move:extension.move,yieldFactor:extension.yieldFactor,workAllowed:extension.workAllowed,projects(e,prev){extension.recycle(e);if(extension.plan(e)!==false)ext.projects(e,prev);},after(e,prev){ext.after(e,prev);extension.after(e,prev);}}:ext;const e=advanceCity(previous,combined);if(e.life.revision%(e.life.historyStride??60)===0){e.society.history.push(metrics(e));if(e.society.history.length>2160)e.society.history.shift();}return validate(e);}
export function metrics(e){const s=e.society,c=cityMetrics(e),alive=living(e),trust=alive.length?sum(alive.map(x=>s.trust[x.p.id]))/alive.length/1000:null;return {minute:c.minute,population:c.population,organization:s.organization,policy:s.policy,vote:{...s.vote},cash:s.cash,tax:s.tax,donation:s.donation,transfer:s.transfer,projectSpend:s.projectSpend,trust,relations:s.edges.length,meanRelation:s.edges.length?sum(s.edges.map(x=>x.trust))/s.edges.length/1000:null,counts:{...s.counts},healthCapacity:e.city.zones.map(z=>z.capacity.health),healthServed:sum(c.zones.map(z=>z.services.health.served)),healthDemand:sum(c.zones.map(z=>z.services.health.demand)),trade:c.trade,wages:c.wages,unhoused:c.unhoused,governmentResidual:residual(e),financialResidual:c.financialResidual,materialResidual:c.materialResidual,physicalResidual:c.physicalResidual};}
export function save(e){return JSON.stringify(validate(e));}export function load(raw){check(typeof raw==='string'&&raw.length<50000000,'SAVE');return validate(JSON.parse(raw));}
export function probeAuthority(e){const c=structuredClone(validate(e)),r={zone:'A',service:'health',actor:'council',revision:c.life.revision,serial:c.society.serial+1};const before=JSON.stringify(c);const unauthorized=project(c,{...r,actor:'private'}),stale=project(c,{...r,revision:r.revision-1}),replay=project(c,{...r,serial:c.society.serial});check(JSON.stringify(c)===before,'REJECT_MUTATION');return {unauthorized,stale,replay};}
