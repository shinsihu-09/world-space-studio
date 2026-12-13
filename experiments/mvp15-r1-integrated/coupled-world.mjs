// Direct reuse of original W02/P03 ecosystem kernels in the existing D12 world.
// Experimental hour-boundary coupling: no native P03 identity/market authority migration.
// The prior lot conventions are retained; physical water and C/N/P are transferred, not created.
// Native P03/P07–12 exact authority remains separately available as the oracle.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createWorldManager,advanceWorldManager,observeWorld,encodeWorldManager,restoreWorldManager} from '../../preview/w02-natural/world-manager.js';
import {createPlanetWater} from '../../preview/w02-natural/planet-water.js';
import {createPlanetHeat} from '../../preview/w02-natural/planet-heat.js';
import {createBiogeochemistry,STOICH} from '../../preview/w02-natural/biogeochemistry.js';
import {createFoodWeb} from '../../preview/w02-natural/food-web.js';
import {createDisturbanceWorld} from '../../preview/w02-natural/disturbance.js';
import {transfer,poolKeys} from '../mvp15-p03-integrated/boundary-carry.mjs';
import * as D from './region-engine.generated.mjs';
const FOOD=.0002,WATER=.0001,STEP=60,keys=['water','C','N','P'],elements=['C','N','P'],ratio=k=>k==='C'?1:STOICH[k],hash=s=>createHash('sha256').update(s).digest('hex');
const nat=x=>Number.isSafeInteger(x)&&x>=0,plus=(a,b)=>{assert(nat(a)&&nat(b)&&nat(a+b));return a+b};
const sum=x=>x.reduce((a,b)=>a+b,0);
const occupancy=s=>{const n=Array(s.regions.length).fill(0);for(const g of s.groups)n[g.region]+=g.hi-g.lo;return n};
function createCell(n,scarce,seed,i){
 // P03 opening regional parameterization, scaled to the actual D12 opening occupancy.
 const scale=Math.max(1,n/10),area=10000*scale,plant=scale*(scarce?.001:30),soil=scale*(scarce?5:100),river=scale*(scarce?0:20);
 const planet=createPlanetWater({areaM2:area,soilCapacityM3:2*area/100,atmosphere:100*scale,surface:50*scale,soil,river,ocean:1000*scale+(100*scale-soil)+(20*scale-river),plantCarbonKg:plant,atmosphereCarbonKg:1030*scale-plant});
 const bgc=createBiogeochemistry({heat:createPlanetHeat({planet,longitudeDeg:180,latitudeDeg:i%2===0?0:35}),litterCarbonKg:5*scale,soilCarbonKg:50*scale,availableN:10*scale+(30*scale-plant)*STOICH.N,availableP:scale+(30*scale-plant)*STOICH.P});
 const food=createFoodWeb({bgc,herbivore:2*scale,predator:.5*scale,aquaticProducer:3*scale,aquaticConsumer:scale,aquaticDetritus:.5*scale,dissolved:100*scale});
 return createWorldManager({synthetic:createDisturbanceWorld({food,seed:seed+i})})
}
function physical(s,cells){
 const v=D.summary(s),food=(v.ledger.food-s.counts.foodConsumed)*FOOD,water=(v.ledger.water-s.counts.waterConsumed)*WATER;
 assert(food>=0&&water>=0);
 const observed=cells.map(observeWorld);
 return {water:sum(observed.map(x=>sum(Object.values(x.water))))+water,...Object.fromEntries(elements.map(k=>[k,sum(observed.map(x=>sum(Object.values(x.elements[k]))))+food*ratio(k)]))}
}
function audit(w){
 D.validate(w.state);assert.equal(w.cells.length,w.state.regions.length);assert(w.cells.every(c=>c.ticks===BigInt(w.state.time)*60000000n),'ECO_CLOCK');
 const v=physical(w.state,w.cells),res=Object.fromEntries(keys.map(k=>[k,v[k]-w.initial[k]]));
 // Preserve original P03 absolute mass-audit threshold and scale-sensitive validator.
 for(const k of keys){assert(Math.abs(res[k])<1e-6,'ECO_MASS_'+k+' '+res[k]);assert(Math.abs(res[k])<=1e-8+1e-12*Math.max(1,Math.abs(v[k]),Math.abs(w.initial[k])),'ECO_NATIVE_TOLERANCE')}
 assert.equal(w.stats.harvestFood,w.state.boundary.foodIn);assert.equal(w.stats.harvestWater,w.state.boundary.waterIn);
 assert.equal(w.stats.returnFood,w.state.counts.foodConsumed);assert.equal(w.stats.returnWater,w.state.counts.waterConsumed);
 return res
}
function riskAt(c,t,i){const p=c.state.food.bgc.heat.planet;return Math.round(10*Math.max(0,Math.min(1,Math.max(1-p.water.soil/(p.areaM2*.0075),i===0&&t>=360&&t<540?.9:0))))}
function setRisk(s,cells){const changed=new Set();for(let i=0;i<cells.length;i++){const r=riskAt(cells[i],s.time,i);if(r!==s.regions[i].risk){s.regions[i].risk=r;changed.add(i)}}for(const g of s.groups)if(changed.has(g.region))g.next=Math.min(g.next,s.time+1);return changed.size}
export function opening(n,scenario,seed,bundle){
 const state=D.opening(n,scenario,seed,bundle,false);state.boundary={foodIn:0,waterIn:0};const pop=occupancy(state);
 const cells=pop.map((x,i)=>createCell(x,scenario==='shortage'&&i%2===0,seed,i));
 const carry=cells.map(()=>Object.fromEntries(poolKeys.map(k=>[k,0])));
 const initial=physical(state,cells),stats={harvestFood:0,harvestWater:0,returnFood:0,returnWater:0,work:0,regionRiskChanges:0,natureSteps:0,groupTransitions:0,individualTransitions:0,maxResidual:{water:0,C:0,N:0,P:0}};
 stats.regionRiskChanges+=setRisk(state,cells);const w={state,cells,carry,initial,stats};audit(w);return w
}
function floorLots(amount,lot){assert(Number.isFinite(amount)&&amount>=0);let n=Math.floor(amount/lot);if(n*lot>amount)n--;assert(nat(n));return n}
function post(w,i,flux,pop){
 const s=w.state,r=s.regions[i],b=w.cells[i].state.food.bgc,p=b.heat.planet,c=w.carry[i],stats=w.stats;
 // Actual consumption returns the corresponding physical mass to the original natural pools.
 for(const k of elements){const dest=k==='C'?b.detritalCarbon:k==='N'?b.nitrogen:b.phosphorus;transfer(dest,'litter',flux.foodConsumed*FOOD*ratio(k),c,k+':litter')}
 transfer(p.water,'surface',flux.waterConsumed*WATER,c,'water:surface');
 stats.returnFood=plus(stats.returnFood,flux.foodConsumed);stats.returnWater=plus(stats.returnWater,flux.waterConsumed);stats.work=plus(stats.work,flux.acceptedWork);
 // Existing P03 production caps and warehouse targets; integer lots are the existing D12 contract.
 // Hourly pooled work budget, no new wages and no invented energy/city service records.
 let work=flux.acceptedWork;
 const fNeed=Math.max(0,pop*.18-r.food*FOOD),wNeed=Math.max(0,pop*.002-r.water*WATER),order=wNeed/Math.max(.002,pop*.002)>fNeed/Math.max(.18,pop*.18)?['water','food']:['food','water'];
 for(const kind of order){
  if(!work)break;
  if(kind==='food'){
   let avail=Math.min(fNeed,work*.015,p.carbon.plant,b.nitrogen.plant/STOICH.N,b.phosphorus.plant/STOICH.P);
   // Ensure all three debits are representable and legal before posting.
   let lots=floorLots(avail,FOOD),q=lots*FOOD;
   if(q*STOICH.N>b.nitrogen.plant||q*STOICH.P>b.phosphorus.plant){lots--;q=lots*FOOD}
   assert(nat(lots));if(!lots)continue;
   for(const k of elements){const src=k==='C'?p.carbon:k==='N'?b.nitrogen:b.phosphorus;transfer(src,'plant',-q*ratio(k),c,k+':plant')}
   r.food=plus(r.food,lots);s.boundary.foodIn=plus(s.boundary.foodIn,lots);stats.harvestFood=plus(stats.harvestFood,lots);work-=Math.ceil(lots/75);
  }else{
   const lots=floorLots(Math.min(wNeed,work*.003,p.water.river),WATER);if(!lots)continue;
   transfer(p.water,'river',-lots*WATER,c,'water:river');r.water=plus(r.water,lots);s.boundary.waterIn=plus(s.boundary.waterIn,lots);stats.harvestWater=plus(stats.harvestWater,lots);work-=Math.ceil(lots/30);
  }
  assert(nat(work))
 }
}
export async function advance(previous,target,{pool=null,fail=false}={}){
 audit(previous);assert(nat(target)&&target>previous.state.time&&(target-previous.state.time)%STEP===0);
 let w=structuredClone(previous);
 while(w.state.time<target){
  const end=w.state.time+STEP,result=await D.advance(w.state,end,'scan',{pool});
  for(let t=w.state.time;t<end;t++)for(let i=0;i<w.cells.length;i++){const event=i===0&&t>=360&&t<540?'drought':'none';w.cells[i]=advanceWorldManager(w.cells[i],{event});w.stats.natureSteps++}
  w.state=result.state;const pop=occupancy(w.state);
  for(let i=0;i<w.cells.length;i++)post(w,i,result.stats.flux[i],pop[i]);
  w.stats.groupTransitions=plus(w.stats.groupTransitions,result.stats.groupTransitions);w.stats.individualTransitions=plus(w.stats.individualTransitions,result.stats.individualTransitions);
  w.stats.regionRiskChanges+=setRisk(w.state,w.cells);const residual=audit(w);for(const k of keys)w.stats.maxResidual[k]=Math.max(w.stats.maxResidual[k],Math.abs(residual[k]));
  if(fail)throw Error('R1_ECO_INJECTED')
 }
 return w
}
export async function save(w){audit(w);const payload=JSON.stringify({schema:'ws-r1-eco-d12-v1',state:D.save(w.state),cells:await Promise.all(w.cells.map(encodeWorldManager)),carry:w.carry,initial:w.initial,stats:w.stats});return JSON.stringify({payload,sha256:hash(payload)})}
export async function restore(raw){const e=JSON.parse(raw);assert.equal(hash(e.payload),e.sha256);const x=JSON.parse(e.payload);assert.equal(x.schema,'ws-r1-eco-d12-v1');const w={state:D.restore(x.state),cells:await Promise.all(x.cells.map(restoreWorldManager)),carry:x.carry,initial:x.initial,stats:x.stats};audit(w);return w}
export function summary(w){const res=audit(w),s=D.summary(w.state);return {population:s.population,active:s.active,classes:s.classes,counts:s.counts,stats:w.stats,physicalInitial:w.initial,physicalFinal:physical(w.state,w.cells),residual:res,scope:'Existing D12 + original W02 ecosystem, hourly conservative coupling candidate; native city/market and P07–12 identity/authority migration not implemented'}}
