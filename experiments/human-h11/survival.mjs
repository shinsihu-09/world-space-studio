// Descriptive audit only; no assets, permissions or agent state changed.
const sum=a=>a.reduce((x,y)=>x+y,0),mean=a=>a.length?sum(a)/a.length:null,causes=['energy','water','rest','combined'];
export function survival(e){
 const byId=new Map(e.life.cognition.people.map(p=>[p.id,p])),rows=[];
 for(const site of e.life.sites){const all=e.life.people.filter(p=>p.cellId===site.id),alive=all.filter(p=>byId.get(p.id).alive),dead=all.filter(p=>!byId.get(p.id).alive),hs=alive.map(p=>byId.get(p.id).h07);
 const deaths=Object.fromEntries(causes.map(k=>[k,dead.filter(p=>byId.get(p.id).h07.deathCause===k).length]));
 const market=e.markets.find(m=>m.id===site.id),bank=e.finance.bank;
 rows.push({region:site.id,alive:alive.length,dead:dead.length,deaths,unknownDeath:dead.length-sum(Object.values(deaths)),cashless:alive.filter(p=>e.wallets[p.id]===0).length,noLiquidFunds:alive.filter(p=>e.wallets[p.id]+(bank.deposits[p.id]??0)===0).length,cash:sum(alive.map(p=>e.wallets[p.id])),deposits:sum(alive.map(p=>bank.deposits[p.id]??0)),energyDeficitKcal:mean(hs.map(h=>h.energy.deficit)),waterDeficitL:mean(hs.map(h=>h.water.deficit)),restDebtMin:mean(hs.map(h=>h.rest.deficit)),meanHealth:mean(alive.map(p=>byId.get(p.id).health)),marketFoodKgC:site.foodKgC,siteWaterM3:site.waterM3,prices:{...market.price},intakeKcal:sum(hs.map(h=>h.energy.intake)),spentKcal:sum(hs.map(h=>h.energy.spent))});
 }
 if(sum(rows.map(r=>r.dead))!==e.life.counts.deaths||sum(rows.map(r=>r.alive))!==e.life.initial.population+e.life.counts.births-e.life.counts.deaths)throw Error('H11_SURVIVAL_BALANCE');
 return {minute:e.life.revision,regions:rows};
}
