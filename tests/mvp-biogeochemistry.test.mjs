import test from 'node:test';
import assert from 'node:assert/strict';
import {createBiogeochemistry,advanceBiogeochemistry,STOICH} from '../experiments/mvp/biogeochemistry.js';
import {createPlanetHeat} from '../experiments/mvp/planet-heat.js';
function audit(s){
 assert.ok(Object.values(s.last.residualKg).every(v=>Math.abs(v)<1e-8));
 assert.ok(Math.abs(s.heat.last.energyResidualJ)<=1e-8+1e-12*Math.abs(s.heat.last.energyJ));
 assert.ok(Math.abs(s.heat.last.waterResidualM3)<1e-8);
 assert.equal(s.productionApproved,false);
 for(const [k,p] of [['N',s.nitrogen],['P',s.phosphorus]]){assert.ok(Object.values(p).every(v=>v>=0));assert.ok(Math.abs(p.plant-s.heat.planet.carbon.plant*STOICH[k])<1e-8);}
}
test('C/N/P cycling conserves every element and reuses the existing heat and water cycle',()=>{
 const initial=createBiogeochemistry(),before=structuredClone(initial),a=advanceBiogeochemistry(initial),b=advanceBiogeochemistry(a);
 assert.equal(b.ticks,120000000n);assert.deepEqual(initial,before);assert.deepEqual(b,advanceBiogeochemistry(a));
 for(const s of [a,b]){audit(s);assert.ok(s.last.growthKg>0);for(const kind of ['fixation','uptake','mortality','decomposition','mineralization'])assert.ok(s.last.postings.some(p=>p.kind===kind&&p.amount>0));}
 console.log('MVP05_CNP',JSON.stringify({first:a.last,second:b.last}));
});
test('nitrogen or phosphorus depletion prevents fixation and transpiration; mineralization restores growth',()=>{
 const config={litterCarbonKg:0,soilCarbonKg:0};
 const noN=advanceBiogeochemistry(createBiogeochemistry({...config,availableN:0}));
 const noP=advanceBiogeochemistry(createBiogeochemistry({...config,availableP:0}));
 for(const s of [noN,noP]){assert.equal(s.last.growthKg,0);assert.equal(s.heat.last.waterPostings.find(p=>p.kind==='transpiration').amountM3,0);audit(s);}
 const recycled=advanceBiogeochemistry(createBiogeochemistry({availableN:0,availableP:0,soilCarbonKg:.5}));
 assert.ok(recycled.last.growthKg>0&&recycled.last.postings.some(p=>p.kind==='mineralization'&&p.element==='P'&&p.amount>0));audit(recycled);
 console.log('MVP05_LIMIT',JSON.stringify({noN:noN.last.growthKg,noP:noP.last.growthKg,recycled:recycled.last.growthKg}));
});
test('cold conditions prevent growth; invalid stoichiometry rejected without mutation',()=>{
 const cold=advanceBiogeochemistry(createBiogeochemistry({heat:createPlanetHeat({longitudeDeg:180,landK:270})}));assert.equal(cold.last.growthKg,0);audit(cold);
 const s=createBiogeochemistry(),before=structuredClone(s);
 assert.throws(()=>advanceBiogeochemistry({...s,nitrogen:{...s.nitrogen,plant:1}}),/STOICHIOMETRY/);assert.deepEqual(s,before);
});
