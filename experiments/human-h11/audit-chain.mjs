// Independent read-only audit. Does not import the simulation engine or replay missing historical states.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const DAY=1440,SEG=15*DAY,GOAL=90*DAY;
const hash=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const nonnegative=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const near=(x,y,t=1e-9)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=t,`balance ${x} != ${y}`);
const leaves=o=>typeof o==='number'?[o]:Array.isArray(o)?o.flatMap(leaves):o&&typeof o==='object'?Object.values(o).flatMap(leaves):[NaN];
function sum(a){let s=0,c=0;for(const x of a){assert.ok(Number.isFinite(x));const t=s+x;c+=Math.abs(s)>=Math.abs(x)?(s-t)+x:(x-t)+s;s=t;}return s+c;}
function verifyState(q){
 const e=JSON.parse(q.raw),l=e.life,r=q.records.at(-1),p=l.people,c=l.cognition.people;
 assert.equal(l.revision,r.minute);assert.equal(l.initial.population,q.identity.n);
 assert.equal(BigInt(l.cognition.tick)-BigInt(l.startTick),BigInt(r.minute)*60000000n);
 assert.equal(p.length,q.identity.n+l.counts.births);assert.equal(c.length,p.length);
 const ids=new Set(p.map(x=>x.id)),cids=new Set(c.map(x=>x.id));assert.equal(ids.size,p.length);assert.equal(cids.size,p.length);assert.ok([...ids].every(x=>cids.has(x)));assert.ok(c.every(x=>typeof x.alive==='boolean'));
 assert.equal(c.filter(x=>x.alive).length,r.population);assert.equal(c.filter(x=>!x.alive).length,r.deaths);assert.equal(l.counts.births,r.births);assert.equal(l.counts.deaths,r.deaths);
 assert.equal(e.h10.scenario,'outage');assert.equal(e.h10.allocation.mode,'crossReserve');assert.equal(e.h11.mode,'adaptive');assert.ok(e.h11Trade&&!l.cognition.h11Cohort);
 const food=[...l.sites,...p].map(x=>x.foodKgC).concat(l.consumed.foodKgC),water=[...l.sites,...p].map(x=>x.waterM3).concat(l.consumed.waterM3),carbon=food.concat(['soil','seed','crop','grainWarehouse','animalWarehouse','feed','animal'].map(k=>e[k]),e.civil.pollutionKgC);
 assert.ok([...carbon,...water].every(nonnegative));
 const C=sum(carbon),W=sum(water),lifeFood=sum(food.concat(-l.initial.foodKgC,-l.marketBoundary.inKgC,l.marketBoundary.outKgC)),lifeWater=sum(water.concat(-l.initial.waterM3));near(lifeFood,0,1e-10);near(lifeWater,0,1e-10);
 const phys={C:C-e.initial.C,N:C*.05-e.initial.N,P:C*.005-e.initial.P,water:W-e.initial.water,material:sum([e.rawKg,e.toolKg,e.scrapKg])-e.initial.material,energy:sum([e.energyJ,e.dissipatedJ])-e.initial.energy,currency:sum([e.treasury,...Object.values(e.wallets)])-e.initial.currency};
 for(const [k,v] of Object.entries(phys)){near(v,0);near(v,r.residual.physical[k]);}assert.equal(phys.currency,0);
 assert.deepEqual(l.sites.map(s=>({id:s.id,foodKgC:s.foodKgC,waterM3:s.waterM3})),r.stocks);for(let i=0;i<2;i++)near(sum(Object.values(e.markets[i].stock)),l.sites[i].foodKgC);
 assert.deepEqual(e.h10.trips.freight,r.freight);assert.equal(e.h11.completed,r.policy.completed);assert.equal(e.h11.failed,r.policy.failed);
 return {lifeFood,lifeWater,physical:phys};
}
export function audit(segments,identity,{requireFull=false}={}){
 assert.ok(segments.length>=1&&segments.length<=6);assert.ok(/^[a-f0-9]{40}$/.test(identity.source)&&/^\d+$/.test(identity.run));assert.equal(identity.n,1000);assert.equal(identity.scenario,'outage-adaptive-cargo-individual-v1');
 let prior=[],head=null,elapsedMs=0,final=null;const details=[];let maxima={C:0,water:0};
 for(const [i,{q,segment,log}] of segments.entries()){
  assert.equal(q.schema,'ws-h11-chain-v1');assert.deepEqual(q.identity,identity);assert.deepEqual(segment.identity,identity);const start=i*SEG,end=start+SEG;assert.equal(segment.start,start);assert.equal(segment.end,end);assert.equal(segment.records,end/DAY+1);assert.equal(q.records.length,segment.records);assert.deepEqual(q.records.slice(0,prior.length),prior);
  let previous=null,prev=null;for(const [j,r] of q.records.entries()){
   const {head:h,...entry}=r;assert.equal(r.minute,j*DAY);assert.ok(hex(r.stateHash)&&hex(h));assert.equal(r.previous,previous);assert.equal(h,hash(JSON.stringify([identity,entry])));assert.ok([r.population,r.births,r.deaths,...Object.values(r.freight),...Object.values(r.policy)].every(integer));assert.equal(r.population,identity.n+r.births-r.deaths);assert.ok(leaves(r.residual).every(x=>Number.isFinite(x)&&Math.abs(x)<=1e-9));assert.equal(r.residual.population,0);assert.equal(r.residual.physical.currency,0);assert.equal(r.freight.attempts,r.freight.passed+r.freight.closed+r.freight.congestion);assert.ok(r.stocks.length===2&&r.stocks.every(s=>nonnegative(s.foodKgC)&&nonnegative(s.waterM3)));
   if(prev){for(const k of ['births','deaths'])assert.ok(r[k]>=prev[k]);for(const k of Object.keys(r.freight))assert.ok(r.freight[k]>=prev.freight[k]);for(const k of Object.keys(r.policy))assert.ok(r.policy[k]>=prev.policy[k]);}else{assert.equal(r.births,0);assert.equal(r.deaths,0);}
   previous=h;prev=r;maxima.C=Math.max(maxima.C,Math.abs(r.residual.physical.C));maxima.water=Math.max(maxima.water,Math.abs(r.residual.physical.water));
  }
  assert.equal(q.head,previous);assert.equal(segment.head,q.head);assert.equal(hash(q.raw),q.records.at(-1).stateHash);assert.ok(nonnegative(segment.elapsedMs));
  const rows=log.split(/\r?\n/).filter(x=>x.startsWith('H11_CHAIN_DAY ')).map(x=>JSON.parse(x.slice('H11_CHAIN_DAY '.length)));assert.equal(rows.length,15);for(const [j,r] of rows.entries()){const {elapsedMs:t,rss,...entry}=r;assert.ok(nonnegative(t)&&integer(rss)&&rss>0&&t<=segment.elapsedMs);if(j)assert.ok(t>=rows[j-1].elapsedMs);assert.deepEqual(entry,q.records[start/DAY+j+1]);}
  const passes=log.split(/\r?\n/).filter(x=>x.startsWith('H11_CHAIN_PASS '));assert.equal(passes.length,1);assert.deepEqual(JSON.parse(passes[0].slice('H11_CHAIN_PASS '.length)),segment);
  const goal=log.split(/\r?\n/).filter(x=>x.startsWith('H11_90DAY_PASS '));assert.equal(goal.length,end===GOAL?1:0);if(goal.length)assert.deepEqual(JSON.parse(goal[0].slice('H11_90DAY_PASS '.length)),{minute:GOAL,population:q.records.at(-1).population,head:q.head,records:91});
  const independent=verifyState(q);details.push({start,end,head:q.head,stateHash:q.records.at(-1).stateHash,population:q.records.at(-1).population,independent});prior=q.records;head=q.head;elapsedMs+=segment.elapsedMs;final=q.records.at(-1);
 }
 if(requireFull)assert.equal(final.minute,GOAL,'90-day evidence incomplete');
 return {identity,days:final.minute/DAY,records:prior.length,head,population:final.population,births:final.births,deaths:final.deaths,maxima,elapsedMs,complete:final.minute===GOAL,segments:details};
}
export function readSegment(dir){return {q:JSON.parse(fs.readFileSync(path.join(dir,'checkpoint.json'),'utf8')),segment:JSON.parse(fs.readFileSync(path.join(dir,'segment.json'),'utf8')),log:fs.readFileSync(path.join(dir,'run.log'),'utf8')};}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){const [source,run,...args]=process.argv.slice(2);const requireFull=args.includes('--require-full'),dirs=args.filter(x=>x!=='--require-full');const result=audit(dirs.map(readSegment),{source,run,n:1000,scenario:'outage-adaptive-cargo-individual-v1'},{requireFull});console.log('H11_INDEPENDENT_AUDIT',JSON.stringify(result));}
