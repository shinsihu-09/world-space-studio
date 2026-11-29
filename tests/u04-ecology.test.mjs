import test from 'node:test';
import assert from 'node:assert/strict';
import {createUnifiedManager,loadPublicEarth} from '../preview/unified-core.js';
import {stepEarth} from '../preview/earth-model.js';
import {createBridge,observeRegions} from '../preview/unified-region.js';
import {createRegionalEcology,advanceRegionalEcology,observeEcology} from '../preview/unified-ecology.js';
test('U04 native regional moisture influences growth; 24h ecological fixed-driver stress and pool conservation',async()=>{
 const initial=await loadPublicEarth(),earth=stepEarth(initial);
 const i=earth.fields.soilWater.findIndex((v,i)=>v>0&&earth.fields.bedrockElevation[i]>0&&earth.fields.sedimentMass[i]>0);
 assert.ok(i>=0);const cellId=earth.grid.cellIds[i],bridge=createBridge(earth,[{id:'r',cellIds:[cellId]}]),real=observeRegions(earth,bridge),startTick=String(earth.clock.ticks),seed=createRegionalEcology(real,startTick);
 const nextTick=String(earth.clock.ticks+60000000n),wet=real.map(r=>({...r,tick:nextTick})),dry=wet.map(r=>({...r,terrestrialProxy:{...r.terrestrialProxy,soilWaterM3:0}}));
 const w=advanceRegionalEcology(seed,wet,nextTick),d=advanceRegionalEcology(seed,dry,nextTick);
 assert.ok(w.plots[0].last.growthKgC>0);assert.equal(d.plots[0].last.growthKgC,0);
 assert.throws(()=>advanceRegionalEcology(seed,real,nextTick),/DRIVER_PROVENANCE/);
 assert.throws(()=>advanceRegionalEcology(seed,wet,String(earth.clock.ticks+120000000n)),/INTERVAL/);
 let s=seed,max={C:0,N:0,P:0};
 // Clearly separate stress case: fixed actual regional driver, not 1440 native Earth steps.
 for(let i=1;i<=1440;i++){const tick=String(earth.clock.ticks+BigInt(i)*60000000n);s=advanceRegionalEcology(s,real.map(r=>({...r,tick})),tick);for(const k of Object.keys(max))max[k]=Math.max(max[k],Math.abs(s.plots[0].last.residualKg[k]));}
 const o=observeEcology(s).plots[0];for(const k of Object.keys(max))assert.ok(Math.abs(o.totalsKg[k]-o.initialTotalsKg[k])<1e-7);
 console.log('U04_FIXED_DRIVER_DAY',JSON.stringify({cellId,plotAreaM2:o.plotAreaM2,actualMoisture:w.plots[0].driver.soilSaturation,wetGrowth:w.plots[0].last.growthKgC,dryGrowth:d.plots[0].last.growthKgC,intervals:1440,maxResidualKg:max,finalBiomass:o.biomassKgC,scope:'fixed actual driver; not full native day'}));
});
test('U04 unified manager same clock and real regional input, positive growth, no new water owner',async()=>{
 const m=createUnifiedManager();let id=0,worldId=null,revision=0;
 const accept=async(kind,extra={})=>{const r=await m.dispatch({kind,requestId:++id,worldId,expectedRevision:revision,...extra});worldId=r.snapshot.worldId;revision=r.snapshot.revision;return r;};
 await accept('initialize',{source:'public'});const p=await accept('step');
 const i=p.frame.ids.findIndex((_,i)=>p.frame.terrain[i]>0&&p.frame.soil[i]>0&&Number.isFinite(p.frame.soil[i]));
 assert.ok(i>=0);const cellId=p.frame.ids[i];
 await accept('defineRegions',{regions:[{id:'r',cellIds:[cellId]}]});
 const a=await accept('enableEcology');assert.equal(a.snapshot.ecology.tick,a.snapshot.tick);assert.equal(a.snapshot.ecology.plots[0].last,null);
 let n=a,positive=false;
 for(let i=0;i<3;i++){n=await accept('step');const e=n.snapshot.ecology.plots[0];assert.equal(e.tick,n.snapshot.tick);assert.equal(e.driver.tick,n.snapshot.tick);assert.equal(e.last.waterTransferM3,0);assert.equal(n.snapshot.coupling.inventoryM3,0);assert.ok(n.snapshot.conserved);positive||=e.last.growthKgC>0;}
 assert.ok(positive);assert.equal(n.snapshot.tick,'240000000');
 console.log('U04_UNIFIED',JSON.stringify({cellId,tick:n.snapshot.tick,driver:n.snapshot.ecology.plots[0].driver,biomass:n.snapshot.ecology.plots[0].biomassKgC,residualKg:n.snapshot.ecology.plots[0].last.residualKg}));
});
