import test from 'node:test';import assert from 'node:assert/strict';import {jobs,validateManifest} from './manifest.mjs';
const commit='a'.repeat(40),h='b'.repeat(64),rows=()=>jobs.map(job=>({job,commit,status:'SHARD_PASS',startRevision:0,endRevision:job.ticks,personTicks:job.n*job.ticks,population:job.n,initialHash:h,checkpointHash:h,expectedNextHash:h,host:'test',wallMs:1,peakRSS:10}));
test('deterministic order',()=>assert.deepEqual(validateManifest(rows().reverse(),commit).map(x=>x.job.id),jobs.map(j=>j.id)));
test('missing and duplicate',()=>{assert.throws(()=>validateManifest(rows().slice(1),commit));const x=rows();x[2]=x[0];assert.throws(()=>validateManifest(x,commit))});
test('wrong code and invalid payload',()=>{for(const patch of [{commit:'c'.repeat(40)},{checkpointHash:'bad'},{endRevision:99},{personTicks:0},{status:'FAILED'}]){const x=rows();x[0]={...x[0],...patch};assert.throws(()=>validateManifest(x,commit))}});
