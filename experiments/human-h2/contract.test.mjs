import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {initial,smoke} from './benchmark.mjs';
import {advanceUrban,save,load} from '../human-h10/urban.mjs';
const c=JSON.parse(fs.readFileSync(new URL('./contract.json',import.meta.url),'utf8'));
test('H2-01 benchmark scope and prospective gates are locked before measurement',()=>{assert.deepEqual(c.benchmark.populations,[10,100,1000]);assert.deepEqual(c.benchmark.minutes,[60,1440]);assert.equal(c.benchmark.repeats,3);assert.equal(c.clock.tickSeconds,60);assert.equal(c.approximateMode.enabled,false);assert.equal(c.benchmark.rssBudgetBytes,2147483648);assert.equal(c.owners.authority,'only writer of authoritative state, resources, receipts and clock');});
test('H2-01 existing engine inputs immutable, deterministic next tick and corrupted treasury rejected',()=>{let e=initial(10),raw=save(e);let a=advanceUrban(e),b=advanceUrban(load(raw));assert.equal(save(a),save(b));assert.equal(save(e),raw);const corrupt=JSON.parse(raw);corrupt.treasury+=1;assert.throws(()=>load(JSON.stringify(corrupt)));});
test('H2-01 profile on/off 60 minute exact replay',async()=>{await smoke();});
