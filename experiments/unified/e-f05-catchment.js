// E-F05 bounded LAND drainage chain, separate research stocks (m3, kg).
// Geometry/receiver and initial soil/surface water are native. All process
// coefficients and finite active bedrock thickness are illustrative.
import {getCellState,compensatedSum as sum} from './simulation-state.js';
import {allocateStressET} from './e-f05-et-stress.js';
import {geometryProfile,nativeRetention,RETENTION_GEOMETRY_CONTRACT} from './e-f05-retention-adapter.js';
import {getDrainageTopology} from './drainage-topology.js';
import {prepareGlobalRainfallContext} from './global-climate-forcing.js';
import {GLOBAL_CLIMATE_END_TICKS,GLOBAL_CLIMATE_METADATA} from './global-climate-contract.js';
import {evolveVegetationCover,stripVegetationCover} from './vegetation.js';
import {DEFAULT_VEGETATION_CONFIG} from './vegetation-contract.js';
const DT=60,STEP=60000000n,DAY=86400,L=2.45e6,FR=[.3,.3,.4],ROOT=[.6,.3,.1];
const check=(v,c)=>{if(!v)throw Error('E_F05_CHAIN_'+c);};
const close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const water=c=>sum([c.surface,...c.layers,c.ground,c.channel]);
const mineral=c=>sum([c.rock,c.soil,c.mobile]);
const caps=c=>FR.map(f=>f*c.soil/c.density*c.porosity/(1-c.porosity));
const totals=s=>({waterM3:sum(s.cells.map(water)),mineralKg:sum(s.cells.map(mineral))});
const mm=(c,v)=>v*c.area/1000;
export function createChain(base,cellId,preset){
 check(base.grid.cellCount===49152&&['historical','storm','storm-stress','storm-retention','storm-retention-wet'].includes(preset)&&base.clock.ticks+BigInt(DAY)*1000000n<=GLOBAL_CLIMATE_END_TICKS,'PROFILE');
 const g=base.grid,top=getDrainageTopology(base);let i=g.cellIndex.get(cellId);check(Number.isInteger(i),'CELL');
 const cells=[];let terminal=null;const seen=new Set();
 while(i>=0&&cells.length<8){
  check(!seen.has(i),'CYCLE');seen.add(i);const c=getCellState(base,i);
  if(c.elevation<=0){terminal=c.id;break;}
  check(c.area>0&&c.porosity>=0&&c.porosity<1&&c.solidDensity>0,'GEOMETRY');
  cells.push({id:c.id,area:c.area,elevation:c.elevation,porosity:c.porosity,density:c.solidDensity,bedrockDensity:c.bedrockDensity,rock:c.bedrockDensity*c.area*.01,soil:c.sedimentMass,mobile:c.suspendedSedimentMass,surface:c.surfaceWater,layers:FR.map(f=>f*c.soilWater),ground:0,channel:0,cover:c.vegetationCover});
  i=top.receiver[i];
 }
 if(i>=0&&terminal===null)terminal=g.cellIds[i];
 check(cells.length>=2&&cells[0].soil>0,'LAND_CHAIN');
 const s={schema:'e-f05-land-chain-v1',preset,sourceTick:String(base.clock.ticks),seconds:0,cells,terminal,sourceId:GLOBAL_CLIMATE_METADATA.id,sourceSha256:GLOBAL_CLIMATE_METADATA.assetSha256,initial:null,ledger:{rainM3:0,evapM3:0,transpirationM3:0,outletM3:0,outletKg:0,routedM3:0,routedKg:0,infiltrationM3:0,percolationM3:0,baseflowM3:0,weatheredKg:0,erodedKg:0,depositedKg:0,maxWaterResidualM3:0,maxMineralResidualKg:0}};
 if(['storm-stress','storm-retention','storm-retention-wet'].includes(preset))Object.assign(s.ledger,{etDemandM3:0,etUnmetM3:0});
 if(['storm-retention','storm-retention-wet'].includes(preset)){for(const c of cells)geometryProfile(c);s.retentionContract=RETENTION_GEOMETRY_CONTRACT;Object.assign(s.ledger,{vertical12M3:0,vertical23M3:0});}
 if(preset==='storm-retention-wet'){
  const nativeInitial=totals(s),layers=cells.map(c=>{const originalM3=c.layers.slice(),p=geometryProfile(c);const targetM3=p.map(l=>((l.fc+l.sat)/2)*l.thicknessMm*(c.area/1000));c.layers=targetM3.slice();return {cellId:c.id,originalM3,targetM3,adjustmentM3:sum(targetM3)-sum(originalM3)};});
  const adjustmentM3=sum(layers.map(c=>c.adjustmentM3));s.syntheticInitialization={id:'wet-midpoint-fc-sat-v1',scope:'synthetic initial soil water only; not observed and not transferred from authoritative world',nativeInitialWaterM3:nativeInitial.waterM3,adjustmentM3,layers};
  check(close(totals(s).waterM3,sum([nativeInitial.waterM3,adjustmentM3]))&&close(totals(s).mineralKg,nativeInitial.mineralKg),'INITIAL_ADJUSTMENT_BALANCE');
 }
 s.initial=totals(s);check(cells.every(c=>c.layers.every((w,k)=>w<=caps(c)[k]+1e-7)),'INITIAL_CAPACITY');return s;
}
function interval(s,forcing){
 const prev=totals(s),f={rainM3:0,evapM3:0,transpirationM3:0,outletM3:0,outletKg:0,routedM3:0,routedKg:0,infiltrationM3:0,percolationM3:0,baseflowM3:0,weatheredKg:0,erodedKg:0,depositedKg:0};
 const outgoing=[];
 for(let i=0;i<s.cells.length;i++){
  const c=s.cells[i],v=forcing[i],w0=water(c),m0=mineral(c);
  check(Number.isFinite(v.rain)&&v.rain>=0&&Number.isFinite(v.demand)&&v.demand>=0,'FORCING');
  const rain=mm(c,v.rain),demand=mm(c,v.demand);f.rainM3+=rain;
  let cap=caps(c),e=0,tr=0,runoff=0,base=0;
  if(['storm-retention','storm-retention-wet'].includes(s.preset)){
   const a=nativeRetention(c,v.rain,v.demand,DT/3600);c.surface=a.surface;c.layers=a.layers;c.ground=a.ground;e=a.evapM3;tr=a.transpirationM3;runoff=a.runoffM3;base=a.baseflowM3;
   f.infiltrationM3+=a.infiltrationM3;f.percolationM3+=a.percolationM3;f.vertical12M3=(f.vertical12M3??0)+a.verticalM3[0];f.vertical23M3=(f.vertical23M3??0)+a.verticalM3[1];
   c.cover=evolveVegetationCover(c.cover,c.soil/c.density/(1-c.porosity)/c.area,sum(c.layers.map((w,k)=>ROOT[k]*w/cap[k])),DT,DEFAULT_VEGETATION_CONFIG);
  }else{
  c.surface+=rain;
  if(cap[0]>0){
   const inf=Math.min(c.surface,Math.max(0,cap[0]-c.layers[0]),mm(c,4*(1+.8*c.cover)*(1-.8*c.layers[0]/cap[0])*DT/3600));c.surface-=inf;c.layers[0]+=inf;f.infiltrationM3+=inf;
   for(let k=0;k<2;k++){const q=Math.min(c.layers[k],Math.max(0,cap[k+1]-c.layers[k+1]),mm(c,[2,1][k]*c.layers[k]/cap[k]*DT/3600));c.layers[k]-=q;c.layers[k+1]+=q;}
   const q=Math.min(c.layers[2],mm(c,.4*c.layers[2]/cap[2]*DT/3600));c.layers[2]-=q;c.ground+=q;f.percolationM3+=q;
   if(s.preset==='storm-stress'){
    const et=allocateStressET({surface:c.surface,layers:c.layers,caps:cap,demand,cover:c.cover,roots:ROOT});c.surface=et.surface;c.layers=et.layers;e=et.evap;tr=et.tr;
   }else{
    const target=demand*(1-c.cover);e=Math.min(c.surface,target);c.surface-=e;const top=Math.min(c.layers[0],target-e);c.layers[0]-=top;e+=top;
    for(let k=0;k<3;k++){const q=Math.min(c.layers[k],demand*c.cover*ROOT[k]);c.layers[k]-=q;tr+=q;}
   }
   c.cover=evolveVegetationCover(c.cover,c.soil/c.density/(1-c.porosity)/c.area,sum(c.layers.map((w,k)=>ROOT[k]*w/cap[k])),DT,DEFAULT_VEGETATION_CONFIG);
  }else{e=Math.min(c.surface,demand);c.surface-=e;}
  runoff=Math.max(0,c.surface-mm(c,1));c.surface-=runoff;
  base=c.ground*(-Math.expm1(-.05*DT/3600));c.ground-=base;
  }
  f.evapM3+=e;f.transpirationM3+=tr;check(e+tr<=demand+1e-8,'EVAP_LIMIT');
  if(['storm-stress','storm-retention','storm-retention-wet'].includes(s.preset)){f.etDemandM3=(f.etDemandM3??0)+demand;f.etUnmetM3=(f.etUnmetM3??0)+Math.max(0,demand-e-tr);}
  c.channel+=runoff;c.channel+=base;f.baseflowM3+=base;
  // finite illustrative rock reserve -> soil -> mobile sediment -> deposition
  const weather=Math.min(c.rock,c.area*1e-6*DT/DAY);c.rock-=weather;c.soil+=weather;f.weatheredKg+=weather;
  const erode=Math.min(c.soil,runoff*.02*(1-c.cover));if(erode>0){c.cover=stripVegetationCover(c.cover,erode,c.soil);c.soil-=erode;c.mobile+=erode;f.erodedKg+=erode;}
  const deposit=c.mobile*(-Math.expm1(-.05*DT/3600));c.mobile-=deposit;c.soil+=deposit;f.depositedKg+=deposit;
  // Erosion changes pore capacity; expel excess rather than erase water.
  cap=caps(c);for(let k=0;k<3;k++){const extra=Math.max(0,c.layers[k]-cap[k]);c.layers[k]-=extra;c.surface+=extra;}
  const canRoute=i<s.cells.length-1||s.terminal!==null;
  const fraction=canRoute?-Math.expm1(-DT/3600):0;
  const q=c.channel*fraction,p=c.mobile*fraction;c.channel-=q;c.mobile-=p;
  outgoing.push({q,p});
  check(close(water(c),sum([w0,rain,-e,-tr,-q]))&&close(mineral(c),m0-p),'CELL_BALANCE');
  check([c.surface,...c.layers,c.ground,c.channel,c.rock,c.soil,c.mobile,c.cover].every(x=>Number.isFinite(x)&&x>=0)&&c.cover<=1&&c.layers.every((w,k)=>w<=cap[k]+1e-7),'STATE');
 }
 // simultaneous transfer, no same-interval cascade or duplicated water.
 for(let i=0;i<outgoing.length;i++){const {q,p}=outgoing[i];if(i+1<s.cells.length){s.cells[i+1].channel+=q;s.cells[i+1].mobile+=p;f.routedM3+=q;f.routedKg+=p;}else{f.outletM3+=q;f.outletKg+=p;}}
 const next=totals(s),expectedW=sum([prev.waterM3,f.rainM3,-f.evapM3,-f.transpirationM3,-f.outletM3]),expectedM=prev.mineralKg-f.outletKg;
 check(close(next.waterM3,expectedW)&&close(next.mineralKg,expectedM),'CHAIN_BALANCE');
 for(const [k,v] of Object.entries(f))s.ledger[k]+=v;
 if(['storm-stress','storm-retention','storm-retention-wet'].includes(s.preset))check(close(s.ledger.etDemandM3,sum([s.ledger.evapM3,s.ledger.transpirationM3,s.ledger.etUnmetM3])),'ET_DEMAND_BALANCE');
 s.ledger.maxWaterResidualM3=Math.max(s.ledger.maxWaterResidualM3,Math.abs(next.waterM3-expectedW));
 s.ledger.maxMineralResidualKg=Math.max(s.ledger.maxMineralResidualKg,Math.abs(next.mineralKg-expectedM));s.seconds+=DT;
 check(close(next.waterM3,sum([s.initial.waterM3,s.ledger.rainM3,-s.ledger.evapM3,-s.ledger.transpirationM3,-s.ledger.outletM3]))&&close(next.mineralKg,s.initial.mineralKg-s.ledger.outletKg),'CUMULATIVE_BALANCE');
}
export function advanceChain(old,base){
 check(old?.schema==='e-f05-land-chain-v1'&&old.seconds<DAY,'LIMIT');
 const s=structuredClone(old),start=BigInt(s.sourceTick)+BigInt(s.seconds)*1000000n,end=start+3600000000n;
 check(base.grid.cellCount===49152&&end<=GLOBAL_CLIMATE_END_TICKS&&s.cells.every(c=>base.grid.cellIndex.has(c.id)),'GRID');
 const ctx=s.preset==='historical'?prepareGlobalRainfallContext(base.grid,base.provenance.rainfallInput,start,end):null;
 const ix=s.cells.map(c=>base.grid.cellIndex.get(c.id));
 for(let j=0;j<60;j++){const t=start+BigInt(j)*STEP;
  const f=ix.map(i=>{if(!ctx)return {rain:s.seconds<3600?30/60:0,demand:.1/60};check(ctx.coverageByCellAt(t,i)>=1-1e-12&&ctx.latentHeatCoverageByCellAt(t,i)>=1-1e-12,'SOURCE_COVERAGE');return {rain:ctx.rateByCellAt(t,i)*1000*DT,demand:Math.max(0,ctx.latentHeatByCellAt(t,i))*DT/L};});
  interval(s,f);
 }
 return s;
}
export function chainView(s){if(!s)return null;const t=totals(s),l=s.ledger;return {...s,...(['storm-retention','storm-retention-wet'].includes(s.preset)?{retentionProfiles:s.cells.map(c=>({cellId:c.id,layers:geometryProfile(c).map((p,i)=>({...p,vwc:c.layers[i]/(c.area/1000*p.thicknessMm)}))}))}:{}),totals:t,waterResidualM3:t.waterM3-sum([s.initial.waterM3,l.rainM3,-l.evapM3,-l.transpirationM3,-l.outletM3]),mineralResidualKg:t.mineralKg-(s.initial.mineralKg-l.outletKg),scope:'separate bounded land drainage path; no lateral inflows from other cells; fixed topology; 1cm assumed active rock and illustrative coefficients; historical reanalysis or labeled synthetic storm; not observed river discharge or native world stocks'};}
