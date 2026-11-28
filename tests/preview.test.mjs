import test from 'node:test';import assert from 'node:assert/strict';
import {start,step,snapshot,exportState} from '../preview/model.js';
import {parseCheckpoint} from '../preview/engine/simulation-checkpoint.js';
for(const level of [2,3,4,5])test(`native level ${level}`,()=>{let s=start(level);const a=snapshot(s);assert.equal(a.cells,6*4**level);s=step(s,10);const b=snapshot(s);assert.equal(b.time,60);assert.equal(b.conserved,true);assert(b.water>0);assert.equal(a.time,0);assert(b.depth.every(x=>Number.isFinite(x)&&x>=0));});
test('multiple steps and actual CP36 serialization',async()=>{let s=start(2);s=step(step(s));let cp=await exportState(s);assert.equal(cp.version,36);let p=await parseCheckpoint(cp);assert.equal(p.simulation.clock.ticks,s.clock.ticks);assert.deepEqual(p.simulation.fields,s.fields);});
test('invalid inputs reject without mutation',()=>{let s=start(2);assert.throws(()=>step(s,-1));assert.throws(()=>start(7));assert.equal(snapshot(s).time,0);});
