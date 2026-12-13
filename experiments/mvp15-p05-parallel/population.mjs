import {createHash} from 'node:crypto';
export const SCHEMA='ws-p05-isolated-v0.1';
const ok=(v,m)=>{if(!v)throw Error(m)};
const nat=x=>Number.isSafeInteger(x)&&x>=0;
const sum=(a,b)=>{const n=a+b;ok(nat(n),'INTEGER_OVERFLOW');return n};
const clone=x=>JSON.parse(JSON.stringify(x));
const keys=(x,k)=>x&&Object.keys(x).sort().join(',')===k.split(',').sort().join(',');
const hash=x=>createHash('sha256').update(x).digest('hex');
const size=r=>r.end-r.start;
const label=(x)=>typeof x==='string'&&x.length>0&&x.length<=128;
const groupKeys='start,end,region,age,health,skill,income,kind,wallet,deposit,foodMgC,waterMl,history';
const fields=['wallet','deposit','foodMgC','waterMl'];
export function validate(s){
 ok(keys(s,'schema,worldId,revision,nextId,initialPopulation,births,deaths,initialAssets,estate,groups,relations')&&s.schema===SCHEMA&&label(s.worldId),'SCHEMA');
 for(const k of ['revision','nextId','initialPopulation','births','deaths'])ok(nat(s[k]),'COUNTER');
 ok(Array.isArray(s.groups)&&Array.isArray(s.relations)&&keys(s.initialAssets,fields.join(','))&&keys(s.estate,fields.join(',')),'SHAPE');
 let count=0,last=0;const totals={...s.estate};const exact=new Set();
 for(const f of fields)ok(nat(totals[f])&&nat(s.initialAssets[f]),'ASSET');
 for(const r of s.groups){
  ok(keys(r,groupKeys)&&nat(r.start)&&nat(r.end)&&r.start>=last&&r.end>r.start&&r.end<=s.nextId,'ID_OVERLAP_OR_RANGE');last=r.end;
  ok(nat(r.region)&&r.region<10000&&nat(r.age)&&r.age<4&&nat(r.health)&&r.health<4&&nat(r.skill)&&r.skill<4&&nat(r.income)&&r.income<4,'BIN');
  ok(['exact','synthetic'].includes(r.kind)&&Array.isArray(r.history),'KIND');
  if(r.kind==='exact'){ok(size(r)===1&&r.history.every(label),'EXACT_HISTORY');exact.add(r.start)}else ok(r.history.length===0,'SYNTHETIC_HISTORY');
  count=sum(count,size(r));for(const f of fields){ok(nat(r[f]),'ASSET');totals[f]=sum(totals[f],r[f]);}
 }
 ok(sum(count,s.deaths)===sum(s.initialPopulation,s.births)&&s.nextId===sum(s.initialPopulation,s.births),'POPULATION');
 for(const f of fields)ok(totals[f]===s.initialAssets[f],'ASSET_CONSERVATION');
 let prev='';for(const e of s.relations){ok(Array.isArray(e)&&e.length===3&&exact.has(e[0])&&exact.has(e[1])&&e[0]!==e[1]&&label(e[2]),'RELATION');const k=JSON.stringify(e);ok(k>prev,'RELATION_ORDER_DUPLICATE');prev=k;}
 return s;
}
export function opening(n,chunk=1000,seed=1){
 ok(nat(n)&&n>0&&n<=100000000&&nat(chunk)&&chunk>0&&nat(seed),'OPENING');
 const groups=[],initialAssets={wallet:0,deposit:0,foodMgC:0,waterMl:0},estate={...initialAssets};
 for(let i=0;i<n;){const end=i===0?1:Math.min(n,i+chunk),m=end-i,j=groups.length,bin=(j+seed%97)%4;
 const r={start:i,end,region:j%100,age:bin,health:(j+1)%4,skill:(j+2)%4,income:(j+3)%4,kind:i===0?'exact':'synthetic',wallet:m*(10+bin),deposit:m*2,foodMgC:m*100,waterMl:m*200,history:i===0?['opening']:[]};
 for(const f of fields)initialAssets[f]=sum(initialAssets[f],r[f]);groups.push(r);i=end;}
 return validate({schema:SCHEMA,worldId:'p05-fixture-'+seed,revision:0,nextId:n,initialPopulation:n,births:0,deaths:0,initialAssets,estate,groups,relations:[]});
}
export function observe(s){validate(s);const out={population:0,exact:0,synthetic:0,regions:{},joint:{},assets:{...s.estate}};
 for(const r of s.groups){const n=size(r),k=[r.region,r.age,r.health,r.skill,r.income].join(':');out.population+=n;out[r.kind]+=n;out.regions[r.region]=(out.regions[r.region]||0)+n;out.joint[k]=(out.joint[k]||0)+n;for(const f of fields)out.assets[f]+=r[f];}return out;}
export function transact(s,cmd){
 validate(s);ok(cmd.worldId===s.worldId&&cmd.expectedRevision===s.revision&&cmd.requestId===s.worldId+':'+(s.revision+1),'STALE_OR_DUPLICATE');
 const d=clone(s);const find=id=>{const i=d.groups.findIndex(r=>r.start===id);ok(i>=0,'UNKNOWN_GROUP');return i;};
 const split=(id,n)=>{const i=find(id),a=d.groups[i];ok(a.kind==='synthetic'&&nat(n)&&n>0&&n<size(a),'SPLIT');const b={...a,start:a.start+n};for(const f of fields){const q=Number(BigInt(a[f])*BigInt(n)/BigInt(size(a)));b[f]=a[f]-q;a[f]=q;}a.end=b.start;d.groups.splice(i+1,0,b);};
 switch(cmd.kind){
 case 'split':split(cmd.id,cmd.n);break;
 case 'merge':{const i=find(cmd.id),a=d.groups[i],b=d.groups[i+1];ok(b&&a.end===b.start&&a.kind==='synthetic'&&b.kind==='synthetic'&&['region','age','health','skill','income'].every(k=>a[k]===b[k]),'MERGE');a.end=b.end;for(const f of fields)a[f]=sum(a[f],b[f]);d.groups.splice(i+1,1);break;}
 case 'move':{ok(nat(cmd.region)&&cmd.region<10000,'REGION');const r=d.groups[find(cmd.id)];r.region=cmd.region;if(r.kind==='exact')r.history.push('move:'+cmd.region);break;}
 case 'trade':{const a=d.groups[find(cmd.id)],b=d.groups[find(cmd.to)];ok(a!==b&&fields.includes(cmd.field)&&nat(cmd.amount)&&cmd.amount>0&&a[cmd.field]>=cmd.amount,'TRADE');a[cmd.field]-=cmd.amount;b[cmd.field]=sum(b[cmd.field],cmd.amount);for(const r of [a,b])if(r.kind==='exact')r.history.push('trade:'+cmd.requestId);break;}
 case 'birth':{ok(nat(cmd.region)&&cmd.region<10000,'REGION');const id=d.nextId;d.nextId=sum(id,1);d.births=sum(d.births,1);d.groups.push({start:id,end:id+1,region:cmd.region,age:0,health:3,skill:0,income:0,kind:'synthetic',wallet:0,deposit:0,foodMgC:0,waterMl:0,history:[]});break;}
 case 'death':{const i=find(cmd.id),r=d.groups[i];ok(r.kind==='synthetic','EXACT_DEATH_ARCHIVE_REQUIRED');d.deaths=sum(d.deaths,size(r));for(const f of fields)d.estate[f]=sum(d.estate[f],r[f]);d.groups.splice(i,1);break;}
 default:throw Error('UNKNOWN_COMMAND');}
 d.revision=sum(d.revision,1);return validate(d);
}
export function save(s){validate(s);const payload=JSON.stringify(s);return JSON.stringify({schema:SCHEMA,payload,sha256:hash(payload)});}
export function restore(raw){ok(typeof raw==='string'&&raw.length<=64*1024*1024,'SAVE_LIMIT');const p=JSON.parse(raw);ok(keys(p,'schema,payload,sha256')&&p.schema===SCHEMA&&typeof p.payload==='string'&&hash(p.payload)===p.sha256,'CHECKSUM');return validate(JSON.parse(p.payload));}
export const command=(s,kind,params={})=>({...params,kind,worldId:s.worldId,expectedRevision:s.revision,requestId:s.worldId+':'+(s.revision+1)});
