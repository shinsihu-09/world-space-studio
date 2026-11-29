// Optional full 24h native+ecology run, not part of fast regression suite.
import assert from 'node:assert/strict';
import {createUnifiedManager} from '../../preview/unified-core.js';
const m=createUnifiedManager();let requestId=0,worldId=null,revision=0;
const accept=async(kind,extra={})=>{const r=await m.dispatch({kind,requestId:++requestId,worldId,expectedRevision:revision,...extra});worldId=r.snapshot.worldId;revision=r.snapshot.revision;return r;};
await accept('initialize',{source:'public'});const p=await accept('step');
const i=p.frame.ids.findIndex((_,i)=>p.frame.terrain[i]>0&&p.frame.soil[i]>0&&Number.isFinite(p.frame.soil[i]));assert.ok(i>=0);
const cellId=p.frame.ids[i];await accept('defineRegions',{regions:[{id:'r',cellIds:[cellId]}]});const a=await accept('enableEcology');
const start=BigInt(a.snapshot.tick),initial=a.snapshot.ecology.plots[0].initialTotalsKg,max={C:0,N:0,P:0};let r=a,positive=0;
for(let j=1;j<=1440;j++){r=await accept('step');const e=r.snapshot.ecology.plots[0];assert.equal(BigInt(r.snapshot.tick),start+BigInt(j)*60000000n);assert.equal(e.tick,r.snapshot.tick);assert.ok(r.snapshot.conserved);assert.equal(e.last.waterTransferM3,0);for(const k of Object.keys(max)){max[k]=Math.max(max[k],Math.abs(e.last.residualKg[k]));assert.ok(Math.abs(e.totalsKg[k]-initial[k])<=1e-8+1e-12*Math.max(1,initial[k]));}if(e.last.growthKgC>0)positive++;if(j%120===0)console.log('U04_FULL_DAY_PROGRESS',j,r.snapshot.tick,max);}
assert.ok(positive>0);console.log('U04_FULL_DAY_PASS',JSON.stringify({cellId,intervals:1440,positiveGrowthIntervals:positive,tick:r.snapshot.tick,maxResidualKg:max,biomass:r.snapshot.ecology.plots[0].biomassKgC}));
