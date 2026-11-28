// Compact browser adapter of W2-03/04: actual fixed-grid accepted native flow history.
// No independent authoritative stock, no fabricated pool flux, no persistent event history.
import {auditNativeTransition} from './w1-conservation-audit.js';
import {getSimulationDiagnostics} from './simulation-state.js';
const DENSITY=1000; // W2 explicit modelling assumption, not observed density.
const fail=code=>{throw Error('W2_LEDGER_'+code);};
function total(values,n){if(!(values instanceof Float64Array)||values.length!==n)fail('SHAPE');let sum=0,correction=0,count=0;for(const x of values){if(!Number.isFinite(x)||x<0)fail('AMOUNT');if(x>0)count++;const y=x-correction,t=sum+y;correction=(t-sum)-y;sum=t;}if(!Number.isFinite(sum))fail('OVERFLOW');return {amount:sum,count};}
function close(a,b,scale=0,absolute=1e-8){const tolerance=absolute+1e-12*Math.max(1,Math.abs(a),Math.abs(b),Math.abs(scale)),residual=a-b;if(!Number.isFinite(residual)||Math.abs(residual)>tolerance)fail('BALANCE');return {actual:a,expected:b,residual,tolerance};}
export function stockSummary(s){const n=s.grid.cellCount,f=s.fields,d=getSimulationDiagnostics(s);const read=(key,unit,factor=1)=>({unit,amount:total(f[key],n).amount*factor,locations:n,status:'represented'});const pools={surface_water:read('surfaceWater','kg_H2O',DENSITY),soil_water:read('soilWater','kg_H2O',DENSITY),sediment_bed:read('sedimentMass','kg_mineral'),sediment_suspended:read('suspendedSedimentMass','kg_mineral')};
 // Current production profile has no configured bank/cavity; do not silently omit future configured stores.
 if(s.subsurface?.columnIds?.length||s.subsurfaceCavityStorage?.profiles?.some(p=>p.cavities.length))fail('SUBSURFACE_PROFILE_UNSUPPORTED');
 pools.groundwater={unit:'kg_H2O',amount:null,locations:0,status:'not-configured'};
 const water=pools.surface_water.amount+pools.soil_water.amount,mineral=pools.sediment_bed.amount+pools.sediment_suspended.amount;
 close(water,d.water*DENSITY,water,1e-5);close(mineral,d.sediment,mineral);
 return {revision:s.revision,ticks:String(s.clock.ticks),pools,waterKg:water,mineralKg:mineral,unrepresented:['atmosphere','ocean','ice','carbon','nitrogen','phosphorus','energy'],densityKgPerM3:DENSITY};}
export function buildIntervalLedger(before,after){const audit=auditNativeTransition(before,after);if(!audit.ok||audit.localWater?.status!=='checked')fail('NATIVE_AUDIT');if(after.clock.ticks<=before.clock.ticks||!after.lastStep?.processIds.includes('hydrology.graph-manning')||after.timeIntegration?.lastRun||after.spatialAdaptation?.lastRun)fail('UNSUPPORTED_INTERVAL');if(audit.delta.sedimentInput!==0||audit.delta.sedimentOutput!==0)fail('EXTERNAL_SEDIMENT');
 const start=stockSummary(before),end=stockSummary(after),h=after.drainage.lastFlow,n=after.grid.cellCount,e=after.grid.edgeCount;
 const flow=(name,arr,length)=>{const x=total(arr,length);return {kind:name,amount:x.amount*DENSITY,count:x.count,unit:'kg_H2O'};};
 const rows=[flow('rain',h.rainByCell,n),flow('evaporation',h.evaporationByCell,n),flow('surface.forward',h.edgeForward,e),flow('surface.reverse',h.edgeReverse,e)];
 for(const k of ['subsurfaceDownByCell','subsurfaceUpByCell'])if(h[k]&&total(h[k],n).count)fail('SUBSURFACE_PROFILE_UNSUPPORTED');
 const rock=audit.delta.bedrockConverted;rows.push({kind:'rock-conversion',amount:rock,count:rock>0?1:0,unit:'kg_mineral'});
 const [rain,evap,forward,reverse]=rows.map(r=>r.amount),stats=after.hydrology.lastRun;if(!stats)fail('MISSING_STATS');
 const checks={rain:close(rain,stats.rainInput*DENSITY,rain,1e-5),evaporation:close(evap,stats.evaporated*DENSITY,evap,1e-5),surfaceGross:close(forward+reverse,stats.transferredVolume*DENSITY,forward+reverse,1e-5),water:close(end.waterKg-start.waterKg,rain-evap,Math.max(start.waterKg,end.waterKg),1e-5),mineral:close(end.mineralKg-start.mineralKg,rock,Math.max(start.mineralKg,end.mineralKg))};
 const diagnostics=[{kind:'infiltration',amount:stats.infiltrated*DENSITY,unit:'kg_H2O',posting:false}];const erosion=after.erosion?.lastRun;if(erosion){checks.rock=close(erosion.bedrockConverted,rock,Math.max(audit.poolsBefore.bedrockErodedMass,audit.poolsAfter.bedrockErodedMass));for(const k of ['soilEntrained','deposited','advectedMass','hillslopeTransferred','exfiltratedWater'])diagnostics.push({kind:k,amount:erosion[k]*(k==='exfiltratedWater'?DENSITY:1),unit:k==='exfiltratedWater'?'kg_H2O':'kg_mineral',posting:false});}
 if(diagnostics.some(x=>!Number.isFinite(x.amount)||x.amount<0))fail('DIAGNOSTIC');return {schema:'w2-compact-fixed-interval-v1',startTicks:start.ticks,endTicks:end.ticks,baseRevision:start.revision,revision:end.revision,postings:rows.reduce((s,r)=>s+r.count,0),rows,checks,diagnostics,end,scope:'latest interval only; grouped surface+soil water, not per-pool internal flux; no full mineral edge history'};}
