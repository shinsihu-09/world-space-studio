import * as A from './authority.mjs';
import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex'),copy=structuredClone;
const ok=(b,m)=>{if(!b)throw Error(m)},nat=x=>Number.isSafeInteger(x)&&x>=0;
const F=['wallet','deposit','foodMgC','waterMl'];
const canonical=x=>{if(x===null||typeof x!=='object')return JSON.stringify(x);if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}'};
const digest=c=>hash(canonical(c));
const deepFreeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))deepFreeze(v);Object.freeze(x)}return x};
const PAGE=256,MAX_RECEIPTS=10000;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
const label=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const order=(a,b)=>a<b?-1:a>b?1:0;
const memberKey=m=>JSON.stringify([m.person,m.owner]);
const allowed=Object.freeze({move:['id','region'],trade:['id','to','field','amount'],split:['id','n'],merge:['id'],birth:['region'],death:['id'],createOwner:['id','type','region'],join:['person','owner'],leave:['person','owner'],fund:['person','owner','field','amount'],withdraw:['person','owner','field','amount'],exactBirth:['parent'],link:['from','to','type'],exactDeath:['person','beneficiary']});
function checkCommand(c){
 ok(c&&Object.getPrototypeOf(c)===Object.prototype&&Object.hasOwn(allowed,c.kind),'COMMAND');
 const fields=[...allowed[c.kind],'kind','worldId','expectedRevision','requestId'];
 ok(Reflect.ownKeys(c).length===fields.length&&fields.every(k=>Object.hasOwn(c,k)&&Object.getOwnPropertyDescriptor(c,k).enumerable&&Object.hasOwn(Object.getOwnPropertyDescriptor(c,k),'value')),'COMMAND_FIELDS');
 ok(fields.every(k=>c[k]===null||typeof c[k]==='string'||nat(c[k])),'COMMAND_VALUE');
}
// A valid archive is linked to its actual exactDeath receipt. This is integrity, not authentication or full event replay.
export function validateImported(s){
 A.validate(s);const owners=new Set(s.owners.map(o=>o.id));
 for(const a of s.archive){const p=a.person.start,r=s.receipts[a.revision-s.startRevision-1];
  const candidates=a.beneficiary==='freeEstate'?[null,'freeEstate']:[a.beneficiary];
  ok(r&&candidates.some(beneficiary=>(beneficiary===null||(owners.has(beneficiary)&&a.members.includes(beneficiary)))&&r.digest===digest({kind:'exactDeath',person:p,beneficiary,worldId:s.base.worldId,expectedRevision:a.revision-1,requestId:r.requestId})),'ARCHIVE_RECEIPT');
  let prev='';for(const e of a.relations){const k=JSON.stringify(e);ok(nat(e[0])&&nat(e[1])&&e[0]!==e[1]&&e[0]<s.base.nextId&&e[1]<s.base.nextId&&label(e[2])&&k>prev,'ARCHIVE_EDGE');prev=k;}
  prev='';for(const o of a.members){const k=JSON.stringify([p,o]);ok(owners.has(o)&&k>prev,'ARCHIVE_MEMBER');prev=k;}
 }return s;
}
const split=s=>{const {groups,...base}=s.base;return {meta:{...s,base},pages:Array.from({length:Math.ceil(groups.length/PAGE)},(_,i)=>groups.slice(i*PAGE,(i+1)*PAGE))}};
const merge=(m,p)=>({...m,base:{...m.base,groups:p.flat()}});
// Only internal, validated immutable pages may use local checks. External input always receives full validation.
export class SocialPopulation {
 #meta;#pages;#edges;#archives;#members;#count;#owners;
 constructor(s){validateImported(s);const {meta,pages}=split(copy(s));this.#install(meta,pages)}
 #install(meta,pages){this.#meta=deepFreeze(meta);this.#pages=pages.map(deepFreeze);this.#count=pages.reduce((n,p)=>n+p.length,0);this.#owners=new Map(meta.owners.map(o=>[o.id,o]));this.#edges=new Map();this.#archives=new Map(meta.archive.map(a=>[a.person.start,a]));this.#members=new Map();for(const e of meta.base.relations)for(const p of e.slice(0,2)){if(!this.#edges.has(p))this.#edges.set(p,[]);this.#edges.get(p).push(e)}for(const m of meta.members){if(!this.#members.has(m.person))this.#members.set(m.person,[]);this.#members.get(m.person).push(m.owner)}}
 get worldId(){return this.#meta.base.worldId}
 get revision(){return this.#meta.base.revision}
 command(kind,p={}){return A.command(this.#meta,kind,p)}
 snapshot(){return copy(merge(this.#meta,this.#pages))}
 audit(){return validateImported(this.snapshot())}
 relations(id){return copy(this.#edges.get(id)||[])}
 members(id){return copy(this.#members.get(id)||[])}
 archive(id){return copy(this.#archives.get(id)||null)}
 #find(id){if(!nat(id))return null;let l=0,r=this.#pages.length;while(l<r){const m=(l+r)>>1;if(this.#pages[m][0].start<=id)l=m+1;else r=m}const p=l-1;if(p<0)return null;const i=this.#pages[p].findIndex(g=>g.start===id);return i<0?null:[p,i,this.#pages[p][i]]}
 lookup(id){return copy(this.#find(id)?.[2]??null)}
 // Immutable page references are not exposed, only detached encoded copies; store caches by identity.
 exportParts(){return {meta:copy(this.#meta),pages:this.#pages.map(copy)}}
 encodeParts(cache){return {meta:JSON.stringify(this.#meta),pages:this.#pages.map(p=>{let v=cache.get(p);if(!v){v=JSON.stringify(p);cache.set(p,v)}return v})}}
 apply(c){checkCommand(c);const m=this.#meta,b=m.base;ok(c.worldId===b.worldId&&nat(c.expectedRevision)&&c.requestId===b.worldId+':'+(c.expectedRevision+1),'REQUEST');const d=digest(c),prior=m.receipts[c.expectedRevision-m.startRevision];if(prior){ok(prior.digest===d,'REQUEST_CONFLICT');return {receipt:copy(prior),replay:true,path:'replay',dirtyPages:0}}ok(c.expectedRevision===b.revision&&m.receipts.length<MAX_RECEIPTS,'STALE_OR_JOURNAL_LIMIT');
 const x=this.#find(c.id),y=c.kind==='trade'?this.#find(c.to):null;
 const changed=new Map(),nextBase={...b};let freeEstate=m.freeEstate,count=this.#count,owners=m.owners,members=m.members,archive=m.archive,relations=b.relations;
 const memberDirty=new Set(),edgeDirty=new Set(),ownerDirty=new Set();let archived=null;
 const add=(a,z)=>{const n=a+z;ok(nat(n),'INTEGER_OVERFLOW');return n};
 const page=p=>{if(!changed.has(p))changed.set(p,this.#pages[p].slice());return changed.get(p)};
 const edit=([p,i,g])=>{const n={...g};page(p)[i]=n;return n};
 const exact=p=>{const r=this.#find(p);ok(r?.[2].kind==='exact','UNKNOWN_EXACT');return r};
 const owner=o=>{const r=this.#owners.get(o);ok(r,'UNKNOWN_OWNER');return r};
 const editOwner=o=>{const z={...o,assets:{...o.assets}};owners=owners.map(v=>v.id===o.id?z:v);ownerDirty.add(o.id);return z};
 const membership=(p,o)=>this.#members.get(p)?.includes(o)??false;
 const history=(g,h)=>{ok(label(h),'EXACT_HISTORY');g.history=[...g.history,h]};
 const transfer=(a,z,f,n)=>{ok(F.includes(f)&&nat(n)&&n>0&&a!==z&&a[f]>=n,'TRANSFER');const v=add(z[f],n);a[f]-=n;z[f]=v};
 const estate=()=>{if(nextBase.estate===b.estate)nextBase.estate={...b.estate};return nextBase.estate};
 const newPerson=g=>{const p=this.#pages.length-1;if(p<0)changed.set(0,[g]);else page(p).push(g);count++;};
 const removeMembers=p=>{members=members.filter(v=>v.person!==p);memberDirty.add(p)};
 const region=r=>ok(nat(r)&&r<10000,'REGION');
 const zero=()=>Object.fromEntries(F.map(f=>[f,0]));
 switch(c.kind){
 case 'move':{region(c.region);ok(x,'UNKNOWN_GROUP');const g=edit(x);g.region=c.region;if(g.kind==='exact'){history(g,'move:'+c.region);members=members.filter(v=>v.person!==g.start||owner(v.owner).kind!=='household'||owner(v.owner).region===c.region);memberDirty.add(g.start)}break;}
 case 'trade':{ok(x&&y&&x[2]!==y[2]&&F.includes(c.field)&&nat(c.amount)&&c.amount>0&&x[2][c.field]>=c.amount,'TRADE');const z=add(y[2][c.field],c.amount);const a=edit(x),t=edit(y);a[c.field]-=c.amount;t[c.field]=z;for(const g of [a,t])if(g.kind==='exact')history(g,'trade:'+c.requestId);break;}
 case 'split':{ok(x?.[2].kind==='synthetic','SPLIT');const [p,i,g]=x,len=g.end-g.start;ok(nat(c.n)&&c.n>0&&c.n<len,'SPLIT');const a={...g,end:g.start+c.n},z={...g,start:g.start+c.n};for(const f of F){a[f]=Number(BigInt(g[f])*BigInt(c.n)/BigInt(len));z[f]=g[f]-a[f]}page(p).splice(i,1,a,z);count++;break;}
 case 'merge':{ok(x?.[2].kind==='synthetic','MERGE');const [p,i,g]=x,q=i+1<this.#pages[p].length?p:p+1,j=q===p?i+1:0,z=this.#pages[q]?.[j];ok(z&&g.end===z.start&&z.kind==='synthetic'&&['region','age','health','skill','income'].every(k=>g[k]===z[k]),'MERGE');const a={...g,end:z.end};for(const f of F)a[f]=add(g[f],z[f]);page(p)[i]=a;page(q).splice(j,1);count--;break;}
 case 'birth':{ok(nat(c.region)&&c.region<10000,'REGION');const id=b.nextId;nextBase.nextId=add(id,1);nextBase.births=add(b.births,1);const g={start:id,end:id+1,region:c.region,age:0,health:3,skill:0,income:0,kind:'synthetic',wallet:0,deposit:0,foodMgC:0,waterMl:0,history:[]};const p=this.#pages.length-1;if(p<0)changed.set(0,[g]);else page(p).push(g);count++;break;}
 case 'death':{ok(x?.[2].kind==='synthetic','EXACT_DEATH_ARCHIVE_REQUIRED');const [p,i,g]=x;nextBase.deaths=add(b.deaths,g.end-g.start);nextBase.estate={...b.estate};freeEstate={...m.freeEstate};for(const f of F){nextBase.estate[f]=add(b.estate[f],g[f]);freeEstate[f]=add(freeEstate[f],g[f])}page(p).splice(i,1);count--;break;}
 case 'createOwner':{ok(id(c.id)&&!this.#owners.has(c.id)&&['household','institution'].includes(c.type),'OWNER');region(c.region);owners=[...owners,{id:c.id,kind:c.type,region:c.region,assets:zero()}].sort((a,b)=>order(a.id,b.id));ownerDirty.add(c.id);break;}
 case 'join':{const p=exact(c.person)[2],o=owner(c.owner);ok(!membership(p.start,o.id),'DUP_MEMBER');if(o.kind==='household')ok(p.region===o.region&&!(this.#members.get(p.start)||[]).some(v=>owner(v).kind==='household'),'HOUSEHOLD');members=[...members,{person:p.start,owner:o.id}].sort((a,b)=>order(memberKey(a),memberKey(b)));memberDirty.add(p.start);break;}
 case 'leave':{ok(membership(c.person,c.owner),'UNKNOWN_MEMBER');members=members.filter(v=>v.person!==c.person||v.owner!==c.owner);memberDirty.add(c.person);break;}
 case 'fund':case 'withdraw':{const p=edit(exact(c.person)),o=editOwner(owner(c.owner));ok(membership(p.start,o.id),'NOT_MEMBER');if(c.kind==='fund'){transfer(p,o.assets,c.field,c.amount);estate()[c.field]=add(b.estate[c.field],c.amount)}else{transfer(o.assets,p,c.field,c.amount);estate()[c.field]=b.estate[c.field]-c.amount;ok(nat(nextBase.estate[c.field]),'ESTATE')}history(p,c.kind+':'+o.id+':'+c.requestId);break;}
 case 'exactBirth':{const p=edit(exact(c.parent)),n=b.nextId;nextBase.nextId=add(n,1);nextBase.births=add(b.births,1);history(p,'parent:'+n);newPerson({start:n,end:n+1,region:p.region,age:0,health:3,skill:0,income:0,kind:'exact',...zero(),history:['simulated-birth:'+p.start]});break;}
 case 'link':{exact(c.from);exact(c.to);ok(c.from!==c.to&&id(c.type),'RELATION');const e=[c.from,c.to,c.type],k=JSON.stringify(e);ok(!(this.#edges.get(c.from)||[]).some(v=>JSON.stringify(v)===k),'RELATION_ORDER_DUPLICATE');relations=[...relations,e].sort((a,b)=>order(JSON.stringify(a),JSON.stringify(b)));edgeDirty.add(c.from);edgeDirty.add(c.to);break;}
 case 'exactDeath':{const [p,i,g]=exact(c.person);ok(c.beneficiary===null||membership(g.start,c.beneficiary),'NOT_MEMBER');const beneficiary=c.beneficiary===null?(freeEstate={...freeEstate}):editOwner(owner(c.beneficiary)).assets;const edges=this.#edges.get(g.start)||[];archived={person:g,revision:add(b.revision,1),relations:edges.slice(),members:(this.#members.get(g.start)||[]).slice(),beneficiary:c.beneficiary??'freeEstate'};archive=[...archive,archived].sort((a,b)=>a.person.start-b.person.start);for(const f of F){beneficiary[f]=add(beneficiary[f],g[f]);estate()[f]=add(b.estate[f],g[f])}nextBase.deaths=add(b.deaths,1);page(p).splice(i,1);count--;removeMembers(g.start);edgeDirty.add(g.start);for(const e of edges){edgeDirty.add(e[0]);edgeDirty.add(e[1])}relations=relations.filter(e=>e[0]!==g.start&&e[1]!==g.start);break;}
 default:throw Error('COMMAND');}
 ok(count<=120000,'GROUP_BUDGET');const rev=add(b.revision,1);nextBase.revision=rev;nextBase.relations=relations;
 const receipt={requestId:c.requestId,digest:d,revision:rev};const next=deepFreeze({...m,base:nextBase,freeEstate,owners,members,archive,receipts:[...m.receipts,receipt]});
 const pages=[];for(let p=0;p<Math.max(this.#pages.length,1);p++){if(!changed.has(p)){if(this.#pages[p])pages.push(this.#pages[p]);continue}const v=changed.get(p);if(v.length>PAGE){const mid=Math.ceil(v.length/2);pages.push(deepFreeze(v.slice(0,mid)),deepFreeze(v.slice(mid)))}else if(v.length)pages.push(deepFreeze(v))}
 // Prepare all affected index entries before publishing. Unchanged entries are retained.
 const mUpdates=new Map([...memberDirty].map(p=>[p,[]])),eUpdates=new Map([...edgeDirty].map(p=>[p,[]]));
 if(mUpdates.size)for(const v of members)if(mUpdates.has(v.person))mUpdates.get(v.person).push(v.owner);
 if(eUpdates.size)for(const e of relations)for(const p of e.slice(0,2))if(eUpdates.has(p))eUpdates.get(p).push(e);
 const oUpdates=owners.filter(o=>ownerDirty.has(o.id));
 this.#meta=next;this.#pages=pages;this.#count=count;
 for(const [p,v] of mUpdates)v.length?this.#members.set(p,v):this.#members.delete(p);
 for(const [p,v] of eUpdates)v.length?this.#edges.set(p,v):this.#edges.delete(p);
 for(const o of oUpdates)this.#owners.set(o.id,o);if(archived)this.#archives.set(archived.person.start,archived);return {receipt:copy(receipt),replay:false,path:'local',dirtyPages:changed.size};
 }
}
