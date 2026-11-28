import {test} from 'node:test';import assert from 'node:assert/strict';import {EARTH_INPUTS,loadEarthInputs,stepEarth} from '../preview/earth-model.js';
test('exact original five pins',()=>{assert.equal(EARTH_INPUTS.length,5);assert.equal(new Set(EARTH_INPUTS.map(x=>x.name)).size,5);assert(EARTH_INPUTS.every(x=>x.bytes>0&&/^[a-f0-9]{64}$/.test(x.sha256)));});
test('reject missing and wrong names',async()=>{await assert.rejects(loadEarthInputs(new Map()),/five pinned/);await assert.rejects(loadEarthInputs(new Map(EARTH_INPUTS.map((a,i)=>[i===0?'other.json':a.name,new Uint8Array(0)]))),/five pinned/);});
test('reject wrong size',async()=>{await assert.rejects(loadEarthInputs(new Map(EARTH_INPUTS.map(a=>[a.name,new Uint8Array(1)]))),/size/);});
test('reject same-size tampering before parse',async()=>{await assert.rejects(loadEarthInputs(new Map(EARTH_INPUTS.map(a=>[a.name,new Uint8Array(a.bytes)]))),/digest/);});
test('reject non-Earth state',()=>assert.throws(()=>stepEarth({}),/Unsupported/));
