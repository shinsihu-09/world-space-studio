import {regionalReturns,repairAllowed,repairComplete} from '../human-h10/utility.mjs';
import {housingPlan,completeHousing,assignHousing} from '../human-h10/housing.mjs';
import {beginRoad,reserveRoad,freightGate} from '../human-h10/roads.mjs';
import {createIndustry,advanceIndustry,validate as validateIndustry,metrics as industryMetrics} from '../human-h03/industry.mjs';
export const SCHEMA='ws-h04-city-v1';
const ids=['A','B'],services=['water','sewer','waste','power','health','education','communication'],int=x=>Number.isSafeInteger(x)&&x>=0,nn=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0,check=(x,c)=>{if(!x)throw Error('H04_'+c);},sum=a=>a.reduce((x,y)=>x+y,0);
const caps={water:8,sewer:8,waste:8,power:1,health:4,education:5,communication:12};
const counters=()=>Object.fromEntries(services.map(k=>[k,{demand:0,served:0,denied:0}]));
function zone(id,n){const beds=Math.floor(n/2*.8);return {id,beds,initialBeds:beds,landM2:n>100?5000:500,usedM2:beds*2,builds:0,materialKg:n>100?1000:100,initialMaterialKg:n>100?1000:100,builtKg:0,repairKg:0,paidLabor:0,road:{capacity:n>100?120:12,used:0,attempts:0,denied:0},capacity:Object.fromEntries(services.map(k=>[k,k==='power'?caps[k]:caps[k]*(n>100?10:1)])),service:counters(),used:Object.fromEntries(services.map(k=>[k,0])),outage:false,powerOn:false,unhousedMinutes:0};}
function pop(e,id){const a=new Set(e.life.cognition.people.filter(x=>x.alive).map(x=>x.id));return e.life.people.filter(p=>a.has(p.id)&&p.cellId===id).sort((a,b)=>a.id<b.id?-1:1);}
function event(e,kind,fields={}){e.city.events.push({minute:e.life.revision,kind,...fields});if(e.city.events.length>240)e.city.events.shift();}
function service(z,k,amount=1){const s=z.service[k];s.demand+=amount;const served=z.used[k]+amount<=z.capacity[k]&&!(z.outage&&['power','communication'].includes(k));if(served){s.served+=amount;z.used[k]+=amount;}else s.denied+=amount;return served;}
function spend(e,z,cost,labor,material,kind){const c=e.city,i=z.id==='A'?0:1,f=e.finance.firms[z.id];if(e.finance.service<cost||e.labor[i]<labor||z.materialKg<material||f.status!=='active')return false;
 e.finance.service-=cost;f.cash+=cost;f.revenue+=cost;c.spent+=cost;c.costs[kind]+=cost;e.labor[i]-=labor;z.paidLabor+=labor;z.materialKg-=material;return true;}
function maintenance(e,z){const c=e.city,f=e.finance.firms[z.id];if(e.finance.service<1||f.status!=='active')return false;e.finance.service--;f.cash++;f.revenue++;c.spent++;c.costs.operation++;return true;}
function materialAudit(c){return c.zones.map(z=>z.materialKg+z.builtKg+z.repairKg+(z.facilityKg??0)-(z.initialMaterialKg??100));}
export function validate(e){validateIndustry(e);const c=e.city;check(c?.schema===SCHEMA&&['normal','outage'].includes(c.mode)&&int(c.initialBudget)&&int(c.spent)&&c.zones?.length===2&&c.zones.every((z,i)=>z.id===ids[i]),'STATE');
 check(Object.values(c.costs).every(int)&&sum(Object.values(c.costs))===c.spent&&int(c.freight.attempts)&&int(c.freight.denied)&&int(c.freight.passed)&&c.freight.attempts===c.freight.denied+c.freight.passed&&typeof c.crossOpen==='boolean'&&typeof c.repaired==='boolean'&&Array.isArray(c.history)&&c.history.length<=2160&&Array.isArray(c.events)&&c.events.length<=240,'LEDGER');
 for(const z of c.zones){check(['beds','initialBeds','landM2','usedM2','builds','materialKg','builtKg','repairKg','paidLabor','unhousedMinutes'].every(k=>int(z[k]))&&z.usedM2===z.beds*2&&z.usedM2<=z.landM2&&z.beds===z.initialBeds+5*z.builds&&z.builtKg===10*z.builds&&typeof z.outage==='boolean'&&typeof z.powerOn==='boolean'&&(z.initialMaterialKg===undefined||[100,1000].includes(z.initialMaterialKg)),'LAND');
 check(['capacity','used','attempts','denied'].every(k=>int(z.road[k]))&&z.road.used<=z.road.capacity&&z.road.denied<=z.road.attempts,'ROAD');
 for(const k of services){const s=z.service[k];check(int(z.capacity[k])&&int(z.used[k])&&z.used[k]<=z.capacity[k]&&['demand','served','denied'].every(j=>int(s[j]))&&s.demand===s.served+s.denied,'SERVICE');}}
 check(materialAudit(c).every(x=>x===0)&&int(c.repairs)&&c.repairs<=1&&c.zones[0].repairKg===10*c.repairs,'MATERIAL');return e;}
export function createCity(n=100,mode='normal'){check(['normal','outage'].includes(mode),'MODE');const e=createIndustry(n);for(const id of ids){const f=e.finance.firms[id];f.cash-=2000;f.initialEquity-=2000;}e.finance.service+=4000;
 e.city={schema:SCHEMA,mode,initialBudget:4000,spent:0,costs:{construction:0,repair:0,operation:0},zones:ids.map(id=>zone(id,n)),crossOpen:true,repaired:false,repairs:0,freight:{attempts:0,denied:0,passed:0},events:[],history:[]};return validate(e);}
const ext={
 before(e){const c=e.city,m=e.life.revision;
  if(c.mode==='outage'&&m===90){c.crossOpen=false;c.zones[1].outage=true;event(e,'outage',{site:'B'});}
  e.life.blocked=!c.crossOpen;
  for(const z of c.zones){z.road.used=0;z.used=Object.fromEntries(services.map(k=>[k,0]));
   const available=maintenance(e,z)&&e.energyJ>=5&&!z.outage;
   if(available){e.energyJ-=5;e.dissipatedJ+=5;z.powerOn=service(z,'power');}else{z.service.power.demand++;z.service.power.denied++;z.powerOn=false;}
   // School capacity is applied per actual study request, not by disabling observations.
  }
 },
 power(e,id){return e.city.zones.find(z=>z.id===id).powerOn;},
 commute(e,q,p,s){const z=e.city.zones.find(x=>x.id===s.id);z.road.attempts++;if(z.outage||z.road.used>=z.road.capacity||!reserveRoad(e,'commute',s.id,s.id==='A'?'X':'Y')){z.road.denied++;return false;}z.road.used++;return true;},
 access(e,q,p,s){const z=e.city.zones.find(x=>x.id===s.id);const k={seekWater:'water',study:'education',seekFood:'communication'}[q.kind];return !k||service(z,k);},
 freight(e,local,remote){return freightGate(e,local,remote);},
 returns(e){const local=regionalReturns(e);if(local)return local;const c=e.city;let maxC=0,maxW=0;for(const z of c.zones){if(z.outage)continue;maxC+=(z.capacity.waste-z.used.waste)*.0002;maxW+=(z.capacity.sewer-z.used.sewer)*.0001;}
  const carbon=Math.min(e.life.consumed.foodKgC,maxC),water=Math.min(e.life.consumed.waterM3,maxW);
  // Discrete service load measured in lots; backlog remains in H01 consumed stock.
  for(const [k,value,lot] of [['waste',e.life.consumed.foodKgC,.0002],['sewer',e.life.consumed.waterM3,.0001]]){let pending=Math.max(0,Math.ceil(value/lot-1e-9));for(const z of c.zones){const q=Math.min(pending,z.outage?0:z.capacity[k]-z.used[k]);for(let j=0;j<q;j++)service(z,k);pending-=q;}if(pending){const z=c.zones[1];z.service[k].demand+=pending;z.service[k].denied+=pending;}}
  return {c:carbon,w:water};
 },
 preProduction(e){const c=e.city,m=e.life.revision;
  if(m%30===0)for(const z of c.zones){if(pop(e,z.id).length<=z.beds)continue;const parcel=housingPlan(e,z);if(parcel!==false&&z.usedM2+10<=z.landM2&&spend(e,z,100,10,10,'construction')){z.beds+=5;z.builds++;z.usedM2+=10;z.builtKg+=10;if(parcel)completeHousing(e,z,parcel);event(e,'construction',{site:z.id,beds:z.beds,...(parcel?{parcel:parcel.id}:{})});}}
  if(c.mode==='outage'&&!c.repaired&&m>=180&&repairAllowed(e,c.zones[0])&&spend(e,c.zones[0],150,15,10,'repair')){c.zones[0].repairKg+=10;c.zones[1].outage=false;c.crossOpen=true;c.repaired=true;c.repairs++;repairComplete(e);event(e,'repair',{site:'B'});}
 },
 after(e){const c=e.city,cs=new Map(e.life.cognition.people.map(p=>[p.id,p]));for(const z of c.zones){const people=pop(e,z.id),housed=assignHousing(e,z,people);z.unhousedMinutes+=Math.max(0,people.length-z.beds);for(let i=0;i<people.length;i++){const p=cs.get(people[i].id);if(housed?!housed.has(people[i].id):i>=z.beds)p.health=Math.max(.000001,p.health-.0001);if(p.health<.9&&service(z,'health'))p.health=Math.min(1,p.health+.002);}}}
};
export function advanceCity(previous,extension=null){validate(previous);if(previous.society&&!extension)throw Error('H04_SOCIETY_ADAPTER_REQUIRED');const combined=extension?{...ext,before(e){beginRoad(e);extension.before(e);ext.before(e);},move:extension.move,yieldFactor:extension.yieldFactor,commute(e,q,p,s){return ext.commute(e,q,p,s)&&(!extension.workAllowed||extension.workAllowed(e,q,p,s));},preProduction(e,prev){ext.preProduction(e,prev);extension.projects(e,prev);},after(e,prev){ext.after(e,prev);extension.after(e,prev);}}:ext;const e=advanceIndustry(previous,combined);if(e.life.revision%(e.life.historyStride??60)===0){e.city.history.push(metrics(e));if(e.city.history.length>2160)e.city.history.shift();}return validate(e);}
export function metrics(e){const c=e.city,m=industryMetrics(e);const zones=c.zones.map(z=>{const n=pop(e,z.id).length;return {id:z.id,population:n,beds:z.beds,unhoused:Math.max(0,n-z.beds),builds:z.builds,landUsedM2:z.usedM2,materialKg:z.materialKg,paidLabor:z.paidLabor,road:{...z.road},services:structuredClone(z.service),outage:z.outage,powerOn:z.powerOn,unhousedMinutes:z.unhousedMinutes};});const waterRates=zones.map(z=>z.services.water.demand?z.services.water.served/z.services.water.demand:null);return {minute:m.minute,population:m.population,harvestKgC:m.harvestKgC,trade:m.trades,wages:m.wageIncome,budget:e.finance.service,spent:c.spent,costs:{...c.costs},crossOpen:c.crossOpen,repaired:c.repaired,repairs:c.repairs,freight:{...c.freight},zones,unhoused:sum(zones.map(z=>z.unhoused)),built:sum(zones.map(z=>z.builds)),waterAccessGap:waterRates.every(x=>x!==null)?Math.abs(waterRates[0]-waterRates[1]):null,backlog:{waterM3:e.life.consumed.waterM3,carbonKg:e.life.consumed.foodKgC},materialResidual:materialAudit(c),financialResidual:m.financialResidual,physicalResidual:m.physicalResidual};}
export function save(e){return JSON.stringify(validate(e));}export function load(raw){check(typeof raw==='string'&&raw.length<40000000,'SAVE');return validate(JSON.parse(raw));}
