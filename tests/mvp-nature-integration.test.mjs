import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorldManager,advanceWorldManager,observeWorld,encodeWorldManager,restoreWorldManager} from '../experiments/mvp/world-manager.js';
import {createDisturbanceWorld} from '../experiments/mvp/disturbance.js';
import {createFoodWeb} from '../experiments/mvp/food-web.js';
import {createBiogeochemistry} from '../experiments/mvp/biogeochemistry.js';
import {createPlanetHeat} from '../experiments/mvp/planet-heat.js';
import {createPlanetWater} from '../experiments/mvp/planet-water.js';
import {publicEarthInputs} from '../preview/earth-public-inputs.js';
import {createEarth} from '../preview/earth-model.js';
import {encodeEarth} from '../preview/earth-persistence.js';
const close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const total=o=>Object.values(o).reduce((a,b)=>a+b,0);
test('seven days synthetic ecosystem, active coupled paths, disturbance and exact checkpoint continuation',async()=>{
 const heat=createPlanetHeat({planet:createPlanetWater({soil:.3,surface:0}),longitudeDeg:180});
 const synthetic=createDisturbanceWorld({food:createFoodWeb({bgc:createBiogeochemistry({heat})}),seed:42});
 let m=createWorldManager({synthetic});const initial=observeWorld(m),activity={},events={drought:0,fire:0};let maxWater=0,maxEnergy=0,maxElement=0;
 const mark=(k,v)=>{if(v>0)activity[k]=(activity[k]??0)+1;};
 for(let i=0;i<10080;i++){
   const event=i===0?'drought':i===1?'fire':'none',next=advanceWorldManager(m,{event}),s=next.state,f=s.food,h=f.bgc.heat;
   if(s.last.triggered)events[event]++;
   for(const p of h.last.waterPostings)mark(p.kind,p.amountM3);
   for(const p of s.last.postings)mark(p.kind,p.amount);
   mark('solar',h.last.solarJ);mark('longwave',h.last.outgoingJ);
   maxWater=Math.max(maxWater,Math.abs(s.last.waterResidualM3));maxEnergy=Math.max(maxEnergy,Math.abs(h.last.energyResidualJ));
   maxElement=Math.max(maxElement,...Object.values(s.last.residualKg).map(Math.abs));
   if(i===5039){const restored=await restoreWorldManager(await encodeWorldManager(next));assert.deepEqual(advanceWorldManager(restored),advanceWorldManager(next));m=restored;}else m=next;
 }
 const end=observeWorld(m);assert.equal(m.ticks,604800000000n);assert.ok(close(total(initial.water),total(end.water)));
 for(const k of ['C','N','P'])assert.ok(close(total(initial.elements[k]),total(end.elements[k])));
 for(const k of ['landRain','oceanRain','infiltration','runoff','baseflow','riverDischarge','surfaceEvaporation','oceanEvaporation','transpiration','fixation','mineralization','decomposition','aquaticFixation','herbivoryAssimilation','predationAssimilation','aquaticFeedingAssimilation','animalMortality','solar','longwave'])assert.ok(activity[k]>=2,k);
 assert.equal(events.drought,1);assert.equal(events.fire,1);
 console.log('MVP09_SYNTHETIC',JSON.stringify({ticks:end.ticks,intervals:10080,activity,events,maxWater,maxEnergy,maxElement,initialWater:total(initial.water),endWater:total(end.water),checkpointReplay:true,humans:0}));
});
test('actual Earth external forcing for one hour with validated checkpoint restart',async()=>{
 const files=await publicEarthInputs(),earth=await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)])));
 const before=await encodeEarth(earth);let m=createWorldManager({mode:'native-external-forcing',earth}),rain=0,evap=0,maxResidual=0;
 for(let i=0;i<60;i++){
   m=advanceWorldManager(m);rain+=m.last.rainM3;evap+=m.last.evaporationM3;maxResidual=Math.max(maxResidual,Math.abs(m.last.residualM3));
   if(i===29){const r=await restoreWorldManager(await encodeWorldManager(m));assert.deepEqual(r.state.carbon,m.state.carbon);assert.equal(await encodeEarth(r.state.earth),await encodeEarth(m.state.earth));m=r;}
 }
 const end=observeWorld(m);assert.equal(m.ticks,3600000000n);assert.ok(close(end.water.surface+end.water.soil,rain-evap));assert.equal(end.water.ocean,null);
 assert.equal(await encodeEarth(earth),before);assert.ok(close(total(end.carbonKg),m.state.initialCarbonKg));
 console.log('MVP09_NATIVE',JSON.stringify({ticks:end.ticks,intervals:60,cells:end.cells,rainM3:rain,evapM3:evap,maxResidual,checkpointRestart:true,humans:0}));
});
