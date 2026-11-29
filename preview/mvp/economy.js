// MVP-11 synthetic village: inventory-backed barter, no currency.
import {validateFoodWeb} from './food-web.js';
import {STOICH} from './biogeochemistry.js';
import {transferStock} from './environment.js';
import {validateHumans} from './humans.js';
const DT=60000000n, schema='mvp-village-v1', E=['C','N','P'], K=['water',...E], W=.00001,F=.000001;
const unit={water:'m3',C:'kg_C',N:'kg_N',P:'kg_P'};
const check=(v,c)=>{if(!v)throw Error('MVP_ECON_'+c);};
const nn=v=>Number.isFinite(v)&&v>=0, int=v=>Number.isSafeInteger(v)&&v>=0;
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const total=o=>Object.values(o).reduce((a,b)=>a+b,0);
const zero=()=>({water:0,C:0,N:0,P:0});
const counts=()=>({laborMinutes:0,production:0,trades:0,consumption:0,rejectedTrades:0,shortages:0});
const same=(a,b)=>Object.keys(a).sort().join('|')===Object.keys(b).sort().join('|');
function pools(world,e){
 const b=world.food.bgc,v={water:{...b.heat.planet.water,ice:b.heat.iceM3},...validateFoodWeb(world.food)};
 for(const k of K)for(const [id,s] of Object.entries(e.inventory))v[k]['stock:'+id]=s[k];
 return v;
}
const totals=(w,e)=>Object.fromEntries(Object.entries(pools(w,e)).map(([k,v])=>[k,total(v)]));
export function validateVillage(e,h,w){
 validateHumans(h,w.ticks,30);
 check(e?.schema===schema&&e.tick===String(w.ticks)&&h.people.length>=10&&h.people.length<=30&&h.people.length%2===0,'STATE');
 check(Object.keys(e.inventory).sort().join('|')===h.people.map(p=>p.id).sort().join('|'),'OWNERS');
 for(const s of Object.values(e.inventory)){
  check(same(s,zero())&&K.every(k=>nn(s[k])),'INVENTORY');
  for(const k of ['N','P'])check(close(s[k],s.C*STOICH[k]),'FOOD_BUNDLE');
 }
 check(same(e.initial,zero())&&K.every(k=>nn(e.initial[k]))&&same(e.cumulative,counts())&&Object.values(e.cumulative).every(int),'COUNTERS');
 check(e.last===null||(e.last.tick===e.tick&&Array.isArray(e.last.postings)&&e.last.postings.length<=600&&e.last.postings.every(p=>K.includes(p.resource)&&p.unit===unit[p.resource]&&nn(p.amount)&&typeof p.from==='string'&&typeof p.to==='string'&&p.from!==p.to)&&same(e.last.counts,counts())&&Object.values(e.last.counts).every(int)&&K.every(k=>close(e.last.residual[k],0))),'LAST');
 const t=totals(w,e);for(const k of K)check(close(t[k],e.initial[k]),'GLOBAL_'+k);return e;
}
export function createVillage(w,h){
 check(w.ticks===0n,'START_TICK');
 const e={schema,tick:String(w.ticks),inventory:Object.fromEntries(h.people.map(p=>[p.id,zero()])),initial:zero(),cumulative:counts(),last:null};
 e.initial=totals(w,e);return validateVillage(e,h,w);
}
// Check both legs before any posting. No credit or negative stocks.
export function barterCandidate(v,foodOwner,waterOwner,post){
 const f='stock:'+foodOwner,w='stock:'+waterOwner;
 if(f===w||!Object.hasOwn(v.C,f)||!Object.hasOwn(v.water,w)||v.C[f]<F||v.water[w]<W)return false;
 const r=F/v.C[f],a={C:F,N:v.N[f]*r,P:v.P[f]*r};
 if(E.some(k=>!nn(a[k])||a[k]>v[k][f]))return false;
 for(const k of E)post('trade',k,f,w,a[k]);
 post('trade','water',w,f,W);return true;
}
export function advanceVillage(previous,nature,h,e){
 validateVillage(e,h,previous);check(nature.ticks===previous.ticks+DT,'CLOCK');
 const people=structuredClone(h.people),v=pools(nature,e),before=Object.fromEntries(K.map(k=>[k,total(v[k])])),postings=[],c=counts(),outcomes=[];
 for(const k of K)check(close(before[k],e.initial[k]),'NATURE_BALANCE');
 const post=(kind,k,from,to,amount)=>{v[k]=transferStock(v[k],{from,to,amount,unit:unit[k]},unit[k]);postings.push({kind,resource:k,unit:unit[k],from,to,amount});};
 const out=(p,kind,accepted,reason,amount=0,u=null)=>outcomes.push({id:p.id+':'+nature.ticks+':'+kind,tick:String(nature.ticks),agentId:p.id,kind,accepted,reason,amount,unit:u,location:p.location});
 function foodMove(kind,from,to,amount){
  const r=amount/v.C[from],a={C:amount,N:v.N[from]*r,P:v.P[from]*r};
  for(const k of E)post(kind,k,from,kind==='consume'&&k!=='C'?'available':to,a[k]);
 }
 for(const p of people){
  if(!p.alive)continue;p.thirst++;p.hunger++;c.laborMinutes++;const id='stock:'+p.id;
  if(p.location==='land'){
   const q=Math.min(3*F,Math.max(0,8*F-v.C[id]),v.C.plant);
   if(q>0){foodMove('produce','plant',id,q);c.production++;out(p,'produce',true,'food',q,'kg_C');}
   else{c.shortages++;out(p,'produce',false,'no_food_or_capacity');}
  }else{
   const q=Math.min(3*W,Math.max(0,8*W-v.water[id]),v.water.river);
   if(q>0){post('produce','water','river',id,q);c.production++;out(p,'produce',true,'water',q,'m3');}
   else{c.shortages++;out(p,'produce',false,'no_water_or_capacity');}
  }
 }
 // Abstract two-site exchange; transport time/cost omitted.
 for(let i=0;i<people.length;i+=2){
  const a=people[i],b=people[i+1];if(!a.alive||!b.alive)continue;
  const food=a.location==='land'?a:b,water=a.location==='river'?a:b;
  const ok=food.location==='land'&&water.location==='river'&&barterCandidate(v,food.id,water.id,post);
  if(ok)c.trades++;else c.rejectedTrades++;out(food,'trade',ok,ok?'barter':'insufficient_inventory',ok?F:0,'kg_C');
 }
 for(const p of people){
  if(!p.alive)continue;const id='stock:'+p.id;
  if(v.water[id]>=W){post('consume','water',id,'atmosphere',W);p.thirst=0;c.consumption++;out(p,'drink',true,'inventory',W,'m3');}
  else{c.shortages++;out(p,'drink',false,'insufficient_inventory');}
  if(v.C[id]>=F){foodMove('consume',id,'atmosphere',F);p.hunger=0;c.consumption++;out(p,'eat',true,'inventory',F,'kg_C');}
  else{c.shortages++;out(p,'eat',false,'insufficient_inventory');}
  if(p.thirst>=1440||p.hunger>=10080)p.alive=false;
 }
 const f=nature.food,b=f.bgc,heat=b.heat,p=heat.planet;
 const water=Object.fromEntries(Object.keys(p.water).map(k=>[k,v.water[k]]));
 const nextB={...b,heat:{...heat,planet:{...p,water,carbon:{plant:v.C.plant,atmosphere:v.C.atmosphere}}},nitrogen:{...b.nitrogen,plant:v.N.plant,available:v.N.available},phosphorus:{...b.phosphorus,plant:v.P.plant,available:v.P.available}};
 const state={...nature,food:{...f,bgc:nextB}};
 const inventory=Object.fromEntries(people.map(p=>[p.id,Object.fromEntries(K.map(k=>[k,v[k]['stock:'+p.id]]))]));
 const humans={...h,tick:String(nature.ticks),people,outcomes:outcomes.slice(-120)};
 const residual=Object.fromEntries(K.map(k=>[k,total(v[k])-before[k]]));
 for(const k of K)check(close(residual[k],0),'INTERVAL_'+k);
 const cumulative=Object.fromEntries(Object.keys(c).map(k=>[k,e.cumulative[k]+c[k]]));
 const economy={...e,tick:String(nature.ticks),inventory,cumulative,last:{tick:String(nature.ticks),counts:c,postings,residual}};
 validateVillage(economy,humans,state);return {state,humans,economy};
}
export function observeVillage(e,h,w){
 validateVillage(e,h,w);
 return {...structuredClone(e),inventoryTotals:Object.fromEntries(K.map(k=>[k,Object.values(e.inventory).reduce((a,b)=>a+b[k],0)])),systemTotals:totals(w,e),scope:'synthetic barter; no currency, transport cost or calibrated physiology'};
}
