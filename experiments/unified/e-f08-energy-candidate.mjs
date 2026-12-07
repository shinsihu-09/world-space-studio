// E-F08 isolated illustrative daily cohort food web, not species-calibrated.
const CNP={C:1,N:.05,P:.005},MJ=40,O2=32/12;
const TYPES={herb:{body:.1,feed:.35,assim:.6,maint:.045,birth:.12,death:.004},pred:{body:.3,feed:.22,assim:.75,maint:.035,birth:.06,death:.003}};
export const cohortBodyKgC = Object.freeze(Object.fromEntries(Object.entries(TYPES).map(([name, type]) => [name, type.body])));
const keys=['herb','pred'],check=(x,s)=>{if(!x)throw Error('E_F08_'+s)},nn=x=>Number.isFinite(x)&&x>=0;
const sum=a=>a.reduce((s,x)=>s+x,0),organic=p=>p.producer+p.detritus+p.microbe+sum(keys.map(k=>(p[k].structure??p[k].n*TYPES[k].body)+p[k].reserve));
const ledger=()=>({production:0,respiration:0,graze:0,predation:0,decomposition:0,gasO2:0,aquaticProduction:0,aquaticRespiration:0,lightInMJ:0,heatOutMJ:0,birth:{herb:0,pred:0},death:{herb:0,pred:0},predated:0,moved:{herb:0,pred:0}});
export function totals(s){const org=sum(s.patches.map(organic));return {C:org+sum(s.patches.map(p=>p.inorganic.C)),N:org*CNP.N+sum(s.patches.map(p=>p.inorganic.N)),P:org*CNP.P+sum(s.patches.map(p=>p.inorganic.P)),energyMJ:org*MJ,O2:sum(s.patches.map(p=>p.oxygen??0)),herb:sum(s.patches.map(p=>p.herb.n)),pred:sum(s.patches.map(p=>p.pred.n))};}
export function createWorld(scenario='normal'){
 check(['normal','shade','hypoxia','starvation'].includes(scenario),'SCENARIO');
 const patches=['land','freshwater','coastal'].flatMap((habitat,i)=>[0,1].map(j=>({id:habitat+'-'+j,habitat,areaM2:100,volumeM3:i?100:0,producer:scenario==='starvation'?0:(j?18:30),detritus:5,microbe:1,inorganic:{C:100,N:3,P:.3},oxygen:i?(scenario==='hypoxia'?.01:.8):null,herb:{n:40,reserve:scenario==='starvation'?0:1},pred:{n:8,reserve:scenario==='starvation'?0:.6}})));
 const s={scenario,day:0,patches,ledger:ledger(),humanCount:0};s.initial=totals(s);return s;
}
const near=(a,b)=>Math.abs(a-b)<=1e-8+1e-10*Math.max(1,Math.abs(a),Math.abs(b));
export const comparisonModels = Object.freeze(['baseline', 'encounter', 'oxygen', 'combined']);
export const producerModels = Object.freeze(['grazing', 'dispersal', 'producer-recovery']);
export const oxygenModels = Object.freeze(['shared-oxygen', 'oxygen-exposure']);
const hypoxiaMortalityHazardPerDay = 1;
const searchAreaM2PerPredatorDay = 5;
const searchAreaM2PerHerbivoreDay = 5;
const producerDispersalFractionPerDay = .01;
const saturationKgPerM3 = 0.008;

function encounterKillFraction(patch, preyKgC, temperatureFactor) {
 const encounterKgCPerPredatorDay = searchAreaM2PerPredatorDay * preyKgC / patch.areaM2;
 const maxIntakeKgCPerPredatorDay = TYPES.pred.body * TYPES.pred.feed;
 const intakeKgCPerPredatorDay = encounterKgCPerPredatorDay /
  (1 + encounterKgCPerPredatorDay / maxIntakeKgCPerPredatorDay);
 // Convert daily consumption pressure into a bounded depletion fraction.
 return -Math.expm1(-patch.pred.n * temperatureFactor * intakeKgCPerPredatorDay / preyKgC);
}

export function stepWorld(old,forcing,model='baseline',diagnostics, subdivisions=1, subDiagnostics, options={}){
 const {photon=false,structure=false}=options;
 check(typeof photon==='boolean'&&typeof structure==='boolean','OPTION');
 check(!(photon||structure)||(model==='producer-recovery'&&!diagnostics),'ENERGY_SCOPE');
 check(!old?.energyOptions||(old.energyOptions.photon===photon&&old.energyOptions.structure===structure),'OPTION_CHANGE');
 check([1,6,24,96].includes(subdivisions),'SUBDIVISIONS');
 check(subdivisions===1||(model==='producer-recovery'&&!diagnostics),'SUBSTEP_SCOPE');
 const sharedOxygen = oxygenModels.includes(model);
 const producerExperiment = producerModels.includes(model) || sharedOxygen;
 check(comparisonModels.includes(model) || producerExperiment,'MODEL');
 const encounterLimited = model === 'encounter' || model === 'combined' || producerExperiment;
 const splitOxygenExchange = model === 'oxygen' || model === 'combined' || producerExperiment;
 const limitGrazing = model === 'grazing' || model === 'producer-recovery' || sharedOxygen;
 const disperseProducers = model === 'dispersal' || model === 'producer-recovery' || sharedOxygen;
 const observations = [];
 check(old&&Array.isArray(old.patches)&&old.patches.length===6&&old.humanCount===0&&Number.isInteger(old.day)&&old.day>=0&&old.day<365,'STATE');
 check(Array.isArray(forcing)&&forcing.length===6,'FORCING');
 for(const f of forcing)check(f&&nn(f.lightMJ)&&nn(f.gasRate)&&f.gasRate<=1&&nn(f.tempFactor)&&f.tempFactor<=2,'FORCING');
 const s=structuredClone(old),l=s.ledger;
 if(photon||structure)s.energyOptions={photon,structure};
 if(structure)for(const p of s.patches)for(const k of keys){const a=p[k];a.structure??=a.n*TYPES[k].body;check(nn(a.structure)&&a.structure<=a.n*TYPES[k].body+1e-9&&a.structure>=a.n*TYPES[k].body*.5-1e-9,'STRUCTURE');}
 const body=(p,k)=>p[k].structure??p[k].n*TYPES[k].body;
 for(const [i,p] of s.patches.entries()){
  const daily=forcing[i],aquatic=p.oxygen!==null;
 const n=aquatic?subdivisions:1,dt=1/n;
 const rate=x=>dt===1?x:-Math.expm1(Math.log1p(-x)*dt);
 for(let sub=0;sub<n;sub++){
 const f={...daily,lightMJ:daily.lightMJ*dt,tempFactor:daily.tempFactor*dt};
  const oxygenAtStart = p.oxygen;
  const producerAtStart = p.producer;
  const mineralize=c=>{for(const k of Object.keys(CNP))p.inorganic[k]+=c*CNP[k];if(aquatic){p.oxygen-=c*O2;l.aquaticRespiration+=c;}l.respiration+=c;l.heatOutMJ+=c*MJ;};
  const aerobic=c=>Math.min(c,aquatic?p.oxygen/O2:Infinity);
  if (encounterLimited) check(Number.isFinite(p.areaM2) && p.areaM2 > 0, 'AREA');
  if (aquatic && splitOxygenExchange) check(Number.isFinite(p.volumeM3) && p.volumeM3 > 0, 'VOLUME');
  const gasFraction = splitOxygenExchange
   ? -Math.expm1(Math.log1p(-f.gasRate) * dt / 2)
   : f.gasRate;
  const saturation = splitOxygenExchange ? saturationKgPerM3 * p.volumeM3 : .8;
  const exchange = () => {
   const gas = (saturation - p.oxygen) * gasFraction;
   p.oxygen += gas;
   l.gasO2 += gas;
  };
  // Two half exchanges reproduce the original daily relaxation without biological flux.
  if (aquatic) exchange();
  const oxygenAfterFirstExchange = p.oxygen;
  // Upper-bound absorbed PAR at 550 nm: 0.075 mol C/mol photons, 0.2175 MJ/mol.
  const lightCap=photon&&aquatic?f.lightMJ/.2175*.075*.012:f.lightMJ/MJ;
  const g=Math.min(lightCap,p.producer*.08*f.tempFactor,p.inorganic.C,p.inorganic.N/CNP.N,p.inorganic.P/CNP.P);
  for(const k of Object.keys(CNP))p.inorganic[k]-=g*CNP[k];p.producer+=g;l.production+=g;l.lightInMJ+=g*MJ;if(aquatic){p.oxygen+=g*O2;l.aquaticProduction+=g;}
  const oxygenAfterProduction = p.oxygen;
  const senescence=p.producer*rate(.01);p.producer-=senescence;p.detritus+=senescence;
  const potentialIntake = TYPES.herb.body * TYPES.herb.feed;
  let eat = Math.min(p.producer, p.herb.n * TYPES.herb.body * TYPES.herb.feed * f.tempFactor);
  if (limitGrazing && p.producer > 0) {
   const encounter = searchAreaM2PerHerbivoreDay * p.producer / p.areaM2;
   const intake = encounter / (1 + encounter / potentialIntake);
   eat = -p.producer * Math.expm1(-p.herb.n * intake * f.tempFactor / p.producer);
  }
  p.producer-=eat;p.herb.reserve+=eat*TYPES.herb.assim;p.detritus+=eat*(1-TYPES.herb.assim);l.graze+=eat;
  // Predation removes a proportional share of prey count AND reserve.
  const prey=body(p,'herb')+p.herb.reserve;
  let killed = 0;
  if (prey > 0) {
   killed = encounterLimited
    ? encounterKillFraction(p, prey, f.tempFactor)
    : Math.min(1, p.pred.n * TYPES.pred.body * TYPES.pred.feed * f.tempFactor / prey);
  }
  const observation = (diagnostics || subDiagnostics) && {
   patch: p.id, preyKgC: prey, predatedFraction: killed, maintenance: {},
   producer: { startKgC: producerAtStart, productionKgC: g, senescenceKgC: senescence, grazedKgC: eat, endKgC: p.producer },
   predation: { count: p.herb.n * killed, consumedKgC: prey * killed },
   oxygen: { startKg: oxygenAtStart, afterFirstExchangeKg: oxygenAfterFirstExchange, afterProductionKg: oxygenAfterProduction }
  };
  const consumed=prey*killed,dead=p.herb.n*killed;p.herb.n-=dead;p.herb.reserve*=1-killed;if(structure)p.herb.structure*=1-killed;p.pred.reserve+=consumed*TYPES.pred.assim;p.detritus+=consumed*(1-TYPES.pred.assim);l.predation+=consumed;l.predated+=dead;
  // The shared-oxygen candidates allocate the day's available oxygen once,
  // from simultaneous animal maintenance demands before mineralization.
  let oxygenShare = 1;
  if (aquatic && sharedOxygen) {
   const totalFuel = sum(keys.map(k => Math.min(p[k].n * TYPES[k].body * TYPES[k].maint * f.tempFactor, p[k].reserve)));
   if (totalFuel > 0) oxygenShare = Math.min(1, p.oxygen / (O2 * totalFuel));
  }
  for(const k of keys){
   const a=p[k],t=TYPES[k],need=body(p,k)*t.maint*f.tempFactor;
   const useStructure=structure&&aquatic;
   const availableStructure=useStructure?Math.max(0,a.structure-a.n*t.body*.5):0;
   const fuelLimited = Math.min(need, a.reserve+availableStructure);
   const paid = aerobic(fuelLimited * oxygenShare);
   if (observation) observation.maintenance[k] = {
    startCount: old.patches[i][k].n,
    reserveBeforeMaintenanceKgC: a.reserve,
    assimilatedKgC: k === 'herb' ? eat * t.assim : observation.predation.consumedKgC * t.assim,
    requiredKgC: need,
    paidKgC: paid,
    fuelShortfallKgC: need - fuelLimited,
    oxygenShortfallKgC: fuelLimited - paid
   };
   const fromReserve=Math.min(a.reserve,paid),fromStructure=paid-fromReserve;
   a.reserve-=fromReserve;if(useStructure)a.structure-=fromStructure;mineralize(paid);
   if(observation)Object.assign(observation.maintenance[k],{fromReserve,fromStructure});
   // Unpaid maintenance produces proportional starvation mortality; no unpaid energy credited.
   let starving=need>0?Math.max(0,Math.min(1,1-paid/need)):0;
   if (model === 'oxygen-exposure' && aquatic && need > 0) {
    const unmetOxygenFraction = (fuelLimited - paid) / need;
    const oxygenSurvival = Math.exp(-hypoxiaMortalityHazardPerDay * unmetOxygenFraction);
    starving = 1 - (fuelLimited / need) * oxygenSurvival;
   }
   const loss=1-(1-starving)**dt*(1-rate(t.death)),d=a.n*loss,deadC=(body(p,k)+a.reserve)*loss;
   a.n-=d;a.reserve*=1-loss;if(structure)a.structure*=1-loss;p.detritus+=deadC;l.death[k]+=d;
   const repair=useStructure?Math.min(Math.max(0,a.n*t.body-a.structure),Math.max(0,a.reserve-a.n*t.body*.1)):0;
   if(useStructure){a.structure+=repair;a.reserve-=repair;}
   const births=Math.min(a.n*t.birth*dt,Math.max(0,a.reserve-a.n*t.body*.1)/t.body);
   a.n+=births;a.reserve-=births*t.body;if(structure)a.structure+=births*t.body;l.birth[k]+=births;
   const culled = a.n < 1e-10 ? a.n : 0;
   if (observation) Object.assign(observation.maintenance[k], {
    maintenanceDeaths: loss > 0 ? d * starving / loss : 0,
    deaths: d + culled,
    births,
    birthCostKgC: births * t.body,
    migration: 0
   });
   if(a.n<1e-10){p.detritus+=body(p,k)+a.reserve;l.death[k]+=a.n;a.n=0;a.reserve=0;if(structure)a.structure=0;}
  }
  // Microbial biomass grows from detritus, respired share oxygen constrained.
  const dec=Math.min(p.detritus,p.microbe*.15*f.tempFactor,aerobic(Infinity)/.7);
  p.detritus-=dec;p.microbe+=dec*.3;mineralize(dec*.7);l.decomposition+=dec;
  const mr=aerobic(p.microbe*.025*f.tempFactor);p.microbe-=mr;mineralize(mr);
  const mt=p.microbe*rate(.015);p.microbe-=mt;p.detritus+=mt;
  // Tiny negative roundoff is rejected beyond 1e-12, otherwise normalize to zero.
  for(const k of Object.keys(CNP)){check(p.inorganic[k]>=-1e-12,'MINERAL');p.inorganic[k]=Math.max(0,p.inorganic[k]);}
  if(aquatic){check(p.oxygen>=-1e-12,'OXYGEN');p.oxygen=Math.max(0,p.oxygen);}
  const oxygenBeforeFinalExchange = p.oxygen;
  if (aquatic && splitOxygenExchange) exchange();
  if (observation) {
   observation.oxygen.beforeFinalExchangeKg = oxygenBeforeFinalExchange;
   observation.oxygen.endKg = p.oxygen;
   if(subDiagnostics)subDiagnostics.push({day:old.day+1,sub,patch:p.id,...observation.oxygen,maintenance:observation.maintenance,producer:observation.producer,predation:observation.predation,microbialRespirationKgC:dec*.7+mr,gasNetKg:(oxygenAfterFirstExchange-oxygenAtStart)+(p.oxygen-oxygenBeforeFinalExchange)});
   if(diagnostics)observations.push(observation);
  }
  check([p.producer,p.detritus,p.microbe,...keys.flatMap(k=>[p[k].n,p[k].reserve,body(p,k)])].every(nn),'NEGATIVE');
 }
 }
 // Dispersing biomass stays within the shared organic C:N:P pool.
 if (disperseProducers) {
  for (let i = 0; i < s.patches.length; i += 2) {
   const first = s.patches[i];
   const second = s.patches[i + 1];
   check(first.habitat === second.habitat && first.areaM2 === second.areaM2, 'PRODUCER_PAIR');
   const transfer = (first.producer - second.producer) * producerDispersalFractionPerDay;
   first.producer -= transfer;
   second.producer += transfer;
   if (diagnostics) {
    Object.assign(observations[i].producer, { dispersalNetKgC: -transfer, endKgC: first.producer });
    Object.assign(observations[i + 1].producer, { dispersalNetKgC: transfer, endKgC: second.producer });
   }
  }
 }
 // Same-habitat movement: snapshot proportional reserve and count, no births on migration.
 for(let i=0;i<6;i+=2)for(const k of keys){
  const a=s.patches[i],b=s.patches[i+1],food=p=>k==='herb'?p.producer:body(p,'herb')+p.herb.reserve;
  const fa=food(a),fb=food(b),donor=fa<fb?a:b,receiver=fa<fb?b:a;
  const frac=(fa+fb)>0?.05*Math.abs(fa-fb)/(fa+fb):0,n=donor[k].n*frac,r=donor[k].reserve*frac;
  if(structure){const mass=donor[k].structure*frac;donor[k].structure-=mass;receiver[k].structure+=mass;}
  donor[k].n-=n;donor[k].reserve-=r;receiver[k].n+=n;receiver[k].reserve+=r;l.moved[k]+=n;
  if (diagnostics) {
   const donorIndex = fa < fb ? i : i + 1;
   const receiverIndex = fa < fb ? i + 1 : i;
   observations[donorIndex].maintenance[k].migration -= n;
   observations[receiverIndex].maintenance[k].migration += n;
  }
 }
 s.day++;
 const t=totals(s),z=s.initial;
 check(['C','N','P'].every(k=>near(t[k],z[k])),'CNP');
 check(near(t.energyMJ,z.energyMJ+l.lightInMJ-l.heatOutMJ),'ENERGY');
 check(near(t.O2,z.O2+l.gasO2+O2*(l.aquaticProduction-l.aquaticRespiration)),'OXYGEN_BALANCE');
 check(near(t.herb,z.herb+l.birth.herb-l.death.herb-l.predated)&&near(t.pred,z.pred+l.birth.pred-l.death.pred),'POPULATION');
 if (diagnostics) {
  for (const [i, observation] of observations.entries()) {
   for (const k of keys) observation.maintenance[k].endCount = s.patches[i][k].n;
  }
  diagnostics.push(...observations);
 }
 return s;
}
export function forcingFor(s){
 return s.patches.map(p=>({lightMJ:s.scenario==='starvation'?0:s.scenario==='shade'&&s.day>=20?0:s.scenario==='hypoxia'&&p.habitat!=='land'?.15:24,gasRate:s.scenario==='hypoxia'?0:.15,tempFactor:1}));
}
export const contract={schema:'e-f08-cohort-v1',stepDays:1,organicCNP:CNP,chemicalMJPerKgC:MJ,oxygenKgPerKgC:O2,scope:'six synthetic patches; expected fractional counts; shared fixed organic ratios; no species calibration, no global/native stock coupling; energy is chemical proxy only'};
