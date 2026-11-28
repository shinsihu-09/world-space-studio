import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlanetHeat,advancePlanetHeat,solarFraction} from '../experiments/mvp/planet-heat.js';
import {createPlanetWater} from '../experiments/mvp/planet-water.js';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t);
function audit(s){
 assert.ok(Object.values(s.planet.water).every(v=>Number.isFinite(v)&&v>=0));assert.ok(s.iceM3>=0);
 assert.ok(Object.values(s.last.temperatureK).every(v=>Number.isFinite(v)&&v>=0));
 near(s.last.waterResidualM3,0);near(s.last.energyResidualJ,0,1e-8+1e-12*Math.max(1,Math.abs(s.last.energyJ)));
 assert.equal(s.productionApproved,false);
}
test('equinox day/night and latitude affect radiation and temperature, coupled to water cycle',()=>{
 assert.equal(solarFraction(0n,0),0);assert.equal(solarFraction(43200000000n,0),1);
 assert.ok(solarFraction(43200000000n,60)<solarFraction(43200000000n,0));
 const night=createPlanetHeat(),day=createPlanetHeat({longitudeDeg:180}),before=structuredClone(day);
 const n=advancePlanetHeat(night),d=advancePlanetHeat(day),d2=advancePlanetHeat(d);
 assert.equal(n.last.solarJ,0);assert.ok(d.last.solarJ>0);assert.ok(d.last.temperatureK.land>n.last.temperatureK.land);
 assert.ok(n.last.temperatureK.air<283);assert.ok(d.last.waterPostings.some(p=>p.kind==='oceanEvaporation'&&p.amountM3>0));
 assert.deepEqual(day,before);assert.deepEqual(d,advancePlanetHeat(day));assert.equal(d2.ticks,120000000n);
 for(const s of [n,d,d2])audit(s);
 console.log('MVP04_DAY_NIGHT',JSON.stringify({night:n.last,day:d.last,second:d2.last}));
});
test('surface freezing and melting exchange latent energy and preserve total liquid-equivalent water',()=>{
 const cold=advancePlanetHeat(createPlanetHeat({landK:270,airK:270,oceanK:280,iceM3:0}));
 const warm=advancePlanetHeat(createPlanetHeat({landK:280,airK:280,oceanK:285,iceM3:.25}));
 assert.ok(cold.last.frozenM3>0&&cold.iceM3>0);assert.equal(cold.last.meltedM3,0);
 assert.ok(warm.last.meltedM3>0&&warm.iceM3<.25);assert.equal(warm.last.frozenM3,0);
 assert.ok(cold.last.postings.some(p=>p.kind==='freezing'&&p.amountJ>0));
 assert.ok(warm.last.postings.some(p=>p.kind==='melting'&&p.amountJ<0));
 audit(cold);audit(warm);
 console.log('MVP04_PHASE',JSON.stringify({cold:cold.last,warm:warm.last}));
});
test('dry world creates no water; invalid heat state fails closed',()=>{
 const planet=createPlanetWater({atmosphere:0,surface:0,soil:0,river:0,ocean:0}),s=createPlanetHeat({planet,landK:260});
 const r=advancePlanetHeat(s);assert.equal(r.last.waterM3,0);assert.equal(r.iceM3,0);audit(r);
 assert.throws(()=>createPlanetHeat({latitudeDeg:91}),/LOCATION/);
 const before=structuredClone(s);assert.throws(()=>advancePlanetHeat({...s,heatJ:{...s.heatJ,land:-1}}),/HEAT/);assert.deepEqual(s,before);
});
