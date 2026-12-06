// Independent read-only evidence auditor. No engine imports. Not a replay or empirical validation.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha=s=>createHash('sha256').update(s).digest('hex');
const read=(d,f)=>fs.readFileSync(path.join(d,f),'utf8');
const sum=a=>a.reduce((x,y)=>x+y,0), eq=(a,b)=>assert.deepEqual(a,b), ok=(v,m)=>assert.ok(v,m);
const int=v=>Number.isSafeInteger(v)&&v>=0;
const close=(a,b)=>ok(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9,'numeric mismatch');
const seeds=[1,17,97],envs=['normal','soil-stress'],policies=['fixed','adaptive'];
function balances(v){if(typeof v==='number')ok(Number.isFinite(v)&&Math.abs(v)<=1e-9,'ledger residual');else {ok(v&&typeof v==='object'&&Object.keys(v).length>0,'empty ledger');for(const x of Object.values(v))balances(x);}}
function rowsCheck(rows,id,interval){
 eq(rows.length,(id.minutes??id.days*1440)/interval+1);let prior;
 for(let i=0;i<rows.length;i++) {const r=rows[i];eq(r.minute,i*interval);ok([r.population,r.births,r.deaths].every(int),'population counts');eq(r.population,id.n+r.births-r.deaths);ok(/^[a-f0-9]{64}$/.test(r.stateHash),'state hash');eq(Object.keys(r.residual).sort(),['city','civil','finance','government','physical','population']);balances(r.residual);eq(r.regions.map(x=>x.region),['A','B']);eq(sum(r.regions.map(x=>x.alive)),r.population);eq(sum(r.regions.map(x=>x.dead)),r.deaths);ok(r.regions.every(x=>[x.alive,x.dead,x.cashless,x.noLiquidFunds].every(int)&&x.cashless<=x.alive&&x.noLiquidFunds<=x.cashless),'regional counts');if(prior)ok(r.births>=prior.births&&r.deaths>=prior.deaths&&r.harvestKgC>=prior.harvestKgC&&r.policy.completed>=prior.policy.completed&&r.policy.failed>=prior.policy.failed,'cumulative regression');prior=r;}
 eq(rows[0].stateHash,id.openingHash);eq(rows[0].population,id.n);eq(rows[0].births,0);eq(rows[0].deaths,0);
}
function rawCheck(raw,r,id){
 eq(sha(raw),r.stateHash);const e=JSON.parse(raw),l=e.life;eq(l.revision,r.minute);eq(l.initial.population,id.n);eq(e.h11.mode,id.policy);eq(l.counts.births,r.births);eq(l.counts.deaths,r.deaths);const people=new Map(l.cognition.people.map(p=>[p.id,p]));eq(people.size,l.people.length);eq(new Set(l.people.map(p=>p.id)).size,people.size);eq([...people.values()].filter(p=>p.alive).length,r.population);eq(l.people.length,id.n+r.births);eq(e.counts.harvestKgC,r.harvestKgC);eq(e.soil,r.soilKgC);eq(e.civil.pollutionKgC,r.pollutionKgC);eq(e.civil.cleanedKgC,r.cleanedKgC);eq(e.h11.completed,r.policy.completed);eq(e.h11.failed,r.policy.failed);eq(e.h10.trips.freight,r.freight);
 for(const reg of r.regions){const local=l.people.filter(p=>p.cellId===reg.region),live=local.filter(p=>people.get(p.id).alive),dead=local.filter(p=>!people.get(p.id).alive);eq(live.length,reg.alive);eq(dead.length,reg.dead);eq(live.filter(p=>e.wallets[p.id]===0).length,reg.cashless);eq(live.filter(p=>e.wallets[p.id]+(e.finance.bank.deposits[p.id]??0)===0).length,reg.noLiquidFunds);eq(sum(live.map(p=>e.wallets[p.id])),reg.cash);eq(sum(live.map(p=>e.finance.bank.deposits[p.id]??0)),reg.deposits);const site=l.sites.find(s=>s.id===reg.region),market=e.markets.find(m=>m.id===reg.region);eq(site.foodKgC,reg.marketFoodKgC);close(site.foodKgC,sum(Object.values(market.stock)));eq(site.waterM3,reg.siteWaterM3);eq(market.price,reg.prices);for(const [k,v] of Object.entries(reg.deaths))eq(dead.filter(p=>people.get(p.id).h07.deathCause===k).length,v);eq(reg.unknownDeath,dead.length-sum(Object.values(reg.deaths)));}
 eq(e.h11.reviews,e.h11.authorized+e.h11.blocked);eq(e.h11.proposed,e.h11.completed+e.h11.failed);eq(e.h11.completed,e.society.counts.projects);return e;
}
function audit(dir,mode,source){
 let id,rows,result,interval;
 if(mode==='legacy'){
  const logs=read(dir,'run.log').split(/\r?\n/);const daily=logs.filter(s=>s.startsWith('H11_CF_DAY ')).map(s=>JSON.parse(s.slice(11)));const passes=logs.filter(s=>s.startsWith('H11_CF_PASS '));eq(passes.length,1);result=JSON.parse(passes[0].slice(12));id=result.identity;eq(id.days,15);eq(id.n,100);interval=1440;rows=daily.map(({identity,elapsedMs,...r})=>{eq(identity,id);return r;});
 }else{
  const chain=JSON.parse(read(dir,'chain.json'));result=JSON.parse(read(dir,'result.json'));id=chain.identity;eq(result.identity,id);eq(id.schema,'ws-h11-long-cf-v1');eq(id.n,mode==='smoke'?10:100);eq(id.minutes,mode==='smoke'?120:129600);interval=mode==='smoke'?60:1440;rows=chain.records;eq(result.records,rows.length);let head=null;for(const row of rows){const {head:claimed,...entry}=row;eq(entry.previous,head);head=sha(JSON.stringify([id,entry]));eq(head,claimed);}eq(head,chain.head);eq(head,result.head);
 }
 eq(id.source,source);ok(seeds.includes(id.seed)&&envs.includes(id.environment)&&policies.includes(id.policy),'condition identity');rowsCheck(rows,id,interval);const opening=rawCheck(read(dir,'opening.json'),rows[0],id),final=rawCheck(read(dir,'checkpoint.json'),rows.at(-1),id);eq(result.minute,rows.at(-1).minute);eq(result.population,rows.at(-1).population);if(mode==='long'){for(let d=15;d<=90;d+=15)rawCheck(read(dir,`day-${d}.json`),rows[d],id);}
 return {id,rows,opening,final,rawCheckpoints:mode==='long'?7:2};
}
function openingPair(items,mode){
 const keys=new Map(items.map(x=>[[x.id.seed,x.id.environment,x.id.policy].join('/'),x]));const ss=mode==='smoke'?[1]:seeds;eq(items.length,ss.length*4);eq(keys.size,items.length);let reference;
 for(const seed of ss){const base=keys.get(`${seed}/normal/fixed`).opening;const traits=e=>e.life.cognition.people.map(p=>[p.id,p.h07.trait]);const sorted=e=>traits(e).map(x=>JSON.stringify(x[1])).sort();if(reference)eq(sorted(base),sorted(reference));else reference=base;
 for(const env of envs)for(const pol of policies){const e=keys.get(`${seed}/${env}/${pol}`).opening;eq(traits(e),traits(base));eq(e.life,base.life);eq(e.initial,base.initial);eq(e.wallets,base.wallets);eq(e.markets,base.markets);eq(e.finance,base.finance);eq(e.city,base.city);eq(e.society,base.society);eq(e.soil,base.soil*(env==='normal'?1:.75));eq(e.civil.pollutionKgC,base.civil.pollutionKgC+(env==='normal'?0:base.soil*.25));eq(e.civil.pollutedKgC,base.civil.pollutedKgC+(env==='normal'?0:base.soil*.25));}
 }
}
export function auditSet(mode,source,dirs){ok(['legacy','smoke','long'].includes(mode),'mode');const items=dirs.map(d=>audit(d,mode,source));openingPair(items,mode);const arms=items.map(({id,rows})=>({seed:id.seed,environment:id.environment,policy:id.policy,days:rows.at(-1).minute/1440,population:rows.at(-1).population,births:rows.at(-1).births,deaths:rows.at(-1).deaths,harvestKgC:rows.at(-1).harvestKgC,projects:rows.at(-1).policy.completed,failed:rows.at(-1).policy.failed,regions:rows.at(-1).regions.map(r=>({region:r.region,alive:r.alive,dead:r.dead,noLiquidFunds:r.noLiquidFunds})),populationDays:mode==='smoke'?null:sum(rows.slice(1).map((r,i)=>(r.population+rows[i].population)/2)),firstDayBelow50:rows.find(r=>r.population<id.n/2)?.minute/1440||null})).sort((a,b)=>a.seed-b.seed||a.environment.localeCompare(b.environment)||a.policy.localeCompare(b.policy));return {mode,source,arms,verifiedDailyRows:sum(items.map(x=>x.rows.length)),rawCheckpoints:sum(items.map(x=>x.rawCheckpoints)),primarySteps:sum(items.map(x=>x.rows.at(-1).minute)),maxAbsResidual:Math.max(...items.flatMap(x=>x.rows.map(r=>Math.max(...Object.values(r.residual.physical).map(Math.abs)))))};}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(new URL(import.meta.url).pathname)){const [mode,source,...dirs]=process.argv.slice(2);console.log(JSON.stringify(auditSet(mode,source,dirs),null,2));}
