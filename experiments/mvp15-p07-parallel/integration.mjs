import assert from 'node:assert/strict';import * as B from '../w09-recovery/generated/world-p03.mjs';import * as K from '../mvp15-p02-soa/out-p03/kernel.mjs';import {project,beliefs,checkpoint,restore} from './observation.mjs';import {mkdirSync,writeFileSync} from 'node:fs';import os from 'node:os';
const w=B.createVillage(100,'normal','normal','normal','infrastructure','adaptive','normal',1),k=await K.restore(await B.save(w));
const before=await k.save(),s=k.snapshot(),id=s.life.cognition.people.find(x=>x.alive).id;
const a=project(s,id),b=beliefs(null,a);assert.deepEqual(restore(checkpoint(b)),b);assert.equal(await k.save(),before);k.run(1);const after=await k.save(),next=k.snapshot(),c=project(next,id);assert.equal(c.revision,a.revision+1);assert.equal(await B.save(B.advance(w)),after);assert.equal(await k.save(),after);const rows=[];
for(let rep=0;rep<3;rep++){const t=performance.now();for(let i=0;i<100;i++)project(s,s.life.people[i].id);rows.push(performance.now()-t)}
const rss=process.memoryUsage().rss,cap=Math.min(2*1024**3,Math.floor(os.totalmem()*.7));assert(rss<cap);
const result={status:'P07_P03_SMOKE_PASS',n:100,revision:c.revision,exactNext:true,authorityUnchanged:true,projection100Ms:rows,rssBytes:rss,node:process.version,cpu:os.cpus()[0].model,observation:c,belief:beliefs(b,c),previous:a};
mkdirSync('p07-evidence',{recursive:true});writeFileSync('p07-evidence/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
