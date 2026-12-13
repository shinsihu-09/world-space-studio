import assert from 'node:assert/strict';import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';import os from 'node:os';
import * as A from '../../b007/experiments/mvp15-p05-parallel/population.mjs';
import {opening,validate,step,summary,person,save,restore} from './hierarchy.mjs';
import {expand,scalar,compareState} from './scalar-oracle.mjs';
const out='p06-hierarchy-evidence';mkdirSync(out,{recursive:true});
const mode=process.argv[2],n=Number(process.env.N??1000),ticks=Number(process.env.TICKS??240),seed=Number(process.env.SEED??1),start=performance.now();
const num=p=>{try{const x=readFileSync(p,'utf8').trim();return /^\d+$/.test(x)?Number(x):Infinity}catch{return Infinity}};
const cg=num('/sys/fs/cgroup/memory.max'),used=num('/sys/fs/cgroup/memory.current'),cap=Math.min(2**31,Math.floor(.7*os.freemem()),Number.isFinite(cg)&&Number.isFinite(used)?Math.floor(.7*(cg-used)):Infinity);
let peak=0;function guard(){peak=Math.max(peak,process.memoryUsage().rss);assert(peak<Math.min(cap,1.5*2**30)&&process.resourceUsage().maxRSS*1024<cap);assert(performance.now()-start<115000)}
function make(n,seed){const chunk=Math.max(10,Math.ceil(n/10000));const b=A.opening(n,chunk,seed);const e=[{tick:2,kind:'focus',id:Math.min(2,n-1)},{tick:5,kind:'release',id:Math.min(2,n-1)},{tick:6,kind:'shock',region:1,risk:900},{tick:9,kind:'birth',region:2},{tick:12,kind:'shock',region:1,risk:0}];return opening(b,e)}
const accum=()=>({calls:0,shared:0,splits:0});
function update(m,v){for(const k of Object.keys(m))m[k]+=v[k]}
let result;
if(mode==='oracle'){
 const rows=[];
 for(const seed of [1,2,3]){
  let s=make(1000,seed),r=expand(s),m=accum(),sawDetail=false,sawRelease=false;
  for(let i=0;i<240;i++){const old=s;const x=step(s,s.tick);s=x.state;update(m,x.metrics);scalar(r);compareState(assert,s,r);if(i===1){assert.equal(person(s,2).mode,'detailed');sawDetail=true}if(i===4){assert.notEqual(person(s,2).mode,'detailed');sawRelease=true}if(i%20===0)guard();if(i===30){const raw=save(s);assert.throws(()=>step(s,s.tick,true),/INJECTED/);assert.equal(save(s),raw);assert.throws(()=>step(s,-1));const v=restore(raw);assert.equal(save(v),raw);assert.equal(save(step(v,v.tick).state),save(step(s,s.tick).state));assert.throws(()=>restore(raw.replace(/"sha256":"./,'"sha256":"x')));s=v}assert.equal(old.tick,i)}
  assert(sawDetail&&sawRelease&&s.counts.move>0&&s.counts.birth===1&&s.counts.drink>0&&s.counts.eat>0&&s.counts.work>0&&m.shared>0);
  rows.push({seed,ticks:240,metrics:m,summary:summary(s),saveBytes:Buffer.byteLength(save(s))});
 }
 // Actual scarcity split: transfer initial regional cash to estate (preserving ledger)
 // before execution. Force no money and no food/water; compare death/archive independently.
 let s=make(100,1);s.events=[];const g=s.groups.find(g=>g.end-g.start>1),r=s.regions[g.region];s.estate.wallet+=r.cash-1;r.cash=1;validate(s);let q=expand(s),a=step(s,0);scalar(q);compareState(assert,a.state,q);assert(a.metrics.splits>0);
 s=make(100,1);s.events=[];for(const p of s.groups){const k=p.end-p.start;s.estate.water+=k*p.water;s.estate.food+=k*p.food;s.estate.wallet+=k*p.wallet;p.water=p.food=p.wallet=0;p.thirst=100;p.hunger=100;p.health=1}for(const r of s.regions){s.estate.wallet+=r.cash;r.cash=0}validate(s);q=expand(s);a=step(s,0);scalar(q);compareState(assert,a.state,q);assert.equal(a.state.counts.death,100);assert.equal(person(a.state,0).alive,false);assert.equal(restore(save(a.state)).counts.death,100);guard();
 result={rows,scarcitySplit:true,deathArchive:true,exactOracleTicks:720};
}else if(mode==='scale'){
 let s=make(n,seed),m=accum(),times=[];
 for(let i=0;i<ticks;i++){const t=performance.now(),a=step(s,s.tick);s=a.state;update(m,a.metrics);times.push(performance.now()-t);if(i%10===0)guard()}
 const raw=save(s),r=restore(raw);assert.equal(save(r),raw);assert.equal(save(step(r,r.tick).state),save(step(s,s.tick).state));guard();assert(s.counts.work>0&&s.counts.drink>0&&s.counts.eat>0&&s.counts.birth===1&&m.shared>0);
 const sorted=times.toSorted((a,b)=>a-b);result={n,ticks,seed,metrics:m,summary:summary(s),p95Ms:sorted[Math.ceil(.95*sorted.length)-1],saveBytes:Buffer.byteLength(raw),restoreExact:true};
}else if(mode==='bench'){
 const initial=make(n,seed),pairs=[];
 for(let i=0;i<3;i++){
  let s,q,baselineMs,candidateMs;
  for(const name of (i%2?['candidate','scalar']:['scalar','candidate'])){
   const t=performance.now();if(name==='candidate'){s=restore(save(initial));for(let j=0;j<ticks;j++)s=step(s,s.tick).state;candidateMs=performance.now()-t}else{q=expand(initial);for(let j=0;j<ticks;j++)scalar(q);baselineMs=performance.now()-t}guard();
  }
  compareState(assert,s,q);pairs.push({baselineMs,candidateMs,exact:true});
 }const med=a=>a.toSorted((a,b)=>a-b)[1],baseline=med(pairs.map(x=>x.baselineMs)),candidate=med(pairs.map(x=>x.candidateMs));result={n,ticks,pairs,baselineMedianMs:baseline,candidateMedianMs:candidate,speedup:baseline/candidate,scope:'synthetic same-rule scalar comparison, not P03'};
}else throw Error('MODE');
const report={status:'P06_HIERARCHY_RESEARCH_PASS',mode,...result,peakRSS:peak,capBytes:cap,wallMs:performance.now()-start,node:process.version,scope:'B007 synthetic homogeneous intervals, no P03/real world equivalence'};writeFileSync(out+'/result.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
