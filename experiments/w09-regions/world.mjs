// W06 candidate: preserve W05 market and physical authority, add infrastructure.
import * as E from '../../preview/w02-natural/world-manager.js';
import {createPlanetWater} from '../../preview/w02-natural/planet-water.js';
import {createPlanetHeat} from '../../preview/w02-natural/planet-heat.js';
import {createBiogeochemistry,STOICH} from '../../preview/w02-natural/biogeochemistry.js';
import {createFoodWeb} from '../../preview/w02-natural/food-web.js';
import {createDisturbanceWorld} from '../../preview/w02-natural/disturbance.js';
import * as M from '../w07-society/market.mjs';
import * as S from '../w07-society/society.mjs';
import * as C from '../w07-society/city.mjs';
import * as T from '../w08-technology/technology.mjs';
import * as R from './regions.mjs';
import * as L from '../human-h01/life-w04.mjs';
import {attach} from '../human-h07/cognition.mjs';
import {addCarbon} from '../human-h11/carbon-precision.mjs';
import {STEP} from '../human-f10/policy.mjs';
const SCHEMA='ws-w09-world-v1',ids=['A','B'],keys=['water','C','N','P'],bio=['C','N','P'],D=1440;
const check=(v,c)=>{if(!v)throw Error('W04_'+c)},nn=x=>Number.isFinite(x)&&x>=0,sum=a=>a.reduce((s,x)=>s+x,0),ratio=k=>k==='C'?1:STOICH[k];
const close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
function stock(w){
 const o=ids.map(id=>E.observeWorld(w.cells[id])),s=[...w.life.people,...w.life.sites],food=sum(s.map(p=>p.foodKgC))+sum(ids.map(id=>w.city.zones[id].wasteKgC)),water=sum(s.map(p=>p.waterM3))+sum(ids.map(id=>w.city.zones[id].sewerM3));
 return {water:sum(o.map(x=>sum(Object.values(x.water))))+water,...Object.fromEntries(bio.map(k=>[k,sum(o.map(x=>sum(Object.values(x.elements[k]))))+food*ratio(k)]))};
}
function validate(w){
 check(w?.schema===SCHEMA&&['normal','shortage','stop'].includes(w.mode)&&Number.isSafeInteger(w.revision)&&w.revision>=0&&w.life.revision===w.revision&&ids.every(id=>w.cells[id].ticks===BigInt(w.revision)*STEP),'CLOCK');
 L.validate(w.life);M.validate(w.economy,w.life);C.validate(w.city,w);S.validate(w);T.validate(w);R.validate(w);
 check(w.initial&&keys.every(k=>nn(w.initial[k])&&close(stock(w)[k],w.initial[k])),'BALANCE');
 check(ids.every(id=>Number.isSafeInteger(w.housing[id])&&w.housing[id]>=0)&&Object.values(w.counts).every(nn)&&Array.isArray(w.last)&&w.last.length<=2048,'STATE');
 return w;
}
export function createVillage(n=100,mode='normal',scenario='normal',cityScenario='normal',societyMode='infrastructure',technologyMode='adaptive',regionalScenario='normal',seed=1){
 check([10,100].includes(n)&&['normal','shortage','stop'].includes(mode),'INPUT');
 const scale=n/10,area=10000*scale,life=L.createLife(n);
 life.cognition.worldId='w04-'+n+'-'+mode;life.historyStride=1440;
 for(const s of life.sites){s.foodKgC=0;s.waterM3=0;s.carbonRoundoff={foodKgC:0};s.waterRoundoff=0;}
 life.initial.foodKgC=0;life.initial.waterM3=0;life.consumed.carbonRoundoff={foodKgC:0};life.consumed.waterRoundoff=0;
 life.marketBoundary={inKgC:0,outKgC:0,carbonRoundoff:{inKgC:0,outKgC:0}};
 life.waterBoundary={waterM3:0,waterRoundoff:0};attach(life,'adaptive');
 const cells=Object.fromEntries(ids.map((id,i)=>{
   const scarce=mode==='shortage'&&id==='A',plant=scale*(scarce?.001:30),soil=scale*(scarce?5:100),river=scale*(scarce?0:20);
   const planet=createPlanetWater({areaM2:area,soilCapacityM3:2*area/100,atmosphere:100*scale,surface:50*scale,soil,river,ocean:1000*scale+(100*scale-soil)+(20*scale-river),plantCarbonKg:plant,atmosphereCarbonKg:1030*scale-plant});
   const bgc=createBiogeochemistry({heat:createPlanetHeat({planet,longitudeDeg:180,latitudeDeg:id==='A'?0:35}),litterCarbonKg:5*scale,soilCarbonKg:50*scale,availableN:10*scale+(30*scale-plant)*STOICH.N,availableP:scale+(30*scale-plant)*STOICH.P});
   const food=createFoodWeb({bgc,herbivore:2*scale,predator:.5*scale,aquaticProducer:3*scale,aquaticConsumer:scale,aquaticDetritus:.5*scale,dissolved:100*scale});
   return [id,E.createWorldManager({synthetic:createDisturbanceWorld({food,seed:seed+i})})];
 }));
 const w={schema:SCHEMA,mode,revision:0,life,cells,housing:{A:Math.ceil(n*.7),B:Math.ceil(n*.7)},initial:null,counts:{labor:0,foodWork:0,waterWork:0,workDenied:0,harvestKgC:0,waterProducedM3:0,foodReturnedKgC:0,waterReturnedM3:0,carriedFoodKgC:0,carriedWaterM3:0},last:[]};w.economy=M.opening(life,scenario);w.city=C.opening(w,cityScenario);S.opening(w,societyMode);T.opening(w,technologyMode);R.opening(w,regionalScenario,seed);w.initial=stock(w);return validate(w);
}
export function advance(w){
 validate(w);
 const next=structuredClone(w);
 next.cells=Object.fromEntries(ids.map(id=>[id,structuredClone(E.advanceWorldManager(w.cells[id],{event:R.disruption(w,id)}))]));
 C.begin(next.city,next);R.begin(next);
 const life=next.life,live=new Set(life.cognition.people.filter(p=>p.alive).map(p=>p.id)),occupancy=Object.fromEntries(ids.map(id=>[id,life.people.filter(p=>p.cellId===id&&live.has(p.id)).length]));
 for(const s of life.sites){const p=next.cells[s.id].state.food.bgc.heat.planet;s.risk=Math.max(0,Math.min(1,Math.max(1-p.water.soil/(p.areaM2*.0075),1-next.housing[s.id]/Math.max(1,occupancy[s.id]),next.city.zones[s.id].outage?.8:0,R.disruption(next,s.id)==='drought'?.85:0)));}
 const posts=[],stopped=w.mode==='stop'&&w.revision>=2*D;
 M.begin(next.economy,life,{automaticTransfers:false});S.begin(next);
 const market={
   observe:(p,a)=>({mealDemandLimited:true,...M.observe(next.economy,p,a,life.revision),...(stopped?{jobOffer:{open:false}}:{})}),
   buy:(q,p,a)=>M.buy(next.economy,q,p,a,life.revision),
   access:(q,p,a)=>q.kind==='seekWater'?C.available(next.city,a.id,'water')?M.access(next.economy,q,p,a)&&C.service(next.city,a.id,'water'):C.service(next.city,a.id,'water'):q.kind==='study'?C.service(next.city,a.id,'education'):M.access(next.economy,q,p,a),
   move:(q,p,a)=>C.route(next.city,'move',a.id,q.to??q.target??q.destination??(a.id==='A'?'B':'A')),
   shelter:(q,p,a)=>occupancy[a.id]<=next.housing[a.id],
   work(q,p,a,t){
     if(stopped){next.counts.workDenied++;return {accepted:false,reason:'production_stopped'};}
     if(!M.mayWork(next.economy,a)){next.counts.workDenied++;return {accepted:false,reason:'payroll_or_closed'};}
     const b=next.cells[a.id].state.food.bgc,pl=b.heat.planet,pop=Math.max(1,occupancy[a.id]);
     if(R.trade(next,t,a,occupancy)){M.pay(next.economy,p,a);return {accepted:true,reason:'freight'};}
     if(!C.route(next.city,'commute',a.id,a.id==='A'?'X':'Y')){next.counts.workDenied++;return {accepted:false,reason:'road_capacity'};}
     if(S.tryProject(next,p,a)){M.pay(next.economy,p,a);return {accepted:true,reason:'public_project'};}
     const built=C.infrastructureWork(next.city,next,a,pop,next.economy.firms[a.id].wage);
     if(built){M.pay(next.economy,p,a);return {accepted:true,reason:built};}
     const research=T.research(next,p,a);if(research){M.pay(next.economy,p,a);return {accepted:true,reason:research};}
     if(!C.service(next.city,a.id,'production')){next.counts.workDenied++;return {accepted:false,reason:'power_or_capacity'};}
     const foodNeed=Math.max(0,pop*.18-a.foodKgC),waterNeed=Math.max(0,pop*.002-a.waterM3);
     const order=waterNeed/(pop*.002)>foodNeed/(pop*.18)?['water','food']:['food','water'];
     for(const k of order){
       if(k==='food'&&foodNeed>0){
         let x=Math.min(.015*T.factor(next,a.id),foodNeed,pl.carbon.plant,b.nitrogen.plant/STOICH.N,b.phosphorus.plant/STOICH.P);
         // Division by stoichiometric ratios can round upward at an exhausted pool.
         // Adjust the requested bundle before posting, never clamp a negative balance.
         if(x*STOICH.N>b.nitrogen.plant||x*STOICH.P>b.phosphorus.plant)x*=1-8*Number.EPSILON;
         if(x<=0)continue;
         check(x<=pl.carbon.plant&&x*STOICH.N<=b.nitrogen.plant&&x*STOICH.P<=b.phosphorus.plant,'HARVEST_AVAILABILITY');
         for(const e of bio){const q=x*ratio(e),s=e==='C'?pl.carbon:e==='N'?b.nitrogen:b.phosphorus;s.plant-=q;posts.push({from:'E:'+a.id+':plant',to:'H:'+a.id+':warehouse',amount:q,unit:'kg_'+e});}
         addCarbon(a,'foodKgC',x);addCarbon(t.marketBoundary,'inKgC',x);next.counts.harvestKgC+=x;T.harvest(next,a.id,x);next.counts.foodWork++;next.counts.labor++;M.pay(next.economy,p,a);return {accepted:true,reason:'harvest_to_warehouse'};
       }
       if(k==='water'&&waterNeed>0){
         const x=Math.min(.003,waterNeed,pl.water.river);
         if(x<=0)continue;pl.water.river-=x;L.addSiteWater(a,x);L.addSiteWater(t.waterBoundary,x);next.counts.waterProducedM3+=x;next.counts.waterWork++;next.counts.labor++;M.pay(next.economy,p,a);
         posts.push({from:'E:'+a.id+':river',to:'H:'+a.id+':warehouse',amount:x,unit:'m3'});return {accepted:true,reason:'water_to_warehouse'};
       }
     }
     next.counts.workDenied++;return {accepted:false,reason:'stock_or_capacity'};
   }
 };
 next.life=L.advanceLife(life,market);next.revision++;
 const byId=new Map(next.life.people.map(p=>[p.id,p]));
 for(const r of next.life.last)if(r.accepted){
   const p=byId.get(r.agentId),b=next.cells[r.cellId].state.food.bgc;
   if(r.kind==='eat'||r.kind==='drink')C.generate(next.city,r.cellId,r.kind,r.amount);
   if(r.kind==='rest'){const q=next.life.cognition.people.find(v=>v.id===r.agentId);if(q?.alive&&q.health<.95&&C.service(next.city,r.cellId,'clinic'))q.health=Math.min(1,q.health+.0002);}
   if(r.kind==='move'){R.migration(next,r,p);next.counts.carriedFoodKgC+=p.foodKgC;next.counts.carriedWaterM3+=p.waterM3;}
 }
 for(const p of next.life.cognition.people)if(!p.alive){const q=byId.get(p.id),a=next.life.sites.find(s=>s.id===q.cellId);if(q.foodKgC){addCarbon(a,'foodKgC',q.foodKgC);q.foodKgC=0;}if(q.waterM3){L.addSiteWater(a,q.waterM3);q.waterM3=0;}}
 for(const id of ids){const b=next.cells[id].state.food.bgc,food=C.process(next.city,id,'waste'),water=C.process(next.city,id,'sewer');if(food>0){for(const k of bio){const x=food*ratio(k),s=k==='C'?b.detritalCarbon:k==='N'?b.nitrogen:b.phosphorus;s.litter+=x;posts.push({from:'city:'+id+':waste',to:'E:'+id+':litter',amount:x,unit:'kg_'+k});}next.counts.foodReturnedKgC+=food;}if(water>0){b.heat.planet.water.surface+=water;next.counts.waterReturnedM3+=water;posts.push({from:'city:'+id+':sewer',to:'E:'+id+':surface',amount:water,unit:'m3'});}}
 next.last=posts;M.finish(next.economy,next.life);S.after(next);T.after(next);R.after(next);
 return validate(next);
}
export function metrics(w){validate(w);const m=L.metrics(w.life),stocks=stock(w);return {...m,revision:w.revision,mode:w.mode,housing:{...w.housing},production:{...w.counts},economy:M.metrics(w.economy,w.life),city:C.metrics(w.city,w),society:S.metrics(w),technology:T.metrics(w),regions:R.metrics(w),cells:Object.fromEntries(ids.map(id=>{const o=E.observeWorld(w.cells[id]),s=w.life.sites.find(x=>x.id===id);return [id,{population:m.regional[id],housing:w.housing[id],plantKgC:o.elements.C.plant,riverM3:o.water.river,warehouseFoodKgC:s.foodKgC,warehouseWaterM3:s.waterM3}]})),consumed:{foodKgC:w.life.consumed.foodKgC,waterM3:w.life.consumed.waterM3},balance:Object.fromEntries(keys.map(k=>[k,stocks[k]-w.initial[k]])),last:w.last.slice(0,12)};}
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
export async function save(w){validate(w);const {cells,life,...rest}=w,payload=JSON.stringify({...rest,life:L.serialize(life),cells:Object.fromEntries(await Promise.all(ids.map(async id=>[id,await E.encodeWorldManager(cells[id])]))) });return JSON.stringify({schema:SCHEMA,sha256:await digest(payload),payload});}
export async function restore(raw){check(typeof raw==='string'&&raw.length<50000000,'SIZE');const x=JSON.parse(raw);check(x.schema===SCHEMA&&await digest(x.payload)===x.sha256,'HASH');const w=JSON.parse(x.payload);w.life=L.restore(w.life);w.cells=Object.fromEntries(await Promise.all(ids.map(async id=>[id,await E.restoreWorldManager(w.cells[id])])));return validate(w);}
