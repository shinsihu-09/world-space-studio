/** W1-02: opt-in independent audit of actual v90 state, not a new solver.
 * Stock units remain native m³ and kg; no inferred transfers. */
import { checkConservation } from './w1-t001.js';

const ABS=1e-8, REL=1e-12;
const FLOW=['waterInput','waterOutput','sedimentInput','sedimentOutput'];
const LEDGER=['initialWater','initialSediment',...FLOW,'bedrockConverted'];
const bound=(...v)=>ABS+REL*Math.max(1,...v.map(Math.abs));
function nn(v,label){if(typeof v!=='number'||!Number.isFinite(v)||v<0)throw Error('INVALID_STOCK '+label);return v;}
function finite(v,label){if(!Number.isFinite(v))throw Error('NONFINITE_ARITHMETIC '+label);return v;}
function sum(v){let s=0,c=0;for(const x of v){finite(x,'term');const y=x-c,t=finite(s+y,'sum');c=(t-s)-y;s=t;}return s;}
function array(v,n,label){if(!(v instanceof Float64Array)||v.length!==n)throw Error('INVALID_ARRAY '+label);for(const x of v)nn(x,label);return v;}
function stock(state){
  const n=state.grid.cellCount,f=state.fields;
  if(!Number.isSafeInteger(n)||n<=0||state.grid.cellIds.length!==n||new Set(state.grid.cellIds).size!==n)throw Error('INVALID_GRID');
  const totals={};for(const k of ['surfaceWater','soilWater','sedimentMass','suspendedSedimentMass','bedrockErodedMass'])totals[k]=sum(array(f[k],n,k));
  totals.underground=0;totals.cavity=0;
  if(state.subsurface!==undefined){const s=state.subsurface;if(!Array.isArray(s.columnIds)||new Set(s.columnIds).size!==s.columnIds.length)throw Error('INVALID_COLUMNS');totals.underground=sum(array(s.waterM3,2*s.columnIds.length,'underground'));}
  if(state.subsurfaceCavityStorage!==undefined){const p=state.subsurfaceCavityStorage.profiles;if(!Array.isArray(p))throw Error('INVALID_CAVITIES');const ids=new Set(),vol=[];for(const row of p)for(const c of row.cavities){const id=JSON.stringify([row.columnId,c.cavityId]);if(ids.has(id))throw Error('DUPLICATE_CAVITY');ids.add(id);vol.push(nn(c.waterM3,'cavity'));}totals.cavity=sum(vol);}
  const l={};for(const k of LEDGER)l[k]=nn(state.ledger[k],k);
  return {n,totals,ledger:l,water:sum([totals.surfaceWater,totals.soilWater,totals.underground,totals.cavity]),sediment:sum([totals.sedimentMass,totals.suspendedSedimentMass]),rock:totals.bedrockErodedMass};
}
function compare(issues,code,actual,expected,tolerance){const residual=finite(actual-expected,code);if(Math.abs(residual)>tolerance)issues.push({code,residual,tolerance});return {actual,expected,residual,tolerance};}
function cumulative(s,issues,tag){const l=s.ledger;return {water:compare(issues,tag+'_WATER',s.water,sum([l.initialWater,l.waterInput,-l.waterOutput]),bound(s.water,l.initialWater,l.waterInput,l.waterOutput)),sediment:compare(issues,tag+'_SEDIMENT',s.sediment,sum([l.initialSediment,l.sedimentInput,-l.sedimentOutput,l.bedrockConverted]),bound(s.sediment,l.initialSediment,l.sedimentInput,l.sedimentOutput,l.bedrockConverted)),rock:compare(issues,tag+'_ROCK',s.rock,l.bedrockConverted,bound(s.rock,l.bedrockConverted))};}
// T001 is retained byte-for-byte; each quantity is projected onto a single
// domain row. Rock conversion is a source to the sediment pool, not an external
// Earth input. Separate checks retain native per-quantity tolerance.
function domainOracle(a,b,net,tol,key){const row=v=>({id:'world',waterM3:key==='water'?v:0,sedimentKg:key==='sediment'?v:0});const ext={cellId:'world',waterM3:key==='water'?net:0,sedimentKg:key==='sediment'?net:0};const out=checkConservation({before:{cells:[row(a)]},after:{cells:[row(b)]},external:[ext],tolerance:{absolute:tol,relative:0}});for(const v of Object.values(out.diagnostics))for(const x of Object.values(v))finite(x,'T001');return out.ok;}
function localWater(before,after,delta,issues){
  const h=after.drainage?.lastFlow;if(!h)return {status:'unavailable',reason:'no accepted flow history'};
  if(h.startTicks!==before.clock.ticks||h.endTicks!==after.clock.ticks||h.baseRevision!==before.revision||h.revision!==after.revision){issues.push({code:'HISTORY_INTERVAL'});return {status:'unavailable',reason:'history does not cover exact interval'};}
  const n=after.grid.cellCount,g=after.grid,e=g.edgeCount;
  const r=array(h.rainByCell,n,'rain'),v=array(h.evaporationByCell,n,'evap'),start=array(h.initialWaterByCell,n,'initial water');
  const fw=array(h.edgeForward,e,'edge forward'),rv=array(h.edgeReverse,e,'edge reverse');
  const dn=h.subsurfaceDownByCell===undefined?new Float64Array(n):array(h.subsurfaceDownByCell,n,'down'),up=h.subsurfaceUpByCell===undefined?new Float64Array(n):array(h.subsurfaceUpByCell,n,'up');
  if(g.edgeCells.length!==2*e)throw Error('INVALID_EDGE_ARRAY');
  const terms=Array.from({length:n},()=>[]),gross=new Float64Array(n);
  for(let j=0;j<e;j++){const a=g.edgeCells[2*j],b=g.edgeCells[2*j+1];if(a===b||a<0||b<0||a>=n||b>=n||!Number.isInteger(a)||!Number.isInteger(b))throw Error('INVALID_EDGE');terms[a].push(-fw[j],rv[j]);terms[b].push(fw[j],-rv[j]);gross[a]=finite(gross[a]+fw[j]+rv[j],'gross');gross[b]=finite(gross[b]+fw[j]+rv[j],'gross');}
  let maxResidual=0,maxRatio=0,failCount=0;const sample=[];
  for(let i=0;i<n;i++){
    const a=sum([before.fields.surfaceWater[i],before.fields.soilWater[i]]),b=sum([after.fields.surfaceWater[i],after.fields.soilWater[i]]);
    const res=finite(b-sum([a,r[i],-v[i],-dn[i],up[i],...terms[i]]),'cell residual');const tol=bound(a,b,r[i],v[i],dn[i],up[i],gross[i]);
    if(Math.abs(a-start[i])>bound(a,start[i])||Math.abs(res)>tol){failCount++;if(sample.length<20)sample.push({id:g.cellIds[i],residual:res,tolerance:tol});}
    maxResidual=Math.max(maxResidual,Math.abs(res));maxRatio=Math.max(maxRatio,Math.abs(res)/tol);
  }
  if(failCount)issues.push({code:'CELL_WATER',failCount,sample});
  const rain=sum(r),evap=sum(v);
  compare(issues,'RAIN_HISTORY',rain,delta.waterInput,bound(rain,delta.waterInput,before.ledger.waterInput,after.ledger.waterInput));
  compare(issues,'EVAP_HISTORY',evap,delta.waterOutput,bound(evap,delta.waterOutput,before.ledger.waterOutput,after.ledger.waterOutput));
  return {status:'checked',cellCount:n,edgeCount:e,maxResidualM3:maxResidual,maxToleranceRatio:maxRatio,failCount,rainM3:rain,evapM3:evap};
}
export function auditNativeTransition(before,after){
  const issues=[];
  try{
    const a=stock(before),b=stock(after);const initial=cumulative(a,issues,'BEFORE'),final=cumulative(b,issues,'AFTER');
    if(a.n!==b.n||before.grid.cellIds.some((id,i)=>id!==after.grid.cellIds[i])||before.grid.areas.some((area,i)=>area!==after.grid.areas[i])||before.grid.edgeCount!==after.grid.edgeCount||before.grid.edgeCells.some((v,i)=>v!==after.grid.edgeCells[i]))throw Error('REGRID_UNSUPPORTED_W1_03');
    if(!Number.isSafeInteger(before.revision)||!Number.isSafeInteger(after.revision)||after.revision!==before.revision+1||typeof before.clock.ticks!=='bigint'||typeof after.clock.ticks!=='bigint'||after.clock.ticks<before.clock.ticks)throw Error('INTERVAL_IDENTITY');
    for(const k of ['initialWater','initialSediment'])if(a.ledger[k]!==b.ledger[k])issues.push({code:'INITIAL_LEDGER_CHANGED',field:k});
    const delta={};for(const k of [...FLOW,'bedrockConverted']){delta[k]=finite(b.ledger[k]-a.ledger[k],k);if(delta[k]<0)issues.push({code:'LEDGER_REGRESSION',field:k});}
    const waterNet=sum([delta.waterInput,-delta.waterOutput]),sedNet=sum([delta.sedimentInput,-delta.sedimentOutput,delta.bedrockConverted]);
    const wt=bound(a.water,b.water,a.ledger.waterInput,b.ledger.waterInput,a.ledger.waterOutput,b.ledger.waterOutput),st=bound(a.sediment,b.sediment,a.ledger.sedimentInput,b.ledger.sedimentInput,a.ledger.sedimentOutput,b.ledger.sedimentOutput,a.rock,b.rock);
    const water=compare(issues,'TRANSITION_WATER',b.water-a.water,waterNet,wt),sediment=compare(issues,'TRANSITION_SEDIMENT',b.sediment-a.sediment,sedNet,st);
    if(!domainOracle(a.water,b.water,waterNet,wt,'water'))issues.push({code:'T001_WATER'});if(!domainOracle(a.sediment,b.sediment,sedNet,st,'sediment'))issues.push({code:'T001_SEDIMENT'});
    const rockDeltas=[],sedimentDeltas=[];for(let i=0;i<a.n;i++){
      sedimentDeltas.push(after.fields.sedimentMass[i]-before.fields.sedimentMass[i],after.fields.suspendedSedimentMass[i]-before.fields.suspendedSedimentMass[i]);
      const old=before.fields.bedrockErodedMass[i],next=after.fields.bedrockErodedMass[i],change=next-old;
      const z0=finite(before.fields.bedrockElevation[i],'elevation'),z1=finite(after.fields.bedrockElevation[i],'elevation');
      if(z0!==z1||change!==0){const density=nn(before.fields.bedrockDensity[i],'density');const actual=finite((z0-z1)*density*before.grid.areas[i],'converted');if(z1>z0||change<0||density!==after.fields.bedrockDensity[i]||change===0||z1===z0||Math.abs(actual-change)>bound(actual,change)+8*Number.EPSILON*Math.max(old,next))issues.push({code:'ROCK_GEOMETRY',cell:before.grid.cellIds[i]});}rockDeltas.push(change);
    }
    const sedimentCellDelta=compare(issues,'TRANSITION_SEDIMENT_CELL_DELTA',sum(sedimentDeltas),sedNet,st);
    const rock=compare(issues,'TRANSITION_ROCK',sum(rockDeltas),delta.bedrockConverted,bound(a.rock,b.rock,delta.bedrockConverted));
    const local=localWater(before,after,delta,issues);
    return {ok:issues.length===0,scope:'native_fixed_grid_transition',issues,initial,final,delta,water,sediment,sedimentCellDelta,rock,localWater:local,localSediment:'unavailable_no_full_edge_history',poolsBefore:a.totals,poolsAfter:b.totals};
  }catch(e){return {ok:false,scope:'native_fixed_grid_transition',issues:[...issues,{code:'INVALID_OR_UNSUPPORTED',detail:String(e.message)}]};}
}
