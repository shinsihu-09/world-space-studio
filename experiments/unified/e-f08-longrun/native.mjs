import assert from 'node:assert/strict';
import {createSimulationState,validateSimulationState,getCellState,addTestSoilLayer,applySimulationTransaction} from '../../../native/preview/engine/simulation-state.js';
import {advanceHydrology} from '../../../native/preview/engine/hydrology.js';
import {DEFAULT_WORLD} from '../../../native/preview/engine/world-core.js';
import {createWeather,advanceWeather,weatherView} from '../../../native/preview/engine/f04-spatial-weather.js';
import {weather} from '../e-f08-weather/weather.mjs';
import {adapter} from './adapter.mjs';
import {createHash} from 'node:crypto';
const close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b)),sum=a=>a.reduce((x,y)=>x+y,0);
const digest=s=>{const h=createHash('sha256');h.update(String(s.clock.ticks)+':'+s.revision+':'+JSON.stringify(s.ledger));for(const k of Object.keys(s.fields).sort())h.update(Buffer.from(s.fields[k].buffer,s.fields[k].byteOffset,s.fields[k].byteLength));return h.digest('hex')};
export function choose(grid){
 const edge=(a,b)=>{for(let e=0;e<grid.edgeCount;e++){const x=grid.edgeCells[e*2],y=grid.edgeCells[e*2+1];if(x===a&&y===b||x===b&&y===a)return e}return -1};
 const ids=[...grid.cellIds].sort(),pairs=ids.map(id=>createWeather(grid,id,'temperate',182).cells.map(c=>grid.cellIndex.get(c.id)));
 for(const a of pairs)for(const b of pairs){if(new Set([...a,...b]).size!==4||edge(a[1],b[0])<0)continue;for(const c of pairs){const ix=[...a,...b,...c];if(new Set(ix).size!==6||edge(b[1],c[0])<0)continue;const map={ids:ix.map(i=>grid.cellIds[i]),areas:ix.map(i=>grid.areas[i]),edges:ix.slice(0,-1).map((v,i)=>({from:grid.cellIds[v],to:grid.cellIds[ix[i+1]],nativeEdge:edge(v,ix[i+1])}))};assert.ok(map.edges.every(e=>e.nativeEdge>=0));return map}}
 throw Error('NO_SIX_CELL_CHAIN');
}
function weatherRecords(grid,map,preset,hoursLimit){
 return Array.from({length:3},(_,j)=>{let s=createWeather(grid,map.ids[j*2],preset,182),hours=[],maxWaterResidualKg=0,maxEnergyResidualJ=0;const ids=s.cells.map(c=>c.id);assert.deepEqual(ids,map.ids.slice(j*2,j*2+2));assert.deepEqual(s.cells.map(c=>c.areaM2),map.areas.slice(j*2,j*2+2));const temps=s=>weatherView(s).cells.map(c=>({airK:c.airK,surfaceK:c.surfaceK,soilK:c.soilK}));for(let h=0;h<hoursLimit;h++){const old=s,original=JSON.stringify(old),before=temps(s),start=s.seconds,radiation=[];s=advanceWeather(s,{onInterval:q=>radiation.push({seconds:q.seconds,cells:q.cells.map(c=>({id:c.id,incomingJm2:c.incomingJm2,rainKgM2:c.rainKgM2}))})});assert.equal(JSON.stringify(old),original);maxWaterResidualKg=Math.max(maxWaterResidualKg,Math.abs(s.last.waterResidualKg));maxEnergyResidualJ=Math.max(maxEnergyResidualJ,Math.abs(s.last.energyResidualJ));hours.push({start,end:s.seconds,before,after:temps(s),radiation})}
 return {ids,preset,maxWaterResidualKg,maxEnergyResidualJ,windows:Array.from({length:hoursLimit/3},(_,i)=>({source:weather.PIN,preset,ids,hours:hours.slice(i*3,i*3+3)}))};
 })
}
export function trial(preset,hoursLimit=168){
 assert.ok(Number.isSafeInteger(hoursLimit)&&hoursLimit>0&&hoursLimit<=168&&hoursLimit%3===0,'F04_LIMIT');
 let s=addTestSoilLayer(createSimulationState({...DEFAULT_WORLD,radius:100000},{level:2}),{thickness:1});
 const amounts=Array.from({length:s.grid.cellCount},(_,i)=>getCellState(s,i).soilWaterCapacity*.65);
 s=applySimulationTransaction(s,{label:'synthetic soil initialization',waterInput:sum(amounts),update({fields}){for(let i=0;i<amounts.length;i++)fields.soilWater[i]=amounts[i]}});
 const grid=s.grid,map=choose(grid),initialRevision=s.revision,initialDigest=digest(s),weather=weatherRecords(grid,map,preset,hoursLimit),windows=[],config={...s.hydrology.config,rainfallMmPerHour:0,rainfallScope:'global',rainfallCell:null,infiltrationMmPerHour:10,evaporationMmPerHour:0};
 const soilSnapshot=state=>map.ids.slice(0,2).map(id=>{const c=getCellState(state,grid.cellIndex.get(id));return {id,areaM2:c.area,sedimentKg:c.sedimentMass,densityKgM3:c.solidDensity,porosity:c.porosity,capacityM3:c.soilWaterCapacity,soilM3:c.soilWater,surfaceM3:c.surfaceWater}});
 for(let w=0;w<hoursLimit/3;w++){
  const ww=weather.map(t=>t.windows[w]),records=ww.map(v=>v.hours.flatMap(h=>h.radiation)),intervals=[];
  for(let i=0;i<180;i++){
   const before=s,hash=digest(before),values=new Float64Array(grid.cellCount);
   for(let j=0;j<6;j++){const r=records[Math.floor(j/2)][i].cells[j%2];assert.equal(r.id,map.ids[j]);assert.ok(Number.isFinite(r.rainKgM2)&&r.rainKgM2>=0);values[grid.cellIndex.get(r.id)]=r.rainKgM2*map.areas[j]/1000}
   const totalRainM3=sum(values),inputBefore=before.ledger.waterInput;
   const injected=applySimulationTransaction(before,{label:'F04 synthetic precipitation signal',waterInput:totalRainM3,update({fields}){for(let k=0;k<values.length;k++)fields.surfaceWater[k]+=values[k]}});
   assert.equal(digest(before),hash);assert.equal(injected.clock.ticks,before.clock.ticks);assert.equal(injected.revision,before.revision+1);validateSimulationState(injected);
   const injectionHash=digest(injected);s=advanceHydrology(injected,{seconds:60,config});assert.equal(digest(injected),injectionHash);validateSimulationState(s);
   assert.equal(s.grid,grid);assert.equal(s.revision,injected.revision+1);assert.equal(s.clock.ticks,before.clock.ticks+60000000n);
   const f=s.drainage.lastFlow;assert.equal(f.baseRevision,injected.revision);assert.equal(f.revision,s.revision);assert.equal(f.startTicks,before.clock.ticks);assert.equal(f.endTicks,s.clock.ticks);assert.ok(f.rainByCell.every(x=>x===0));assert.equal(injected.ledger.waterInput,inputBefore+totalRainM3,'native cumulative source addition');assert.equal(s.ledger.waterInput,injected.ledger.waterInput,'no second source');
   const incoming=new Float64Array(grid.cellCount),outgoing=new Float64Array(grid.cellCount);for(let e=0;e<grid.edgeCount;e++){const l=grid.edgeCells[e*2],r=grid.edgeCells[e*2+1];outgoing[l]+=f.edgeForward[e];incoming[r]+=f.edgeForward[e];outgoing[r]+=f.edgeReverse[e];incoming[l]+=f.edgeReverse[e]}
   for(let k=0;k<grid.cellCount;k++){assert.equal(injected.fields.surfaceWater[k],before.fields.surfaceWater[k]+values[k],'per-cell exact source addition');assert.equal(injected.fields.soilWater[k],before.fields.soilWater[k]);assert.equal(f.initialWaterByCell[k],injected.fields.surfaceWater[k]+injected.fields.soilWater[k]);}
   const cells=map.ids.map((id,j)=>{const k=grid.cellIndex.get(id);return {id,areaM2:map.areas[j],initial:before.fields.surfaceWater[k]+before.fields.soilWater[k],injectedInitial:f.initialWaterByCell[k],rain:values[k],nativeRain:f.rainByCell[k],evap:f.evaporationByCell[k],down:f.subsurfaceDownByCell?.[k]??0,up:f.subsurfaceUpByCell?.[k]??0,in:incoming[k],out:outgoing[k],end:s.fields.surfaceWater[k]+s.fields.soilWater[k]}});
   const links=[1,3].map((j,k)=>{const e=map.edges[j],forward=grid.edgeCells[2*e.nativeEdge]===grid.cellIndex.get(e.from);return {edge:6+k,...e,gross:forward?f.edgeForward[e.nativeEdge]:f.edgeReverse[e.nativeEdge],reverse:forward?f.edgeReverse[e.nativeEdge]:f.edgeForward[e.nativeEdge]}});
   const stateHash=digest(s);intervals.push({start:Number(before.clock.ticks),end:Number(s.clock.ticks),baseRevision:before.revision,injectionRevision:injected.revision,revision:s.revision,inputBefore,inputAfter:s.ledger.waterInput,totalRainM3,nativeRainM3:sum(f.rainByCell),cells,links,soil:{before:soilSnapshot(before),after:soilSnapshot(s)}});assert.equal(digest(s),stateHash)
  }
  const window={source:adapter.PIN,map,intervals};windows.push(window)
 }
 return {preset,hoursLimit,map,initialRevision,initialDigest,finalDigest:digest(s),cells:grid.cellCount,edges:grid.edgeCount,weather,windows,finalNativeWaterM3:sum(s.fields.surfaceWater)+sum(s.fields.soilWater)};
}
