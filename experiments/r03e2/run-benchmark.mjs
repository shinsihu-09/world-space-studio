// Standalone benchmark: node experiments/r03e2/run-benchmark.mjs
import {publicEarthInputs} from '../../preview/earth-public-inputs.js';
import {createEarth,stepEarth} from '../../preview/earth-model.js';
import {encodeEarth} from '../../preview/earth-persistence.js';
import {earthSoilInput} from './lts-soil.js';
import {benchmarkWaterSeries} from './lts-benchmark.mjs';
import assert from 'node:assert/strict';
const files=await publicEarthInputs();
const s=stepEarth(await createEarth(new Map(files.map(f=>[f.name,new Uint8Array(f.bytes)]))));
const before=await encodeEarth(s),input=earthSoilInput(s);
// 3 consecutive 60-second intervals, within the same daily forcing row.
const forcing=Array.from({length:3},()=>({rainRate:input.rainRate,evaporationRate:input.soil.evaporationRate}));
const result=benchmarkWaterSeries(s.grid,input,forcing);
assert.equal(await encodeEarth(s),before);
console.log(JSON.stringify(result,null,2));
