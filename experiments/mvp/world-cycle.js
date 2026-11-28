// MVP-1: isolated, minimal terrestrial carbon cycle driven by the native Earth.
// Illustrative per-cell kg_C reservoirs and rates, not measured inventories.
import {stepEarth} from '../../preview/earth-model.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
const keys=['atmosphere','plant','litter','soil'];
const check=(v,c)=>{if(!v)throw Error('MVP_CYCLE_'+c);};
const nn=v=>Number.isFinite(v)&&v>=0;
const total=c=>sum(keys.map(k=>sum(c[k])));
export function createWorldCycle(earth){
 const g=earth.grid,f=earth.fields,n=g.cellCount;
 check(n===49152&&g.edgeCount===99406,'GRID');
 const cover=f.vegetationCover;
 check(cover instanceof Float64Array&&cover.length===n&&cover.every(v=>nn(v)&&v<=1),'COVER');
 const carbon={atmosphere:Float64Array.from(g.areas,a=>a*.01),plant:Float64Array.from(g.areas,(a,i)=>a*.005*cover[i]),litter:Float64Array.from(g.areas,a=>a*.001),soil:Float64Array.from(g.areas,a=>a*.01)};
 return {schema:'world-mvp-cycle-v1',earth,carbon,ticks:earth.clock.ticks,initialCarbonKg:total(carbon),last:null,productionApproved:false};
}
export function advanceWorldCycle(world){
 check(world?.schema==='world-mvp-cycle-v1'&&world.ticks===world.earth.clock.ticks,'CLOCK');
 const g=world.earth.grid,n=g.cellCount,c=world.carbon;
 for(const k of keys)check(c[k] instanceof Float64Array&&c[k].length===n&&c[k].every(nn),'STOCK');
 const start=total(c),tol=1e-8+1e-12*Math.max(1,start,world.initialCarbonKg);
 check(Number.isFinite(world.initialCarbonKg)&&Math.abs(start-world.initialCarbonKg)<=tol,'INITIAL_BALANCE');
 const earth=stepEarth(world.earth),next=Object.fromEntries(keys.map(k=>[k,c[k].slice()]));
 const flows=Object.fromEntries(['fixation','mortality','decomposition','respiration'].map(k=>[k,new Float64Array(n)]));
 const dt=60;
 for(let i=0;i<n;i++){
   const cover=earth.fields.vegetationCover[i],water=earth.fields.soilWater[i]/g.areas[i];
   check(nn(water)&&nn(cover)&&cover<=1,'ENVIRONMENT');
   const moisture=Math.min(1,water/.01);
   // Explicit paired transfers; rates are intentionally provisional.
   const move=(from,to,v,label)=>{check(nn(v)&&v<=next[from][i],'TRANSFER');next[from][i]-=v;next[to][i]+=v;flows[label][i]=v;};
   move('atmosphere','plant',Math.min(next.atmosphere[i],g.areas[i]*1e-9*dt*cover*moisture),'fixation');
   move('plant','litter',next.plant[i]*1e-7*dt,'mortality');
   move('litter','soil',next.litter[i]*2e-7*dt,'decomposition');
   move('soil','atmosphere',next.soil[i]*1e-8*dt,'respiration');
   for(const k of keys)check(nn(next[k][i]),'END_STOCK');
   const a=sum(keys.map(k=>c[k][i])),b=sum(keys.map(k=>next[k][i]));
   check(Math.abs(b-a)<=1e-8+1e-12*Math.max(1,a,b),'CELL_CARBON');
 }
 const end=total(next),residualKg=end-start;
 check(Math.abs(residualKg)<=tol&&Math.abs(end-world.initialCarbonKg)<=tol,'GLOBAL_CARBON');
 return {...world,earth,carbon:next,ticks:earth.clock.ticks,last:{seconds:dt,carbonKg:end,residualKg,flowsKg:Object.fromEntries(Object.entries(flows).map(([k,v])=>[k,sum(v)])),scope:'synthetic carbon sidecar; native water drives growth one-way'},productionApproved:false};
}
