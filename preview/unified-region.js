// U03 regional interface; native Earth owns grid stocks.
import {getCellState,compensatedSum,applySimulationTransaction,validateSimulationState} from './engine/simulation-state.js';
import {auditNativeTransition} from './engine/w1-conservation-audit.js';
const fail=(condition,code)=>{if(!condition)throw Error('U03_'+code);};
const nn=x=>Number.isFinite(x)&&x>=0;
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const idOK=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(s);
export function createRegions(earth,definitions){
 fail(Array.isArray(definitions)&&definitions.length>0&&definitions.length<=16,'REGIONS');
 const used=new Set(),ids=new Set();
 return Object.freeze(definitions.map(d=>{
  fail(idOK(d?.id)&&!ids.has(d.id),'REGION_ID');ids.add(d.id);
  fail(Array.isArray(d.cellIds)&&d.cellIds.length>0&&d.cellIds.length<=256,'CELLS');
  const cellIds=Object.freeze([...d.cellIds].sort());
  const areas=cellIds.map(id=>{
   fail(typeof id==='string'&&earth.grid.cellIndex.has(id)&&!used.has(id),'CELL_OWNERSHIP');
   used.add(id);const area=earth.grid.areas[earth.grid.cellIndex.get(id)];fail(nn(area)&&area>0,'AREA');return area;
  });
  return Object.freeze({id:d.id,cellIds,areaM2:compensatedSum(areas)});
 }));
}
export function createBridge(earth,definitions){
 const regions=createRegions(earth,definitions);
 return Object.freeze({schema:'u03-bridge-candidate-v1',regions,inventory:Object.freeze(Object.fromEntries(regions.map(r=>[r.id,0])))});
}
function validateBridge(earth,bridge){
 fail(bridge?.schema==='u03-bridge-candidate-v1','SCHEMA');
 const actual=createRegions(earth,bridge.regions);
 fail(actual.every((r,i)=>r.areaM2===bridge.regions[i].areaM2&&r.cellIds.every((id,j)=>id===bridge.regions[i].cellIds[j])),'GRID_CHANGED');
 fail(bridge.inventory&&Object.keys(bridge.inventory).length===actual.length&&actual.every(r=>Object.hasOwn(bridge.inventory,r.id)&&nn(bridge.inventory[r.id])),'INVENTORY');
}
export function observeRegions(earth,bridge,physical=earth){
 validateBridge(earth,bridge);
 return bridge.regions.map(r=>{
  const cells=r.cellIds.map(id=>getCellState(earth,earth.grid.cellIndex.get(id)));
  const flow=physical.drainage?.lastFlow,hasFlow=physical.grid===earth.grid&&flow?.endTicks===earth.clock.ticks;
  const land=cells.filter(c=>c.elevation>0&&c.soilWaterCapacity>0),landAreaM2=compensatedSum(land.map(c=>c.area)),landSoilWaterM3=compensatedSum(land.map(c=>c.soilWater)),landSoilCapacityM3=compensatedSum(land.map(c=>c.soilWaterCapacity));
  return {id:r.id,cellIds:[...r.cellIds],tick:String(earth.clock.ticks),areaM2:r.areaM2,source:'native-fixed-grid-model',surfaceWaterM3:compensatedSum(cells.map(c=>c.surfaceWater)),soilWaterM3:compensatedSum(cells.map(c=>c.soilWater)),soilCapacityM3:compensatedSum(cells.map(c=>c.soilWaterCapacity)),areaWeightedElevationM:compensatedSum(cells.map(c=>c.elevation*c.area))/r.areaM2,rainM3:hasFlow?compensatedSum(cells.map(c=>flow.rainByCell[c.index])):null,terrestrialProxy:{areaM2:landAreaM2,soilWaterM3:landSoilWaterM3,soilCapacityM3:landSoilCapacityM3,source:'positive modeled elevation and positive soil capacity; not a land-cover survey'},temperatureK:null,energyJ:null,inventoryWaterM3:bridge.inventory[r.id]};
 });
}
// A same-tick transfer after the ORIGINAL physical step has passed its own audit.
// Native boundary input/output represents the interface, NOT external water in the
// unified system. Keep the original interval ledger separately; the native zero-time
// transaction resets drainage metadata by design. Never overwrite rain history.
export function transferWater(earth,bridge,requests){
 validateBridge(earth,bridge);
 fail(Array.isArray(requests)&&requests.length>0&&requests.length<=64,'REQUESTS');
 const inventory={...bridge.inventory},changes=new Map(),postings=[],seen=new Set();
 for(const q of requests){
  fail(idOK(q?.id)&&!seen.has(q.id),'REQUEST_ID');seen.add(q.id);
  const region=bridge.regions.find(r=>r.id===q.regionId);
  fail(region&&region.cellIds.includes(q.cellId),'CELL_OWNERSHIP');
  fail((q.kind==='withdraw'||q.kind==='return')&&nn(q.amountM3)&&q.amountM3>0,'AMOUNT');
  const i=earth.grid.cellIndex.get(q.cellId),old=changes.get(i)??earth.fields.surfaceWater[i],stock=inventory[region.id],sign=q.kind==='withdraw'?1:-1;
  fail(sign===1?old>=q.amountM3:stock>=q.amountM3,'SHORTAGE');
  const next=old-sign*q.amountM3,nextStock=stock+sign*q.amountM3;
  fail(nn(next)&&nn(nextStock),'NEGATIVE');
  const delta=sign*(old-next),inventoryDelta=sign*(nextStock-stock);
  fail(delta>0&&inventoryDelta>0&&near(delta,q.amountM3)&&near(inventoryDelta,delta),'UNREPRESENTABLE');
  changes.set(i,next);inventory[region.id]=nextStock;
  postings.push({id:q.id,tick:String(earth.clock.ticks),regionId:region.id,cellId:q.cellId,kind:q.kind,amountM3:delta,unit:'m3',fromOwner:sign===1?'nativeEarth':'regionInventory',toOwner:sign===1?'regionInventory':'nativeEarth',sourceKind:'internal-unified-boundary'});
 }
 const out=compensatedSum(postings.filter(p=>p.kind==='withdraw').map(p=>p.amountM3)),incoming=compensatedSum(postings.filter(p=>p.kind==='return').map(p=>p.amountM3));
 const candidate=applySimulationTransaction(earth,{seconds:0,label:'U03 explicit regional water interface',processIds:['unified.regional.water'],waterOutput:out,waterInput:incoming,update:({fields})=>{for(const [i,value] of changes)fields.surfaceWater[i]=value;}});
 fail(candidate.clock.ticks===earth.clock.ticks&&candidate.revision===earth.revision+1&&validateSimulationState(candidate).conserved,'NATIVE_STATE');
 const audit=auditNativeTransition(earth,candidate);
 fail(audit.ok&&near(audit.delta.waterOutput,out)&&near(audit.delta.waterInput,incoming)&&audit.delta.sedimentInput===0&&audit.delta.sedimentOutput===0&&audit.delta.bedrockConverted===0,'NATIVE_BOUNDARY_AUDIT');
 // Stronger local audit for this zero-time operation: no unexplained field changes.
 for(const [k,values] of Object.entries(earth.fields)){
  const after=candidate.fields[k];fail(after.length===values.length,'FIELD_SHAPE');
  for(let i=0;i<values.length;i++){
   const expected=k==='surfaceWater'?(changes.get(i)??values[i]):k==='cellVersion'&&changes.has(i)&&changes.get(i)!==earth.fields.surfaceWater[i]?values[i]+1:values[i];
   fail(after[i]===expected,'UNEXPECTED_FIELD_CHANGE');
  }
 }
 const nativeDelta=compensatedSum([...changes.keys()].map(i=>candidate.fields.surfaceWater[i]-earth.fields.surfaceWater[i]));
 const inventoryDelta=compensatedSum(bridge.regions.map(r=>inventory[r.id]-bridge.inventory[r.id]));
 fail(near(nativeDelta,incoming-out)&&near(inventoryDelta,out-incoming)&&near(nativeDelta,-inventoryDelta),'COMBINED_BALANCE');
 const nextBridge=Object.freeze({...bridge,inventory:Object.freeze(inventory)});
 validateBridge(candidate,nextBridge);
 return {earth:candidate,bridge:nextBridge,ledger:{tick:String(earth.clock.ticks),physicalTimeAdvanced:false,postings,nativeBoundary:{inputM3:incoming,outputM3:out},externalUnifiedWaterM3:0,nativeDeltaM3:nativeDelta,inventoryDeltaM3:inventoryDelta,residualM3:nativeDelta+inventoryDelta,nativeAudit:audit.ok,scope:'same-tick isolated bridge; native physical interval audited separately'}};
}
