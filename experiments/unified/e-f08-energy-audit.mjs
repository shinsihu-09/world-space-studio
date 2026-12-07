function build(source){
 let s=source;const rep=(a,b)=>{if(s.split(a).length!==2)throw Error('anchor '+a);s=s.replace(a,b)};
 rep("p[k].n*TYPES[k].body+p[k].reserve","(p[k].structure??p[k].n*TYPES[k].body)+p[k].reserve");
 rep("subdivisions=1, subDiagnostics){","subdivisions=1, subDiagnostics, options={}){\n const {photon=false,structure=false}=options;\n check(typeof photon==='boolean'&&typeof structure==='boolean','OPTION');\n check(!(photon||structure)||(model==='producer-recovery'&&!diagnostics),'ENERGY_SCOPE');\n check(!old?.energyOptions||(old.energyOptions.photon===photon&&old.energyOptions.structure===structure),'OPTION_CHANGE');");
 rep("const s=structuredClone(old),l=s.ledger;","const s=structuredClone(old),l=s.ledger;\n if(photon||structure)s.energyOptions={photon,structure};\n if(structure)for(const p of s.patches)for(const k of keys){const a=p[k];a.structure??=a.n*TYPES[k].body;check(nn(a.structure)&&a.structure<=a.n*TYPES[k].body+1e-9&&a.structure>=a.n*TYPES[k].body*.5-1e-9,'STRUCTURE');}\n const body=(p,k)=>p[k].structure??p[k].n*TYPES[k].body;");
 rep("const g=Math.min(f.lightMJ/MJ,","// Upper-bound absorbed PAR at 550 nm: 0.075 mol C/mol photons, 0.2175 MJ/mol.\n  const lightCap=photon&&aquatic?f.lightMJ/.2175*.075*.012:f.lightMJ/MJ;\n  const g=Math.min(lightCap,");
 rep("const prey=p.herb.n*TYPES.herb.body+p.herb.reserve;","const prey=body(p,'herb')+p.herb.reserve;");
 rep("p.herb.n-=dead;p.herb.reserve*=1-killed;","p.herb.n-=dead;p.herb.reserve*=1-killed;if(structure)p.herb.structure*=1-killed;");
 rep("const a=p[k],t=TYPES[k],need=a.n*t.body*t.maint*f.tempFactor;","const a=p[k],t=TYPES[k],need=body(p,k)*t.maint*f.tempFactor;");
 rep("const fuelLimited = Math.min(need, a.reserve);","const useStructure=structure&&aquatic;\n   const availableStructure=useStructure?Math.max(0,a.structure-a.n*t.body*.5):0;\n   const fuelLimited = Math.min(need, a.reserve+availableStructure);");
 rep("a.reserve-=paid;mineralize(paid);","const fromReserve=Math.min(a.reserve,paid),fromStructure=paid-fromReserve;\n   a.reserve-=fromReserve;if(useStructure)a.structure-=fromStructure;mineralize(paid);\n   if(observation)Object.assign(observation.maintenance[k],{fromReserve,fromStructure});");
 rep("const loss=1-(1-starving)**dt*(1-rate(t.death)),d=a.n*loss,deadC=d*t.body+a.reserve*loss;","const loss=1-(1-starving)**dt*(1-rate(t.death)),d=a.n*loss,deadC=(body(p,k)+a.reserve)*loss;");
 rep("a.n-=d;a.reserve*=1-loss;p.detritus+=deadC;","a.n-=d;a.reserve*=1-loss;if(structure)a.structure*=1-loss;p.detritus+=deadC;");
 rep("const births=Math.min(a.n*t.birth*dt,Math.max(0,a.reserve-a.n*t.body*.1)/t.body);","const repair=useStructure?Math.min(Math.max(0,a.n*t.body-a.structure),Math.max(0,a.reserve-a.n*t.body*.1)):0;\n   if(useStructure){a.structure+=repair;a.reserve-=repair;}\n   const births=Math.min(a.n*t.birth*dt,Math.max(0,a.reserve-a.n*t.body*.1)/t.body);");
 rep("a.n+=births;a.reserve-=births*t.body;","a.n+=births;a.reserve-=births*t.body;if(structure)a.structure+=births*t.body;");
 rep("p.detritus+=a.n*t.body+a.reserve;l.death[k]+=a.n;a.n=0;a.reserve=0;","p.detritus+=body(p,k)+a.reserve;l.death[k]+=a.n;a.n=0;a.reserve=0;if(structure)a.structure=0;");
 rep("p.herb.n*TYPES.herb.body+p.herb.reserve;","body(p,'herb')+p.herb.reserve;");
 rep("donor[k].n-=n;donor[k].reserve-=r;receiver[k].n+=n;receiver[k].reserve+=r;","if(structure){const mass=donor[k].structure*frac;donor[k].structure-=mass;receiver[k].structure+=mass;}\n  donor[k].n-=n;donor[k].reserve-=r;receiver[k].n+=n;receiver[k].reserve+=r;");
 rep("p[k].n,p[k].reserve","p[k].n,p[k].reserve,body(p,k)");
 rep("maintenance:observation.maintenance});","maintenance:observation.maintenance,producer:observation.producer,predation:observation.predation,microbialRespirationKgC:dec*.7+mr,gasNetKg:(oxygenAfterFirstExchange-oxygenAtStart)+(p.oxygen-oxygenBeforeFinalExchange)});");
 return s;
}
function load(s){return new Function("structuredClone",s.replace(/\bexport /g,"")+"\nreturn {createWorld,stepWorld,forcingFor,totals,contract};")(x=>JSON.parse(JSON.stringify(x)))}
function audit(source,stored){
 const api=load(build(source)),assert=(x,m)=>{if(!x)throw Error(m)},json=JSON.stringify,rows=[];
 const opts=[{photon:false,structure:false},{photon:true,structure:false},{photon:false,structure:true},{photon:true,structure:true}];
 function run(scenario,options){
  let s=api.createWorld(scenario),init=api.totals(s),max={C:0,N:0,P:0,O2:0,energyMJ:0,herb:0,pred:0},firstZero={herb:null,pred:null},peakDO=0,flux={production:0,animalRespiration:0,microbialRespiration:0,gasNet:0,predFuelShort:0,predOxygenShort:0,predStructureUse:0,herbStructureUse:0},series=[];
  for(let i=0;i<90;i++){
   const f=api.forcingFor(s),t=[],before=json(s),next=api.stepWorld(s,f,"producer-recovery",undefined,24,t,options);
   assert(json(s)===before,"input mutation");if(i===44)assert(json(next)===json(api.stepWorld(JSON.parse(before),f,"producer-recovery",undefined,24,undefined,options)),"restore");
   s=next;const v=api.totals(s),l=s.ledger,ex={C:init.C,N:init.N,P:init.P,O2:init.O2+l.gasO2+api.contract.oxygenKgPerKgC*(l.aquaticProduction-l.aquaticRespiration),energyMJ:init.energyMJ+l.lightInMJ-l.heatOutMJ,herb:init.herb+l.birth.herb-l.death.herb-l.predated,pred:init.pred+l.birth.pred-l.death.pred};
   for(const k in max){max[k]=Math.max(max[k],Math.abs(v[k]-ex[k]));assert(max[k]<1e-7,"balance "+k)}
   for(const k of ["herb","pred"])if(firstZero[k]===null&&v[k]===0)firstZero[k]=s.day;
   for(const q of t)if(q.startKg!==null){
    flux.production+=q.producer.productionKgC;flux.animalRespiration+=q.maintenance.herb.paidKgC+q.maintenance.pred.paidKgC;flux.microbialRespiration+=q.microbialRespirationKgC;flux.gasNet+=q.gasNetKg;flux.predFuelShort+=q.maintenance.pred.fuelShortfallKgC;flux.predOxygenShort+=q.maintenance.pred.oxygenShortfallKgC;flux.predStructureUse+=q.maintenance.pred.fromStructure;flux.herbStructureUse+=q.maintenance.herb.fromStructure;
    assert(Math.abs(q.endKg-q.startKg-q.gasNetKg-api.contract.oxygenKgPerKgC*(q.producer.productionKgC-q.maintenance.herb.paidKgC-q.maintenance.pred.paidKgC-q.microbialRespirationKgC))<1e-9,"substep oxygen");
    if(options.photon)assert(q.producer.productionKgC<=f[s.patches.findIndex(p=>p.id===q.patch)].lightMJ/24/.2175*.075*.012+1e-12,"photon cap");
   }
   const dv=s.patches.filter(p=>p.oxygen!==null).map(p=>p.oxygen/p.volumeM3*1000);peakDO=Math.max(peakDO,...dv);
   if(options.structure)for(const p of s.patches)for(const k of ["herb","pred"]){let a=p[k],b=k==="herb"?.1:.3;assert(a.structure>=a.n*b*.5-1e-9&&a.structure<=a.n*b+1e-9,"structure bound")}
   series.push({day:s.day,...v,aquaticPred:s.patches.filter(p=>p.oxygen!==null).reduce((a,p)=>a+p.pred.n,0),minEndDO:Math.min(...dv),maxEndDO:Math.max(...dv),...flux});
  }
  return {scenario,options,final:api.totals(s),firstZero,peakDO,max,flux,series};
 }
 for(const scenario of ["normal","shade","hypoxia","starvation"])for(const options of opts){
  const row=run(scenario,options);rows.push(row);if(!options.photon&&!options.structure){const prior=stored.rows.find(r=>r.scenario===scenario&&r.n===24);assert(json(row.series.map(({day,C,N,P,energyMJ,O2,herb,pred,aquaticPred,minEndDO})=>({day,C,N,P,energyMJ,O2,herb,pred,aquaticPred,minEndDO})))===json(prior.series),"prior replay "+scenario)}
 }
 assert(json(run("normal",opts[3]))===json(rows[3]),"determinism");
 const s=api.createWorld(),f=api.forcingFor(s),n=api.stepWorld(s,f,"producer-recovery",undefined,24,undefined,opts[3]);
 for(const [state,options,tag] of [[s,{photon:3},"OPTION"],[n,opts[0],"OPTION_CHANGE"]]){let rejected=false;try{api.stepWorld(state,api.forcingFor(state),"producer-recovery",undefined,24,undefined,options)}catch(e){rejected=String(e).includes(tag)}assert(rejected,tag)}
 return {base:"861f59452e849bb465e91d73323bad06c333ba39",schema:"e-f08-energy-budget-v1",assumptions:"absorbed PAR proxy 550nm, gross quantum yield 0.075 mol C/mol photons, structural minimum 50% nominal synthetic, no field calibration; all other forcing fixed",rows};
}
import {readFileSync,writeFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const source=read('./e-f08-substep-candidate.mjs');
if(build(source)!==read('./e-f08-energy-candidate.mjs'))throw Error('candidate mismatch');
writeFileSync('e-f08-energy-results.json',JSON.stringify(audit(source,JSON.parse(read('./e-f08-substep-results.json'))),null,2));
