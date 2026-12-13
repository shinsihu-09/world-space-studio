// R04 feasibility: project only exact rankH07 read dependencies; do NOT replace full validation.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {rankH07} from '../mvp15-p02-soa/out-p03/cognition.mjs';
const dir=process.argv[2]??'p04-r03-data';
const bytes=x=>Buffer.byteLength(JSON.stringify(x));
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(o,k)).map(k=>[k,o[k]]));
const keys=['cellId','ageDays','school','waterM3','foodKgC','localWaterM3','localFoodKgC','risk','neighbor','mealDemandLimited','cash','fee','foodLotPrice','jobOffer','marketQuotes'];
function project(s,o){
 assert(s.h07&&!s.h11Cohort);assert.equal(s.tick,o.tick);assert.equal(s.worldId,o.worldId);
 const obs=new Map(o.people.map(x=>[x.id,x]));assert.equal(obs.size,s.people.length);assert.equal(new Set(s.people.map(x=>x.id)).size,s.people.length);
 return s.people.map(p=>{const h=p.h07;assert(obs.has(p.id));return {id:p.id,alive:p.alive,health:p.health,skill:p.skill,h07:{scale:h.scale,trait:pick(h.trait,['riskAversion','patience']),energy:{deficit:h.energy.deficit},water:{deficit:h.water.deficit},rest:{deficit:h.rest.deficit},stress:h.stress,belief:h.belief,memory:h.memory.map(m=>pick(m,['kind','site','accepted']))},o:pick(obs.get(p.id),keys)};}).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
// Non-authoritative exact delta prototype. Explicit old/new checks; missing fields represented as deletes.
function diff(a,b,path=[],out=[]){if(Object.is(a,b))return out;if(a&&b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)){for(const k of new Set([...Object.keys(a),...Object.keys(b)])){if(!Object.hasOwn(b,k))out.push([path.concat(k),0]);else if(!Object.hasOwn(a,k))out.push([path.concat(k),1,b[k]]);else diff(a[k],b[k],path.concat(k),out);}return out;}
 if(Array.isArray(a)&&Array.isArray(b)&&a.length===b.length){for(let i=0;i<a.length;i++)diff(a[i],b[i],path.concat(i),out);return out;}
 out.push([path,1,b]);return out;}
function apply(previous,patch){const x=structuredClone(previous);for(const [path,op,value] of patch){assert(path.length);let p=x;for(const k of path.slice(0,-1)){assert(Object.hasOwn(p,k));p=p[k];}const k=path.at(-1);if(op===0)delete p[k];else p[k]=value;}return x;}
const rows=[];let count=0;
for(const c of ['100-early','1000-early','1000-day90']){let prev=null,prevRev=null;const samples=[];
 for(let i=0;i<8;i++){const f=JSON.parse(fs.readFileSync(`${dir}/${c}-${i}.json`));const p=project(f.s,f.o);assert.equal(new Set(p.map(x=>x.id)).size,p.length);const t=performance.now();const actual=p.filter(x=>x.alive).map(x=>({id:x.id,alternatives:rankH07(x,x.o,f.s.h07.mode).sort((a,b)=>b.score-a.score||(a.kind<b.kind?-1:a.kind>b.kind?1:0))}));assert.deepEqual(actual,f.expected.map(q=>({id:q.agentId,alternatives:q.alternatives})));count+=actual.length;
  let patchBytes=null,ops=null;if(prev){assert.equal(f.o.revision,prevRev+1);const patch=diff(prev,p);assert.deepEqual(apply(prev,patch),p);assert.equal(hash(apply(prev,patch)),hash(p));patchBytes=bytes(patch);ops=patch.length;}
  samples.push({revision:f.o.revision,people:p.length,active:actual.length,fullBytes:bytes({s:f.s,o:f.o}),projectedBytes:bytes(p),patchBytes,ops,rankAndCompareMs:performance.now()-t});prev=p;prevRev=f.o.revision;
 }
 const mean=k=>{const v=samples.map(x=>x[k]).filter(x=>x!==null);return v.reduce((a,b)=>a+b,0)/v.length;};rows.push({case:c,epochs:8,rankMatches:samples.reduce((s,x)=>s+x.active,0),deltaMatches:7,meanFullBytes:mean('fullBytes'),meanProjectedBytes:mean('projectedBytes'),meanDeltaBytes:mean('patchBytes'),meanOps:mean('ops'),samples});
}
console.log(JSON.stringify({schema:'R04_PROJECTION_AUDIT',scope:'rank-only; full validation not replaced; byte volumes only, no speedup claim',count,rows},null,2));
