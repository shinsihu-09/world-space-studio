import test from 'node:test';
import assert from 'node:assert/strict';
import {addSiteWater,metrics as lifeMetrics} from '../human-h01/life.mjs';
import {createUrban,advanceUrban,save,load,metrics} from '../human-h10/urban.mjs';
test('H11 day7 actual regional water opening, repeated withdrawals and bulk return',()=>{
 const opening=10.027478961944622,initialResidual=9.338307904727117e-11,old={waterM3:opening},fixed={waterM3:opening,waterRoundoff:0};let cross=null,max=0;
 for(let i=1;i<=2000;i++){let w=0;for(let k=0;k<100;k++){old.waterM3-=.0003;addSiteWater(fixed,-.0003);w+=.0003;}old.waterM3+=w;addSiteWater(fixed,w);if(cross===null&&Math.abs(old.waterM3-opening+initialResidual)>1e-10)cross=i;max=Math.max(max,Math.abs(fixed.waterM3-opening));assert.ok(Math.abs(fixed.waterM3-opening+initialResidual)<=1e-10);}
 assert.equal(cross,96);assert.ok(Math.abs(old.waterM3-opening)>1e-10);assert.ok(max<2e-13);
 const dry={waterM3:.001,waterRoundoff:1e-20};addSiteWater(dry,-.001);assert.deepEqual(dry,{waterM3:0,waterRoundoff:0});assert.throws(()=>addSiteWater(dry,-.001),/H01_WATER_TRANSFER/);
 console.log('H11_WATER_FIXTURE',JSON.stringify({cross,old:old.waterM3-opening,fixed:fixed.waterM3-opening,max}));
});
test('H11 regional precision actual integrated 120 steps, restore and invalid carry',()=>{
 let e=createUrban(10,'bridge','crossReserve','zoned','regional','regional','open','community','adaptive','cargo','exact');for(let i=0;i<120;i++)e=advanceUrban(e);assert.equal(e.life.revision,120);assert.ok(Math.abs(lifeMetrics(e.life).residual.water)<=1e-10);assert.ok(e.life.sites.every(s=>Number.isFinite(s.waterRoundoff)));assert.deepEqual(advanceUrban(load(save(e))),advanceUrban(e));const bad=JSON.parse(save(e));bad.life.sites[0].waterRoundoff=1;assert.throws(()=>load(JSON.stringify(bad)),/H01_SITE/);console.log('H11_WATER_INTEGRATED',JSON.stringify({minute:e.life.revision,physical:metrics(e).market.residual.physical}));
});
