import test from 'node:test';import assert from 'node:assert/strict';import {restrictObservation} from './restriction.mjs';
const sample=()=>({revision:5,people:[{id:'H1',cellId:'A',risk:.9,localWaterM3:1,neighbor:{cellId:'B',risk:0}},{id:'H2',cellId:'B',risk:0,neighbor:{cellId:'A',risk:.9}}]});
test('transparent is identity',()=>{const x=sample();assert.equal(restrictObservation(x,'transparent'),x)});
test('limited neighbor unavailable, no other input change',()=>{const x=sample(),raw=JSON.stringify(x),y=restrictObservation(x,'withhold-A-neighbor');assert.deepEqual(y.people[0],{...x.people[0],neighbor:null});assert.deepEqual(y.people[1],x.people[1]);assert.equal(JSON.stringify(x),raw);assert.throws(()=>restrictObservation(x,'unknown'),/P07_MASK_MODE/)});
