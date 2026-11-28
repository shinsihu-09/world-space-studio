// R03E1: isolated two-rate conservative water-transport trial, NOT a native solver.
// Frozen rates from an accepted interval are replayed into a separate aggregate
// surface+soil pool. No CP36, erosion, infiltration, prognostic climate or speed claim.
import {validateSimulationGrid} from './simulation-grid.js';
import {auditNativeTransition} from './w1-conservation-audit.js';
import {compensatedSum} from './simulation-state.js';

const fail=code=>{throw Error('LTS_TRIAL_'+code);};
const check=(v,c)=>{if(!v)fail(c);};
const finite=x=>Number.isFinite(x)&&x>=0;
const array=(x,n,name)=>{check(x instanceof Float64Array&&x.length===n&&x.every(finite),name);return x;};
const tol=(...x)=>1e-8+1e-12*Math.max(1,...x.map(Math.abs));
const MARGIN=64*Number.EPSILON;

// All transfers use one canonical edge event, at the faster endpoint's cadence.
// Each tick's outgoing demands are simultaneously limited by donor stock, before
// any incoming transfer is credited. Slow-cell stock receives the same event
// immediately; only external source application is on its own local cadence.
export function runWaterLtsTrial(grid,{initial,rainRate,evapRate,forwardRate,reverseRate,period}){
  validateSimulationGrid(grid);
  const n=grid.cellCount,m=grid.edgeCount;
  array(initial,n,'INITIAL');array(rainRate,n,'RAIN');array(evapRate,n,'EVAP');
  array(forwardRate,m,'FORWARD');array(reverseRate,m,'REVERSE');
  check(period instanceof Uint8Array&&period.length===n&&period.every(x=>x===30||x===60),'PERIOD');
  const stock=initial.slice(),rain=new Float64Array(n),evap=new Float64Array(n),fw=new Float64Array(m),rv=new Float64Array(m);
  const demand=new Float64Array(n),ratio=new Float64Array(n),out=new Float64Array(n),incoming=new Float64Array(n);
  const cadence=new Uint8Array(m),fast=[],slow=[];
  let mixedEdges=0,fastCells=0,limitedEvents=0,edgeEvents=0,sourceEvents=0;
  for(const p of period)if(p===30)fastCells++;
  for(let e=0;e<m;e++){
    const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1];
    cadence[e]=Math.min(period[a],period[b]);(cadence[e]===30?fast:slow).push(e);
    if(period[a]!==period[b])mixedEdges++;
  }
  for(const tick of [30,60]){
    // External rain/evap are integrated exactly at the cell's scheduled clock.
    for(let i=0;i<n;i++)if(tick%period[i]===0){
      const r=rainRate[i]*period[i],v=evapRate[i]*period[i];
      check(finite(r)&&finite(v)&&finite(stock[i]+r)&&v<=stock[i]+r,'SOURCE_BUDGET');
      stock[i]+=r;stock[i]-=v;rain[i]+=r;evap[i]+=v;sourceEvents++;
    }
    const edges=tick===30?fast:[...fast,...slow];
    demand.fill(0);out.fill(0);incoming.fill(0);
    for(const e of edges){
      const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1],dt=cadence[e];
      demand[a]+=forwardRate[e]*dt;demand[b]+=reverseRate[e]*dt;
    }
    for(let i=0;i<n;i++){
      check(finite(demand[i]),'DEMAND');
      ratio[i]=demand[i]===0?1:demand[i]>=stock[i]?stock[i]/demand[i]*(1-MARGIN):1;
    }
    for(const e of edges){
      const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1],dt=cadence[e];
      const f=forwardRate[e]*dt*ratio[a],r=reverseRate[e]*dt*ratio[b];
      check(finite(f)&&finite(r),'EDGE');
      out[a]+=f;incoming[b]+=f;out[b]+=r;incoming[a]+=r;fw[e]+=f;rv[e]+=r;
      if((forwardRate[e]>0&&ratio[a]<1)||(reverseRate[e]>0&&ratio[b]<1))limitedEvents++;
      edgeEvents++;
    }
    for(let i=0;i<n;i++){
      check(out[i]<=stock[i],'DONOR_OVERDRAW');
      stock[i]=(stock[i]-out[i])+incoming[i];check(finite(stock[i]),'NEGATIVE_OR_NONFINITE');
    }
  }
  // Independent ledger reconstruction from complete gross edge postings.
  const net=new Float64Array(n),gross=new Float64Array(n);
  for(let e=0;e<m;e++){
    const a=grid.edgeCells[2*e],b=grid.edgeCells[2*e+1];
    net[a]+=-fw[e]+rv[e];net[b]+=fw[e]-rv[e];gross[a]+=fw[e]+rv[e];gross[b]+=fw[e]+rv[e];
  }
  let maxLocalResidualM3=0,maxLocalToleranceRatio=0;
  for(let i=0;i<n;i++){
    const expected=compensatedSum([initial[i],rain[i],-evap[i],net[i]]),res=stock[i]-expected;
    const t=tol(initial[i],stock[i],rain[i],evap[i],gross[i]);
    check(Math.abs(res)<=t,'LOCAL_BALANCE');
    check(Math.abs(rain[i]-rainRate[i]*60)<=tol(rain[i])&&Math.abs(evap[i]-evapRate[i]*60)<=tol(evap[i]),'SOURCE_COVERAGE');
    maxLocalResidualM3=Math.max(maxLocalResidualM3,Math.abs(res));maxLocalToleranceRatio=Math.max(maxLocalToleranceRatio,Math.abs(res)/t);
  }
  const before=compensatedSum(initial),after=compensatedSum(stock),rainM3=compensatedSum(rain),evapM3=compensatedSum(evap);
  const residualM3=after-compensatedSum([before,rainM3,-evapM3]);
  check(Math.abs(residualM3)<=tol(before,after,rainM3,evapM3),'GLOBAL_BALANCE');
  check(edgeEvents===fast.length*2+slow.length&&sourceEvents===n+fastCells,'EVENT_COVERAGE');
  return {stock,forward:fw,reverse:rv,summary:{mode:'isolated-frozen-rate-water-trial',seconds:60,cells:n,edges:m,fastCells,slowCells:n-fastCells,mixedEdges,fastEdges:fast.length,slowEdges:slow.length,edgeEvents,sourceEvents,uniform30EdgeEvents:2*m,limitedEvents,rainM3,evapM3,residualM3,maxLocalResidualM3,maxLocalToleranceRatio}};
}

// Actual historical forcing and gross flux are inputs, not a prediction.
// Fine cells and cells with large historical turnover get the 30s clock.
export function trialAcceptedWaterInterval(before,after,{turnoverThreshold=.1}={}){
  check(Number.isFinite(turnoverThreshold)&&turnoverThreshold>0&&turnoverThreshold<=1,'THRESHOLD');
  const audit=auditNativeTransition(before,after);
  check(audit.ok&&audit.localWater.status==='checked'&&after.clock.ticks-before.clock.ticks===60000000n,'NATIVE_INTERVAL');
  check(!before.subsurface?.columnIds?.length&&!after.subsurface?.columnIds?.length&&!before.subsurfaceCavityStorage?.profiles?.some(p=>p.cavities.length)&&!after.subsurfaceCavityStorage?.profiles?.some(p=>p.cavities.length),'SUBSURFACE');
  const g=before.grid,h=after.drainage.lastFlow,n=g.cellCount,m=g.edgeCount;
  const initial=Float64Array.from(before.fields.surfaceWater,(v,i)=>v+before.fields.soilWater[i]);
  const rainRate=Float64Array.from(h.rainByCell,x=>x/60),evapRate=Float64Array.from(h.evaporationByCell,x=>x/60);
  const forwardRate=Float64Array.from(h.edgeForward,x=>x/60),reverseRate=Float64Array.from(h.edgeReverse,x=>x/60);
  for(const k of ['subsurfaceDownByCell','subsurfaceUpByCell'])check(!h[k]||h[k].every(x=>x===0),'SUBSURFACE_FLOW');
  const outgoing=new Float64Array(n),period=new Uint8Array(n);
  for(let e=0;e<m;e++){outgoing[g.edgeCells[2*e]]+=h.edgeForward[e];outgoing[g.edgeCells[2*e+1]]+=h.edgeReverse[e];}
  for(let i=0;i<n;i++){
    const budget=initial[i]+h.rainByCell[i],turnover=budget===0?(outgoing[i]>0?Infinity:0):outgoing[i]/budget;
    period[i]=Number(g.cellIds[i].split('/')[1])===g.level||turnover>=turnoverThreshold?30:60;
  }
  const input={initial,rainRate,evapRate,forwardRate,reverseRate,period};
  const local=runWaterLtsTrial(g,input),uniform=runWaterLtsTrial(g,{...input,period:new Uint8Array(n).fill(30)});
  let maxDifferenceM3=0,absoluteDifferenceM3=0,maxNativeDifferenceM3=0;
  for(let i=0;i<n;i++){
    const d=Math.abs(local.stock[i]-uniform.stock[i]);maxDifferenceM3=Math.max(maxDifferenceM3,d);absoluteDifferenceM3+=d;
    maxNativeDifferenceM3=Math.max(maxNativeDifferenceM3,Math.abs(local.stock[i]-(after.fields.surfaceWater[i]+after.fields.soilWater[i])));
  }
  return {...local.summary,uniform30ResidualM3:uniform.summary.residualM3,maxDifferenceM3,absoluteDifferenceM3,maxNativeDifferenceM3,turnoverThreshold,productionApproved:false};
}
