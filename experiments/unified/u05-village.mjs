// Isolated U05 candidate. Water claims are a partition of the U03 inventory,
// not an additional physical stock. Food inventories own exported C/N/P.
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
import {transferWater} from '../../preview/unified-region.js';
import {observeEcology,applyEconomyFood} from './u05-ecology-adapter.mjs';
const E=['C','N','P'],K=['water',...E],D=60000000n;
const W=2**-19,F=.0002,LOT=1,ratio={C:1,N:.05,P:.005};
const check=(v,c)=>{if(!v)throw Error('U05_'+c);},nn=v=>Number.isFinite(v)&&v>=0;
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const zero=()=>({water:0,C:0,N:0,P:0});
const counts=()=>({laborMinutes:0,production:0,trades:0,consumption:0,rejectedTrades:0,shortages:0,withdrawnM3:0,returnedM3:0});
const totalFood=(p,k)=>sum(Object.values(p.stocks[k]));
function plotOf(eco,id){const p=observeEcology(eco).plots.find(p=>p.regionId===id);check(p,'REGION');return p;}
function waterTotal(v){return sum([v.reserveM3,v.wastewaterM3,...v.people.map(p=>v.inventory[p.id].water)]);}
function validate(v,eco,regionalWaterM3){
 check(v?.schema==='u05-village-candidate-v1'&&v.tick===eco.tick&&nn(v.reserveM3)&&nn(v.wastewaterM3)&&nn(regionalWaterM3),'STATE');
 check(Array.isArray(v.people)&&v.people.length===10&&Object.keys(v.inventory).length===10,'PEOPLE');
 const p=plotOf(eco,v.regionId);
 for(const [i,h] of v.people.entries()){
  check(h.id==='H'+(i+1)&&h.regionId===v.regionId&&h.cellId===(i%2?v.waterCellId:v.foodCellId)&&h.role===(i%2?'water':'food')&&typeof h.alive==='boolean'&&Number.isSafeInteger(h.hunger)&&h.hunger>=0&&Number.isSafeInteger(h.thirst)&&h.thirst>=0,'PERSON');
  const s=v.inventory[h.id];check(s&&Object.keys(s).sort().join(',')==='C,N,P,water'&&K.every(k=>nn(s[k]))&&close(s.N,s.C*ratio.N)&&close(s.P,s.C*ratio.P),'INVENTORY');
 }
 check(close(waterTotal(v),regionalWaterM3),'WATER_OWNERSHIP');
 for(const k of E)check(close(sum([totalFood(p,k),...v.people.map(h=>v.inventory[h.id][k])]),p.initialTotalsKg[k]),'COMBINED_'+k);
 check(Object.keys(v.cumulative).sort().join(',')===Object.keys(counts()).sort().join(',')&&Object.values(v.cumulative).every(nn),'COUNTERS');
 return v;
}
export function createVillage(eco,region,{foodCellId,waterCellId}){
 check(region?.id&&region.tick===eco.tick&&region.cellIds.includes(foodCellId)&&region.cellIds.includes(waterCellId)&&nn(region.inventoryWaterM3),'LOCATION');
 const p=plotOf(eco,region.id);check(!p.economyBoundary,'ALREADY_COUPLED');
 const v={schema:'u05-village-candidate-v1',tick:eco.tick,regionId:region.id,foodCellId,waterCellId,people:Array.from({length:10},(_,i)=>({id:'H'+(i+1),regionId:region.id,cellId:i%2?waterCellId:foodCellId,role:i%2?'water':'food',alive:true,hunger:0,thirst:0})),inventory:Object.fromEntries(Array.from({length:10},(_,i)=>['H'+(i+1),zero()])),reserveM3:region.inventoryWaterM3,wastewaterM3:0,cumulative:counts(),last:null};
 return validate(v,eco,region.inventoryWaterM3);
}
// Pure candidate calculation: nativeAvailableM3 comes from the chosen actual
// cell in the wrapper. The stress test uses a separately labelled finite budget.
export function planVillage(previousEco,nextEco,previous,regionalWaterM3,nativeAvailableM3){
 validate(previous,previousEco,regionalWaterM3);
 check(BigInt(nextEco.tick)===BigInt(previous.tick)+D&&nn(nativeAvailableM3),'INTERVAL');
 const p=plotOf(nextEco,previous.regionId),old=plotOf(previousEco,previous.regionId);
 for(const k of E)check(close(totalFood(p,k),totalFood(old,k)),'NATURE_BALANCE');
 const v=structuredClone(previous),c=counts(),postings=[],foodBoundary=[],outcomes=[];
 v.tick=nextEco.tick;const food=structuredClone(p.stocks);
 function waterMove(kind,from,to,amount){
  check(nn(amount)&&amount>0,'WATER_AMOUNT');
  const get=id=>id==='reserve'?v.reserveM3:id==='wastewater'?v.wastewaterM3:v.inventory[id].water;
  const set=(id,x)=>{check(nn(x),'WATER_NEGATIVE');if(id==='reserve')v.reserveM3=x;else if(id==='wastewater')v.wastewaterM3=x;else v.inventory[id].water=x;};
  const a=get(from),b=get(to);check(a>=amount,'WATER_DONOR');set(from,a-amount);set(to,b+amount);postings.push({kind,resource:'water',unit:'m3',from,to,amount});
 }
 function foodMove(kind,from,to,amount){
  check(nn(amount)&&amount>0,'FOOD_AMOUNT');
  const donor=from==='plant'?Object.fromEntries(E.map(k=>[k,food[k].plant])):v.inventory[from];
  check(donor.C>=amount,'FOOD_DONOR');
  const amounts={C:amount,N:donor.N*(amount/donor.C),P:donor.P*(amount/donor.C)};
  for(const k of E){
   const q=amounts[k];check(nn(q)&&q<=donor[k],'FOOD_BUNDLE');
   if(q===0)continue;
   if(from==='plant')food[k].plant-=q;else v.inventory[from][k]-=q;
   const dst=to==='recycle'?(k==='C'?'carbonSupply':'available'):to;
   if(to==='recycle')food[k][dst]+=q;else v.inventory[to][k]+=q;
   const posting={kind,element:k,resource:k,unit:'kg_'+k,from,to:dst,amount:q};
   postings.push(posting);if(kind==='produce'||kind==='consume')foodBoundary.push(posting);
  }
 }
 // Extract and return in whole cubic-metre lots, retaining precise fractional
 // user claims and wastewater inside the already owned regional stock.
 if(v.wastewaterM3>=LOT){v.wastewaterM3-=LOT;c.returnedM3=LOT;postings.push({kind:'return',resource:'water',unit:'m3',from:'wastewater',to:'nativeEarth',amount:LOT});}
 if(v.reserveM3<10*W&&nativeAvailableM3+c.returnedM3>=LOT&&v.people.some(h=>h.alive&&h.role==='water')){
  v.reserveM3+=LOT;c.withdrawnM3=LOT;postings.push({kind:'withdraw',resource:'water',unit:'m3',from:'nativeEarth',to:'reserve',amount:LOT});
 }
 function outcome(h,kind,ok,reason){outcomes.push({agentId:h.id,tick:v.tick,kind,accepted:ok,reason,cellId:h.cellId});if(!ok&&kind!=='trade')c.shortages++;}
 for(const h of v.people){
  if(!h.alive)continue;h.hunger++;h.thirst++;c.laborMinutes++;
  const s=v.inventory[h.id],q=h.role==='food'?Math.min(3*F,Math.max(0,8*F-s.C),food.C.plant):Math.min(3*W,Math.max(0,8*W-s.water),v.reserveM3);
  if(q>0){if(h.role==='food')foodMove('produce','plant',h.id,q);else waterMove('produce','reserve',h.id,q);c.production++;outcome(h,'produce',true,h.role);}
  else outcome(h,'produce',false,'no_stock_or_capacity');
 }
 for(let i=0;i<10;i+=2){
  const h=v.people[i],w=v.people[i+1];if(!h.alive||!w.alive)continue;
  const ok=v.inventory[h.id].C>=F&&v.inventory[w.id].water>=W;
  if(ok){foodMove('trade',h.id,w.id,F);waterMove('trade',w.id,h.id,W);c.trades++;}else c.rejectedTrades++;
  outcome(h,'trade',ok,ok?'barter':'insufficient_inventory');
 }
 for(const h of v.people){
  if(!h.alive)continue;const s=v.inventory[h.id];
  if(s.water>=W){waterMove('consume',h.id,'wastewater',W);h.thirst=0;c.consumption++;outcome(h,'drink',true,'inventory');}else outcome(h,'drink',false,'insufficient_water');
  if(s.C>=F){foodMove('consume',h.id,'recycle',F);h.hunger=0;c.consumption++;outcome(h,'eat',true,'inventory');}else outcome(h,'eat',false,'insufficient_food');
  if(h.thirst>=1440||h.hunger>=10080)h.alive=false;
 }
 const ecology=applyEconomyFood(nextEco,v.regionId,foodBoundary);
 const finalPlot=plotOf(ecology,v.regionId);
 for(const k of E)for(const [key,x] of Object.entries(food[k]))check(close(finalPlot.stocks[k][key],x),'FOOD_POSTING');
 const nextWater=regionalWaterM3+c.withdrawnM3-c.returnedM3;
 const residual={water:waterTotal(v)-nextWater,...Object.fromEntries(E.map(k=>[k,sum([totalFood(finalPlot,k),...v.people.map(h=>v.inventory[h.id][k])])-finalPlot.initialTotalsKg[k]]))};
 for(const k of K)check(close(residual[k],0),'RESIDUAL_'+k);
 for(const k of Object.keys(c))v.cumulative[k]+=c[k];
 v.last={tick:v.tick,counts:c,postings,outcomes,residual,scope:'illustrative minute demand, fixed barter, no transport or calibrated physiology; water return idealized in whole lots'};
 validate(v,ecology,nextWater);
 return {ecology,village:v,regionalWaterM3:nextWater,withdrawM3:c.withdrawnM3,returnM3:c.returnedM3};
}
export function advanceNativeVillage(earth,bridge,previousEco,nextEco,previous){
 const r=bridge.regions.find(r=>r.id===previous.regionId);check(r&&r.cellIds.includes(previous.foodCellId)&&r.cellIds.includes(previous.waterCellId)&&String(earth.clock.ticks)===nextEco.tick,'NATIVE_LOCATION');
 const i=earth.grid.cellIndex.get(previous.waterCellId),fi=earth.grid.cellIndex.get(previous.foodCellId),f=earth.fields;
 check(f.bedrockElevation[fi]+f.sedimentMass[fi]/(f.solidDensity[fi]*(1-f.porosity[fi])*earth.grid.areas[fi])>0&&f.sedimentMass[fi]*f.porosity[fi]>0,'FOOD_LAND');
 const plan=planVillage(previousEco,nextEco,previous,bridge.inventory[r.id],earth.fields.surfaceWater[i]);
 const requests=[];
 if(plan.returnM3)requests.push({id:'return-'+nextEco.tick,regionId:r.id,cellId:previous.waterCellId,kind:'return',amountM3:plan.returnM3});
 if(plan.withdrawM3)requests.push({id:'withdraw-'+nextEco.tick,regionId:r.id,cellId:previous.waterCellId,kind:'withdraw',amountM3:plan.withdrawM3});
 const next=requests.length?transferWater(earth,bridge,requests):{earth,bridge,ledger:null};
 check(close(next.bridge.inventory[r.id],plan.regionalWaterM3),'NATIVE_INVENTORY');
 validate(plan.village,plan.ecology,next.bridge.inventory[r.id]);
 return {earth:next.earth,bridge:next.bridge,waterLedger:next.ledger,ecology:plan.ecology,village:plan.village};
}
export function observeVillage(v,eco,regionalWaterM3){
 validate(v,eco,regionalWaterM3);return structuredClone({...v,waterClaimsM3:waterTotal(v),foodTotalsKg:Object.fromEntries(E.map(k=>[k,sum(v.people.map(h=>v.inventory[h.id][k]))]))});
}
