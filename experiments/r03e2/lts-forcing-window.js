// R03F1-B: bounded forcing replay, not historical spin-up.
import {earthSoilInput} from './lts-soil.js';
import {runWaterSeries} from './lts-water-series.js';
import {depthError} from './lts-convergence.js';
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
import {prepareGlobalRainfallContext} from '../../preview/engine/global-climate-forcing.js';
import {GLOBAL_CLIMATE_DAY_TICKS as DAY,GLOBAL_CLIMATE_END_TICKS as END} from '../../preview/engine/global-climate-contract.js';
const MINUTE=60000000n;
const check=(v,c)=>{if(!v)throw Error('LTS_WINDOW_'+c);};
const tol=(...v)=>1e-8+1e-12*Math.max(1,...v.map(Math.abs));
export function planForcingWindow(start,minutes){
  check(typeof start==='bigint'&&start>=0n&&start%MINUTE===0n,'ALIGNMENT');
  check(Number.isInteger(minutes)&&minutes>0&&minutes<=120,'LENGTH');
  const end=start+BigInt(minutes)*MINUTE;
  check(end<=END,'HORIZON');
  const segments=[];
  for(let t=start;t<end;){
    const next=(t/DAY+1n)*DAY,b=next<end?next:end;
    segments.push({dayIndex:Number(t/DAY),startTicks:String(t),endTicks:String(b),minutes:Number((b-t)/MINUTE)});t=b;
  }
  return {startTicks:String(start),endTicks:String(end),minutes,segments};
}
export function compareEarthForcingWindow(state,{forcingStartTicks=state.clock.ticks,minutes=120}={}){
  const plan=planForcingWindow(forcingStartTicks,minutes);
  const input=earthSoilInput(state),g=state.grid,n=g.cellCount;
  const ctx=prepareGlobalRainfallContext(g,state.provenance.rainfallInput,forcingStartTicks,BigInt(plan.endTicks));
  const forcing=[],expected=new Float64Array(n),daily=[];
  for(const segment of plan.segments){
    const rate=Float64Array.from(g.areas,(_,i)=>ctx.rateByCellAt(BigInt(segment.startTicks),i));
    const totals=Float64Array.from(rate,(v,i)=>v*g.areas[i]*segment.minutes*60);
    for(let i=0;i<n;i++)expected[i]+=totals[i];
    daily.push({...segment,expectedRainM3:sum(totals)});
    for(let k=0;k<segment.minutes;k++)forcing.push({rainRate:rate,evaporationRate:input.soil.evaporationRate});
  }
  function run(configuration){
    let water=input.initial,soil=input.soil.initial;
    const actualRain=new Float64Array(n),infiltrated=new Float64Array(n),surfaceEvap=new Float64Array(n),soilEvap=new Float64Array(n),forward=new Float64Array(g.edgeCount),reverse=new Float64Array(g.edgeCount),blocks=[],perMinute=[];
    const add=(a,b)=>{for(let i=0;i<a.length;i++){a[i]+=b[i];check(Number.isFinite(a[i])&&a[i]>=0,'LEDGER');}};
    for(let k=0;k<minutes;k+=60){
      const r=runWaterSeries(g,{...configuration,initial:water,soil:{...configuration.soil,initial:soil}},forcing.slice(k,k+60));
      if(blocks.length){const p=blocks.at(-1);check(p.surfaceEndM3===r.summary.surfaceStartM3&&p.soilEndM3===r.summary.soilStartM3,'CHAIN');}
      for(const [a,b] of [[actualRain,r.postings.rain],[infiltrated,r.postings.infiltrated],[surfaceEvap,r.postings.surfaceEvap],[soilEvap,r.postings.soilEvap],[forward,r.postings.forward],[reverse,r.postings.reverse]])add(a,b);
      water=r.water;soil=r.soil;blocks.push(r.summary);
      for(const q of r.intervals)perMinute.push(q.rainM3);
    }
    const net=new Float64Array(n),gross=new Float64Array(n);
    for(let e=0;e<g.edgeCount;e++){const a=g.edgeCells[2*e],b=g.edgeCells[2*e+1],v=forward[e]-reverse[e],w=forward[e]+reverse[e];net[a]-=v;net[b]+=v;gross[a]+=w;gross[b]+=w;}
    let maxRainResidualM3=0,maxLocalToleranceRatio=0;
    for(let i=0;i<n;i++){
      const rr=actualRain[i]-expected[i],rt=tol(actualRain[i],expected[i]);
      const sr=water[i]-sum([input.initial[i],actualRain[i],net[i],-infiltrated[i],-surfaceEvap[i]]),st=tol(input.initial[i],water[i],actualRain[i],gross[i],infiltrated[i],surfaceEvap[i]);
      const tr=soil[i]-sum([input.soil.initial[i],infiltrated[i],-soilEvap[i]]),tt=tol(input.soil.initial[i],soil[i],infiltrated[i],soilEvap[i]);
      check(Math.abs(rr)<=rt&&Math.abs(sr)<=st&&Math.abs(tr)<=tt&&water[i]>=0&&soil[i]>=0&&soil[i]<=input.soil.capacity[i],'CELL');
      maxRainResidualM3=Math.max(maxRainResidualM3,Math.abs(rr));maxLocalToleranceRatio=Math.max(maxLocalToleranceRatio,Math.abs(rr)/rt,Math.abs(sr)/st,Math.abs(tr)/tt);
    }
    let offset=0;
    const dailyLedger=daily.map(d=>{const actualRainM3=sum(perMinute.slice(offset,offset+d.minutes));offset+=d.minutes;check(Math.abs(actualRainM3-d.expectedRainM3)<=tol(actualRainM3,d.expectedRainM3),'DAY_RAIN');return {...d,actualRainM3};});
    const startM3=sum([sum(input.initial),sum(input.soil.initial)]),endM3=sum([sum(water),sum(soil)]),rainM3=sum(actualRain),evapM3=sum([sum(surfaceEvap),sum(soilEvap)]);
    const residualM3=endM3-sum([startM3,rainM3,-evapM3]);
    check(Math.abs(residualM3)<=tol(startM3,endM3,rainM3,evapM3),'GLOBAL');
    return {water,soil,summary:{seconds:minutes*60,cells:n,edges:g.edgeCount,blocks,dailyLedger,startM3,endM3,rainM3,evapM3,residualM3,maxRainResidualM3,maxLocalToleranceRatio}};
  }
  const mixed=run(input),reference=run({...input,quantum:7.5,period:new Float64Array(n).fill(7.5)});
  const surfaceError=depthError(g,mixed.water,reference.water),soilError=depthError(g,mixed.soil,reference.soil);
  const thresholds={maxDepthM:1e-4,relativeVolumeL1:1e-4};
  const screeningPassed=[surfaceError,soilError].every(x=>x.maxDepthM<=thresholds.maxDepthM&&x.relativeVolumeL1!==null&&x.relativeVolumeL1<=thresholds.relativeVolumeL1);
  return {mode:'isolated-forcing-window-replay',initialStateTicks:String(state.clock.ticks),timeShifted:forcingStartTicks!==state.clock.ticks,plan,mixed:mixed.summary,uniform75:reference.summary,surfaceError,soilError,thresholds,screeningPassed,productionApproved:false};
}
