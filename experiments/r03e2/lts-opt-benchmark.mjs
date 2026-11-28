// R03E3-B: same-cadence optimization A/B. Full solve and audits are timed.
import {performance} from 'node:perf_hooks';
import {arch,platform,cpus} from 'node:os';
import {runWaterSeries} from './lts-water-series.js';
import {summarizeTimings} from './lts-benchmark.mjs';
const check=(v,c)=>{if(!v)throw Error('LTS_OPT_'+c);};
export function assertExactWaterSeries(a,b){
  for(const k of ['water','soil'])same(a[k],b[k]);
  for(const k of Object.keys(a.postings))same(a.postings[k],b.postings[k]);
  check(JSON.stringify(a.summary)===JSON.stringify(b.summary),'SUMMARY');
  check(JSON.stringify(a.intervals)===JSON.stringify(b.intervals),'INTERVALS');
}
function same(a,b){
  check(a instanceof Float64Array&&b instanceof Float64Array&&a.length===b.length,'ARRAY');
  for(let i=0;i<a.length;i++)check(Object.is(a[i],b[i]),'VALUE');
}
export function benchmarkOptimization(grid,input,forcing,{pairs=5}={}){
  check(Number.isInteger(pairs)&&pairs>=3&&pairs<=9&&pairs%2===1,'PAIRS');
  check(Array.isArray(forcing)&&forcing.length>=1&&forcing.length<=10,'HORIZON');
  const run=optimized=>runWaterSeries(grid,input,forcing,{optimized});
  const expected=run(false);assertExactWaterSeries(expected,run(true));
  const samples={reference:[],optimized:[]},orders=[];
  for(let i=0;i<pairs;i++){
    const order=i%2?['optimized','reference']:['reference','optimized'];orders.push(order);
    for(const name of order){
      const start=performance.now(),r=run(name==='optimized'),ms=performance.now()-start;
      check(Number.isFinite(ms)&&ms>0,'CLOCK');samples[name].push(ms);assertExactWaterSeries(expected,r);
    }
  }
  const reference=summarizeTimings(samples.reference),optimized=summarizeTimings(samples.optimized);
  return {schema:'r03e3b-same-cadence-v1',environment:{node:process.version,platform:platform(),arch:arch(),cpuModel:cpus()[0]?.model??null,logicalCpuCount:cpus().length},pairs,orders,reference,optimized,medianSpeedup:reference.medianMs/optimized.medianMs,pairedRatios:samples.reference.map((v,i)=>v/samples.optimized[i]),metrics:expected.summary,exact:true,productionApproved:false};
}
