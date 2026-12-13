// A1 native D12 membership candidate. Native P03/P07–12 state remains sole authority.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import {buildPopulation,nativeKey} from '../mvp15-p05-native-integration/population-index.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex'),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),cmp=(a,b)=>a<b?-1:a>b?1:0;
const check=(v,k)=>{if(!v)throw Error('D12_'+k)},nat=x=>Number.isSafeInteger(x)&&x>=0,validId=x=>typeof x==='string'&&x.length>0&&x.length<=256;
export const CLASSES=Object.freeze(['B','M','S'].flatMap(s=>['L','LE','I','VI'].map(t=>s+'-'+t)));
export const CAPS=Object.freeze(Object.fromEntries(CLASSES.map((k,i)=>[k,[100000,20000,5000,2000,1000,500,200,50,10,5,2,1][i]])));
export const ROLES=Object.freeze(['citizen','worker','student','professional','manager','researcher','ceo','leader','emergency']);
const SCHEMA='ws-native-d12-membership-v1',MAX=1000000,MAX_SAVE=64*1024*1024;
const mode=c=>c.endsWith('-L')?'collective':'individual';
const classification=(cls,role)=>CLASSES.includes(cls)&&ROLES.includes(role);
const bucketKey=(region,cls,role)=>JSON.stringify([region,cls,role]);
const safe=(a,b)=>{check(nat(a)&&nat(b)&&nat(a+b),'WALLET');return a+b};
const size=r=>r[1]-r[0];
const copy=structuredClone;
const seal=x=>{const payload=JSON.stringify(x);check(Buffer.byteLength(payload)<MAX_SAVE,'SIZE');return JSON.stringify({payload,sha256:hash(payload)})};
const unseal=raw=>{check(typeof raw==='string'&&Buffer.byteLength(raw)<MAX_SAVE,'SIZE');const x=JSON.parse(raw);check(typeof x.payload==='string'&&hash(x.payload)===x.sha256,'HASH');return JSON.parse(x.payload)};
function parseId(s){const m=/^(.*?)([0-9]+)$/.exec(s);if(!m||m[2].length>15)return null;const start=Number(m[2]);return nat(start)?{prefix:m[1],width:m[2].length,start}:null}
export function encodeIds(ids){
 const out=[];const literal=id=>{const last=out.at(-1);if(last?.kind==='literal')last.ids.push(id);else out.push({kind:'literal',ids:[id]})};
 for(let i=0;i<ids.length;){const id=ids[i];check(validId(id),'ID');const p=parseId(id),q=i+1<ids.length?parseId(ids[i+1]):null;let end=i+1;
  if(p&&q&&p.prefix===q.prefix&&p.width===q.width&&q.start>p.start){const step=q.start-p.start;end=i+2;
   while(end<ids.length){const z=parseId(ids[end]);if(!z||z.prefix!==p.prefix||z.width!==p.width||z.start!==p.start+(end-i)*step)break;end++}
   const range={kind:'range',...p,step,count:end-i};
   if(end-i>=3&&JSON.stringify(range).length<JSON.stringify(ids.slice(i,end)).length){out.push(range);i=end;continue}
  }
  for(;i<end;i++){check(validId(ids[i]),'ID');literal(ids[i])}
 }return out
}
export function decodeIds(parts){
 check(Array.isArray(parts),'ID_CODEC');const out=[],seen=new Set();
 const put=id=>{check(validId(id)&&!seen.has(id)&&out.length<MAX,'ID_CODEC');seen.add(id);out.push(id)};
 for(const p of parts){if(p.kind==='literal'){check(Array.isArray(p.ids)&&p.ids.length>0,'ID_CODEC');p.ids.forEach(put)}
 else{check(p.kind==='range'&&typeof p.prefix==='string'&&nat(p.width)&&p.width>=1&&p.width<=15&&nat(p.start)&&nat(p.step)&&p.step>0&&nat(p.count)&&p.count>0&&p.count<=MAX-out.length&&nat(p.start+(p.count-1)*p.step),'ID_CODEC');
 for(let j=0;j<p.count;j++){const s=String(p.start+j*p.step);check(s.length<=p.width,'ID_WIDTH');put(p.prefix+s.padStart(p.width,'0'))}}
 }check(eq(encodeIds(out),parts),'NONCANONICAL_IDS');return out
}
function add(ranges,n){
 let i=0;while(i<ranges.length&&ranges[i][1]<n)i++;
 const r=ranges[i];if(r&&r[0]<=n&&n<r[1])throw Error('D12_DUPLICATE');
 if(r&&r[1]===n){r[1]++;if(ranges[i+1]?.[0]===r[1])r[1]=ranges.splice(i+1,1)[0][1]}
 else if(r&&r[0]===n+1)r[0]=n;else ranges.splice(i,0,[n,n+1]);
}
function remove(ranges,n){const i=ranges.findIndex(([a,b])=>a<=n&&n<b);check(i>=0,'MISSING');const [a,b]=ranges[i],p=[];if(a<n)p.push([a,n]);if(n+1<b)p.push([n+1,b]);ranges.splice(i,1,...p)}
function rangesCount(r){return r.reduce((s,x)=>safe(s,size(x)),0)}
function canonicalBuckets(m){return [...m].filter(([,r])=>r.length).sort(([a],[b])=>cmp(a,b)).map(([k,ranges])=>({key:k,ranges}))}
function cloneMap(b){return new Map(b.map(x=>[x.key,copy(x.ranges)]))}
function membership(s,ids){
 const lookup=new Map();let prev='';
 for(const b of s.buckets){check(typeof b.key==='string'&&b.key>prev&&Array.isArray(b.ranges)&&b.ranges.length>0,'BUCKET');prev=b.key;
  const [region,cls,role]=JSON.parse(b.key);check(validId(region)&&classification(cls,role)&&b.key===bucketKey(region,cls,role),'BUCKET_KEY');let end=-1;
  for(const r of b.ranges){check(Array.isArray(r)&&r.length===2&&r.every(nat)&&r[0]<r[1]&&r[0]>end&&r[1]<=ids.length,'RANGE');end=r[1];for(let i=r[0];i<r[1];i++){check(!lookup.has(i),'DUPLICATE');lookup.set(i,b.key)}}
 }return lookup
}
function native(w){
 const p=buildPopulation(w),m=new Map(w.life.cognition.people.map(x=>[x.id,x])),b=new Map(w.life.people.map(x=>[x.id,x])),live=new Map();
 for(const [id,x] of m)if(x.alive)live.set(id,b.get(id));
 return {p,m,b,live,worldId:w.life.cognition.worldId,revision:w.revision}
}
async function source(save){check(save&&typeof save.world==='string','SOURCE');const w=await B.restore(save.world);return {...native(w),w,worldSha:hash(save.world),sessionSha:hash(JSON.stringify(save))}}
function verify(s,n){
 check(s.schema===SCHEMA&&s.worldId===n.worldId&&s.revision===n.revision&&s.worldSha===n.worldSha&&s.sessionSha===n.sessionSha&&nat(s.generation)&&Array.isArray(s.buckets),'PAIR');
 const ids=decodeIds(s.ids),byId=new Map(ids.map((id,i)=>[id,i])),lookup=membership(s,ids);
 check(ids.length===n.m.size&&ids.every(id=>n.m.has(id))&&lookup.size===n.live.size,'COVERAGE');
 for(const [id,p] of n.live){const k=lookup.get(byId.get(id));check(k&&JSON.parse(k)[0]===p.cellId,'NATIVE_REGION')}
 for(const i of lookup.keys())check(n.live.has(ids[i]),'DEAD_MEMBER');
 return {ids,byId,lookup};
}
function summary(s,ix,n){
 const classes=Object.fromEntries(CLASSES.map(k=>[k,{population:0,buckets:0,groups:0,mode:mode(k)}]));let collective=0,individual=0,groups=0,ranges=0;
 for(const b of s.buckets){const [,cls]=JSON.parse(b.key),count=rangesCount(b.ranges),g=Math.ceil(count/CAPS[cls]);classes[cls].population+=count;classes[cls].buckets++;classes[cls].groups+=g;groups+=g;ranges+=b.ranges.length;if(mode(cls)==='collective')collective+=count;else individual+=count}
 return {worldId:s.worldId,revision:s.revision,generation:s.generation,population:ix.lookup.size,identities:ix.ids.length,classes,groups,ranges,collectiveAssigned:collective,individualAssigned:individual,executedCollective:0,executedIndividual:0,households:n.p.summary().households,crossRegionHouseholds:n.p.summary().crossRegionHouseholds,wallet:n.p.summary().liveWalletSum,identityBytes:Buffer.byteLength(JSON.stringify(s.ids)),uncompressedIdentityBytes:Buffer.byteLength(JSON.stringify(ix.ids)),membershipBytes:Buffer.byteLength(JSON.stringify(s.buckets)),scope:'D12 membership candidate; native exact state authority and all AI functions unchanged; no collective execution yet'}
}
export async function open(save,raw=null){
 let n=await source(save),s,ix;
 if(raw!==null){s=unseal(raw);ix=verify(s,n)}
 else{const ids=[...n.m.keys()].sort((a,b)=>{const region=cmp(n.live.get(a)?.cellId??'',n.live.get(b)?.cellId??'');if(region)return region;const x=parseId(a),y=parseId(b);if(x&&y)return cmp(x.prefix,y.prefix)||x.width-y.width||x.start-y.start;return Number(!!x)-Number(!!y)||cmp(a,b)}),map=new Map();for(let i=0;i<ids.length;i++){const p=n.live.get(ids[i]);if(!p)continue;const k=bucketKey(p.cellId,'B-L','citizen');if(!map.has(k))map.set(k,[]);add(map.get(k),i)}
 s={schema:SCHEMA,worldId:n.worldId,revision:n.revision,worldSha:n.worldSha,sessionSha:n.sessionSha,generation:0,ids:encodeIds(ids),buckets:canonicalBuckets(map)};ix=verify(s,n)}
 function person(id){const i=ix.byId.get(id);if(i===undefined)return null;const native=n.p.person(nativeKey(n.worldId,'person',id)),key=ix.lookup.get(i);return {ordinal:i,assignment:key?JSON.parse(key):null,native}}
 function commit(draft,next){const v=verify(draft,next);s=draft;ix=v;n=next;return summary(s,ix,n)}
 function move({expectedGeneration,expectedRevision,changes,fail=false}){
  check(expectedGeneration===s.generation&&expectedRevision===s.revision,'STALE');check(Array.isArray(changes)&&changes.length>0&&changes.length<=10000,'CHANGES');
  const map=cloneMap(s.buckets),seen=new Set();for(const c of changes){check(c&&validId(c.id)&&classification(c.cls,c.role)&&validId(c.reason)&&!seen.has(c.id),'COMMAND');seen.add(c.id);const i=ix.byId.get(c.id),old=ix.lookup.get(i),p=n.live.get(c.id);check(old&&p,'NOT_ALIVE');const k=bucketKey(p.cellId,c.cls,c.role);if(old!==k){remove(map.get(old),i);if(!map.has(k))map.set(k,[]);add(map.get(k),i)}}
  const draft={...s,generation:s.generation+1,buckets:canonicalBuckets(map)};if(fail)throw Error('D12_INJECTED');return commit(draft,n)
 }
 async function reconcile(nextSave,expectedGeneration){
  check(expectedGeneration===s.generation,'STALE');const before=s,next=await source(nextSave);check(s===before&&next.worldId===n.worldId&&next.revision>s.revision,'STALE_OR_FOREIGN');
  const ids=[...ix.ids],byId=new Map(ix.byId),map=cloneMap(s.buckets);let born=0,dead=0,moved=0;
  for(const id of ids){check(next.m.has(id),'LOST_ID');const i=byId.get(id),old=ix.lookup.get(i),p=next.live.get(id);if(!old){check(!p,'RESURRECTION');continue}if(!p){remove(map.get(old),i);dead++;continue}
   const [region,cls,role]=JSON.parse(old);if(region!==p.cellId){remove(map.get(old),i);const k=bucketKey(p.cellId,cls,role);if(!map.has(k))map.set(k,[]);add(map.get(k),i);moved++}}
  for(const id of [...next.m.keys()].filter(id=>!byId.has(id)).sort(cmp)){const i=ids.length;ids.push(id);byId.set(id,i);const p=next.live.get(id);if(p){const k=bucketKey(p.cellId,'B-L','citizen');if(!map.has(k))map.set(k,[]);add(map.get(k),i);born++}}
  const draft={...s,revision:next.revision,worldSha:next.worldSha,sessionSha:next.sessionSha,generation:s.generation+1,ids:encodeIds(ids),buckets:canonicalBuckets(map)};
  return {summary:commit(draft,next),born,dead,moved}
 }
 function groups(){const out=[];for(const b of s.buckets){const [region,cls,role]=JSON.parse(b.key);let page=[],count=0,index=0;function flush(){if(count){out.push({key:b.key,index:index++,region,cls,role,mode:mode(cls),count,ranges:page});page=[];count=0}}
 for(const [a,z] of b.ranges){for(let i=a;i<z;){const take=Math.min(z-i,CAPS[cls]-count);page.push([i,i+take]);count+=take;i+=take;if(count===CAPS[cls])flush()}}flush()}return out}
 return Object.freeze({summary:()=>summary(s,ix,n),person,groups,save:()=>seal(s),move,reconcile})
}
