import assert from 'node:assert/strict';
import {createUnifiedManager} from '../../preview/unified-core.js';
const m=createUnifiedManager();let requestId=0,worldId=null,revision=0;
const accept=async(kind,extra={})=>{const r=await m.dispatch({kind,requestId:++requestId,worldId,expectedRevision:revision,...extra});worldId=r.snapshot.worldId;revision=r.snapshot.revision;return r;};
await accept('initialize',{source:'public'});await accept('step');
const foodCellId='PX/7/0/21',waterCellId='PX/7/0/6';
await accept('defineRegions',{regions:[{id:'r',cellIds:[foodCellId,waterCellId]}]});
await accept('enableEcology');const a=await accept('enableVillage',{regionId:'r',foodCellId,waterCellId});
const start=BigInt(a.snapshot.tick),max={water:0,C:0,N:0,P:0};let r=a;
for(let j=1;j<=1440;j++){r=await accept('step');const s=r.snapshot,e=s.economy;assert.equal(BigInt(s.tick),start+BigInt(j)*60000000n);assert.equal(e.tick,s.tick);assert.equal(s.ecology.tick,s.tick);assert.ok(s.conserved);assert.ok(Math.abs(e.waterClaimsM3-s.coupling.inventoryM3)<1e-8);for(const k of Object.keys(max)){max[k]=Math.max(max[k],Math.abs(e.last.residual[k]));assert.ok(Math.abs(e.last.residual[k])<1e-8);}if(j%120===0)console.log('U05_FULL_DAY_PROGRESS',j,s.tick,max,e.cumulative);}
assert.equal(r.snapshot.agents.people.filter(p=>p.alive).length,10);assert.ok(r.snapshot.economy.cumulative.trades>0&&r.snapshot.economy.cumulative.consumption>0);console.log('U05_FULL_DAY_PASS',JSON.stringify({intervals:1440,alive:r.snapshot.agents.people.filter(p=>p.alive).length,tick:r.snapshot.tick,cumulative:r.snapshot.economy.cumulative,maxResidual:max,regionalWaterM3:r.snapshot.coupling.inventoryM3}));
