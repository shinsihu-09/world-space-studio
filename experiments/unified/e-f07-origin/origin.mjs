import fs from 'node:fs';
import {api as base} from '../e-f07-organ/organ.mjs';
function instrument(source){
  const replace=(a,b)=>{if(source.split(a).length!==2)throw Error("ANCHOR: "+a);source=source.replace(a,b)};
  replace('function step(old,f=forcing(old)){','function step(old,f=forcing(old),observe=()=>{},clipFraction=.8){\n  check(Number.isFinite(clipFraction)&&clipFraction>=0&&clipFraction<=1,"CLIP_FRACTION");');
  replace('a[k][from]-=q;a[k][to]+=q','observe(k,from,to,q);a[k][from]-=q;a[k][to]+=q');
  replace('const q=a[k].leaf*.8;','const q=a[k].leaf*clipFraction;');
  return source;
}
function tracker(physical){
 const KEYS=["C","N"], PLANT=new Set(["leaf","root","crown","rootReserve","crownReserve","mobile","harvest"]), BELOW=new Set(["root","crown","rootReserve","crownReserve"]);
 const clone=x=>JSON.parse(JSON.stringify(x)), sum=x=>Object.values(x).reduce((a,b)=>a+b,0), ok=(x,m)=>{if(!x)throw Error(m)}, near=(a,b)=>Math.abs(a-b)<=1e-10;
 const nn=x=>Number.isFinite(x)&&x>=0;
 function init(options,protocol=false){
  const s=physical.init(options), tag={},retained={},initial={},lost={C:0,N:0};
  for(const k of KEYS){tag[k]=Object.fromEntries(Object.entries(s.stock[k]).map(([p,v])=>[p,BELOW.has(p)?v:0]));retained[k]={...tag[k]};initial[k]=sum(tag[k])}
  const state={schema:"e-f07-origin-v1",protocol,physical:s,tag,retained,initial,lost};
  if(protocol)harvest(state);
  validate(state);return state;
 }
 function validate(x){
  ok(x&&x.schema==="e-f07-origin-v1"&&typeof x.protocol==="boolean","SCHEMA");physical.validate(x.physical);
  for(const k of KEYS){
   const a=x.physical.stock[k], t=x.tag[k], r=x.retained[k];
   ok(Object.keys(t).length===Object.keys(a).length&&Object.keys(r).length===Object.keys(a).length&&nn(x.initial[k])&&nn(x.lost[k]),"KEYS");
   for(const p of Object.keys(a))ok(nn(t[p])&&nn(r[p])&&t[p]<=a[p]+1e-12&&r[p]<=t[p]+1e-12&&(PLANT.has(p)||r[p]===0),"TAG_STOCK");
   ok(near(sum(t),x.initial[k]),"ANCESTRY_BALANCE");
   ok(near(sum(r)+x.lost[k],x.initial[k]),"RETAINED_BALANCE");
  }
 }
 function transfer(x,shadow,k,from,to,q){
  const a=shadow[k];ok(nn(q)&&q<=a[from],"TRANSFER");
  if(KEYS.includes(k)&&q>0){
   const t=x.tag[k],r=x.retained[k];
   const z=q===a[from]?t[from]:Math.min(t[from],q*(t[from]/a[from]));
   const y=q===a[from]?r[from]:Math.min(r[from],q*(r[from]/a[from]));
   t[from]-=z;t[to]+=z;r[from]-=y;
   if(PLANT.has(to))r[to]+=y;else x.lost[k]+=y;
  }
  a[from]-=q;a[to]+=q;
 }
 function harvest(x){
  const s=x.physical;
  for(const k of ["C","N","P"]){const q=s.stock[k].leaf;transfer(x,s.stock,k,"leaf","harvest",q);s.ledger["harvest"+k]+=q}
 }
 function step(old,f){
  validate(old);const x=clone(old),s=x.physical, shadow=clone(s.stock);
  if(s.day===0)shadow.N.mineral+=s.options.nAdd;
  const newState=physical.step(s,f,(k,from,to,q)=>transfer(x,shadow,k,from,to,q),x.protocol?0:.8);
  for(const k of ["C","N","P"])for(const p of Object.keys(shadow[k]))ok(shadow[k][p]===newState.stock[k][p],"TRACE_PHYSICAL");
  x.physical=newState;
  if(x.protocol&&s.options.clip&&newState.day%s.options.clip===0)harvest(x);
  validate(x);return x;
 }
 function metrics(x){const s=x.physical,l=s.ledger;return {day:s.day,harvestC:s.stock.C.harvest,harvestN:s.stock.N.harvest,oldHarvestC:x.tag.C.harvest,oldHarvestN:x.tag.N.harvest,retainedHarvestC:x.retained.C.harvest,retainedHarvestN:x.retained.N.harvest,grossReserveN:l.shootReserveN,grossMobileN:l.shootNewN,leafC:s.stock.C.leaf,rootC:s.stock.C.root,water:s.water,ancestryResidualC:Math.abs(sum(x.tag.C)-x.initial.C),ancestryResidualN:Math.abs(sum(x.tag.N)-x.initial.N),retainedResidualC:Math.abs(sum(x.retained.C)+x.lost.C-x.initial.C),retainedResidualN:Math.abs(sum(x.retained.N)+x.lost.N-x.initial.N)}}
 return {init,step,validate,metrics,physical};
}
const source=fs.readFileSync(new URL('../e-f07-organ/organ.mjs',import.meta.url),'utf8');
const physical=(await import('data:text/javascript;base64,'+Buffer.from(instrument(source)).toString('base64'))).api;
export const trace=tracker(physical);
export {base};
