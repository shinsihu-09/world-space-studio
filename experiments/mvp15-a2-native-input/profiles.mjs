// Source profiles are generated from actual P03 checkpoints. Research actors are distinct IDs.
// No native asset, memory or authority is copied into the abstract ledger.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import {project} from '../mvp15-p07-parallel/observation.mjs';
import {buildPopulation,nativeKey} from '../mvp15-p05-native-integration/population-index.mjs';
const json=JSON.stringify,hash=x=>createHash('sha256').update(x).digest('hex');
const nat=x=>Number.isSafeInteger(x)&&x>=0,ratio=x=>Number.isFinite(x)&&x>=0&&x<=1;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const siteRows=w=>w.life.sites.map(s=>({id:s.id,risk:s.risk,school:s.school})).sort((a,b)=>cmp(a.id,b.id));
export async function sourceBundle(initial,later){
 const a=await B.restore(initial.world),b=await B.restore(later.world);
 assert(a.revision===0&&b.revision>0&&a.life.cognition.worldId===b.life.cognition.worldId);
 const minds=new Map(a.life.cognition.people.map(m=>[m.id,m])),sites=new Map(a.life.sites.map(s=>[s.id,s]));
 const index=buildPopulation(a);
 const profiles=a.life.people.filter(p=>minds.get(p.id).alive).map(p=>{
  const m=minds.get(p.id),q=project(a,p.id),facts=Object.fromEntries(q.facts.map(f=>[f.key,f.value]));
  for(const k of ['health','hunger','thirst','fatigue'])assert.equal(facts[k],m[k]);
  const row=index.person(nativeKey(a.life.cognition.worldId,'person',p.id));assert.deepEqual(row.person,p);assert.deepEqual(row.cognition,m);assert(ratio(m.skill));
  assert.equal(facts.risk,sites.get(p.cellId).risk);assert.equal(facts.waterM3,p.waterM3);assert.equal(facts.foodKgC,p.foodKgC);
  return {id:p.id,ageDays:p.ageDays,educationMinutes:p.educationMinutes,health:m.health,skill:m.skill,school:sites.get(p.cellId).school,region:p.cellId};
 }).sort((a,b)=>cmp(a.id,b.id));
 const data={schema:'native-profile-bundle-v1',worldId:a.life.cognition.worldId,initialRevision:a.revision,finalRevision:b.revision,initialSha:hash(json(initial)),finalSha:hash(json(later)),profiles,openingSites:siteRows(a),finalSites:siteRows(b)};
 return {data,sha:hash(json(data))}
}
export function validateProfile(p){
 assert(typeof p.id==='string'&&nat(p.ageDays)&&nat(p.educationMinutes)&&ratio(p.health)&&ratio(p.skill)&&typeof p.school==='boolean'&&typeof p.region==='string');
}
export function admit(bundle){
 assert(bundle&&bundle.sha===hash(json(bundle.data)));const d=bundle.data;
 assert(d.schema==='native-profile-bundle-v1'&&d.initialRevision===0&&nat(d.finalRevision)&&d.finalRevision>0&&d.finalRevision<180&&Array.isArray(d.profiles)&&d.profiles.length>0&&d.profiles.length<=2048);
 assert(new Set(d.profiles.map(p=>p.id)).size===d.profiles.length);d.profiles.forEach(validateProfile);
 for(const rows of [d.openingSites,d.finalSites])assert(rows.length===2&&rows.every(s=>typeof s.id==='string'&&ratio(s.risk)&&typeof s.school==='boolean'));
 return d
}
function pick(seed,i,rows){const n=(Math.imul((i+1)^seed,2654435761)>>>0)%rows.length;return rows[n]}
export function seedProfiles(s,bundle,feed=true){
 const d=admit(bundle),minor=d.profiles.filter(p=>p.ageDays<6570),adult=d.profiles.filter(p=>p.ageDays>=6570);
 assert(minor.length>0&&adult.length>0);const share=minor.length/d.profiles.length,groups=[];let singles=0;
 function put(g,lo,hi,p){groups.push({...g,lo,hi,profile:{...p},skill:Math.round(p.skill*100),studyEvents:0})}
 for(const g of s.groups){const k=g.hi-g.lo;
  if(g.cls.endsWith('-L')&&k>1){const m=Math.floor(k*share);if(k-m)put(g,g.lo,g.hi-m,pick(s.seed,g.lo,adult));if(m)put(g,g.hi-m,g.hi,pick(s.seed,g.hi-m,minor))}
  else if(!g.cls.endsWith('-L')){const j=singles++;const pool=Math.floor((j+1)*share)>Math.floor(j*share)?minor:adult;put(g,g.lo,g.hi,pick(s.seed,g.lo,pool))}
  else put(g,g.lo,g.hi,pick(s.seed,g.lo,d.profiles))
 }
 s.groups=groups;s.nativeSource={worldId:d.worldId,bundleSha:bundle.sha,initialSha:d.initialSha,finalSha:d.finalSha,sourcePopulation:d.profiles.length,sourceMinor:minor.length,finalRevision:d.finalRevision,feed};
 for(let i=0;i<s.regions.length;i++){const q=d.openingSites[i%2];s.regions[i].school=q.school;s.regions[i].risk=Math.round(q.risk*10)}
 if(feed)for(let i=0;i<s.regions.length;i++){const q=d.finalSites[i%2];s.controls.push({time:d.finalRevision,kind:'nativeSignal',region:i,risk:Math.round(q.risk*10),school:q.school,sourceRevision:d.finalRevision})}
 s.controls.sort((a,b)=>a.time-b.time);s.counts.nativeSignals=0;return s
}
export function validateSource(s){
 assert(s.nativeSource&&/^[0-9a-f]{64}$/.test(s.nativeSource.bundleSha)&&typeof s.nativeSource.feed==='boolean');
 assert(s.regions.every(r=>typeof r.school==='boolean'));assert(nat(s.counts.nativeSignals)&&s.counts.nativeSignals<=8);
 let study=0;for(const g of s.groups){validateProfile(g.profile);assert(nat(g.studyEvents));study+=(g.hi-g.lo)*g.studyEvents}
 assert.equal(study,s.counts.study);
}
export function profileSummary(s){
 const a={minor:0,adult:0,schoolEligible:0,studyEvents:0,detailStudyEvents:0,detailMinors:0,source:s.nativeSource};
 for(const g of s.groups){const k=g.hi-g.lo,age=g.profile.ageDays+Math.floor(s.time/1440);a[age<6570?'minor':'adult']+=k;if(age>=2190&&age<6570)a.schoolEligible+=k;a.studyEvents+=g.studyEvents*k;if(g.detail){a.detailStudyEvents+=g.studyEvents;if(age<6570)a.detailMinors++}}
 return a
}
