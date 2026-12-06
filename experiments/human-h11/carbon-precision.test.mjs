import test from 'node:test';import assert from 'node:assert/strict';
import {addCarbon,validCarbon} from './carbon-precision.mjs';
import {createUrban,advanceUrban,save,load,metrics} from '../human-h10/urban.mjs';
test('H11 day22 actual opening food stock arithmetic and unchanged guard',()=>{
 const opening=65.6836916527092,initial=-8.685674401931465e-11,old={foodKgC:opening},fixed={foodKgC:opening,carbonRoundoff:{foodKgC:0}};let cross=null,max=0;
 for(let i=1;i<=2000;i++){let q=0;for(let j=0;j<100;j++){old.foodKgC-=.003;addCarbon(fixed,'foodKgC',-.003);q+=.003;}old.foodKgC+=q;addCarbon(fixed,'foodKgC',q);if(cross===null&&Math.abs(initial+old.foodKgC-opening)>1e-10)cross=i;max=Math.max(max,Math.abs(fixed.foodKgC-opening));assert.ok(Math.abs(initial+fixed.foodKgC-opening)<=1e-10);}
 assert.equal(cross,925);assert.ok(max<5e-13);const dry={foodKgC:.001,carbonRoundoff:{foodKgC:1e-20}};addCarbon(dry,'foodKgC',-.001);assert.equal(dry.foodKgC,0);assert.equal(dry.carbonRoundoff.foodKgC,0);assert.throws(()=>addCarbon(dry,'foodKgC',-.001),/H11_CARBON_TRANSFER/);assert.ok(validCarbon(dry,['foodKgC']));dry.carbonRoundoff.foodKgC=1;assert.ok(!validCarbon(dry,['foodKgC']));console.log('H11_CARBON_FIXTURE',JSON.stringify({cross,old:old.foodKgC-opening,fixed:fixed.foodKgC-opening,max}));
});
test('H11 regional carbon precision actual 120-minute integration and save integrity',()=>{
 let e=createUrban(10,'outage','crossReserve','open','regional','majority','open','community','adaptive','cargo');for(let i=0;i<120;i++)e=advanceUrban(e);const m=metrics(e);assert.equal(e.life.revision,120);assert.equal(m.market.residual.physical.C,0);assert.equal(m.market.residual.physical.currency,0);assert.equal(save(load(save(e))),save(e));assert.deepEqual(advanceUrban(load(save(e))),advanceUrban(e));const bad=JSON.parse(save(e));bad.life.sites[0].carbonRoundoff.foodKgC=1;assert.throws(()=>load(JSON.stringify(bad)),/H01_SITE/);console.log('H11_CARBON_INTEGRATED',JSON.stringify({minute:e.life.revision,physical:m.market.residual.physical}));
});
