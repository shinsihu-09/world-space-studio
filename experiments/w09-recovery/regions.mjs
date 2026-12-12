// W09: regional exchange on the same physical/monetary authorities.
import {cargo} from '../human-h11/trade.mjs';
import {route,service,available} from '../w07-society/city.mjs';
import {addCarbon} from '../human-h11/carbon-precision.mjs';
import {addSiteWater} from '../human-h01/life-w04.mjs';
import {observeWorld} from '../../preview/w02-natural/world-manager.js';
import {STOICH} from '../../preview/w02-natural/biogeochemistry.js';
const ids=['A','B'],keys=['water','C','N','P'],D=1440,nn=x=>Number.isFinite(x)&&x>=0,int=x=>Number.isSafeInteger(x)&&x>=0,sum=a=>a.reduce((s,x)=>s+x,0),check=(x,c)=>{if(!x)throw Error('W09_'+c)};
const row=()=>({shipments:0,foodKgC:0,waterM3:0,paid:0,energyJ:0,migrants:0,carriedFoodKgC:0,carriedWaterM3:0,riverM3:0});
const near=(a,b)=>Math.abs(a-b)<=1e-7+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const other=id=>id==='A'?'B':'A';
export function physical(w,id){
 const o=observeWorld(w.cells[id]),z=w.city.zones[id],stocks=[w.life.sites.find(s=>s.id===id),...w.life.people.filter(p=>p.cellId===id)],food=sum(stocks.map(p=>p.foodKgC))+z.wasteKgC;
 return {water:sum(Object.values(o.water))+sum(stocks.map(p=>p.waterM3))+z.sewerM3,C:sum(Object.values(o.elements.C))+food,N:sum(Object.values(o.elements.N))+food*STOICH.N,P:sum(Object.values(o.elements.P))+food*STOICH.P};
}
export function opening(w,scenario='normal',seed=1){
 check(['normal','shock'].includes(scenario)&&int(seed)&&seed>=1&&seed<=2147483646,'INPUT');
 w.regions={schema:'ws-w09-regions-v1',scenario,seed,climate:{A:{latitudeDeg:0},B:{latitudeDeg:35}},initial:Object.fromEntries(ids.map(id=>[id,physical(w,id)])),flows:{A:row(),B:row()},counts:{requests:0,stockDenied:0,budgetDenied:0,routeDenied:0,serviceDenied:0,completed:0,closedTicks:0,droughtTicks:0},last:[],history:[]};return validate(w);
}
function movement(r,k){const c=r.foodKgC+r.carriedFoodKgC;return k==='water'?r.waterM3+r.carriedWaterM3+r.riverM3:k==='C'?c:c*STOICH[k];}
export function residual(w){const r=w.regions;return Object.fromEntries(ids.map(id=>{const p=physical(w,id),a=r.flows[id],b=r.flows[other(id)];return [id,Object.fromEntries(keys.map(k=>[k,p[k]-r.initial[id][k]+movement(a,k)-movement(b,k)]))];}));}
export function validate(w){
 const r=w.regions;check(r?.schema==='ws-w09-regions-v1'&&['normal','shock'].includes(r.scenario)&&int(r.seed)&&r.seed>=1&&r.seed<=2147483646&&Array.isArray(r.last)&&r.last.length<=120&&Array.isArray(r.history)&&r.history.length<=100,'STATE');
 for(const id of ids){const f=r.flows[id];check(Object.keys(row()).every(k=>nn(f[k]))&&['shipments','paid','energyJ','migrants'].every(k=>int(f[k]))&&f.energyJ===100*f.shipments&&f.foodKgC<=f.shipments*.04+1e-7&&f.waterM3<=f.shipments*.003+1e-7&&keys.every(k=>nn(r.initial[id][k])),'FLOW');}
 const c=r.counts;check(Object.values(c).every(int)&&c.requests===c.stockDenied+c.budgetDenied+c.routeDenied+c.serviceDenied+c.completed&&c.completed===r.flows.A.shipments+r.flows.B.shipments&&c.completed===w.city.trips.freight.passed&&c.closedTicks<=w.revision&&c.droughtTicks<=w.revision,'LEDGER');
 check(r.flows.A.migrants+r.flows.B.migrants===w.life.counts.moves,'MIGRATION');
 for(const id of ids){const p=physical(w,id),a=r.flows[id],b=r.flows[other(id)];for(const k of keys)check(near(p[k]+movement(a,k),r.initial[id][k]+movement(b,k)),'REGIONAL_'+id+'_'+k);}
 return w;
}
function log(w,kind,v){const r=w.regions;r.last.push({minute:w.revision,kind,...v});if(r.last.length>120)r.last.shift();}
export function disruption(w,id){return w.regions.scenario==='shock'&&id==='A'&&w.revision>=2*D&&w.revision<5*D?'drought':'none';}
export function begin(w){
 const r=w.regions,t=w.revision;if(disruption(w,'A')==='drought'){r.counts.droughtTicks++;if(t<4*D){r.counts.closedTicks++;const bridge=w.city.edges.find(e=>e.id==='bridge');bridge.closed=true;}}
 naturalExchange(w);
}
export function naturalExchange(w){
 const r=w.regions,t=w.revision;
 // A natural downstream water exchange: no human road or currency dependency.
 if(t%60===0){const a=w.cells.A.state.food.bgc.heat.planet.water,b=w.cells.B.state.food.bgc.heat.planet.water,delta=Math.max(0,(a.river-b.river)*.01),q=Math.min(.005,a.river,delta);if(q>0){a.river-=q;b.river+=q;r.flows.A.riverM3+=q;log(w,'river',{from:'A',to:'B',waterM3:q});}}
}
export function trade(w,t,a,occupancy){
 const r=w.regions,id=a.id,to=other(id),b=t.sites.find(s=>s.id===to),seller=w.economy.firms[id],buyer=w.economy.firms[to],pop=Math.max(1,occupancy[id]),remote=Math.max(1,occupancy[to]);
 // A request is demand driven, not a scheduled transfer. Preserve a local reserve.
 const food=cargo({h11Trade:{capKgC:.04}},Math.max(0,Math.min(a.foodKgC-pop*.003,remote*.03-b.foodKgC,(a.foodKgC-b.foodKgC)/2))),water=Math.max(0,Math.min(.003,a.waterM3-pop*.0003,remote*.001-b.waterM3,(a.waterM3-b.waterM3)/2));
 if(food<=0&&water<=0)return false;
 r.counts.requests++;
 const cost=Math.max(1,Math.ceil(food/.0002*seller.price+water/.0003));
 if(a.foodKgC<food||a.waterM3<water){r.counts.stockDenied++;return false;}
 if(buyer.status!=='active'||buyer.cash<cost){r.counts.budgetDenied++;return false;}
 if(!available(w.city,id,'production')){r.counts.serviceDenied++;return false;}
 if(!route(w.city,'freight',id,to)){r.counts.routeDenied++;return false;}
 check(service(w.city,id,'production'),'SERVICE');
 addCarbon(a,'foodKgC',-food);addCarbon(b,'foodKgC',food);addSiteWater(a,-water);addSiteWater(b,water);
 buyer.cash-=cost;seller.cash+=cost; // wholesale settlement; retail revenue ledger remains separate.
 const f=r.flows[id];f.shipments++;f.foodKgC+=food;f.waterM3+=water;f.paid+=cost;f.energyJ+=100;r.counts.completed++;
 w.city.zones[id].freightKgC+=food;w.city.zones[id].freightWaterM3+=water;log(w,'shipment',{from:id,to,foodKgC:food,waterM3:water,paid:cost});return true;
}
export function migration(w,receipt,p){const from=receipt.cellId,to=p.cellId;check(ids.includes(from)&&to===other(from),'MOVE');const f=w.regions.flows[from];f.migrants++;f.carriedFoodKgC+=p.foodKgC;f.carriedWaterM3+=p.waterM3;log(w,'migration',{from,to,agentId:p.id,foodKgC:p.foodKgC,waterM3:p.waterM3});}
export function metrics(w){validate(w);const r=w.regions,alive=new Set(w.life.cognition.people.filter(p=>p.alive).map(p=>p.id));return {scenario:r.scenario,seed:r.seed,climate:r.climate,counts:{...r.counts},flows:structuredClone(r.flows),residual:residual(w),regions:Object.fromEntries(ids.map(id=>{const o=observeWorld(w.cells[id]),ps=w.life.people.filter(p=>p.cellId===id);return [id,{population:ps.filter(p=>alive.has(p.id)).length,householdCash:sum(ps.map(p=>w.economy.wallets[p.id])),firmCash:w.economy.firms[id].cash,firmLiabilities:w.economy.firms[id].loan,physical:physical(w,id),temperatureK:o.temperatureK.land}];})),government:w.economy.government,bankReserve:w.economy.bank.reserve,events:r.last.slice(-12),history:r.history.slice(-10)};}
export function after(w){if(w.revision%D===0){const m=metrics(w);w.regions.history.push({day:w.revision/D,population:Object.fromEntries(ids.map(id=>[id,m.regions[id].population])),temperatureK:Object.fromEntries(ids.map(id=>[id,m.regions[id].temperatureK])),flows:structuredClone(w.regions.flows),closedTicks:w.regions.counts.closedTicks});if(w.regions.history.length>100)w.regions.history.shift();}return validate(w);}
