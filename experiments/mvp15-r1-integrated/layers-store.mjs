// Self-contained checkpoints. No history replay or external base dictionary.
// Field order is significant for canonical JSON, including sparse learning maps.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {KINDS} from '../human-h07/cognition.mjs';
import {validate} from '../mvp15-a3-hocf/engine.mjs';
const digest=x=>createHash('sha256').update(x).digest();
const magic=Buffer.from('D12L1'),limit=64*1024*1024;
const kind=Object.fromEntries(KINDS.map((k,i)=>[k,i]));
const base='lo hi cls home role region wallet food water hunger thirst fatigue skill acts denied moves last next lastKind profile studyEvents'.split(' ');
const detail='schema trait belief memory estimates semantic goal blocked calls plans changed expanded accepted denied last'.split(' ');
const matches=(x,keys)=>Object.keys(x).join(' ')===keys.join(' ');
const unpack=(keys,row)=>Object.fromEntries(keys.map((key,i)=>[key,row[i]]));
function encodeMind(d){
 if(!matches(d,detail)||!matches(d.belief,KINDS))return d;
 const belief=[],memory=[],estimates=[],semantic=[];
 for(const k of KINDS){
  const b=d.belief[k];if(Object.keys(b).join()!=='success,failure,value')return d;
  if(b.success!==1||b.failure!==1||b.value!==0)belief.push(kind[k],b.success,b.failure,b.value);
 }
 for(const m of d.memory){
  if(!/^R[0-7]$/.test(m.site)||Object.keys(m).join()!=='kind,site,accepted,time')return d;
  memory.push(m.time*256+(+m.site[1])*32+kind[m.kind]*2+(+m.accepted));
 }
 for(const k in d.estimates){
  const u=d.estimates[k];if(Object.keys(u).join()!=='n,p,q,last')return d;
  estimates.push(kind[k],u.n,u.p,u.q,u.last);
 }
 for(const k in d.semantic){
  const u=d.semantic[k];if(Object.keys(u).join()!=='success,failure')return d;
  semantic.push(k,u.success,u.failure);
 }
 return [d.schema,d.trait,belief,memory,estimates,semantic,d.goal,d.blocked,d.calls,d.plans,d.changed,d.expanded,d.accepted,d.denied,d.last];
}
function decodeMind(row){
 if(!Array.isArray(row))return row;
 const d=unpack(detail,row),b=d.belief,e=d.estimates,s=d.semantic;
 d.belief=Object.fromEntries(KINDS.map(k=>[k,{success:1,failure:1,value:0}]));
 for(let i=0;i<b.length;i+=4)d.belief[KINDS[b[i]]]={success:b[i+1],failure:b[i+2],value:b[i+3]};
 d.memory=d.memory.map(v=>({kind:KINDS[(v>>1)&15],site:'R'+((v>>5)&7),accepted:!!(v&1),time:Math.floor(v/256)}));
 d.estimates={};for(let i=0;i<e.length;i+=5)d.estimates[KINDS[e[i]]]={n:e[i+1],p:e[i+2],q:e[i+3],last:e[i+4]};
 d.semantic={};for(let i=0;i<s.length;i+=3)Object.defineProperty(d.semantic,s[i],{value:{success:s[i+1],failure:s[i+2]},enumerable:true,writable:true,configurable:true});
 return d;
}
export function pack(s){
 validate(s);
 const profiles=[],ids=new Map(),withDetail=base.concat('detail');
 const rows=s.groups.map(g=>{
  if(!matches(g,g.detail?withDetail:base))return g;
  const key=JSON.stringify(g.profile);
  if(!ids.has(key)){ids.set(key,profiles.length);profiles.push(g.profile)}
  const a=base.map(k=>k==='profile'?ids.get(key):g[k]);
  if(g.detail)a.push(encodeMind(g.detail));
  return a;
 });
 const data=Buffer.from(JSON.stringify([{...s,groups:rows},profiles]));
 assert(data.length+37<=limit);
 return Buffer.concat([magic,digest(data),data]);
}
export function unpackState(raw){
 assert(Buffer.isBuffer(raw)&&raw.length>37&&raw.length<=limit&&raw.subarray(0,5).equals(magic),'LAYER_FORMAT');
 const data=raw.subarray(37);
 assert(digest(data).equals(raw.subarray(5,37)),'LAYER_HASH');
 const [s,profiles]=JSON.parse(data.toString());
 assert(Array.isArray(profiles)&&s.groups.length<=1000000);
 s.groups=s.groups.map(a=>{
  if(!Array.isArray(a))return a;
  assert(a.length===base.length||a.length===base.length+1);
  const g=unpack(base,a);assert(profiles[g.profile]);g.profile={...profiles[g.profile]};
  if(a.length>base.length)g.detail=decodeMind(a.at(-1));return g;
 });
 return validate(s);
}
