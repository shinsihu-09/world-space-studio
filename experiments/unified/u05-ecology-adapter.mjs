// U04: bounded terrestrial plot within a registered real cell region.
// The native grid owns every water stock. No invented atmospheric/heat/ocean
// reservoir is added to the physical world. Elemental stocks are explicit model
// initial conditions; a local carbon supply is not an observed atmospheric mass.
import {compensatedSum as sum} from '../../preview/engine/simulation-state.js';
const E=['C','N','P'],organic=['plant','herbivore','predator','litter','soil'];
export const ECOLOGY_PARAMETERS=Object.freeze({schema:'u04-illustrative-terrestrial-v1',maxPlotAreaM2:1000,stepSeconds:60,nitrogenPerCarbon:.05,phosphorusPerCarbon:.005,growthPerMinute:.0004,moistureScale:4,mineralizationPerMinute:.00004,decompositionPerMinute:.00015,plantMortalityPerMinute:.00005,herbivoryPerMinute:.00025,predationPerMinute:.0002,assimilation:.6,animalRespirationPerMinute:.00008,animalMortalityPerMinute:.00004});
const P=ECOLOGY_PARAMETERS,ratio=k=>k==='C'?1:k==='N'?P.nitrogenPerCarbon:P.phosphorusPerCarbon;
const check=(v,c)=>{if(!v)throw Error('U04_'+c);},nn=v=>Number.isFinite(v)&&v>=0;
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const validTick=t=>typeof t==='string'&&/^(0|[1-9][0-9]{0,12})$/.test(t)&&BigInt(t)%60000000n===0n;
const keys=k=>[k==='C'?'carbonSupply':'available',...organic];
const total=(v,k)=>sum(Object.values(v[k]));
function validatePlot(p){
 check(p&&typeof p.regionId==='string'&&validTick(p.tick)&&nn(p.plotAreaM2)&&p.plotAreaM2>0&&p.plotAreaM2<=P.maxPlotAreaM2,'PLOT');
 check(p.stocks&&Object.keys(p.stocks).sort().join(',')==='C,N,P','ELEMENTS');
 for(const k of E){
  check(Object.keys(p.stocks[k]).sort().join(',')===keys(k).sort().join(',')&&Object.values(p.stocks[k]).every(nn)&&nn(total(p.stocks,k)),'STOCK');
  const boundary=p.economyBoundary??{inKg:{C:0,N:0,P:0},outKg:{C:0,N:0,P:0}};
  check(nn(boundary.inKg?.[k])&&nn(boundary.outKg?.[k])&&nn(p.initialTotalsKg?.[k])&&close(total(p.stocks,k),sum([p.initialTotalsKg[k],boundary.inKg[k],-boundary.outKg[k]])),'INITIAL_BALANCE');
 }
 for(const k of ['N','P'])for(const n of organic)check(close(p.stocks[k][n],p.stocks.C[n]*ratio(k)),'STOICHIOMETRY');
 return p;
}
function driver(r,tick){
 check(r&&r.tick===tick&&r.source==='native-fixed-grid-model','DRIVER_PROVENANCE');
 const a=r.terrestrialProxy;
 check(a&&nn(a.areaM2)&&a.areaM2<=r.areaM2&&a.areaM2>0&&nn(a.soilWaterM3)&&nn(a.soilCapacityM3)&&a.soilCapacityM3>0&&a.soilWaterM3<=a.soilCapacityM3+1e-8+1e-12*Math.max(1,a.soilCapacityM3),'LAND_PROXY');
 const saturation=Math.max(0,Math.min(1,a.soilWaterM3/a.soilCapacityM3));
 return {regionId:r.id,tick,areaM2:a.areaM2,soilSaturation:saturation,moistureFactor:Math.min(1,saturation*P.moistureScale),temperatureK:null,energyJ:null,source:'native terrestrial soil saturation; no temperature/light limitation available'};
}
export function createRegionalEcology(regions,tick){
 check(Array.isArray(regions)&&regions.length>0&&validTick(tick),'REGIONS');
 const plots=[];
 for(const r of regions){
  if(!(r.terrestrialProxy?.areaM2>0))continue;
  const d=driver(r,tick),a=Math.min(d.areaM2,P.maxPlotAreaM2);
  // Explicit kg_C/m² model densities: no real-world biomass measurement.
  const C={carbonSupply:1*a,plant:.2*a,herbivore:.002*a,predator:.0002*a,litter:.03*a,soil:.5*a};
  const stocks={C,N:{available:.025*a,...Object.fromEntries(organic.map(n=>[n,C[n]*ratio('N')]))},P:{available:.0025*a,...Object.fromEntries(organic.map(n=>[n,C[n]*ratio('P')]))}};
  const p={regionId:r.id,tick,plotAreaM2:a,stocks,initialTotalsKg:Object.fromEntries(E.map(k=>[k,total(stocks,k)])),last:null,driver:d};plots.push(validatePlot(p));
 }
 check(plots.length>0,'NO_TERRESTRIAL_PROXY');
 return {schema:P.schema,tick,plots,source:'illustrative seeded terrestrial subplots; not measured biomass or global ecosystem'};
}
function validate(s){
 check(s?.schema===P.schema&&validTick(s.tick)&&Array.isArray(s.plots)&&s.plots.length>0&&s.plots.length<=16,'STATE');
 check(new Set(s.plots.map(p=>p.regionId)).size===s.plots.length,'DUPLICATE_REGION');
 for(const p of s.plots){validatePlot(p);check(p.tick===s.tick,'CLOCK');}
 return s;
}
function stepPlot(p,r,tick){
 validatePlot(p);const d=driver(r,tick);check(d.regionId===p.regionId&&d.areaM2>=p.plotAreaM2,'PLOT_REGION');
 const v=structuredClone(p.stocks),postings=[];
 function move(k,kind,from,to,amount){
  check(keys(k).includes(from)&&keys(k).includes(to)&&from!==to&&nn(amount)&&amount<=v[k][from],'TRANSFER');
  if(amount===0)return;
  const a=v[k][from],b=v[k][to];v[k][from]=a-amount;v[k][to]=b+amount;
  check(nn(v[k][from])&&nn(v[k][to])&&close(a-v[k][from],amount)&&close(v[k][to]-b,amount),'REPRESENTABILITY');
  postings.push({element:k,unit:'kg_'+k,kind,from,to,amount});
 }
 function bundle(kind,from,toC,toNP,f){
  check(nn(f)&&f<=1,'FRACTION');
  for(const k of E)move(k,kind,from,k==='C'?toC:toNP,v[k][from]*f);
 }
 bundle('mineralization','soil','carbonSupply','available',P.mineralizationPerMinute);
 bundle('decomposition','litter','soil','soil',P.decompositionPerMinute);
 const cap=Math.min(v.C.carbonSupply,v.N.available/ratio('N'),v.P.available/ratio('P'));
 const growthKgC=Math.min(cap,v.C.plant*P.growthPerMinute*d.moistureFactor)*(1-8*Number.EPSILON);
 move('C','fixation','carbonSupply','plant',growthKgC);
 for(const k of ['N','P'])move(k,'uptake','available','plant',growthKgC*ratio(k));
 bundle('plantMortality','plant','litter','litter',P.plantMortalityPerMinute);
 function feeding(kind,prey,predator,rate){
  const preyC=v.C[prey],eaten=Math.min(preyC,v.C[predator]*rate);
  if(eaten===0)return 0;
  bundle(kind+'Assimilation',prey,predator,predator,eaten*P.assimilation/preyC);
  bundle(kind+'Waste',prey,'litter','litter',Math.min(1,eaten*(1-P.assimilation)/v.C[prey]));
  return eaten;
 }
 const herbivoryKgC=feeding('herbivory','plant','herbivore',P.herbivoryPerMinute),predationKgC=feeding('predation','herbivore','predator',P.predationPerMinute);
 for(const n of ['herbivore','predator']){
  bundle('respiration',n,'carbonSupply','available',P.animalRespirationPerMinute);
  bundle('animalMortality',n,'litter','litter',P.animalMortalityPerMinute);
 }
 const residualKg={};
 for(const k of E){
  residualKg[k]=total(v,k)-total(p.stocks,k);check(close(total(v,k),total(p.stocks,k)),'GLOBAL_BALANCE');
  for(const n of keys(k)){
   const incoming=sum(postings.filter(q=>q.element===k&&q.to===n).map(q=>q.amount)),outgoing=sum(postings.filter(q=>q.element===k&&q.from===n).map(q=>q.amount));
   check(close(v[k][n],sum([p.stocks[k][n],incoming,-outgoing])),'POOL_BALANCE');
  }
 }
 return validatePlot({...p,tick,stocks:v,driver:d,last:{startTick:p.tick,endTick:tick,growthKgC,herbivoryKgC,predationKgC,residualKg,postings,waterTransferM3:0,scope:'soil moisture affects fixation; no extra transpiration beyond native hydrology; C/N/P internal modeled exchanges'}});
}
export function advanceRegionalEcology(state,regions,tick){
 validate(state);check(validTick(tick)&&BigInt(tick)===BigInt(state.tick)+60000000n&&Array.isArray(regions),'INTERVAL');
 const plots=state.plots.map(p=>stepPlot(p,regions.find(r=>r.id===p.regionId),tick));
 return validate({...state,tick,plots});
}
export function observeEcology(state){
 validate(state);return structuredClone({...state,plots:state.plots.map(p=>({...p,biomassKgC:Object.fromEntries(['plant','herbivore','predator'].map(n=>[n,p.stocks.C[n]])),totalsKg:Object.fromEntries(E.map(k=>[k,total(p.stocks,k)]))}))});
}

// Candidate-only explicit food exchanges. Preserve immutable initial totals.
export function applyEconomyFood(state,regionId,postings){
 validate(state);check(Array.isArray(postings)&&postings.length<=300,'ECONOMY_POSTINGS');
 const plots=state.plots.map(p=>{
  if(p.regionId!==regionId)return p;
  const stocks=structuredClone(p.stocks),boundary=structuredClone(p.economyBoundary??{inKg:{C:0,N:0,P:0},outKg:{C:0,N:0,P:0}});
  for(const q of postings){
   check(E.includes(q.element)&&nn(q.amount)&&q.amount>0,'ECONOMY_AMOUNT');
   const k=q.element;
   if(q.kind==='produce'){check(q.from==='plant'&&stocks[k].plant>=q.amount,'ECONOMY_DONOR');stocks[k].plant-=q.amount;boundary.outKg[k]+=q.amount;}
   else if(q.kind==='consume'){const dst=k==='C'?'carbonSupply':'available';check(q.to===dst,'ECONOMY_RETURN');stocks[k][dst]+=q.amount;boundary.inKg[k]+=q.amount;}
   else throw Error('U04_ECONOMY_KIND');
  }
  return validatePlot({...p,stocks,economyBoundary:boundary});
 });
 check(plots.some(p=>p.regionId===regionId),'ECONOMY_REGION');
 return validate({...state,plots});
}
