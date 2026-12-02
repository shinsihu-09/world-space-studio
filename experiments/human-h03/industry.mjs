import {intermediateCost} from '../human-h09/supply.mjs';
import {firmDeposit,depositsTotal,depositLoanAllowed,originateDeposit,drawFirmCash,payFromDeposit,validateDepositCredit} from '../human-h09/deposit.mjs';
import {creditAllowed,creditRequest,wageQuote,recordCredit} from '../human-h09/contracts.mjs';
import {createEconomy,advanceEconomy,validate as checkEconomy,metrics as economyMetrics} from '../human-h02/economy.mjs';
export const SCHEMA='ws-h03-industry-v1';
const check=(v,c)=>{if(!v)throw Error('H03_'+c);},int=x=>Number.isSafeInteger(x)&&x>=0,ids=['A','B'],sum=a=>a.reduce((x,y)=>x+y,0);
const bankKeys=['reserve','equity','interest','loss','issued','repaid','depositIn','depositOut','denied'];
const firmKeys=['cash','capital','initialEquity','loan','originated','repaid','revenue','wages','investment','depreciation','interest','forgiven','requests','rejected','hired','terminated'];
const firm=(id,cash,capital)=>({id,status:'active',cash,capital,initialEquity:cash+capital,loan:0,originated:0,repaid:0,revenue:0,wages:0,investment:0,depreciation:0,interest:0,forgiven:0,requests:0,rejected:0,hired:0,terminated:0});
const book=(f,d=0)=>f.cash+d+f.capital-f.loan;
function accounts(e){const f=e.finance,b=f.bank;return {cashPartition:b.reserve+f.service+sum(ids.map(i=>f.firms[i].cash))+(e.society?.cash??0)-e.treasury,bankBalance:b.reserve+sum(Object.values(b.loans))-depositsTotal(e)-b.equity,bankEquity:b.equity-(b.initialEquity+b.interest-b.loss),loan:sum(ids.map(i=>f.firms[i].loan-b.loans[i])),loanFlow:b.issued-b.repaid-b.loss-sum(Object.values(b.loans)),depositFlow:b.depositIn-b.depositOut-sum(Object.values(b.deposits)),firmEquity:ids.map(i=>{const q=f.firms[i];return book(q,firmDeposit(e,i))-(q.initialEquity+q.revenue-q.wages-q.depreciation-q.interest-intermediateCost(e,i)+q.forgiven-(e.civil?.dividends[i]??0)-(e.civil?.utilityPayments?.[i]??0));}),capital:sum(ids.map(i=>f.firms[i].capital))-Math.round(e.toolKg*1000),wage:sum(ids.map(i=>f.firms[i].wages))-e.counts.wagePaid,fees:f.fees-e.counts.fees,service:f.service-f.fees-sum(ids.map(i=>f.firms[i].investment))-(e.city?.initialBudget??0)+(e.city?.spent??0)-sum(Object.values(e.civil?.utilityPayments??{}))};}
function event(e,kind,fields={}){const a=e.finance.events;a.push({minute:e.life.revision,kind,...fields});if(a.length>240)a.shift();}
export function validate(e){
 checkEconomy(e);const f=e.finance,b=f?.bank;
 check(f?.schema===SCHEMA&&['normal','failure','default'].includes(f.mode)&&b&&bankKeys.every(k=>int(b[k]))&&int(b.initialEquity)&&int(f.service)&&int(f.fees)&&Array.isArray(f.events)&&f.events.length<=240&&Array.isArray(f.history)&&f.history.length<=2160,'STATE');
 for(const id of ids){const q=f.firms[id];check(q?.id===id&&['active','closed'].includes(q.status)&&firmKeys.every(k=>int(q[k]))&&int(b.loans[id])&&q.loan===b.loans[id]&&q.originated===q.repaid+q.loan+q.forgiven&&q.capital===(id==='A'?1000:0)+q.investment-q.depreciation&&(q.status!=='closed'||q.loan===0),'FIRM');}
 check(Object.keys(b.loans).sort().join(',')==='A,B','LOANS');
 const people=e.life.people.map(p=>p.id),personIds=new Set(people);check(Object.keys(b.deposits).length===people.length&&people.every(id=>int(b.deposits[id])),'DEPOSITS');
 check(Object.keys(f.jobs).every(id=>personIds.has(id)&&ids.includes(f.jobs[id].firm)&&int(f.jobs[id].lastPaid)&&f.jobs[id].lastPaid<e.life.revision&&typeof f.jobs[id].active==='boolean'&&(!f.jobs[id].active||f.firms[f.jobs[id].firm].status==='active')),'JOBS');
 check(ids.every(i=>f.firms[i].hired>=f.firms[i].terminated&&f.firms[i].hired-f.firms[i].terminated===Object.values(f.jobs).filter(j=>j.active&&j.firm===i).length),'CONTRACTS');
 validateDepositCredit(e);const a=accounts(e);check(Object.values(a).flat().every(x=>x===0),'BALANCE');return e;
}
export function createIndustry(n=100,mode='normal'){
 check(['normal','failure','default'].includes(mode),'MODE');const e=createEconomy(n,mode==='normal'?'normal':'failure');
 const a=mode==='default'?200:20000,b=20000,reserve=e.treasury-a-b;
 e.finance={schema:SCHEMA,mode,source:'synthetic cash-backed bank; no money creation; two firms, fixed illustrative wage and rates',firms:{A:firm('A',a,1000),B:firm('B',b,0)},bank:{reserve,equity:reserve,initialEquity:reserve,loans:{A:0,B:0},deposits:Object.fromEntries(e.life.people.map(p=>[p.id,0])),interest:0,loss:0,issued:0,repaid:0,depositIn:0,depositOut:0,denied:0},service:0,fees:0,jobs:{},events:[],history:[]};return validate(e);
}
function deposit(e,id,amount){const b=e.finance.bank;if(!int(amount)||amount===0||e.wallets[id]<amount)return false;e.wallets[id]-=amount;e.treasury+=amount;b.reserve+=amount;b.deposits[id]+=amount;b.depositIn+=amount;return true;}
function withdraw(e,id,amount){const b=e.finance.bank;if(!int(amount)||amount===0||b.deposits[id]<amount||b.reserve<amount)return false;b.deposits[id]-=amount;b.reserve-=amount;e.treasury-=amount;e.wallets[id]+=amount;b.depositOut+=amount;return true;}
function lend(e,id,amount){const f=e.finance,q=f.firms[id],b=f.bank;if(e.h09&&!creditAllowed(e,id,amount)){b.denied++;recordCredit(e,false,amount);return false;}if(e.h09?.bankModel==='deposit'?!depositLoanAllowed(e,id,amount):(!int(amount)||amount===0||q.status!=='active'||q.loan!==0||b.reserve<amount+sum(Object.values(b.deposits)))){b.denied++;if(e.h09)recordCredit(e,false,amount);return false;}if(e.h09?.bankModel==='deposit')originateDeposit(e,id,amount);else{b.reserve-=amount;q.cash+=amount;}b.loans[id]+=amount;b.issued+=amount;q.loan+=amount;q.originated+=amount;event(e,'loan',{firm:id,amount});if(e.h09)recordCredit(e,true,amount);return true;}
function terminate(e,id){const j=e.finance.jobs[id];if(j?.active){j.active=false;e.finance.firms[j.firm].terminated++;}}
function serviceLoan(e,id){
 const f=e.finance,q=f.firms[id],b=f.bank;if(!q.loan||q.status!=='active')return;
 const principal=f.mode==='default'&&id==='A'?q.loan:Math.min(1000,q.loan),interest=Math.ceil(q.loan/1000),due=principal+interest;
 const payment=Math.min(q.cash+firmDeposit(e,id),due),interestPaid=Math.min(payment,interest),principalPaid=payment-interestPaid;
 const fromDeposit=payFromDeposit(e,id,interestPaid,principalPaid),cashPayment=payment-fromDeposit;q.cash-=cashPayment;b.reserve+=cashPayment;q.interest+=interestPaid;b.interest+=interestPaid;b.equity+=interestPaid;q.loan-=principalPaid;b.loans[id]-=principalPaid;q.repaid+=principalPaid;b.repaid+=principalPaid;
 event(e,'repay',{firm:id,principal:principalPaid,interest:interestPaid});
 if(payment<due){const loss=q.loan;check(b.equity>=loss,'BANK_INSOLVENT');q.loan=0;b.loans[id]=0;q.forgiven+=loss;b.loss+=loss;b.equity-=loss;q.status='closed';for(const [person,j] of Object.entries(f.jobs))if(j.firm===id)terminate(e,person);e.labor[id==='A'?0:1]=0;event(e,'default',{firm:id,loss,unpaidInterest:interest-interestPaid});}
}
const adapter={
 active:(e,id)=>e.finance.firms[id].status==='active',
 before(e){const f=e.finance,b=f.bank,m=e.life.revision,alive=new Set(e.life.cognition.people.filter(p=>p.alive).map(p=>p.id));for(const [id,j] of Object.entries(f.jobs))if(j.active&&(!alive.has(id)||m-j.lastPaid>=60||f.firms[j.firm].status!=='active'))terminate(e,id);
  if(m===0){for(const id of Object.keys(e.wallets))deposit(e,id,50);for(const id of ids)lend(e,id,f.mode==='default'&&id==='A'?5000:10000);}
  if(m>0&&m%120===0)for(const id of ids)serviceLoan(e,id);
  if(e.h09&&m>0&&m%60===0)for(const id of ids){const amount=creditRequest(e,id);if(amount>0)lend(e,id,amount);}
  if(m>0&&m%60===0)for(const id of alive){if(e.wallets[id]<20)withdraw(e,id,Math.min(20,b.deposits[id]));else if(e.wallets[id]>300)deposit(e,id,20);}
  if(e.h09?.bankModel==='deposit'&&m%60===0)for(const id of ids){const q=f.firms[id];drawFirmCash(e,id,Math.min(2000,Math.max(0,20000-q.cash)));}
  f.minuteJobs={A:0,B:0};
 },
 wage(e,q,p,site){const f=e.finance,id=site.id,firm=f.firms[id],wage=e.h09?wageQuote(e,id):2;firm.requests++;
  if(firm.status!=='active'||firm.cash<wage||f.minuteJobs[id]>=8){firm.rejected++;return 0;}
  const j=f.jobs[p.id];if(j?.active&&j.firm!==id)terminate(e,p.id);
  if(!f.jobs[p.id]?.active){firm.hired++;f.jobs[p.id]={firm:id,active:true,lastPaid:e.life.revision};}
  f.jobs[p.id].lastPaid=e.life.revision;firm.cash-=wage;firm.wages+=wage;f.minuteJobs[id]++;return wage;
 },
 // Heterogeneous, bounded willingness to pay; default H02 still uses cheapest available food.
 choose(e,p,m,available){const preference=Array.from(p.id).reduce((a,c)=>a+c.charCodeAt(0),0)%4===0?2:0;return [...available].sort((a,b)=>(m.price[a]-(a==='animal'?preference:0))-(m.price[b]-(b==='animal'?preference:0))||(a<b?-1:1))[0];},
 sale(e,kind,price,fee){const f=e.finance,q=f.firms[kind==='grain'?'A':'B'];q.cash+=price;q.revenue+=price;f.service+=fee;f.fees+=fee;},
 invest(e,amount){const f=e.finance,q=f.firms.A;if(q.status!=='active'||q.cash<amount)return false;q.cash-=amount;q.investment+=amount;q.capital+=amount;f.service+=amount;event(e,'investment',{firm:'A',amount});return true;},
 after(e,previous){const f=e.finance,b=f.bank,q=f.firms.A,wear=Math.round((e.scrapKg-previous.scrapKg+(e.civil?.recycledKg??0)-(previous.civil?.recycledKg??0))*1000);if(wear){check(wear>0&&q.capital>=wear,'DEPRECIATION');q.capital-=wear;q.depreciation+=wear;}
  for(const id of Object.keys(e.wallets))if(!Object.hasOwn(b.deposits,id))b.deposits[id]=0;
  const alive=new Set(e.life.cognition.people.filter(p=>p.alive).map(p=>p.id));for(const [id,j] of Object.entries(f.jobs))if(j.active&&!alive.has(id))terminate(e,id);
  delete f.minuteJobs;
 }
};
export function advanceIndustry(previous,extension=null){validate(previous);if(previous.city&&!extension)throw Error('H03_CITY_ADAPTER_REQUIRED');const combined=extension?{...adapter,active:(e,id)=>adapter.active(e,id)&&extension.power(e,id),before(e){adapter.before(e);extension.before(e);},wage(e,q,p,s){return extension.commute(e,q,p,s)?adapter.wage(e,q,p,s):0;},access:extension.access,move:extension.move,freight:extension.freight,returns:extension.returns,yieldFactor:extension.yieldFactor,preProduction:extension.preProduction,after(e,prev){adapter.after(e,prev);extension.after(e,prev);}}:adapter;const e=advanceEconomy(previous,combined);if(e.life.revision%(e.life.historyStride??60)===0){e.finance.history.push(metrics(e));if(e.finance.history.length>2160)e.finance.history.shift();}return validate(e);}
export function metrics(e){
 const f=e.finance,b=f.bank,p=economyMetrics(e),alive=new Set(e.life.cognition.people.filter(x=>x.alive).map(x=>x.id)),wealth=e.life.people.filter(x=>alive.has(x.id)).map(x=>e.wallets[x.id]+b.deposits[x.id]).sort((a,b)=>a-b),n=wealth.length,total=sum(wealth);
 const working=e.life.people.filter(x=>alive.has(x.id)&&x.ageDays>=6570).length,employed=Object.values(f.jobs).filter(x=>x.active).length;
 return {minute:p.minute,population:p.population,harvestKgC:p.harvestKgC,consumedKgC:p.producedConsumedKgC,trades:p.trades,productionValue:sum(ids.map(i=>f.firms[i].revenue+f.firms[i].investment)),wageIncome:p.wagePaid,priceIndex:sum(p.prices.flatMap(x=>[x.grain,x.animal]))/6*100,eligibleAdults:working,activeContracts:employed,noActiveContract:working-employed,wealthGini:n&&total?sum(wealth.map((v,i)=>(2*(i+1)-n-1)*v))/(n*total):null,bank:{reserve:b.reserve,deposits:sum(Object.values(b.deposits)),loans:sum(Object.values(b.loans)),equity:b.equity,interest:b.interest,loss:b.loss,issued:b.issued,repaid:b.repaid,depositIn:b.depositIn,depositOut:b.depositOut},firms:ids.map(i=>{const q=f.firms[i];return {...q,profit:q.revenue-q.wages-q.depreciation-q.interest-intermediateCost(e,i),equity:book(q,firmDeposit(e,i))};}),service:f.service,physicalResidual:p.residual,financialResidual:accounts(e)};
}
export function save(e){return JSON.stringify(validate(e));}
export function load(raw){check(typeof raw==='string'&&raw.length<30000000,'SAVE');return validate(JSON.parse(raw));}
export function probeBank(e){const c=structuredClone(validate(e)),id=c.life.people[0].id,initial=JSON.stringify(c),badDeposit=deposit(c,id,c.wallets[id]+1),badWithdraw=withdraw(c,id,c.finance.bank.deposits[id]+1);check(initial===JSON.stringify(c),'REJECT_MUTATION');const denied=lend(c,'A',c.finance.bank.reserve+1);validate(c);return {badDeposit,badWithdraw,denied,financialResidual:accounts(c)};}

// Adversarial isolated fixture: exhaust firm A liquid assets by an explicit shareholder cash transfer, not a normal dividend rule. Original state unchanged. Real loan settlement and bank loss path tested.
export function probeDepositDefault(previous){const e=structuredClone(validate(previous));check(e.h09?.bankModel==='deposit'&&e.finance.firms.A.loan>0,'DEFAULT_FIXTURE');const q=e.finance.firms.A,b=e.finance.bank,id=e.life.people[0].id;drawFirmCash(e,'A',firmDeposit(e,'A'));check(firmDeposit(e,'A')===0,'FIXTURE_LIQUIDITY');const amount=q.cash,loss=q.loan,eq=b.equity;q.cash=0;e.treasury-=amount;e.wallets[id]+=amount;e.civil.dividends.A+=amount;validate(e);serviceLoan(e,'A');validate(e);return {e,amount,loss,eq};}
