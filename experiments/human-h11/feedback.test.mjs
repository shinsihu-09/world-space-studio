import test from 'node:test';import assert from 'node:assert/strict';
import {createUrban,advanceUrban,save,load,metrics} from '../human-h10/urban.mjs';
import {feedback,initFeedback,MODES} from './feedback.mjs';
import {experiment} from './counterfactual.mjs';
import {recoverPollution} from '../human-h06/civilization.mjs';
const flat=o=>typeof o==='number'?[o]:Object.values(o).flatMap(flat);
test('H11 feedback channels preserve default equation, reject invalid modes and retain physical opening',()=>{
 const e=createUrban(10),a=e.civil.zones[0];for(const knowledge of [0,.2,1])for(const erosion of [0,.4,1])for(const pollution of [0,2,10]){a.knowledge=knowledge;a.erosion=erosion;e.civil.pollutionKgC=pollution;assert.equal(feedback(e).yieldFactor,Math.max(.1,(1+knowledge*.25)*(1-erosion*.4)*(1-Math.min(.75,pollution*.1))));}
 const modes=MODES.map(mode=>initFeedback(experiment(10,1,'soil-stress','adaptive'),mode));for(const m of modes){assert.deepEqual(m.initial,modes[0].initial);assert.deepEqual(m.life,modes[0].life);assert.equal(m.soil,modes[0].soil);assert.equal(m.civil.pollutionKgC,modes[0].civil.pollutionKgC);}
 assert.equal(feedback(modes[3]).yieldFactor,1);assert.equal(feedback(modes[1]).appliedTechnology,1);assert.equal(feedback(modes[2]).appliedPollution,1);assert.throws(()=>initFeedback(experiment(10,1,'normal','fixed'),'bad'),/H11_FEEDBACK_OPENING/);
 const bad=JSON.parse(save(modes[1]));bad.civil.h11Feedback.mode='bad';assert.throws(()=>load(JSON.stringify(bad)),/H11_FEEDBACK_MODE/);
});
test('H11 actual 4-arm 360-minute technology and environment yield-channel intervention',()=>{
 const outcomes=[];for(const mode of MODES){let e=initFeedback(experiment(10,1,'soil-stress','adaptive'),mode);for(let i=0;i<360;i++)e=advanceUrban(e);const m=metrics(e);assert.equal(e.life.revision,360);assert.ok(flat(m.market.residual).every(x=>Number.isFinite(x)&&Math.abs(x)<=1e-9));assert.deepEqual(advanceUrban(load(save(e))),advanceUrban(e));assert.ok(e.counts.harvestKgC>0);assert.ok(e.civil.zones.some(z=>z.learning>0));assert.equal(e.civil.cleanedKgC,0,'observed labor-constrained case; cleanup is not guaranteed');assert.ok(e.civil.pollutionKgC>0);assert.ok(Math.abs(e.civil.pollutionKgC-e.civil.pollutedKgC+e.civil.cleanedKgC)<=1e-9);outcomes.push({mode,harvest:e.counts.harvestKgC,feedback:m.feedback});}
 assert.ok(new Set(outcomes.map(x=>x.harvest)).size>1);console.log('H11_FEEDBACK_SMOKE',JSON.stringify(outcomes));
});

test('H11 cleanup is gated by actual labor, energy and pollution; preserves C and energy on success',()=>{
 const base=experiment(10,1,'soil-stress','adaptive');const near=(a,b)=>assert.ok(Math.abs(a-b)<=1e-12);
 for(const [labor,energy,pollution] of [[0,10,1],[1,9,1],[1,10,0]]){const e=structuredClone(base);e.labor[0]=labor;e.energyJ=energy;e.civil.pollutionKgC=pollution;const before=structuredClone(e);recoverPollution(e);assert.deepEqual(e,before);}
 for(const pollution of [1,.001]){const e=structuredClone(base);e.labor[0]=1;e.energyJ=10;e.civil.pollutionKgC=pollution;const c=e.civil,q=Math.min(pollution,e.h08.config.recoveryCapKgC),soil=e.soil,cleaned=c.cleanedKgC,spent=e.dissipatedJ;recoverPollution(e);assert.equal(e.labor[0],0);assert.equal(e.energyJ,0);assert.equal(e.dissipatedJ,spent+10);near(c.pollutionKgC,pollution-q);near(e.soil,soil+q);near(c.cleanedKgC,cleaned+q);near(e.soil+c.pollutionKgC,soil+pollution);const after=structuredClone(e);recoverPollution(e);assert.deepEqual(e,after);console.log('H11_CLEANUP_GATE',JSON.stringify({pollution,q,remaining:c.pollutionKgC,energyUsed:10,laborUsed:1}));}
});
