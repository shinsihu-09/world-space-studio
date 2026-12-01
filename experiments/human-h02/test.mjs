import test from 'node:test';import assert from 'node:assert/strict';
import {createEconomy,advanceEconomy,metrics,save,load,probeTrade,LOT} from './economy.mjs';
const run=(x,n)=>{for(let i=0;i<n;i++)x=advanceEconomy(x);return x;};
test('100 people actual six-hour production, reproduction, market and stress',()=>{
 const seed=createEconomy(),initial=save(seed),start=performance.now(),normal=run(seed,360),ms=performance.now()-start,m=metrics(normal);
 assert.equal(save(seed),initial);assert.equal(normal.life.revision,360);const beforeHarvest=run(createEconomy(100),60);assert.equal(beforeHarvest.counts.harvests,0);const first=advanceEconomy(beforeHarvest);assert.equal(first.counts.harvests,1);assert.equal(first.life.revision,61);assert.ok(m.harvests>=2);assert.ok(m.sown>=2);assert.ok(m.reseedKgC>0);assert.ok(m.producedConsumedKgC>0);assert.ok(m.trades>0&&m.workMinutes>0&&m.wagePaid>0&&m.fees>0);assert.ok(m.animalKgC>0&&m.transportKgC>0&&m.toolMadeKg>0&&m.returnedM3>0);assert.ok(new Set(normal.history.map(x=>JSON.stringify(x.prices))).size>1);assert.ok(Object.values(m.residual).every(x=>Math.abs(x)<=1e-9));assert.deepEqual(advanceEconomy(load(save(normal))),advanceEconomy(normal));
 const failure=run(createEconomy(100,'failure'),360),blocked=run(createEconomy(100,'blocked'),360),f=metrics(failure),b=metrics(blocked);
 assert.ok(f.harvestKgC<m.harvestKgC);assert.ok(f.producedConsumedKgC<m.producedConsumedKgC);assert.ok(b.blockedTransport>0);assert.ok(b.transportKgC<m.transportKgC);assert.ok(b.rejectedStock>=0);for(const x of [f,b])assert.ok(Object.values(x.residual).every(x=>Math.abs(x)<=1e-9));
 const corrupt=JSON.parse(save(normal));corrupt.wallets.H1++;assert.throws(()=>load(JSON.stringify(corrupt)),/BALANCE_currency/);const bad=JSON.parse(save(normal));bad.seed=-1;assert.throws(()=>load(JSON.stringify(bad)),/STOCK/);console.log('H02_RESULT',JSON.stringify({ms,normal:m,failure:f,blocked:b,history:normal.history.map(x=>({minute:x.minute,harvests:x.harvests,consumed:x.producedConsumedKgC,price:x.prices}))}));
});
test('budget, stock, fee and substitute transaction probes',()=>{
 const e=createEconomy(10);
 for(const args of [{cash:0,stock:LOT},{cash:100,stock:0}]){const p=probeTrade(e,args);assert.equal(p.result.accepted,false);assert.deepEqual(p.before,p.after);}
 const p=probeTrade(e,{cash:100,animalStock:LOT});assert.equal(p.result.accepted,true);assert.equal(p.trade.kind,'animal');assert.equal(p.before.wallet-p.after.wallet,p.trade.price+p.trade.fee);assert.equal(p.after.treasury-p.before.treasury,p.trade.price+p.trade.fee);assert.equal(p.after.stock.animal,0);
 assert.deepEqual(run(createEconomy(10),120),run(createEconomy(10),120));
});
