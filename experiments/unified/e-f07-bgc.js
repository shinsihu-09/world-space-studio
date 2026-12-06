// E-F07 independent per-m2 plant-soil C/N/P/water research column.
// Existing native/region CNP and water owners are untouched. All coefficients
// and initial densities are illustrative, not fitted CLM or observed biomass.
import {getCellState,compensatedSum as sum} from './simulation-state.js';
import {directionToLatLon} from './world-core.js';
import {solar} from './f04-column.js';
import {transferStock} from '../mvp/environment.js';
const DT=60,DAY=86400,E=['C','N','P'],T=['leaf','root','stem'];
export const TYPES=Object.freeze([
 {id:'herb',initial:[.045,.065,.025],allocation:[.45,.45,.10],sla:22,lue:1.6e-9,cn:[22,35,55],cp:[250,400,650],maintenance:[.009,.005,.003],turnover:[.006,.003,.004],wue:.0035},
 {id:'woody',initial:[.075,.16,.50],allocation:[.25,.30,.45],sla:12,lue:1.2e-9,cn:[30,45,150],cp:[350,500,1500],maintenance:[.006,.003,.0008],turnover:[.002,.001,.00015],wue:.0045}
]);
const check=(v,c)=>{if(!v)throw Error('E_F07_'+c);},nn=x=>Number.isFinite(x)&&x>=0;
const near=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const clamp=x=>Math.max(0,Math.min(1,x)),pname=(p,t)=>p.id+'_'+t;
const allPools=['air','available','labile','litter','soil',...TYPES.flatMap(p=>T.map(t=>pname(p,t)))];
const total=(s,k)=>sum(Object.values(s.stocks[k]));
const live=(s,p)=>sum(T.map(t=>s.stocks.C[pname(p,t)]));
function init(capacity,preset,nutrientScale){
 check(nn(capacity)&&capacity>0&&['dry','wet','seasonal'].includes(preset)&&nn(nutrientScale)&&nutrientScale<=1,'INPUT');
 const stocks=Object.fromEntries(E.map(k=>[k,Object.fromEntries(allPools.map(p=>[p,0]))]));
 stocks.C.air=5;stocks.C.litter=.15;stocks.C.soil=2;
 stocks.N.litter=.006;stocks.N.soil=.1;stocks.N.available=.025*nutrientScale;
 stocks.P.litter=.0008;stocks.P.soil=.01;stocks.P.available=.0025*nutrientScale;
 for(const p of TYPES)for(let i=0;i<3;i++){const n=pname(p,T[i]),c=p.initial[i];stocks.C[n]=c;stocks.N[n]=c/p.cn[i];stocks.P[n]=c/p.cp[i];}
 const s={seconds:0,capacity,water:capacity*(preset==='dry'?.15:.65),stocks,ledger:{rainKgM2:0,evapKgM2:0,transpirationKgM2:0,runoffKgM2:0,gppKgCM2:0,autotrophicRespKgCM2:0,heterotrophicRespKgCM2:0,mortalityKgCM2:0,litterDecompositionKgCM2:0,mineralizationKgCM2:0,nUptakeKgM2:0,pUptakeKgM2:0},byType:Object.fromEntries(TYPES.map(p=>[p.id,{gpp:0,resp:0,mortality:0,transpiration:0}])),maxResiduals:{C:0,N:0,P:0,water:0}};
 s.initial={...Object.fromEntries(E.map(k=>[k,total(s,k)])),water:s.water};return s;
}
function step(s,{rain,light,temp,demand,rootZoneSaturation=1},observe,types=TYPES){
 check([rain,light,demand].every(nn)&&Number.isFinite(temp)&&temp>=-40&&temp<=60,'FORCING');
 // Local stock authority, one paired debit/credit for each real transfer.
 const move=(k,from,to,q)=>{check(nn(q)&&q<=s.stocks[k][from],'TRANSFER');if(q===0)return;s.stocks[k]=transferStock(s.stocks[k],{from,to,amount:q,unit:'kg_'+k},'kg_'+k);};
 const bundle=(from,to,f)=>{check(nn(f)&&f<=1,'FRACTION');for(const k of E)move(k,from,to,s.stocks[k][from]*f);};
 const L=s.ledger,before=Object.fromEntries(E.map(k=>[k,total(s,k)])),w0=s.water;
 s.water+=rain;L.rainKgM2+=rain;
 const runoff=Math.max(0,s.water-s.capacity);s.water-=runoff;L.runoffKgM2+=runoff;
 const moisture=Math.min(clamp(s.water/s.capacity/.6),clamp(rootZoneSaturation/.6)),temperature=clamp((temp+2)/22)*clamp((42-temp)/16),q10=Math.min(3,2**((temp-20)/10));
 // Dead organic matter is recycled, not reset each day.
 const litF=-Math.expm1(-.008*moisture*q10*DT/DAY),soilF=-Math.expm1(-.001*moisture*q10*DT/DAY);
 const litC=s.stocks.C.litter*litF;L.litterDecompositionKgCM2+=litC;
 for(const k of E){const q=s.stocks[k].litter*litF,hum=q*.4;move(k,'litter','soil',hum);move(k,'litter',k==='C'?'air':'available',q-hum);}
 L.heterotrophicRespKgCM2+=litC*.6;
 const minC=s.stocks.C.soil*soilF;L.mineralizationKgCM2+=minC;L.heterotrophicRespKgCM2+=minC;
 for(const k of E)move(k,'soil',k==='C'?'air':'available',s.stocks[k].soil*soilF);
 // Maintenance consumes tissue C; corresponding N/P released to available.
 for(const p of types)for(let j=0;j<3;j++){const n=pname(p,T[j]),f=-Math.expm1(-p.maintenance[j]*q10*DT/DAY),c=s.stocks.C[n]*f;
  move('C',n,'air',c);for(const k of ['N','P'])move(k,n,'available',s.stocks[k][n]*f);L.autotrophicRespKgCM2+=c;s.byType[p.id].resp+=c;
 }
 const lai=types.map(p=>s.stocks.C[pname(p,'leaf')]*p.sla),laiSum=sum(lai),absorbed=1-Math.exp(-.5*laiSum);
 const potential=types.map((p,i)=>laiSum>0?light*.45*DT*absorbed*lai[i]/laiSum*p.lue*moisture*temperature:0);
 const needN=types.map((p,i)=>potential[i]*.75*sum(p.allocation.map((a,j)=>a/p.cn[j]))),needP=types.map((p,i)=>potential[i]*.75*sum(p.allocation.map((a,j)=>a/p.cp[j]))),needWater=types.map((p,i)=>potential[i]/p.wue);
 // Both PFTs compete simultaneously for the same finite resources.
 const cap=(have,need)=>need>0?clamp(have/need):1;
 const potentialC=sum(potential),waterNeed=sum(needWater);
 const caps={airCarbon:cap(s.stocks.C.air,potentialC),nitrogen:cap(s.stocks.N.available,sum(needN)),
  phosphorus:cap(s.stocks.P.available,sum(needP)),soilWater:cap(s.water,waterNeed),evapDemand:cap(demand,waterNeed)};
 const activeCap=Math.min(...Object.values(caps));
 const factor=activeCap*(1-16*Number.EPSILON);
 if(observe){
  // Frozen-state sensitivities: compute alternative fluxes without posting them.
  const alternatives={
   leafArea:[1-Math.exp(-.5*laiSum*1.25),1,moisture,temperature],
   absorbedLight:[clamp(absorbed*1.25),1,moisture,temperature],
   lightUseEfficiency:[absorbed,1.25,moisture,temperature],
   moisture:[absorbed,1,clamp(moisture*1.25),temperature],
   temperature:[absorbed,1,moisture,clamp(temperature*1.25)]
  };
  const sensitivity=Object.fromEntries(Object.entries(alternatives).map(([name,[a,e,w,t]])=>{
   const candidate=types.map((p,i)=>laiSum>0?light*.45*DT*a*lai[i]/laiSum*p.lue*e*w*t:0);
   const gross=sum(candidate);
   const n=sum(candidate.map((v,i)=>v*.75*sum(types[i].allocation.map((a,j)=>a/types[i].cn[j]))));
   const ph=sum(candidate.map((v,i)=>v*.75*sum(types[i].allocation.map((a,j)=>a/types[i].cp[j]))));
   const water=sum(candidate.map((v,i)=>v/types[i].wue));
   const limit=Math.min(cap(s.stocks.C.air,gross),cap(s.stocks.N.available,n),cap(s.stocks.P.available,ph),
    cap(s.water,water),cap(demand,water));
   return [name,{potentialKgCM2:gross,actualKgCM2:gross*limit*(1-16*Number.EPSILON)}];
  }));
  observe({caps,activeCap,potentialC,gpp:potentialC*factor,waterNeed,demand,moisture,temperature,absorbed,sensitivity});
 }
 let trans=0;
 for(let i=0;i<types.length;i++){const p=types[i],g=potential[i]*factor,resp=g*.25,net=g-resp,w=g/p.wue;
  move('C','air','labile',g);move('C','labile','air',resp);
  for(let j=0;j<3;j++){const n=pname(p,T[j]),c=j===2?s.stocks.C.labile:Math.min(s.stocks.C.labile,net*p.allocation[j]),nq=Math.min(s.stocks.N.available,c/p.cn[j]),pq=Math.min(s.stocks.P.available,c/p.cp[j]);
   check(near(nq,c/p.cn[j])&&near(pq,c/p.cp[j]),'NUTRIENT');move('C','labile',n,c);move('N','available',n,nq);move('P','available',n,pq);L.nUptakeKgM2+=nq;L.pUptakeKgM2+=pq;}
  check(w<=s.water+1e-12,'WATER_LIMIT');const take=Math.min(w,s.water);s.water-=take;trans+=take;
  L.gppKgCM2+=g;L.autotrophicRespKgCM2+=resp;s.byType[p.id].gpp+=g;s.byType[p.id].resp+=resp;s.byType[p.id].transpiration+=take;
 }
 const evap=Math.min(s.water,Math.max(0,demand-trans)*Math.exp(-.5*laiSum));s.water-=evap;L.evapKgM2+=evap;L.transpirationKgM2+=trans;
 for(const p of types)for(let j=0;j<3;j++){const n=pname(p,T[j]),f=-Math.expm1(-(p.turnover[j]+.012*(1-moisture))*DT/DAY),c=s.stocks.C[n]*f;bundle(n,'litter',f);L.mortalityKgCM2+=c;s.byType[p.id].mortality+=c;}
 for(const k of E){check(Object.values(s.stocks[k]).every(nn)&&near(total(s,k),before[k])&&near(total(s,k),s.initial[k]),'ELEMENT_BALANCE');s.maxResiduals[k]=Math.max(s.maxResiduals[k],Math.abs(total(s,k)-s.initial[k]));}
 check(nn(s.water)&&s.water<=s.capacity&&trans+evap<=demand+1e-10&&near(s.water,w0+rain-runoff-trans-evap),'WATER_INTERVAL');
 const expected=sum([s.initial.water,L.rainKgM2,-L.runoffKgM2,-L.transpirationKgM2,-L.evapKgM2]);check(near(s.water,expected),'WATER_TOTAL');s.maxResiduals.water=Math.max(s.maxResiduals.water,Math.abs(s.water-expected));s.seconds+=DT;
}
export function runBGC(base,cellId,preset='wet',days=30,nutrientScale=1){
 check(Number.isInteger(days)&&days>=1&&days<=30,'DURATION');
 const i=base.grid.cellIndex.get(cellId);check(base.grid.cellCount===49152&&Number.isInteger(i),'CELL');
 const c=getCellState(base,i);check(c.elevation>0&&c.soilWaterCapacity>0&&c.soilThickness>0,'NO_SOIL');
 const capacity=c.soilWaterCapacity/c.area*1000,{lat,lon}=directionToLatLon(Array.from(base.grid.centers.subarray(i*3,i*3+3))),s=init(capacity,preset,nutrientScale);
 const sample=()=>({seconds:s.seconds,waterKgM2:s.water,availableN:s.stocks.N.available,availableP:s.stocks.P.available,litterC:s.stocks.C.litter,soilC:s.stocks.C.soil,byType:TYPES.map(p=>({id:p.id,leafC:s.stocks.C[pname(p,'leaf')],rootC:s.stocks.C[pname(p,'root')],stemC:s.stocks.C[pname(p,'stem')],biomassC:live(s,p),...s.byType[p.id],npp:s.byType[p.id].gpp-s.byType[p.id].resp})),gpp:s.ledger.gppKgCM2,npp:s.ledger.gppKgCM2-s.ledger.autotrophicRespKgCM2});
 const series=[sample()];
 for(let j=0;j<days*1440;j++){const day=Math.floor(j/1440),sec=s.seconds%DAY+DT/2,season=preset==='seasonal',light=1361*.65*solar(sec,lat,lon,(season?355:182)+day),temp=(season?3:22)+5*Math.sin(2*Math.PI*(sec/DAY-.25)),rain=(preset==='dry'?.1:season?1:3)*DT/DAY;step(s,{rain,light,temp,demand:(.2+light/250)*DT/3600});if((j+1)%1440===0)series.push(sample());}
 return {schema:'e-f07-bgc-v1',cellId,preset,days,steps:days*1440,areaM2:1,nativeDepthM:c.soilThickness,capacityKgM2:capacity,initial:s.initial,final:{...Object.fromEntries(E.map(k=>[k,total(s,k)])),water:s.water},stocks:s.stocks,series,ledger:s.ledger,maxResiduals:s.maxResiduals,humanCount:0,activeWorldChanged:false,scope:'1m2 independent synthetic plot, native soil geometry/capacity only; hypothetical grass and woody co-existence, initial water and CNP stocks, radiation-use efficiency, fixed stoichiometry and illustrative coefficients. Closed local CNP boundary, open rain/evap/runoff, no global atmosphere, no real vegetation distribution or calibrated productivity.'};
}

// Driver for a labeled experiment with supplied daily weather. The F07 stocks
// run continuously here and belong only to this reference column.
export function runBGCWithWeather({capacityKgM2, preset='wet', nutrientScale=1, weather}) {
 if(!Array.isArray(weather)||weather.length<1||weather.length>30)throw Error('E_F07_DURATION');
 const s=init(capacityKgM2,preset,nutrientScale),days=[];
 for(const {rainKgM2,radiationMJPerM2,temperatureC,evapDemandKgM2} of weather){
  if(![rainKgM2,radiationMJPerM2,evapDemandKgM2].every(nn)||!Number.isFinite(temperatureC))throw Error('E_F07_FORCING');
  const before={...s.ledger};
  const forcing={rain:rainKgM2/1440,light:radiationMJPerM2*1e6/DAY,temp:temperatureC,demand:evapDemandKgM2/1440};
  for(let i=0;i<1440;i++)step(s,forcing);
  const delta=Object.fromEntries(Object.entries(s.ledger).map(([k,v])=>[k,v-before[k]]));
  days.push({day:days.length+1,...delta,nppKgCM2:delta.gppKgCM2-delta.autotrophicRespKgCM2});
 }
 return {days,maxResiduals:{...s.maxResiduals}};
}

// One-day comparison initialized from the receiving ledger, in kg per m².
export function probeBGCOpening({capacityKgM2, opening, weather, collectLimitations=false, carryTissues=false, previousTissues, herbSlaScale=1}) {
 check(Number.isFinite(herbSlaScale)&&herbSlaScale>=0.25&&herbSlaScale<=4,'HERB_SLA_SCALE');
 const types=herbSlaScale===1?TYPES:TYPES.map(p=>p.id==='herb'?{...p,sla:p.sla*herbSlaScale}:p);
 const s=init(capacityKgM2,'wet',1);
 const {waterKgM2,plant,litter,mineral}=opening;
 check(nn(waterKgM2)&&waterKgM2<=s.capacity&&
   [plant,litter].every(v=>E.every(k=>nn(v?.[k])))&&['N','P'].every(k=>nn(mineral?.[k])),'OPENING');
 const {rainKgM2,radiationMJPerM2,temperatureC,evapDemandKgM2,rootZoneSaturation}=weather;
 check([rainKgM2,radiationMJPerM2,evapDemandKgM2,rootZoneSaturation].every(nn)&&rootZoneSaturation<=1,'FORCING');
 s.water=waterKgM2;
 const reference=Object.fromEntries(TYPES.flatMap(p=>T.map((t,i)=>[pname(p,t),p.initial[i]])));
 const totalReference=sum(Object.values(reference));
 const tissueKeys=Object.keys(reference);
 check(previousTissues===undefined||(carryTissues&&E.every(k=>
  tissueKeys.every(pool=>nn(previousTissues?.[k]?.[pool])))),'TISSUES');
 for(const k of E){
  const priorTotal=previousTissues ? sum(tissueKeys.map(pool=>previousTissues[k][pool])) : 0;
  for(const pool of tissueKeys){
   const fraction=priorTotal>0?previousTissues[k][pool]/priorTotal:reference[pool]/totalReference;
   s.stocks[k][pool]=priorTotal>0?plant[k]*fraction:plant[k]*reference[pool]/totalReference;
  }
  s.stocks[k].litter=litter[k];
  s.stocks[k].soil=0;
  if(k!=='C')s.stocks[k].available=mineral[k];
  s.initial[k]=total(s,k);
 }
 s.initial.water=s.water;
 const forcing={rain:rainKgM2/1440,light:radiationMJPerM2*1e6/DAY,temp:temperatureC,
  demand:evapDemandKgM2/1440,rootZoneSaturation};
 const limitations={intervalsByLimit:{},potentialKgCM2:0,actualKgCM2:0,
  unconstrainedWaterNeedKgM2:0,evapDemandKgM2:0,meanMoisture:0,meanTemperatureFactor:0,meanLightAbsorbed:0,sensitivity:{}};
 const tissueSnapshot=()=>Object.fromEntries(E.map(k=>[k,Object.fromEntries(
  tissueKeys.map(pool=>[pool,s.stocks[k][pool]]))]));
 const openingTissues=carryTissues?tissueSnapshot():undefined;
 const observe=collectLimitations ? sample=>{
  const {caps,activeCap,potentialC,gpp,waterNeed,demand,moisture,temperature,absorbed}=sample;
  const label=potentialC===0?'noPotential':activeCap===1?'unbound':
   Object.keys(caps).filter(key=>caps[key]===activeCap).join('+');
  limitations.intervalsByLimit[label]=(limitations.intervalsByLimit[label]??0)+1;
  limitations.potentialKgCM2+=potentialC;
  limitations.actualKgCM2+=gpp;
  limitations.unconstrainedWaterNeedKgM2+=waterNeed;
  limitations.evapDemandKgM2+=demand;
  limitations.meanMoisture+=moisture/1440;
  limitations.meanTemperatureFactor+=temperature/1440;
  limitations.meanLightAbsorbed+=absorbed/1440;
  for(const [name,result] of Object.entries(sample.sensitivity)){
   const total=limitations.sensitivity[name]??={potentialKgCM2:0,actualKgCM2:0};
   total.potentialKgCM2+=result.potentialKgCM2;
   total.actualKgCM2+=result.actualKgCM2;
  }
 } : undefined;
 for(let i=0;i<1440;i++)step(s,forcing,observe,types);
 return {initial:{...s.initial},ledger:{...s.ledger},maxResiduals:{...s.maxResiduals},
  ...(collectLimitations?{limitations}:{}),
  ...(carryTissues?{openingTissues,closingTissues:tissueSnapshot()}:{})};
}
