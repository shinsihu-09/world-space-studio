import test from 'node:test';import assert from 'node:assert/strict';
import {experiment,observe,step,save,load,seededTraits} from './counterfactual.mjs';
import {survival} from './survival.mjs';
const traits=e=>e.life.cognition.people.map(p=>JSON.stringify(p.h07.trait)).sort();
const flat=o=>typeof o==='number'?[o]:Object.values(o).flatMap(flat);
test('H11 paired seeded factorial preserves traits and initial assets; replay and invalid seed',()=>{
 const a=experiment(10,1,'normal','fixed'),b=experiment(10,17,'normal','fixed'),c=experiment(10,1,'soil-stress','adaptive');
 assert.equal(save(a),save(experiment(10,1,'normal','fixed')));assert.notEqual(save(a),save(b));assert.deepEqual(traits(a),traits(b));assert.deepEqual(traits(a),traits(c));assert.deepEqual(a.initial,c.initial);assert.deepEqual(a.wallets,c.wallets);assert.deepEqual(a.life,c.life);
 assert.equal(c.soil,a.soil*.75);assert.equal(c.civil.pollutionKgC,a.soil*.25);assert.throws(()=>experiment(10,0,'normal','fixed'),/H11_EXPERIMENT/);
 for(const [env,pol] of [['normal','fixed'],['normal','adaptive'],['soil-stress','fixed'],['soil-stress','adaptive']]){let e=experiment(10,1,env,pol);for(let i=0;i<120;i++)e=step(e);const m=observe(e);assert.equal(m.minute,120);assert.ok(flat(m.residual).every(x=>Math.abs(x)<=1e-9));assert.deepEqual(step(load(save(e))),step(e));assert.throws(()=>seededTraits(e,1),/H11_SEED/);const raw=save(e);survival(e);assert.equal(save(e),raw);console.log('H11_CF_SMOKE',JSON.stringify({env,pol,pop:m.population,harvest:m.harvestKgC,regions:m.regions}));}
});
