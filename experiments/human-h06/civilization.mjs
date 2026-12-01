import {createSociety,advanceSociety,validate as validateSociety,metrics as socialMetrics} from '../human-h05/society.mjs';
import {metrics as lifeMetrics} from '../human-h01/life.mjs';
import {metrics as economyMetrics} from '../human-h02/economy.mjs';
export const SCHEMA='ws-h06-civilization-v1';
const modes=['normal','shock','shortage'],ids=['A','B'],check=(x,c)=>{if(!x)throw Error('H06_'+c);},nn=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0,int=x=>Number.isSafeInteger(x)&&x>=0,clamp=x=>Math.max(0,Math.min(1,x)),sum=a=>a.reduce((x,y)=>x+y,0);
function log(e,kind,details={}){const c=e.civil;c.events.push({minute:e.life.revision,kind,...details});if(c.events.length>120)c.events.shift();}
function audit(e){const c=e.civil,alive=new Set(e.life.cognition.people.filter(p=>p.alive).map(p=>p.id));return {pollution:c.pollutionKgC-c.pollutedKgC+c.cleanedKgC,migration:e.life.counts.moves-c.migrations,info:c.infoRequests-c.infoSent-c.infoDenied,regionPopulation:sum(ids.map(id=>e.life.people.filter(p=>p.cellId===id&&alive.has(p.id)).length))-alive.size,policy:c.policyRequests-c.policyApproved-c.policyRejected};}
export function validate(e){validateSociety(e);const c=e.civil;check(c?.schema===SCHEMA&&modes.includes(c.mode)&&c.zones?.length===2&&c.zones.every((z,i)=>z.id===ids[i]&&nn(z.climate)&&z.climate<=1&&nn(z.knowledge)&&z.knowledge<=1&&nn(z.erosion)&&z.erosion<=1&&int(z.learning))&&[60,1440].includes(e.life.historyStride),'STATE');
 check(['pollutionKgC','pollutedKgC','cleanedKgC','waterRelocatedM3','landM2','recycledKg'].every(k=>nn(c[k]))&&['migrations','migrationDenied','infoRequests','infoSent','infoDenied','policyRequests','policyApproved','policyRejected','policyProjects','policyTransfers','migrationUsed','householdTransfers','serviceCompensation'].every(k=>int(c[k]))&&ids.every(id=>int(c.dividends?.[id]))&&c.serviceCompensation<=e.city.costs.operation&&c.migrationUsed<=12*(e.life.initial.population>100?10:1)&&Array.isArray(c.events)&&c.events.length<=120&&Array.isArray(c.history)&&c.history.length<=100&&c.landM2===sum(e.city.zones.map(z=>z.usedM2)),'LEDGER');
 check(Object.values(audit(e)).every(x=>Math.abs(x)<=1e-9),'BALANCE');return e;}
export function createCivilization(n=100,mode='normal'){check([10,100,1000].includes(n)&&modes.includes(mode),'MODE');const e=createSociety(n);e.life.historyStride=1440;
 const c={schema:SCHEMA,mode,zones:[{id:'A',climate:.2,knowledge:.2,erosion:0,learning:0},{id:'B',climate:.1,knowledge:.05,erosion:0,learning:0}],pollutionKgC:0,pollutedKgC:0,cleanedKgC:0,waterRelocatedM3:0,landM2:sum(e.city.zones.map(z=>z.usedM2)),migrations:0,migrationDenied:0,migrationUsed:0,recycledKg:0,householdTransfers:0,serviceCompensation:0,dividends:{A:0,B:0},infoRequests:0,infoSent:0,infoDenied:0,policyRequests:0,policyApproved:0,policyRejected:0,policyProjects:0,policyTransfers:0,policy:null,events:[],history:[],source:'two synthetic climate/resource regions; one state and clock; illustrative risk/technology/erosion; no real ecology coupling'};
 e.civil=c;
 if(mode==='shortage'){const q=e.soil*.9;e.soil-=q;c.pollutionKgC+=q;c.pollutedKgC+=q;const w=e.life.sites[0].waterM3*.8;e.life.sites[0].waterM3-=w;e.life.sites[1].waterM3+=w;c.waterRelocatedM3+=w;}
 return validate(e);}
function shareHouseholdCash(e){const alive=new Set(e.life.cognition.people.filter(p=>p.alive).map(p=>p.id)),groups=new Map();for(const p of e.life.people)if(alive.has(p.id)){if(!groups.has(p.household))groups.set(p.household,[]);groups.get(p.household).push(p.id);}for(const people of groups.values()){if(people.length<2)continue;const total=sum(people.map(id=>e.wallets[id])),q=Math.floor(total/people.length),remainder=total%people.length;const target=people.map((id,i)=>q+(i<remainder?1:0));for(let i=0;i<people.length;i++){const id=people[i];if(e.wallets[id]>target[i])e.civil.householdTransfers+=e.wallets[id]-target[i];e.wallets[id]=target[i];}}return groups;}
function distributeSurplus(e,groups){if(!groups.size)return;const recipients=[...groups.values()].map(a=>a[0]);for(const id of ids){const f=e.finance.firms[id],available=Math.max(0,Math.min(f.cash-3000-f.loan,f.revenue-f.wages-f.depreciation-f.interest-e.civil.dividends[id])),per=Math.floor(available/recipients.length),amount=per*recipients.length;if(!amount)continue;f.cash-=amount;e.treasury-=amount;e.civil.dividends[id]+=amount;for(const r of recipients)e.wallets[r]+=per;log(e,'dividend',{firm:id,amount});}}
const ext={
 before(e){const c=e.civil,m=e.life.revision;c.migrationUsed=0;
  for(const z of c.zones){const s=e.life.sites.find(a=>a.id===z.id);const hazard=c.mode==='shock'&&m>=90&&m<120&&z.id==='A';s.risk=hazard?.95:clamp(z.climate*.1+z.erosion*.1+Math.min(.15,c.pollutionKgC*.02));}
  if(c.mode==='shock'&&m===90)log(e,'regional_shock',{region:'A',risk:.95});if(c.mode==='shock'&&m===120)log(e,'shock_ended',{region:'A'});
  // Same physical water pool, heterogeneous climate redistribution; no external refill.
  if(m>0&&m%60===0){const a=e.life.sites[0],b=e.life.sites[1],q=Math.min(a.waterM3,.0001*(1+c.zones[0].climate));a.waterM3-=q;b.waterM3+=q;c.waterRelocatedM3+=q;const groups=shareHouseholdCash(e);if(m%1440===0){distributeSurplus(e,groups);shareHouseholdCash(e);}}
 },
 // Paid jobs are bounded by production demand per crop cycle, not every available worker-minute.
 workAllowed(e,q,p,s){const i=s.id==='A'?0:1,n=e.life.cognition.people.filter(p=>p.alive).length,limit=i===0?Math.max(12,Math.ceil(n*.45)):Math.max(8,Math.ceil(n*.14));return e.labor[i]<limit;},
 recycle(e){const c=e.civil;if(e.life.revision%60!==0||e.scrapKg<.02||e.labor[0]<1||e.energyJ<100)return;const q=.02;e.scrapKg-=q;e.rawKg+=q;e.energyJ-=100;e.dissipatedJ+=100;e.labor[0]--;c.recycledKg+=q;},
 move(e,q,p,s){const c=e.civil;if(!e.city.crossOpen||c.migrationUsed>=12*(e.life.initial.population>100?10:1)){c.migrationDenied++;return false;}c.migrationUsed++;c.migrations++;return true;},
 yieldFactor(e){const c=e.civil,z=c.zones[0];return Math.max(.1,(1+z.knowledge*.25)*(1-z.erosion*.4)*(1-Math.min(.75,c.pollutionKgC*.1)));},
 plan(e){const c=e.civil,s=e.society,m=e.life.revision;if(m%60!==0)return;
  const denied=sum(e.city.zones.map(z=>z.service.health.denied)),unhoused=cityShortage(e),alternatives=[{kind:'infrastructure',estimatedCost:80,score:denied+unhoused},{kind:'welfare',estimatedCost:4,score:e.life.people.filter(p=>e.wallets[p.id]<50).length}];
  const selected=alternatives.find(x=>x.kind===s.policy)??null,approved=!!selected&&s.organization==='council'&&s.vote.support*2>s.vote.eligible&&s.cash>=selected.estimatedCost;
  c.policyRequests++;c[approved?'policyApproved':'policyRejected']++;
  c.policy={minute:m,observation:{deniedHealth:denied,unhoused,cash:s.cash},alternatives,selected:selected?.kind??null,approved,projectsBefore:s.counts.projects,transfersBefore:s.counts.transfers,result:null};
  log(e,'policy_review',{approved,selected:c.policy.selected,cash:s.cash});return approved;
 },
 after(e,prev){const c=e.civil,m=e.life.revision;const alive=new Map(e.life.cognition.people.map(p=>[p.id,p]));const person=new Map(e.life.people.map(p=>[p.id,p]));
  // Plans are realized by the existing limited-observation decisions and authoritative move receipts.
  for(const r of e.life.last){if(r.accepted&&['study','work'].includes(r.kind)){const z=c.zones.find(x=>x.id===person.get(r.agentId).cellId);z.learning++;z.knowledge=clamp(z.knowledge+.000001);}}
  // Hourly bounded knowledge exchange uses unused communication slots; actual technology affects yield.
  if(m%60===0){const [a,b]=c.zones;const from=a.knowledge>=b.knowledge?a:b,to=from===a?b:a,z=e.city.zones.find(x=>x.id===from.id);c.infoRequests++;z.service.communication.demand++;
   if(ids.every(id=>e.life.people.some(p=>p.cellId===id&&alive.get(p.id)?.alive))&&!z.outage&&z.used.communication<z.capacity.communication){z.used.communication++;z.service.communication.served++;c.infoSent++;to.knowledge=clamp(to.knowledge+.05*(from.knowledge-to.knowledge));}else{z.service.communication.denied++;c.infoDenied++;}
   const delta=e.counts.harvestKgC-prev.counts.harvestKgC;
   if(delta>0){const q=Math.min(e.soil,delta*.01);e.soil-=q;c.pollutionKgC+=q;c.pollutedKgC+=q;a.erosion=clamp(a.erosion+delta*.001);}
   // Recovery consumes actual available work/energy only, returning the same carbon to soil.
   if(c.pollutionKgC>0&&e.energyJ>=10&&e.labor[0]>0){const q=Math.min(c.pollutionKgC,.001);e.labor[0]--;e.energyJ-=10;e.dissipatedJ+=10;c.pollutionKgC-=q;c.cleanedKgC+=q;e.soil+=q;}
  }
  // Production age is not always aligned with hour boundaries; track every harvest delta.
  if(m%60!==0){const delta=e.counts.harvestKgC-prev.counts.harvestKgC;if(delta>0){const q=Math.min(e.soil,delta*.01);e.soil-=q;c.pollutionKgC+=q;c.pollutedKgC+=q;c.zones[0].erosion=clamp(c.zones[0].erosion+delta*.001);}}
  if(c.policy?.minute===m){const s=e.society;c.policy.result={projects:s.counts.projects-c.policy.projectsBefore,transfers:s.counts.transfers-c.policy.transfersBefore};c.policyProjects+=c.policy.result.projects;c.policyTransfers+=c.policy.result.transfers;log(e,'policy_outcome',c.policy.result);}
  // Compensate contractors for actual approved service loads; retain one-hour operating reserve.
  for(const z of e.city.zones){const firm=e.finance.firms[z.id],load=sum(Object.values(z.used)),cost=Math.min(Math.max(0,e.finance.service-120),Math.floor(load/8));if(cost>0&&firm.status==='active'){e.finance.service-=cost;firm.cash+=cost;firm.revenue+=cost;e.city.spent+=cost;e.city.costs.operation+=cost;c.serviceCompensation+=cost;}}
  c.landM2=sum(e.city.zones.map(z=>z.usedM2));
 }
};
function cityShortage(e){return sum(e.city.zones.map(z=>Math.max(0,e.life.people.filter(p=>p.cellId===z.id&&e.life.cognition.people.find(q=>q.id===p.id)?.alive).length-z.beds)));}
export function advanceCivilization(previous){validate(previous);const e=advanceSociety(previous,ext);if(e.life.revision%1440===0){e.civil.history.push(metrics(e));if(e.civil.history.length>100)e.civil.history.shift();}return validate(e);}
export function metrics(e){const c=e.civil,s=socialMetrics(e),l=lifeMetrics(e.life),a=economyMetrics(e);return {minute:l.tick==='0'?0:e.life.revision,tick:l.tick,population:l.population,regional:l.regional,births:l.births,deaths:l.deaths,migrations:c.migrations,migrationDenied:c.migrationDenied,harvestKgC:a.harvestKgC,consumptionKgC:a.producedConsumedKgC,trades:a.trades,transportKgC:a.transportKgC,government:s.organization,policy:s.policy,governmentCash:s.cash,policyProjects:c.policyProjects,policyApproved:c.policyApproved,policyRejected:c.policyRejected,infoSent:c.infoSent,infoDenied:c.infoDenied,knowledge:c.zones.map(z=>z.knowledge),erosion:c.zones.map(z=>z.erosion),pollutionKgC:c.pollutionKgC,pollutedKgC:c.pollutedKgC,cleanedKgC:c.cleanedKgC,waterRelocatedM3:c.waterRelocatedM3,landM2:c.landM2,energyJ:a.energyJ,recycledKg:c.recycledKg,householdTransfers:c.householdTransfers,serviceCompensation:c.serviceCompensation,dividends:{...c.dividends},toolKg:e.toolKg,rawKg:e.rawKg,firmCash:Object.values(e.finance.firms).map(f=>f.cash),residual:{civil:audit(e),physical:a.residual,finance:s.financialResidual,government:s.governmentResidual,city:s.materialResidual,population:l.residual.population},lastPolicy:c.policy};}
export function save(e){return JSON.stringify(validate(e));}export function load(raw){check(typeof raw==='string'&&raw.length<60000000,'SAVE');return validate(JSON.parse(raw));}
