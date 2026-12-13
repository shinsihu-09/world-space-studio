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
export class DynamicPopulation {
 #meta;#pages;#edges;#archives;#members;#count;
 constructor(s){A.validate(s);const {meta,pages}=split(copy(s));this.#install(meta,pages)}
 #install(meta,pages){this.#meta=deepFreeze(meta);this.#pages=pages.map(deepFreeze);this.#count=pages.reduce((n,p)=>n+p.length,0);this.#edges=new Map();this.#archives=new Map(meta.archive.map(a=>[a.person.start,a]));this.#members=new Map();for(const e of meta.base.relations)for(const p of e.slice(0,2)){if(!this.#edges.has(p))this.#edges.set(p,[]);this.#edges.get(p).push(e)}for(const m of meta.members){if(!this.#members.has(m.person))this.#members.set(m.person,[]);this.#members.get(m.person).push(m.owner)}}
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
 const allowed={move:['id','region'],trade:['id','to','field','amount'],split:['id','n'],merge:['id'],birth:['region'],death:['id']};
 const fields=Object.hasOwn(allowed,c.kind)?allowed[c.kind]:null;
 const exactKeys=fields&&Object.keys(c).sort().join(',')===[...fields,'kind','worldId','expectedRevision','requestId'].sort().join(',');
 if(fields)ok(exactKeys,'COMMAND_FIELDS');
 const fast=exactKeys&&(c.kind==='birth'||(x?.[2].kind==='synthetic'&&(c.kind!=='trade'||y?.[2].kind==='synthetic')));
 if(!fast){const r=A.transact(this.snapshot(),c);const {meta,pages}=split(r.state);this.#install(meta,pages);return {receipt:r.receipt,replay:r.replay,path:'full',dirtyPages:pages.length}}
 // Local structural invariants: ordered nonoverlapping IDs, exact integer conservation,
 // unchanged exact-agent graph, bounded page count, and monotone ID/revision counters.
 const changed=new Map(),nextBase={...b};let freeEstate=m.freeEstate,count=this.#count;
 const add=(a,z)=>{const n=a+z;ok(nat(n),'INTEGER_OVERFLOW');return n};
 const page=p=>{if(!changed.has(p))changed.set(p,this.#pages[p].slice());return changed.get(p)};
 const edit=([p,i,g])=>{const n={...g};page(p)[i]=n;return n};
 switch(c.kind){
 case 'move':ok(nat(c.region)&&c.region<10000,'REGION');edit(x).region=c.region;break;
 case 'trade':{ok(x[2]!==y[2]&&F.includes(c.field)&&nat(c.amount)&&c.amount>0&&x[2][c.field]>=c.amount,'TRADE');const z=add(y[2][c.field],c.amount);edit(x)[c.field]-=c.amount;edit(y)[c.field]=z;break;}
 case 'split':{const [p,i,g]=x,len=g.end-g.start;ok(nat(c.n)&&c.n>0&&c.n<len,'SPLIT');const a={...g,end:g.start+c.n},z={...g,start:g.start+c.n};for(const f of F){a[f]=Number(BigInt(g[f])*BigInt(c.n)/BigInt(len));z[f]=g[f]-a[f]}page(p).splice(i,1,a,z);count++;break;}
 case 'merge':{const [p,i,g]=x,q=i+1<this.#pages[p].length?p:p+1,j=q===p?i+1:0,z=this.#pages[q]?.[j];ok(z&&g.end===z.start&&z.kind==='synthetic'&&['region','age','health','skill','income'].every(k=>g[k]===z[k]),'MERGE');const a={...g,end:z.end};for(const f of F)a[f]=add(g[f],z[f]);page(p)[i]=a;page(q).splice(j,1);count--;break;}
 case 'birth':{ok(nat(c.region)&&c.region<10000,'REGION');const id=b.nextId;nextBase.nextId=add(id,1);nextBase.births=add(b.births,1);const g={start:id,end:id+1,region:c.region,age:0,health:3,skill:0,income:0,kind:'synthetic',wallet:0,deposit:0,foodMgC:0,waterMl:0,history:[]};const p=this.#pages.length-1;if(p<0)changed.set(0,[g]);else page(p).push(g);count++;break;}
 case 'death':{const [p,i,g]=x;nextBase.deaths=add(b.deaths,g.end-g.start);nextBase.estate={...b.estate};freeEstate={...m.freeEstate};for(const f of F){nextBase.estate[f]=add(b.estate[f],g[f]);freeEstate[f]=add(freeEstate[f],g[f])}page(p).splice(i,1);count--;break;}
 default:throw Error('COMMAND');}
 ok(count<=120000,'GROUP_BUDGET');const rev=add(b.revision,1);nextBase.revision=rev;
 const receipt={requestId:c.requestId,digest:d,revision:rev};const next=deepFreeze({...m,base:nextBase,freeEstate,receipts:[...m.receipts,receipt]});
 const pages=[];for(let p=0;p<Math.max(this.#pages.length,1);p++){if(!changed.has(p)){if(this.#pages[p])pages.push(this.#pages[p]);continue}const v=changed.get(p);if(v.length>PAGE){const mid=Math.ceil(v.length/2);pages.push(deepFreeze(v.slice(0,mid)),deepFreeze(v.slice(mid)))}else if(v.length)pages.push(deepFreeze(v))}
 this.#meta=next;this.#pages=pages;this.#count=count;return {receipt:copy(receipt),replay:false,path:'local',dirtyPages:changed.size};
 }
}
