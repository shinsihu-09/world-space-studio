// R03E3-A: reproducible paired wall-clock benchmark of the isolated water solver.
// Inputs and accuracy checks are outside timing; full solve, allocation, ledgers
// and validation are inside timing. No comparison with the production solver.
import {performance} from 'node:perf_hooks';
import {arch,platform,cpus} from 'node:os';
import {runWaterSeries} from './lts-water-series.js';
import {depthError} from './lts-convergence.js';
const check=(v,c)=>{if(!v)throw Error('LTS_BENCH_'+c);};
export function summarizeTimings(values){
  check(Array.isArray(values)&&values.length>0&&values.every(v=>Number.isFinite(v)&&v>0),'TIMINGS');
  const a=values.slice().sort((a,b)=>a-b),middle=Math.floor(a.length/2);
  const median=a.length%2?a[middle]:(a[middle-1]+a[middle])/2;
  return {count:a.length,minMs:a[0],medianMs:median,maxMs:a.at(-1),samplesMs:values.slice()};
}
function identical(a,b){
  for(const k of ['water','soil']){
    check(a[k].length===b[k].length,'RESULT_SHAPE');
    for(let i=0;i<a[k].length;i++)check(Object.is(a[k][i],b[k][i]),'NONDETERMINISTIC_'+k);
  }
  for(const k of Object.keys(a.postings)){
    check(a.postings[k].length===b.postings[k].length,'POSTING_SHAPE');
    for(let i=0;i<a.postings[k].length;i++)check(Object.is(a.postings[k][i],b.postings[k][i]),'NONDETERMINISTIC_POSTING');
  }
  check(JSON.stringify(a.summary)===JSON.stringify(b.summary),'NONDETERMINISTIC_SUMMARY');
}
export function benchmarkWaterSeries(grid,input,forcing,{pairs=5,warmups=1,thresholds={maxDepthM:1e-4,relativeVolumeL1:1e-4}}={}){
  check(Number.isInteger(pairs)&&pairs>=3&&pairs<=9&&pairs%2===1,'PAIRS');
  check(Number.isInteger(warmups)&&warmups>=1&&warmups<=3,'WARMUPS');
  check(Array.isArray(forcing)&&forcing.length>=1&&forcing.length<=10,'HORIZON');
  for(const key of ['maxDepthM','relativeVolumeL1'])check(Number.isFinite(thresholds[key])&&thresholds[key]>=0,'THRESHOLD');
  const configurations={
    mixed:{...input,quantum:15},
    uniform15:{...input,quantum:15,period:new Float64Array(grid.cellCount).fill(15)},
    uniform75:{...input,quantum:7.5,period:new Float64Array(grid.cellCount).fill(7.5)}
  };
  const names=Object.keys(configurations),run=name=>runWaterSeries(grid,configurations[name],forcing);
  const baseline={};
  for(let w=0;w<warmups;w++)for(const name of names){const r=run(name);if(baseline[name])identical(r,baseline[name]);else baseline[name]=r;}
  const samples=Object.fromEntries(names.map(n=>[n,[]])),orders=[];
  // Rotate the first position and reverse alternating rounds, reducing systematic
  // JIT/thermal/order bias. Timings remain machine-specific and not a CI threshold.
  for(let p=0;p<pairs;p++){
    const order=names.map((_,i)=>names[(i+p)%names.length]);if(p%2)order.reverse();orders.push(order.slice());
    for(const name of order){
      const start=performance.now(),result=run(name),ms=performance.now()-start;
      check(Number.isFinite(ms)&&ms>0,'CLOCK');samples[name].push(ms);
      identical(result,baseline[name]);
    }
  }
  const timings=Object.fromEntries(names.map(n=>[n,summarizeTimings(samples[n])]));
  const metrics=Object.fromEntries(names.map(n=>[n,baseline[n].summary]));
  const compare=name=>({surface:depthError(grid,baseline.mixed.water,baseline[name].water),soil:depthError(grid,baseline.mixed.soil,baseline[name].soil)});
  const errors={uniform15:compare('uniform15'),uniform75:compare('uniform75')};
  const within=e=>e.maxDepthM<=thresholds.maxDepthM&&e.relativeVolumeL1!==null&&e.relativeVolumeL1<=thresholds.relativeVolumeL1;
  const screeningPassed=Object.values(errors).every(e=>within(e.surface)&&within(e.soil));
  const speedups=Object.fromEntries(['uniform15','uniform75'].map(n=>[n,{medianRatio:timings[n].medianMs/timings.mixed.medianMs,pairedRatios:samples[n].map((ms,i)=>ms/samples.mixed[i]),edgeEventRatio:metrics[n].edgeEvents/metrics.mixed.edgeEvents}]));
  return {schema:'r03e3a-wall-clock-v1',environment:{node:process.version,platform:platform(),arch:arch(),logicalCpuCount:cpus().length,cpuModel:cpus()[0]?.model??null},pairs,warmups,orders,timings,metrics,errors,thresholds:{...thresholds},screeningPassed,speedups,deterministic:true,productionApproved:false};
}
