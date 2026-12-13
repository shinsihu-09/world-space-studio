// Independent worlds, never concurrent writes to one authority.
import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
export const hash=x=>createHash('sha256').update(x).digest('hex');
export const jobs=Object.freeze([
 Object.freeze({id:'normal-100',n:100,seed:17,scenario:'normal',ticks:24}),
 Object.freeze({id:'shortage-100',n:100,seed:29,scenario:'shortage',ticks:24}),
 Object.freeze({id:'normal-1000',n:1000,seed:37,scenario:'normal',ticks:12})
]);
export function job(id){const j=jobs.find(x=>x.id===id);assert(j,'UNKNOWN_JOB');return j}
export function validateManifest(rows,commit){
 assert(/^[0-9a-f]{40}$/.test(commit),'COMMIT');assert.equal(rows.length,jobs.length,'MISSING_OR_EXTRA_JOB');
 const seen=new Set();
 for(const r of rows){
  const j=job(r.job.id);assert.deepEqual(r.job,j);assert(!seen.has(j.id),'DUPLICATE');seen.add(j.id);
  assert.equal(r.commit,commit,'STALE_CODE');assert.equal(r.status,'SHARD_PASS');assert.equal(r.startRevision,0);assert.equal(r.endRevision,j.ticks);assert.equal(r.personTicks,j.n*j.ticks);assert.equal(r.population,j.n);
  for(const k of ['initialHash','checkpointHash','expectedNextHash'])assert(/^[a-f0-9]{64}$/.test(r[k]),'HASH');
  assert.equal(typeof r.host,'string');assert(r.host.length);assert(Number.isFinite(r.wallMs)&&r.wallMs>=0);assert(Number.isFinite(r.peakRSS)&&r.peakRSS>0);
 }
 return jobs.map(j=>rows.find(x=>x.job.id===j.id));
}
