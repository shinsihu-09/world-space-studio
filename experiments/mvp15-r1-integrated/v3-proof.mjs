// Boundary differential test of individual and cohort IR against the pinned transition.
import assert from 'node:assert/strict'
import {compose} from './v3-ir.mjs'
import {layered} from './layers-kernel.generated.mjs'
const keys=['drink','eat','study','rest','waterConsumed','foodConsumed','buyWater','denied','accepted']
let tests=0,actions=0,elided=0
for(const thirst of [0,59,60,119,120,121,180,361])
for(const hunger of [0,89,90,179,180,300])
for(const fatigue of [0,179,180,241])
for(const ageDays of [2189,2190,6569,6570])
for(const cls of ['B-L','M-LE'])
for(const water of [0,1,4,16])
for(const end of [1,60,61,719,1500]){
 const g={lo:0,hi:cls==='B-L'?300:1,cls,region:0,thirst,hunger,fatigue,food:2,water,wallet:2,skill:0,studyEvents:0,acts:0,denied:0,profile:{ageDays},next:1,last:0}
 const s={regions:[{water:0,risk:0,school:true},{risk:0}],counts:Object.fromEntries(keys.map(k=>[k,0]))}
 const expected=structuredClone(g),baseline=structuredClone(s)
 const z={guards:0,denied:0,transactions:0,affineMinutes:0,maxInterval:0,privateSteps:0,personActions:0,powers:0,groupTransitions:0,individualTransitions:0}
 compose(s,g,end,z)
 for(let i=0;i<z.privateSteps;i++){assert(expected.next<=end);layered(baseline,expected,expected.next)}
 assert.deepEqual(g,expected);assert.deepEqual(s,baseline)
 actions+=z.privateSteps;elided+=z.powers;tests++
}
console.log({tests,actions,elided})
