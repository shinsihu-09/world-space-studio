import {addCarbon,validCarbon} from '../human-h11/carbon-precision.mjs';
import {cargo,localAllocation,recordShipment} from '../human-h11/trade.mjs';
import {procureFeed} from '../human-h09/supply.mjs';
import {activityPaid,activityUsed,activityBoundary,activityDiscard,harvestPlan} from '../human-h09/activity.mjs';
import {quoteMarkets,recordOrder,recordWork,jobOffer,marketClosed} from '../human-h09/contracts.mjs';
import {recordConsumption,recordIrrigation} from '../human-h10/utility.mjs';
import {createLife,advanceLife,validate as validateLife,metrics as lifeMetrics,addSiteWater} from '../human-h01/life.mjs';
export const VERSION='ws-h02-economy-v1',LOT=.0002;
const assert=(v,c)=>{if(!v)throw Error('H02_'+c);},nn=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0,integer=x=>Number.isSafeInteger(x)&&x>=0,close=(a,b)=>Math.abs(a-b)<=1e-9;
const sum=(a,k)=>a.reduce((n,p)=>n+p[k],0),kinds=['grain','animal'],ratio={N:.05,P:.005};
const counters=()=>({workMinutes:0,wagePaid:0,orders:0,trades:0,rejectedStock:0,rejectedBudget:0,fees:0,sown:0,harvests:0,harvestKgC:0,reseedKgC:0,animalKgC:0,transportKgC:0,blockedTransport:0,returnedKgC:0,returnedM3:0,toolMadeKg:0,producedConsumedKgC:0});
const carbonFields=['soil','seed','crop','grainWarehouse','animalWarehouse','feed','animal'];
const stocks=e=>sum(e.life.sites,'foodKgC')+sum(e.life.people,'foodKgC')+e.life.consumed.foodKgC+carbonFields.reduce((a,k)=>a+e[k],0)+(e.civil?.pollutionKgC??0);
function physical(e){const c=stocks(e),w=sum(e.life.sites,'waterM3')+sum(e.life.people,'waterM3')+e.life.consumed.waterM3;return {C:c,N:c*ratio.N,P:c*ratio.P,water:w,material:e.rawKg+e.toolKg+e.scrapKg,energy:e.energyJ+e.dissipatedJ,currency:e.treasury+Object.values(e.wallets).reduce((a,b)=>a+b,0)};}
export function metrics(e){const now=physical(e),residual=Object.fromEntries(Object.keys(now).map(k=>[k,now[k]-e.initial[k]]));return {minute:e.life.revision,population:lifeMetrics(e.life).population,soil:e.soil,seed:e.seed,crop:e.crop,grainWarehouse:e.grainWarehouse,animalWarehouse:e.animalWarehouse,foodMarket:sum(e.life.sites,'foodKgC'),prices:e.markets.map(m=>({...m.price})),stock:e.markets.map(m=>({...m.stock})),labor:[...e.labor],treasury:e.treasury,energyJ:e.energyJ,toolKg:e.toolKg,residual,...e.counts};}
export function validate(e){
 assert(e?.schema===VERSION&&['normal','failure','blocked','noCash'].includes(e.mode),'STATE');validateLife(e.life);
 assert(e.life.marketBoundary&&e.life.cognition.worldId.startsWith('h01-'),'BOUNDARY');
 assert(carbonFields.every(k=>nn(e[k]))&&validCarbon(e,carbonFields)&&['rawKg','toolKg','scrapKg','energyJ','dissipatedJ'].every(k=>nn(e[k]))&&integer(e.treasury),'STOCK');
 assert(e.markets?.length===2&&e.labor?.length===2&&e.labor.every(integer)&&e.markets.every((m,i)=>m.id===e.life.sites[i].id&&validCarbon(m.stock,kinds,m)&&kinds.every(k=>nn(m.stock[k])&&integer(m.price[k])&&m.price[k]>=1&&m.price[k]<=30)&&close(sum(kinds.map(k=>({v:m.stock[k]})),'v'),e.life.sites[i].foodKgC)),'MARKETS');
 const ids=e.life.people.map(p=>p.id);assert(Object.keys(e.wallets).length===ids.length&&ids.every(id=>integer(e.wallets[id])),'WALLETS');
 assert(Object.keys(counters()).every(k=>nn(e.counts[k]))&&Array.isArray(e.history)&&e.history.length<=2160&&Array.isArray(e.lastTrades)&&e.lastTrades.length<=2048&&integer(e.plantedMinute)&&e.plantedMinute<=e.life.revision,'LEDGER');
 const now=physical(e);for(const k of Object.keys(now))assert(nn(e.initial[k])&&(k==='currency'?now[k]===e.initial[k]:close(now[k],e.initial[k])),'BALANCE_'+k);
 return e;
}
export function createEconomy(n=100,mode='normal'){
 const life=createLife(n);life.marketBoundary={inKgC:0,outKgC:0};const soil=sum(life.sites,'foodKgC');
 for(const site of life.sites)site.foodKgC=0;life.marketBoundary.outKgC=soil;
 const e={schema:VERSION,mode,source:'synthetic closed stock experiment; accelerated 60-minute crops, fixed C:N:P ratios, abstract energy and tool stocks; no real environment',life,soil,seed:n*.0004,crop:0,grainWarehouse:0,animalWarehouse:0,feed:0,animal:n*.0002,rawKg:2,toolKg:1,scrapKg:0,energyJ:1e7,dissipatedJ:0,treasury:100000,wallets:Object.fromEntries(life.people.map(p=>[p.id,mode==='noCash'?0:200])),markets:life.sites.map(s=>({id:s.id,stock:{grain:0,animal:0},price:{grain:1,animal:2}})),labor:[0,0],counts:counters(),plantedMinute:0,history:[],lastTrades:[]};e.initial=physical(e);return validate(e);
}
function energy(e,j){if(e.energyJ<j)return false;e.energyJ-=j;e.dissipatedJ+=j;return true;}
function sow(e,adapter=null){if(adapter&&!adapter.active(e,'A'))return;if(e.crop!==0||e.seed<=0||e.labor[0]<1||!energy(e,100))return;const q=Math.min(e.seed,e.h08?.config.seedCapKgC??.04);addCarbon(e,'seed',-q);addCarbon(e,'crop',q);e.labor[0]--;e.plantedMinute=e.life.revision;e.counts.sown++;activityUsed(e,'A','sow',1,{seedKgC:q,energyJ:100});}
// Optional compensated accumulation preserves the same H01 1e-10 conservation tolerance. Each amount is an actual transaction; no residual injection.
export function addBoundary(t,key,amount){assert(['inKgC','outKgC'].includes(key)&&nn(amount),'BOUNDARY_ADD');const b=t.marketBoundary;if(!b.compensation){b[key]+=amount;return;}const y=amount-b.compensation[key],next=b[key]+y;b.compensation[key]=(next-b[key])-y;b[key]=next;}
// The owner of this isolated economy moves stocks. H01 keeps its own audited boundary.
function delivery(e,i,kind,q){if(q<=0)return;const k=kind+'Warehouse';assert(e[k]>=q,'WAREHOUSE');addCarbon(e,k,-q);addCarbon(e.markets[i].stock,kind,q,e.markets[i]);addCarbon(e.life.sites[i],'foodKgC',q);addBoundary(e.life,'inKgC',q);e.counts.transportKgC+=q;}
function quote(e){
 if(e.h09){quoteMarkets(e);return;}
 const cs=new Map(e.life.cognition.people.map(p=>[p.id,p]));
 for(let i=0;i<2;i++){const m=e.markets[i],hungry=e.life.people.filter(p=>p.cellId===m.id&&cs.get(p.id)?.alive&&cs.get(p.id).hunger>.25).length;
  const lots=(m.stock.grain+m.stock.animal)/LOT;const base=Math.min(29,Math.max(1,1+Math.floor(hungry/(1+lots)*4)));
  m.price.grain=base;m.price.animal=Math.min(30,base+1);
 }
}
function production(e,adapter=null){
 if(e.crop>0 ? e.life.revision-e.plantedMinute<60 : e.life.revision%60!==0)return;
 // Harvest when the actual planting clock reaches 60 minutes; no extra hourly rounding.
 if((!adapter||adapter.active(e,'A'))&&e.crop>0&&e.life.revision-e.plantedMinute>=60&&e.labor[0]>0&&e.toolKg>0&&e.energyJ>=1000){
  const labor=e.labor[0],factor=adapter?.yieldFactor?adapter.yieldFactor(e):1,h=e.h08, cfg=h?.config;
  const plan=e.h09?.activity?.method==='fifo-contract-v1'?harvestPlan(labor,(cfg?.laborKgC??.002)*factor,Math.min(e.soil,e.mode==='failure'?0:Infinity,(cfg?.growthCapKgC??.16)*factor,cfg?e.life.sites[0].waterM3/cfg.irrigationM3PerKgC:Infinity)):null;
  const q=plan?plan.growth:Math.min(e.soil,e.mode==='failure'?0:(cfg?.laborKgC??.002)*labor*factor,(cfg?.growthCapKgC??.16)*factor,cfg?e.life.sites[0].waterM3/cfg.irrigationM3PerKgC:Infinity),used=plan?.used??1;
  if(energy(e,1000)){if(h){const w=q*cfg.irrigationM3PerKgC;addSiteWater(e.life.sites[0],-w);e.life.consumed.waterM3+=w;h.irrigationM3+=w;recordIrrigation(e,w);h.growthKgC+=q;h.growthCycles+=q>0?1:0;}addCarbon(e,'soil',-q);addCarbon(e,'crop',q);const harvest=e.crop;addCarbon(e,'crop',-harvest);const seed=harvest*.2,feed=harvest*.1,grain=harvest-seed-feed;addCarbon(e,'seed',seed);addCarbon(e,'feed',feed);addCarbon(e,'grainWarehouse',grain);e.counts.harvests++;e.counts.harvestKgC+=harvest;e.counts.reseedKgC+=seed;
   const wear=Math.min(e.toolKg,.01);e.toolKg-=wear;e.scrapKg+=wear;e.labor[0]=Math.max(0,labor-used);activityUsed(e,'A','harvest',used,{growthKgC:q,harvestKgC:harvest,grainKgC:grain,feedProducedKgC:feed,waterM3:h?q*cfg.irrigationM3PerKgC:0,wearKg:wear,energyJ:1000,growthLaborAvailable:labor});}
 }
 if((!adapter||adapter.active(e,'B'))&&e.feed>0&&e.labor[1]>0){const q=cargo(e,Math.min(e.feed,e.h08?.config.feedCapKgC??.02));if((!e.h09?.supply||procureFeed(e,q,adapter))&&energy(e,200)){addCarbon(e,'feed',-q);addCarbon(e,'animal',q*.5);addCarbon(e,'soil',q*.5);const sale=Math.min(e.animal,e.h08?.config.animalSaleCapKgC??.015);addCarbon(e,'animal',-sale);addCarbon(e,'animalWarehouse',sale);e.counts.animalKgC+=sale;e.labor[1]--;activityUsed(e,'B','livestock',1,{feedKgC:q,animalKgC:sale,energyJ:200});}}
 if((!adapter||adapter.active(e,'A'))&&e.toolKg<.99&&e.rawKg>=.02&&e.labor[0]>0&&e.energyJ>=100&&(!adapter||adapter.invest(e,20))&&energy(e,100)){e.rawKg-=.02;e.toolKg+=.02;e.counts.toolMadeKg+=.02;e.labor[0]--;activityUsed(e,'A','tool',1,{rawKg:.02,toolKg:.02,energyJ:100});}
 // First supply A locally; remaining grain is transported to B. B produces animal goods.
 for(const [kind,local,remote] of [['grain',0,1],['animal',1,0]]){
  if(adapter&&!adapter.active(e,local===0?'A':'B'))continue;
  const k=kind+'Warehouse',q=e[k],localQ=localAllocation(e,kind,local,remote,q);if(localQ>0&&e.labor[local]>0&&energy(e,50)){delivery(e,local,kind,localQ);e.labor[local]--;activityUsed(e,local===0?'A':'B','delivery',1,{deliveryKgC:localQ,energyJ:50});recordShipment(e,kind,local,local,localQ,50);}
  if(e[k]>0&&e.labor[local]>0&&(!e.h11Trade||e.energyJ>=100)){if(e.mode==='blocked'||(adapter?.freight&&!adapter.freight(e,local,remote)))e.counts.blockedTransport++;else if(energy(e,100)){const sent=cargo(e,e[k]);delivery(e,remote,kind,sent);e.labor[local]--;activityUsed(e,local===0?'A':'B','delivery',1,{deliveryKgC:sent,energyJ:100});recordShipment(e,kind,local,remote,sent,100);}}
 }
 sow(e,adapter);activityDiscard(e);e.labor=[0,0];
}
function marketBuy(e,q,p,site,adapter=null){
 const m=e.markets.find(x=>x.id===site.id);e.counts.orders++;if(e.h09&&marketClosed(e))return {accepted:false,reason:'market_closed'};const screened=e.h09?.matching==='screened';if(!screened&&adapter?.access&&!adapter.access(e,q,p,site))return {accepted:false,reason:'service_capacity'};
 const available=kinds.filter(k=>m.stock[k]>=q.amount).sort((a,b)=>m.price[a]-m.price[b]||(a<b?-1:1));
 if(!available.length||site.foodKgC<q.amount){e.counts.rejectedStock++;return {accepted:false,reason:'market_stock'};}
 const lots=e.life.cognition.h07?Math.round(q.amount/LOT):1;assert(lots>=1&&Math.abs(q.amount-lots*LOT)<=1e-12,'TRADE_LOT');
 const affordable=available.filter(k=>e.wallets[p.id]>=m.price[k]*lots+1);
 const kind=adapter&&affordable.length?adapter.choose(e,p,m,affordable):available[0];assert(available.includes(kind),'CHOICE');const price=m.price[kind]*lots,fee=1,total=price+fee;
 if(e.wallets[p.id]<total){e.counts.rejectedBudget++;return {accepted:false,reason:'market_budget'};}
 if(screened&&adapter?.access&&!adapter.access(e,q,p,site))return {accepted:false,reason:'service_capacity'};
 e.wallets[p.id]-=total;e.treasury+=total;if(adapter)adapter.sale(e,kind,price,fee);addCarbon(m.stock,kind,-q.amount,m);e.counts.trades++;e.counts.fees+=fee;e.lastTrades.push({tick:q.tick,agentId:p.id,market:site.id,kind,kgC:q.amount,price,fee});return {accepted:true,reason:'market_purchase'};
}
function work(e,q,p,site,adapter=null){
 const wage=adapter?adapter.wage(e,q,p,site):5;if(wage===0||e.treasury<wage)return {accepted:false,reason:'wage_budget_or_job'};
 e.treasury-=wage;e.wallets[p.id]+=wage;e.labor[site.id==='A'?0:1]++;e.counts.workMinutes++;e.counts.wagePaid+=wage;activityPaid(e,site.id,wage);return {accepted:true,reason:'paid_labor'};
}
export function advanceEconomy(previous,adapter=null){
 validate(previous);const e=structuredClone(previous);e.lastTrades=[];if(e.finance&&!adapter)throw Error('H02_FINANCE_ADAPTER_REQUIRED');if(adapter)activityBoundary(e,()=>adapter.before(e));
 quote(e);
 const next=advanceLife(e.life,{buy:(q,p,a)=>{const r=marketBuy(e,q,p,a,adapter);if(e.h09)recordOrder(e,q,a,r);return r;},work:(q,p,a)=>{const r=work(e,q,p,a,adapter);if(e.h09)recordWork(e,a,r);return r;},access:(q,p,a)=>!adapter?.access||adapter.access(e,q,p,a),move:(q,p,a)=>!adapter?.move||adapter.move(e,q,p,a),observe:(p,a)=>{const m=e.markets.find(m=>m.id===a.id);return {cash:e.wallets[p.id],foodLotPrice:Math.min(...Object.values(m.price)),fee:1,...(e.h09?{jobOffer:jobOffer(e,a.id)}:{}),...(['household','cooperative'].includes(e.h08?.accessPolicy)?{mealDemandLimited:true}:{}),...(e.life.cognition.h07?.mode==='adaptive'?{marketQuotes:kinds.map(kind=>({kind,stockKgC:m.stock[kind],price:m.price[kind]}))}:{})};}});
 for(const p of next.people)if(!Object.hasOwn(e.wallets,p.id))e.wallets[p.id]=0;
 e.life=next;recordConsumption(e);
 // Market starts with zero edible stock. Every consumed lot was delivered from production.
 const newConsumed=e.life.consumed.foodKgC-previous.life.consumed.foodKgC;
 const returns=adapter?.returns?adapter.returns(e):{c:e.life.consumed.foodKgC,w:e.life.consumed.waterM3};const {c,w}=returns;
 assert(nn(c)&&nn(w)&&c<=e.life.consumed.foodKgC&&w<=e.life.consumed.waterM3,'RETURN_CAPACITY');
 addCarbon(e,'soil',c);addCarbon(e.life.consumed,'foodKgC',-c);addBoundary(e.life,'outKgC',c);e.counts.returnedKgC+=c;e.counts.producedConsumedKgC+=newConsumed;
 // Unprocessed stock stays in the audited consumed pool; no new water created.
 const local=returns.waterByZone;if(local){assert(local.length===2&&local.every(nn)&&Math.abs(local[0]+local[1]-w)<=1e-12,'RETURN_REGION');addSiteWater(e.life.sites[0],local[0]);addSiteWater(e.life.sites[1],local[1]);}else{addSiteWater(e.life.sites[0],w/2);addSiteWater(e.life.sites[1],w-w/2);}e.life.consumed.waterM3-=w;e.counts.returnedM3+=w;
 if(adapter?.preProduction)activityBoundary(e,()=>adapter.preProduction(e,previous));
 if(e.life.revision===1)sow(e,adapter);
 production(e,adapter);if(adapter)activityBoundary(e,()=>adapter.after(e,previous));
 if(e.life.revision%(e.life.historyStride??60)===0)e.history.push(metrics(e));if(e.history.length>2160)e.history.shift();
 return validate(e);
}
export function save(e){return JSON.stringify(validate(e));}
export function load(raw){assert(typeof raw==='string'&&raw.length<25000000,'SAVE');return validate(JSON.parse(raw));}
export function probeTrade(e,{cash=0,stock=0,animalStock=0,serviceAvailable}={}){
 // Explicit separate test fixture; never changes live state.
 const c=structuredClone(e),p=c.life.people[0],m=c.markets.find(x=>x.id===p.cellId),a=c.life.sites.find(x=>x.id===p.cellId);
 c.wallets[p.id]=cash;m.stock={grain:stock,animal:animalStock};a.foodKgC=stock+animalStock;if(m.carbonRoundoff)m.carbonRoundoff={grain:0,animal:0};if(a.carbonRoundoff)a.carbonRoundoff={foodKgC:0};
 const before={wallet:c.wallets[p.id],stock:{...m.stock},treasury:c.treasury};let serviceCalls=0;const adapter=serviceAvailable===undefined?null:{access(){serviceCalls++;return serviceAvailable;},choose(e,p,m,k){return k[0];},sale(){}};const result=marketBuy(c,{tick:c.life.cognition.tick,amount:LOT},p,a,adapter);
 return {result,before,...(serviceAvailable===undefined?{}:{serviceCalls}),after:{wallet:c.wallets[p.id],stock:{...m.stock},treasury:c.treasury},trade:c.lastTrades.at(-1)??null};
}
