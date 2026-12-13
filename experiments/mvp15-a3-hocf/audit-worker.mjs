import {parentPort,workerData,threadId} from 'node:worker_threads';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const raw=readFileSync(workerData.path,'utf8'),e=JSON.parse(raw),hash=x=>createHash('sha256').update(x).digest('hex');
assert.equal(hash(e.payload),e.sha256);assert.equal(hash(raw),workerData.sha);
const s=JSON.parse(e.payload),classes={},nat=x=>Number.isSafeInteger(x)&&x>=0;
let n=0,cash=0,food=s.counts.foodConsumed,water=s.counts.waterConsumed,acts=0,denied=0,moves=0,active=0,detail=0,learned=0;
for(const g of s.groups){const k=g.hi-g.lo;assert.equal(g.lo,n);assert(k>0&&nat(k)&&g.next>s.time&&g.last<=s.time);n+=k;
 assert([g.wallet,g.food,g.water,g.acts,g.denied,g.moves].every(nat));cash+=g.wallet*k;food+=g.food*k;water+=g.water*k;acts+=g.acts*k;denied+=g.denied*k;moves+=g.moves*k;active+=g.acts>0?k:0;classes[g.cls]=(classes[g.cls]??0)+k;
 if(g.detail){assert.equal(k,1);detail+=g.detail.calls;learned+=Object.values(g.detail.estimates).reduce((a,b)=>a+b.n,0)}}
for(const r of s.regions){cash+=r.cash;food+=r.food;water+=r.water}
assert.deepEqual({population:n,cash,food,water},s.initial);assert.equal(active,n);assert.equal(n,workerData.n);assert.equal(acts,s.counts.accepted+s.counts.denied);assert.equal(denied,s.counts.denied);assert.equal(moves,s.counts.moves);assert.equal(detail,learned);assert.equal(Object.keys(classes).length,12);
parentPort.postMessage({ok:true,threadId,n,active,acts,detail,ledger:{cash,food,water},classes,sha:workerData.sha});
