import assert from 'node:assert/strict';import os from 'node:os';import {mkdirSync,writeFileSync} from 'node:fs';import {join} from 'node:path';
import {job,hash} from './manifest.mjs';import {create,check,guard} from './session.mjs';import {probe} from './preflight.mjs';
const j=job(process.argv[2]),commit=process.env.GITHUB_SHA;assert(/^[a-f0-9]{40}$/.test(commit));const start=performance.now(),s=await create(j),first=await s.save();
await check(first,0,j.n);let peak=guard(start);
for(let t=0;t<j.ticks;t++){s.advance(t);peak=Math.max(peak,guard(start))}
const saved=await s.save();await check(saved,j.ticks,j.n);
s.advance(j.ticks);const next=await s.save();await check(next,j.ticks+1,j.n);peak=Math.max(peak,guard(start));
const checkpoint=JSON.stringify(saved),out=join('cloud-evidence',j.id);mkdirSync(out,{recursive:true});
const row={status:'SHARD_PASS',job:j,commit,startRevision:0,endRevision:j.ticks,population:j.n,personTicks:j.n*j.ticks,initialHash:hash(JSON.stringify(first)),checkpointHash:hash(checkpoint),expectedNextHash:hash(JSON.stringify(next)),host:os.hostname(),resource:probe(),wallMs:performance.now()-start,peakRSS:peak};
writeFileSync(join(out,'checkpoint.json'),checkpoint);writeFileSync(join(out,'report.json'),JSON.stringify(row,null,2));console.log(JSON.stringify(row));
