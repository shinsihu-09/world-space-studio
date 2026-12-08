// Runs the actual pinned F05 ancestor in a separate disposable checkout.
import assert from 'node:assert/strict';
import {createSimulationState,validateSimulationState,getCellState,addTestSoilLayer,applySimulationTransaction} from '../../../native/preview/engine/simulation-state.js';
import {advanceHydrology} from '../../../native/preview/engine/hydrology.js';
import {DEFAULT_WORLD} from '../../../native/preview/engine/world-core.js';
import {inspectWatershed} from '../../../native/preview/engine/f05-watershed.js';
import {adapter} from '../e-f08-hydro/adapter.mjs';
import {createHash} from 'node:crypto';
const digest=s=>{const h=createHash('sha256');h.update(String(s.clock.ticks)+':'+s.revision);for(const k of Object.keys(s.fields).sort())h.update(Buffer.from(s.fields[k].buffer,s.fields[k].byteOffset,s.fields[k].byteLength));const f=s.drainage.lastFlow;if(f){for(const k of ['edgeForward','edgeReverse','rainByCell','evaporationByCell','initialWaterByCell'])h.update(Buffer.from(f[k].buffer,f[k].byteOffset,f[k].byteLength))}return h.digest('hex')};
function choose(s){const g=s.grid,used=new Set(),m=[];for(let e=0;e<g.edgeCount&&m.length<2;e++){const l=g.edgeCells[e*2],r=g.edgeCells[e*2+1],a=s.fields.bedrockElevation[l],b=s.fields.bedrockElevation[r];if(a===b||used.has(l)||used.has(r))continue;const from=a>b?l:r,to=a>b?r:l;used.add(l);used.add(r);m.push({edge:m.length+6,from:g.cellIds[from],to:g.cellIds[to],nativeEdge:e,forward:from===l})}assert.equal(m.length,2);return m}
function capture(before,after,map){
 validateSimulationState(before);validateSimulationState(after);const g=after.grid,f=after.drainage.lastFlow;assert.ok(f);assert.equal(before.grid,g);assert.equal(f.startTicks,before.clock.ticks);assert.equal(f.endTicks,after.clock.ticks);assert.equal(f.baseRevision,before.revision);assert.equal(f.revision,after.revision);
 const incoming=new Float64Array(g.cellCount),outgoing=new Float64Array(g.cellCount);for(let e=0;e<g.edgeCount;e++){const l=g.edgeCells[e*2],r=g.edgeCells[e*2+1];outgoing[l]+=f.edgeForward[e];incoming[r]+=f.edgeForward[e];outgoing[r]+=f.edgeReverse[e];incoming[l]+=f.edgeReverse[e]}
 function budget(id){const i=g.cellIndex.get(id),initial=before.fields.surfaceWater[i]+before.fields.soilWater[i];assert.equal(f.initialWaterByCell[i],initial);return {initial,rain:f.rainByCell[i],evap:f.evaporationByCell[i],down:f.subsurfaceDownByCell?.[i]??0,up:f.subsurfaceUpByCell?.[i]??0,in:incoming[i],out:outgoing[i],end:after.fields.surfaceWater[i]+after.fields.soilWater[i]}}
 return {start:Number(f.startTicks),end:Number(f.endTicks),baseRevision:f.baseRevision,revision:f.revision,links:map.map(m=>({edge:m.edge,from:m.from,to:m.to,gross:m.forward?f.edgeForward[m.nativeEdge]:f.edgeReverse[m.nativeEdge],reverse:m.forward?f.edgeReverse[m.nativeEdge]:f.edgeForward[m.nativeEdge],donor:budget(m.from),receiver:budget(m.to)}))}
}
export function soilTrial(initialSaturation,windows){
 assert.ok([0,.65].includes(initialSaturation));
 let s=addTestSoilLayer(createSimulationState({...DEFAULT_WORLD,radius:100000},{level:2}),{thickness:1});
 if(initialSaturation){const amounts=Array.from({length:s.grid.cellCount},(_,i)=>getCellState(s,i).soilWaterCapacity*initialSaturation);s=applySimulationTransaction(s,{label:"synthetic soil moisture initialization",waterInput:amounts.reduce((a,b)=>a+b,0),update({fields}){for(let i=0;i<amounts.length;i++)fields.soilWater[i]=amounts[i]}})}
 const mapping=choose(s),map=mapping.map(({edge,from,to})=>({edge,from,to})),initialRevision=s.revision,initialDigest=digest(s),report=[],diagnostics=[];
 const config={...s.hydrology.config,rainfallMmPerHour:10,infiltrationMmPerHour:10,evaporationMmPerHour:0};
 const soilSnapshot=state=>[map[0].from,map[0].to].map(id=>{const c=getCellState(state,state.grid.cellIndex.get(id));return {id,areaM2:c.area,sedimentKg:c.sedimentMass,densityKgM3:c.solidDensity,porosity:c.porosity,capacityM3:c.soilWaterCapacity,soilM3:c.soilWater,surfaceM3:c.surfaceWater}});
 for(let w=0;w<windows;w++){const intervals=[];for(let i=0;i<180;i++){const before=s,hash=digest(before);s=advanceHydrology(before,{seconds:60,config});assert.equal(digest(before),hash,'native input mutated');const a=digest(s);intervals.push({...capture(before,s,mapping),soil:{before:soilSnapshot(before),after:soilSnapshot(s)}});assert.equal(digest(s),a,'adapter read mutated water')}
  const before=digest(s),obs=mapping.map(m=>{const r=inspectWatershed(s,m.from),edge=r.cellEdges.find(e=>e.neighborId===m.to),l=intervals.at(-1).links[m.edge-6];assert.ok(edge&&r.interval);assert.equal(edge.outM3,l.gross);assert.equal(edge.inM3,l.reverse);assert.ok(Math.abs(r.interval.residualM3)<=r.interval.toleranceM3);return {id:r.id,tick:r.tick,cellEdges:r.cellEdges,interval:r.interval}});
  assert.equal(digest(s),before,'F05 observation mutated native');
  const window={source:adapter.PIN,map,intervals};adapter.derive(window,map,w*180*60000000,initialRevision+w*180);report.push(window);diagnostics.push(obs)
 }
 return {initialSaturation,map,mapping,initialRevision,initialDigest,finalDigest:digest(s),cells:s.grid.cellCount,edges:s.grid.edgeCount,windows:report,diagnostics,finalNativeWaterM3:s.fields.surfaceWater.reduce((a,b)=>a+b,0)+s.fields.soilWater.reduce((a,b)=>a+b,0)}
}
