// W03 isolated E/H bridge. Uses real pinned H07 policy, not the full urban engine.
import * as E from '../../preview/w02-natural/world-manager.js';
import {createPlanetWater} from '../../preview/w02-natural/planet-water.js';
import {createPlanetHeat} from '../../preview/w02-natural/planet-heat.js';
import {createBiogeochemistry,STOICH} from '../../preview/w02-natural/biogeochemistry.js';
import {createFoodWeb} from '../../preview/w02-natural/food-web.js';
import {createDisturbanceWorld} from '../../preview/w02-natural/disturbance.js';
import {STEP,SCHEMA,createCognition,propose,applyReceipts} from '../human-f10/policy.mjs';
import {attach,validateH07} from '../human-h07/cognition.mjs';
const CONTRACT='ws-w03-bridge-v1', check=(v,c)=>{if(!v)throw Error('W03_'+c)}, nn=x=>Number.isFinite(x)&&x>=0;
const sum=a=>a.reduce((s,x)=>s+x,0), close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const clones=x=>structuredClone(x), equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const keys=['water','C','N','P'], bio=['C','N','P'];
const ratio=k=>k==='C'?1:STOICH[k];
function totals(w){
 const o=E.observeWorld(w.nature),food=sum(w.people.map(p=>p.foodKgC)),water=sum(w.people.map(p=>p.waterM3));
 return {water:sum(Object.values(o.water))+water,...Object.fromEntries(bio.map(k=>[k,sum(Object.values(o.elements[k]))+food*ratio(k)]))};
}
function validate(w){
 check(w?.schema===CONTRACT&&['normal','shortage'].includes(w.mode)&&w.worldId==='w03-'+w.mode+'-'+w.people?.length&&Number.isSafeInteger(w.revision)&&w.revision>=0&&w.nature.ticks===BigInt(w.revision)*STEP,'CLOCK');
 check([0,10].includes(w.people.length)&&new Set(w.people.map(p=>p.id)).size===w.people.length&&w.people.every(p=>typeof p.id==='string'&&p.cellId==='A'&&nn(p.foodKgC)&&nn(p.waterM3)),'PEOPLE');
 if(w.people.length){check(w.cognition?.worldId===w.worldId&&w.cognition.tick===String(w.nature.ticks)&&w.cognition.people.length===w.people.length&&w.people.every(p=>w.cognition.people.some(q=>q.id===p.id)),'H_CLOCK');validateH07(w.cognition);}else check(w.cognition===null,'H_EMPTY');
 check(w.initial&&keys.every(k=>nn(w.initial[k]))&&keys.every(k=>close(totals(w)[k],w.initial[k])),'CONSERVATION');
 check(w.counts&&['accepted','rejected','seekFood','seekWater','eat','drink','workDenied'].every(k=>Number.isSafeInteger(w.counts[k])&&w.counts[k]>=0),'COUNTS');
 check(Array.isArray(w.last)&&w.last.length<=10&&new Set(w.last.map(r=>r.id)).size===w.last.length,'JOURNAL');
 return w;
}
export function createWorld(n=0,mode='normal'){
 check([0,10].includes(n)&&['normal','shortage'].includes(mode),'INPUT');
 // One 10,000 m² illustrative compartment. Shortage redistributes initial C/water,
 // never adds a new stock after opening. A is H07's canonical site ID, no GIS claim.
 const scarce=mode==='shortage',plant=scarce?.001:10,river=scarce?0:20,soil=scarce?5:100;
 const planet=createPlanetWater({areaM2:10000,soilCapacityM3:200,atmosphere:100,surface:50,soil,river,ocean:1000+(100-soil)+(20-river),plantCarbonKg:plant,atmosphereCarbonKg:1000+(10-plant)});
 const heat=createPlanetHeat({planet,longitudeDeg:180});
 const bgc=createBiogeochemistry({heat,litterCarbonKg:5,soilCarbonKg:50,availableN:10,availableP:1});
 // Hold C/N/P total equal across the two scenarios by reallocating plant nutrients.
 bgc.nitrogen.available+=(10-plant)*STOICH.N;bgc.phosphorus.available+=(10-plant)*STOICH.P;
 const food=createFoodWeb({bgc,herbivore:2,predator:.5,aquaticProducer:3,aquaticConsumer:1,aquaticDetritus:.5,dissolved:100});
 const nature=E.createWorldManager({synthetic:createDisturbanceWorld({food,seed:1})});
 const worldId='w03-'+mode+'-'+n,people=Array.from({length:n},(_,i)=>({id:'H'+(i+1),cellId:'A',ageDays:25*365,waterM3:0,foodKgC:0}));
 let cognition=null;if(n){cognition=createCognition({schema:SCHEMA,worldId,tick:'0',people:people.map((p,i)=>({...p,alive:true,hunger:(i%5)*40,thirst:(i%7)*20}))});attach({cognition,people},'adaptive');}
 const w={schema:CONTRACT,worldId,mode,revision:0,nature,people,cognition,initial:null,last:[],counts:{accepted:0,rejected:0,seekFood:0,seekWater:0,eat:0,drink:0,workDenied:0}};
 w.initial=totals(w);return validate(w);
}
export function observe(w){
 validate(w);const o=E.observeWorld(w.nature),area=w.nature.state.food.bgc.heat.planet.areaM2;
 const risk=Math.max(0,Math.min(1,1-o.water.soil/(area*.0075)));
 return {mode:'h01',worldId:w.worldId,tick:String(w.nature.ticks),revision:w.revision,people:w.people.map(p=>({...p,school:false,neighbor:null,localWaterM3:o.water.river,localFoodKgC:o.elements.C.plant,risk,mealDemandLimited:true}))};
}
export function requests(w){return w.cognition?propose(w.cognition,observe(w)):[];}
function transfer(nature,p,kind,amount){
 const b=nature.state.food.bgc,pl=b.heat.planet,carbon=pl.carbon;
 const posts=[];
 function move(stock,from,to,q,unit){check(nn(q)&&nn(stock[from])&&q<=stock[from]&&nn(stock[to]),'STOCK');stock[from]-=q;stock[to]+=q;posts.push({from,to,amount:q,unit});}
 if(kind==='seekWater'){check(pl.water.river>=amount,'WATER');pl.water.river-=amount;p.waterM3+=amount;posts.push({from:'E:river',to:p.id+':water',amount,unit:'m3'});}
 if(kind==='drink'){check(p.waterM3>=amount,'WATER');p.waterM3-=amount;pl.water.atmosphere+=amount;posts.push({from:p.id+':water',to:'E:atmosphere',amount,unit:'m3'});}
 if(kind==='seekFood'){
  for(const k of bio){const stock=k==='C'?carbon:k==='N'?b.nitrogen:b.phosphorus,q=amount*ratio(k);check(stock.plant>=q,'FOOD');stock.plant-=q;posts.push({from:'E:plant',to:p.id+':food',amount:q,unit:'kg_'+k});}
  p.foodKgC+=amount;
 }
 if(kind==='eat'){
  check(p.foodKgC>=amount,'FOOD');p.foodKgC-=amount;
  for(const k of bio){const stock=k==='C'?b.detritalCarbon:k==='N'?b.nitrogen:b.phosphorus,q=amount*ratio(k);stock.litter+=q;posts.push({from:p.id+':food',to:'E:litter',amount:q,unit:'kg_'+k});}
 }
 return posts;
}
export function advance(w,{event='none',intents=requests(w),expectedRevision=w.revision,injectFailure=false}={}){
 validate(w);check(expectedRevision===w.revision,'STALE');
 const o=observe(w),expected=requests(w);check(Array.isArray(intents)&&equal(intents,expected),'REQUEST_MISMATCH');
 // Copy-on-commit: no original object mutation if a later receipt fails.
 const next=clones(w);next.nature=clones(E.advanceWorldManager(w.nature,{event}));next.revision++;next.last=[];
 const order=intents.length?[...intents.slice(w.revision%intents.length),...intents.slice(0,w.revision%intents.length)]:[];
 const receipts=[];
 for(const q of order){
  const p=next.people.find(x=>x.id===q.agentId),b=next.nature.state.food.bgc,pl=b.heat.planet;
  let accepted=false,reason='unsupported_at_W03',postings=[];
  if(q.kind==='seekWater'||q.kind==='seekFood'||q.kind==='drink'||q.kind==='eat'){
   const available=q.kind==='seekWater'?pl.water.river:q.kind==='drink'?p.waterM3:q.kind==='eat'?p.foodKgC:Math.min(pl.carbon.plant,b.nitrogen.plant/STOICH.N,b.phosphorus.plant/STOICH.P);
   accepted=nn(q.amount)&&q.amount>0&&q.amount<=available;reason=accepted?'accepted':'insufficient_stock';
   if(accepted)postings=transfer(next.nature,p,q.kind,q.amount);
  }else if(q.kind==='rest'||q.kind==='observe'){accepted=true;reason='accepted';}
  if(q.kind==='work'&&!accepted)next.counts.workDenied++;
  next.counts[accepted?'accepted':'rejected']++;if(accepted&&Object.hasOwn(next.counts,q.kind))next.counts[q.kind]++;
  const r={...q,accepted,amount:accepted?q.amount:0,reason};receipts.push(r);next.last.push({...r,postings});
  if(injectFailure)throw Error('W03_INJECTED_FAILURE');
 }
 if(injectFailure)throw Error('W03_INJECTED_FAILURE');
 if(w.cognition)next.cognition=applyReceipts(w.cognition,o,receipts);
 return validate(next);
}
export function metrics(w){validate(w);const o=E.observeWorld(w.nature);return {schema:CONTRACT,worldId:w.worldId,revision:w.revision,tick:String(w.nature.ticks),population:w.cognition?.people.filter(p=>p.alive).length??0,waterM3:o.water.river,plantKgC:o.elements.C.plant,inventoryWaterM3:sum(w.people.map(p=>p.waterM3)),inventoryFoodKgC:sum(w.people.map(p=>p.foodKgC)),counts:{...w.counts},residual:Object.fromEntries(keys.map(k=>[k,totals(w)[k]-w.initial[k]])),last:clones(w.last),people:w.cognition?.people.map(p=>({id:p.id,alive:p.alive,hunger:p.hunger,thirst:p.thirst,health:p.health,memory:p.memory.length}))??[]};}
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
export async function save(w){validate(w);const {nature,...rest}=w,payload=JSON.stringify({...rest,nature:await E.encodeWorldManager(nature)});return JSON.stringify({schema:CONTRACT,sha256:await digest(payload),payload});}
export async function restore(raw){check(typeof raw==='string'&&raw.length<50000000,'SIZE');const x=JSON.parse(raw);check(x.schema===CONTRACT&&typeof x.payload==='string'&&await digest(x.payload)===x.sha256,'HASH');const w=JSON.parse(x.payload);w.nature=await E.restoreWorldManager(w.nature);return validate(w);}
