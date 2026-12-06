import test from 'node:test';import assert from 'node:assert/strict';
import {createUrban,advanceUrban,save,load,metrics} from '../human-h10/urban.mjs';
import {feedback,initFeedback,MODES} from './feedback.mjs';
import {experiment} from './counterfactual.mjs';
const flat=o=>typeof o==='number'?[o]:Object.values(o).flatMap(flat);
test('H11 feedback channels preserve default equation, reject invalid modes and retain physical opening',()=>{
 const e=createUrban(10),a=e.civil.zones[0];for(const knowledge of [0,.2,1])for(const erosion of [0,.4,1])for(const pollution of [0,2,10]){a.knowledge=knowledge;a.erosion=erosion;e.civil.pollutionKgC=pollution;assert.equal(feedback(e).yieldFactor,Math.max(.1,(1+knowledge*.25)*(1-erosion*.4)*(1-Math.min(.75,pollution*.1))));}
 const modes=MODES.map(mode=>initFeedback(experiment(10,1,'soil-stress','adaptive'),mode));for(const m of modes){assert.deepEqual(m.initial,modes[0].initial);assert.deepEqual(m.life,modes[0].life);assert.equal(m.soil,modes[0].soil);assert.equal(m.civil.pollutionKgC,modes[0].civil.pollutionKgC);}
 assert.equal(feedback(modes[3]).yieldFactor,1);assert.equal(feedback(modes[1]).appliedTechnology,1);assert.equal(feedback(modes[2]).appliedPollution,1);assert.throws(()=>initFeedback(experiment(10,1,'normal','fixed'),'bad'),/H11_FEEDBACK_OPENING/);
 const bad=JSON.parse(save(modes[1]));bad.civil.h11Feedback.mode='bad';assert.throws(()=>load(JSON.stringify(bad)),/H11_FEEDBACK_MODE/);
});
test('H11 actual 4-arm 360-minute technology and environment yield-channel intervention',()=>{
 const outcomes=[];for(const mode of MODES){let e=initFeedback(experiment(10,1,'soil-stress','adaptive'),mode);for(let i=0;i<360;i++)e=advanceUrban(e);const m=metrics(e);assert.equal(e.life.revision,360);assert.ok(flat(m.market.residual).every(x=>Number.isFinite(x)&&Math.abs(x)<=1e-9));assert.deepEqual(advanceUrban(load(save(e))),advanceUrban(e));assert.ok(e.counts.harvestKgC>0);assert.ok(e.civil.zones.some(z=>z.learning>0));assert.ok(e.civil.cleanedKgC>0);outcomes.push({mode,harvest:e.counts.harvestKgC,feedback:m.feedback});}
 assert.ok(new Set(outcomes.map(x=>x.harvest)).size>1);console.log('H11_FEEDBACK_SMOKE',JSON.stringify(outcomes));
});
