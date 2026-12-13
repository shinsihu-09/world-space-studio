import assert from 'node:assert/strict';import os from 'node:os';import {readFileSync,readdirSync,mkdirSync,writeFileSync,statSync} from 'node:fs';import {join} from 'node:path';import {jobs,hash,validateManifest} from './manifest.mjs';import {create,reopen,check,guard} from './session.mjs';
const start=performance.now(),root='received',commit=process.env.GITHUB_SHA;assert.deepEqual(readdirSync(root).sort(),jobs.map(j=>j.id).sort(),'MISSING_OR_EXTRA_ARTIFACT');
const rows=validateManifest(jobs.map(j=>JSON.parse(readFileSync(join(root,j.id,'report.json'),'utf8'))),commit),verified=[];
for(const row of rows){
 const j=row.job,p=join(root,j.id,'checkpoint.json');assert(statSync(p).size<=64*1024*1024,'SIZE');const raw=readFileSync(p,'utf8');assert.equal(hash(raw),row.checkpointHash,'CORRUPT_ARTIFACT');const save=JSON.parse(raw);
 const initial=await create(j);assert.equal(hash(JSON.stringify(await initial.save())),row.initialHash);
 await check(save,j.ticks,j.n);const s=await reopen(save);assert.equal(JSON.stringify(await s.save()),raw,'RESTORE_BYTES');s.advance(j.ticks);const next=await s.save();assert.equal(hash(JSON.stringify(next)),row.expectedNextHash,'CROSS_RUNNER_NEXT');await check(next,j.ticks+1,j.n);guard(start);
 // Independent replay from the deterministic opening; a valid but wrong checkpoint fails here.
 for(let t=0;t<j.ticks;t++){initial.advance(t);guard(start)}
 assert.equal(hash(JSON.stringify(await initial.save())),row.checkpointHash,'INDEPENDENT_REPLAY');initial.advance(j.ticks);assert.equal(hash(JSON.stringify(await initial.save())),row.expectedNextHash,'INDEPENDENT_NEXT');
 verified.push({...row,exactReplay:true,crossRunnerNext:true,ledger:true});
}
const report={status:'CLOUD_DISPATCH_PASS',commit,auditHost:os.hostname(),jobs:verified,personTicks:verified.reduce((n,r)=>n+r.personTicks,0),scope:'independent worlds on separate CI jobs; not one distributed world; no speedup claim'};
mkdirSync('cloud-audit',{recursive:true});writeFileSync('cloud-audit/result.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
