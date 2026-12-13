import * as A from './authority.mjs';
import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex'),copy=structuredClone;
const ok=(b,m)=>{if(!b)throw Error(m)},nat=x=>Number.isSafeInteger(x)&&x>=0;
const F=['wallet','deposit','foodMgC','waterMl'];
const canonical=x=>{if(x===null||typeof x!=='object')return JSON.stringify(x);if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}'};
const digest=c=>hash(canonical(c));
const deepFreeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))deepFreeze(v);Object.freeze(x)}return x};
const PAGE=256,MAX_RECEIPTS=10000;
const split=s=>{const {groups,...base}=s.base;return {meta:{...s,base},pages:Array.from({length:Math.ceil(groups.length/PAGE)},(_,i)=>groups.slice(i*PAGE,(i+1)*PAGE))}};
const merge=(m,p)=>({...m,base:{...m.base,groups:p.flat()}});
// Only internal, validated immutable pages may use local checks. External input always receives full validation.
export class Population {
 #meta;#pages;#edges;#archives;#members;
 constructor(s){A.validate(s);const {meta,pages}=split(copy(s));this.#install(meta,pages)}
 #install(meta,pages){this.#meta=deepFreeze(meta);this.#pages=pages.map(deepFreeze);this.#edges=new Map();this.#archives=new Map(meta.archive.map(a=>[a.person.start,a]));this.#members=new Map();for(const e of meta.base.relations)for(const p of e.slice(0,2)){if(!this.#edges.has(p))this.#edges.set(p,[]);this.#edges.get(p).push(e)}for(const m of meta.members){if(!this.#members.has(m.person))this.#members.set(m.person,[]);this.#members.get(m.person).push(m.owner)}}
 get worldId(){return this.#meta.base.worldId}
 get revision(){return this.#meta.base.revision}
 command(kind,p={}){return A.command(this.#meta,kind,p)}
 snapshot(){return copy(merge(this.#meta,this.#pages))}
 audit(){return A.validate(this.snapshot())}
 relations(id){return copy(this.#edges.get(id)||[])}
 members(id){return copy(this.#members.get(id)||[])}
 archive(id){return copy(this.#archives.get(id)||null)}
 #find(id){if(!nat(id))return null;let l=0,r=this.#pages.length;while(l<r){const m=(l+r)>>1;if(this.#pages[m][0].start<=id)l=m+1;else r=m}const p=l-1;if(p<0)return null;const i=this.#pages[p].findIndex(g=>g.start===id);return i<0?null:[p,i,this.#pages[p][i]]}
 lookup(id){return copy(this.#find(id)?.[2]??null)}
 // Immutable page references are not exposed, only detached encoded copies; store caches by identity.
 exportParts(){return {meta:copy(this.#meta),pages:this.#pages.map(copy)}}
 encodeParts(cache){return {meta:JSON.stringify(this.#meta),pages:this.#pages.map(p=>{let v=cache.get(p);if(!v){v=JSON.stringify(p);cache.set(p,v)}return v})}}
 apply(c){const m=this.#meta,b=m.base;ok(c&&typeof c==='object'&&c.worldId===b.worldId&&nat(c.expectedRevision)&&c.requestId===b.worldId+':'+(c.expectedRevision+1),'REQUEST');const d=digest(c),prior=m.receipts[c.expectedRevision-m.startRevision];if(prior){ok(prior.digest===d,'REQUEST_CONFLICT');return {receipt:copy(prior),replay:true,path:'replay',dirtyPages:0}}ok(c.expectedRevision===b.revision&&m.receipts.length<MAX_RECEIPTS,'STALE_OR_JOURNAL_LIMIT');
 const x=this.#find(c.id),y=c.kind==='trade'?this.#find(c.to):null;
 const allowed=c.kind==='move'?['id','region']:c.kind==='trade'?['id','to','field','amount']:[];
 const exactKeys=Object.keys(c).sort().join(',')===[...allowed,'kind','worldId','expectedRevision','requestId'].sort().join(',');
 const fast=exactKeys&&x?.[2].kind==='synthetic'&&(c.kind==='move'||(c.kind==='trade'&&y?.[2].kind==='synthetic'));
 if(!fast){const r=A.transact(this.snapshot(),c);const {meta,pages}=split(r.state);this.#install(meta,pages);return {receipt:r.receipt,replay:r.replay,path:'full',dirtyPages:pages.length}}
 // All unchanged pages were fully validated at import or maintained by this closed transition.
 // IDs, bins other than region, population, estate and exact relationships unchanged.
 const changed=new Map();const edit=([p,i,g])=>{if(!changed.has(p))changed.set(p,this.#pages[p].slice());const n={...g};changed.get(p)[i]=n;return n};
 if(c.kind==='move'){ok(nat(c.region)&&c.region<10000,'REGION');edit(x).region=c.region}else{ok(x[2]!==y[2]&&F.includes(c.field)&&nat(c.amount)&&c.amount>0&&x[2][c.field]>=c.amount,'TRADE');const z=y[2][c.field]+c.amount;ok(nat(z),'INTEGER_OVERFLOW');edit(x)[c.field]-=c.amount;edit(y)[c.field]=z}
 const rev=b.revision+1;ok(nat(rev),'REVISION');const receipt={requestId:c.requestId,digest:d,revision:rev};const next=deepFreeze({...m,base:{...b,revision:rev},receipts:[...m.receipts,receipt]});const pages=this.#pages.slice();for(const [p,v] of changed)pages[p]=deepFreeze(v);this.#meta=next;this.#pages=pages;return {receipt:copy(receipt),replay:false,path:'local',dirtyPages:changed.size}
 }
}
