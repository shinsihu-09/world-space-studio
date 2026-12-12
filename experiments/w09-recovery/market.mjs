// W05 minimum economic authority for the validated W04 physical world.
// Reuse H09's actual bounded turnover-price rule. No parallel food stock or fiat creation.
import {turnoverPrice} from '../human-h09/contracts.mjs';
const ids=['A','B'],LOT=.0002,check=(v,c)=>{if(!v)throw Error('W05_'+c)},int=x=>Number.isSafeInteger(x)&&x>=0,sum=a=>a.reduce((s,x)=>s+x,0);
const counters=()=>({orders:0,trades:0,stockDenied:0,budgetDenied:0,closedDenied:0,soldLots:0,revenue:0,taxes:0,workRequests:0,paidWork:0,wages:0,waterServices:0,serviceFees:0,creditRequests:0,creditApproved:0,creditDenied:0,creditIssued:0,repaid:0,defaults:0,bankLoss:0,bankruptcies:0,transfers:0,reinvestment:0,dividends:0,taxRebates:0});
export function opening(life,scenario='normal'){
 check(['normal','marketShock','creditShock'].includes(scenario),'SCENARIO');
 const low=scenario==='creditShock',f=low?0:10000;
 const e={schema:'ws-w09-cooperative-market-v1',scenario,openingPopulation:life.people.length,wallets:Object.fromEntries(life.people.map(p=>[p.id,2000])),firms:Object.fromEntries(ids.map(id=>[id,{cash:f,loan:0,due:0,status:'active',price:1,wage:2,sold:0,work:0,paid:0,emptyHours:0,capital:0,revenue:0,wages:0,dividends:0}])),bank:{reserve:10000+2*(10000-f)},government:0,counts:counters(),issued:life.people.length*2000+30000,last:[]};
 return validate(e,life);
}
export function validate(e,life){
 check(e?.schema==='ws-w09-cooperative-market-v1'&&['normal','marketShock','creditShock'].includes(e.scenario)&&int(e.issued)&&int(e.openingPopulation)&&e.issued===e.openingPopulation*2000+30000,'SCHEMA');
 check(Object.keys(e.wallets).length===life.people.length&&life.people.every(p=>int(e.wallets[p.id]))&&int(e.government)&&int(e.bank.reserve),'ACCOUNTS');
 check(Object.keys(counters()).every(k=>int(e.counts[k]))&&ids.every(id=>{const f=e.firms[id];return f&&['active','bankrupt'].includes(f.status)&&['cash','loan','due','price','wage','sold','work','paid','emptyHours','capital','revenue','wages','dividends'].every(k=>int(f[k]))&&f.price>=1&&f.price<=30&&f.wage>=1&&f.wage<=4&&f.paid<=f.work&&(f.loan>0?f.due>0:f.due===0)&&(f.status!=='bankrupt'||f.loan===0)}),'FIRMS');
 check(sum(Object.values(e.wallets))+sum(ids.map(id=>e.firms[id].cash))+e.bank.reserve+e.government===e.issued,'CURRENCY');
 check(e.counts.orders===e.counts.trades+e.counts.stockDenied+e.counts.budgetDenied+e.counts.closedDenied&&e.counts.paidWork<=e.counts.workRequests&&e.counts.creditRequests===e.counts.creditApproved+e.counts.creditDenied&&e.counts.creditIssued===e.counts.repaid+e.counts.bankLoss+sum(ids.map(id=>e.firms[id].loan))&&e.counts.revenue===sum(ids.map(id=>e.firms[id].revenue))&&e.counts.wages===sum(ids.map(id=>e.firms[id].wages))&&e.counts.taxes+e.counts.serviceFees===e.government+e.counts.transfers+e.counts.taxRebates&&e.counts.reinvestment===sum(ids.map(id=>e.firms[id].capital))&&e.counts.dividends===sum(ids.map(id=>e.firms[id].dividends)),'LEDGER');
 check(Array.isArray(e.last)&&e.last.length<=2048,'JOURNAL');return e;
}
const closed=(e,t)=>e.scenario==='marketShock'&&t>=1440&&t<2880;
export function begin(e,life,{automaticTransfers=true}={}){
 const t=life.revision;e.last=[];
 if(t%60!==0)return;
 for(const id of ids){
  const f=e.firms[id],site=life.sites.find(x=>x.id===id);
  if(t>0){f.price=turnoverPrice(f.price,site.foodKgC,f.sold);f.wage=Math.max(1,Math.min(4,f.wage+(f.work>0&&f.paid===0?-1:f.paid>0&&f.work===f.paid?1:0)));f.sold=0;f.work=0;f.paid=0;}
  if(f.status!=='active')continue;
  if(f.loan&&t>=f.due){
   const pay=Math.min(f.cash,f.loan);f.cash-=pay;e.bank.reserve+=pay;f.loan-=pay;e.counts.repaid+=pay;
   if(f.loan){e.counts.defaults++;e.counts.bankLoss+=f.loan;f.loan=0;f.status='bankrupt';e.counts.bankruptcies++;}
   f.due=0;
  }
  if(f.status!=='active')continue;
  if(f.cash<300&&f.loan===0){
   e.counts.creditRequests++;const q=Math.min(1500,Math.max(0,e.bank.reserve-1000));
   if(e.scenario!=='creditShock'&&q>0){e.bank.reserve-=q;f.cash+=q;f.loan=q;f.due=t+1440;e.counts.creditApproved++;e.counts.creditIssued+=q;}
   else e.counts.creditDenied++;
  }
  f.emptyHours=f.cash<f.wage?f.emptyHours+1:0;
  if(f.emptyHours>=24&&f.loan===0){f.status='bankrupt';e.counts.bankruptcies++;}
  // Reinvestment is an actual paid maintenance service, not a new resource pool.
  // Capital records cumulative service spending; the physical yield is not inflated.
  if(t>0&&t%1440===0&&f.status==='active'&&f.cash>2000){
   const worker=life.people.find(p=>p.cellId===id&&p.ageDays>=6570&&life.cognition.people.some(q=>q.id===p.id&&q.alive));
   if(worker){f.cash-=20;e.wallets[worker.id]+=20;f.capital+=20;e.counts.reinvestment+=20;e.last.push({kind:'maintenance',firm:id,agentId:worker.id,amount:20});}
  }
 }
 // Initial constitutional rule: resident cooperative ownership and statutory tax rebate.
 // No new currency, no guaranteed purchase, no new food; keep one hour of full payroll.
 if(t>0){
  const alive=new Set(life.cognition.people.filter(p=>p.alive).map(p=>p.id));
  const residents=life.people.filter(p=>alive.has(p.id)).sort((a,b)=>a.id.localeCompare(b.id));
  for(const id of ids){
   const f=e.firms[id],members=residents.filter(p=>p.cellId===id);
   if(f.status!=='active'||!members.length)continue;
   const reserve=60*f.wage*members.length+f.loan,share=Math.floor(Math.max(0,f.cash-reserve)*.9/members.length);
   if(share){const q=share*members.length;f.cash-=q;for(const p of members)e.wallets[p.id]+=share;f.dividends+=q;e.counts.dividends+=q;e.last.push({kind:'cooperative_dividend',firm:id,amount:q,members:members.length,share});}
  }
  if(residents.length){const share=Math.floor(Math.max(0,e.government-20*residents.length)*.5/residents.length);
   if(share){const q=share*residents.length;e.government-=q;for(const p of residents)e.wallets[p.id]+=share;e.counts.taxRebates+=q;e.last.push({kind:'statutory_rebate',amount:q,members:residents.length,share});}
  }
 }
 if(automaticTransfers&&t>0&&t%1440===0&&e.government){
  const alive=life.cognition.people.filter(p=>p.alive).sort((a,b)=>e.wallets[a.id]-e.wallets[b.id]||a.id.localeCompare(b.id));
  for(const p of alive){const q=Math.min(20,e.government);if(!q)break;e.government-=q;e.wallets[p.id]+=q;e.counts.transfers+=q;}
 }
}
export function observe(e,p,a,t){
 const f=e.firms[a.id];
 return {cash:e.wallets[p.id],fee:1,foodLotPrice:f.price,jobOffer:{open:f.status==='active'&&f.cash>=f.wage,wage:f.wage},...(closed(e,t)||f.status==='bankrupt'?{localFoodKgC:0}:{})};
}
export function buy(e,q,p,a,t){
 const f=e.firms[a.id],lots=Math.round(q.amount/LOT);check(int(lots)&&lots>0&&Math.abs(lots*LOT-q.amount)<=1e-12,'LOT');
 e.counts.orders++;let reason='accepted';
 if(closed(e,t)||f.status!=='active'){e.counts.closedDenied++;reason='market_closed';}
 else if(a.foodKgC<q.amount){e.counts.stockDenied++;reason='market_stock';}
 else if(e.wallets[p.id]<lots*f.price+1){e.counts.budgetDenied++;reason='market_budget';}
 else{const cost=lots*f.price;e.wallets[p.id]-=cost+1;f.cash+=cost;e.government++;f.sold+=lots;f.revenue+=cost;e.counts.trades++;e.counts.soldLots+=lots;e.counts.revenue+=cost;e.counts.taxes++;e.last.push({kind:'sale',firm:a.id,agentId:p.id,lots,price:f.price,cost,tax:1});}
 return {accepted:reason==='accepted',reason};
}
export function access(e,q,p,a){
 if(q.kind!=='seekWater')return true;
 if(e.wallets[p.id]<1)return false;
 e.wallets[p.id]--;e.government++;e.counts.waterServices++;e.counts.serviceFees++;return true;
}
export function mayWork(e,a){const f=e.firms[a.id];e.counts.workRequests++;f.work++;return f.status==='active'&&f.cash>=f.wage;}
export function pay(e,p,a){
 const f=e.firms[a.id];check(f.status==='active'&&f.cash>=f.wage,'PAYROLL');f.cash-=f.wage;e.wallets[p.id]+=f.wage;f.paid++;f.wages+=f.wage;e.counts.paidWork++;e.counts.wages+=f.wage;e.last.push({kind:'wage',firm:a.id,agentId:p.id,amount:f.wage});
}
export function finish(e,life){for(const p of life.people)if(!Object.hasOwn(e.wallets,p.id))e.wallets[p.id]=0;return validate(e,life);}
export function metrics(e,life){
 const cash=sum(Object.values(e.wallets)),firmCash=sum(ids.map(id=>e.firms[id].cash)),loans=sum(ids.map(id=>e.firms[id].loan));
 return {scenario:e.scenario,issued:e.issued,householdCash:cash,firmCash,government:e.government,bankReserve:e.bank.reserve,bankAssets:e.bank.reserve+loans,bankLoans:loans,firmLiabilities:loans,currencyResidual:cash+firmCash+e.government+e.bank.reserve-e.issued,creditResidual:e.counts.creditIssued-e.counts.repaid-e.counts.bankLoss-loans,unemployment:e.counts.workRequests-e.counts.paidWork,prices:ids.map(id=>({id,food:e.firms[id].price,wage:e.firms[id].wage})),firms:ids.map(id=>({id,...e.firms[id]})),counts:{...e.counts},last:e.last.slice(0,12)};
}
