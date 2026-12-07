function build(source){
 let s=source; const replace=(a,b)=>{if(s.split(a).length!==2)throw Error("anchor "+a);s=s.replace(a,b)};
 replace("export function stepWorld(old,forcing,model='baseline',diagnostics){","export function stepWorld(old,forcing,model='baseline',diagnostics, subdivisions=1, subDiagnostics){\n check([1,6,24,96].includes(subdivisions),'SUBDIVISIONS');\n check(subdivisions===1||(model==='producer-recovery'&&!diagnostics),'SUBSTEP_SCOPE');");
 replace("const f=forcing[i],aquatic=p.oxygen!==null;","const daily=forcing[i],aquatic=p.oxygen!==null;\n const n=aquatic?subdivisions:1,dt=1/n;\n const rate=x=>dt===1?x:-Math.expm1(Math.log1p(-x)*dt);\n for(let sub=0;sub<n;sub++){\n const f={...daily,lightMJ:daily.lightMJ*dt,tempFactor:daily.tempFactor*dt};");
 replace("Math.log1p(-f.gasRate) / 2","Math.log1p(-f.gasRate) * dt / 2");
 replace("const senescence=p.producer*.01","const senescence=p.producer*rate(.01)");
 replace("const loss=1-(1-starving)*(1-t.death)","const loss=1-(1-starving)**dt*(1-rate(t.death))");
 replace("a.n*t.birth,","a.n*t.birth*dt,");
 replace("p.microbe*.015","p.microbe*rate(.015)");
 replace("if (model === 'oxygen-exposure' && aquatic && need > 0)","if (model === 'oxygen-exposure' && aquatic && need > 0)");
 replace("const oxygenSurvival = Math.exp(-hypoxiaMortalityHazardPerDay * unmetOxygenFraction);","const oxygenSurvival = Math.exp(-hypoxiaMortalityHazardPerDay * unmetOxygenFraction);");
 replace("const observation = diagnostics && {","const observation = (diagnostics || subDiagnostics) && {");
 replace("observations.push(observation);","if(subDiagnostics)subDiagnostics.push({day:old.day+1,sub,patch:p.id,...observation.oxygen,maintenance:observation.maintenance});\n   if(diagnostics)observations.push(observation);");
 replace(" // Dispersing biomass stays"," }\n // Dispersing biomass stays");
 return s;
}
function load(source){return new Function("structuredClone",source.replace(/\bexport /g,"")+"\nreturn {createWorld,stepWorld,forcingFor,totals,contract};")(x=>JSON.parse(JSON.stringify(x)))}
function audit(original){
 const old=load(original),candidate=load(build(original));
 const assert=(p,m)=>{if(!p)throw Error(m)};
 const rows=[];
 const json=JSON.stringify;
 function run(api,scenario,n,model){
  let s=api.createWorld(scenario),start=api.totals(s),max={C:0,N:0,P:0,O2:0,energyMJ:0,herb:0,pred:0},firstZero={herb:null,pred:null},minO2=Infinity,oxygenDemand=0,oxygenPaid=0,oxygenShort=0,series=[];
  for(let i=0;i<90;i++){
   const trace=[],f=api.forcingFor(s),before=json(s);
   const next=api.stepWorld(s,f,model,undefined,n,trace);
   assert(json(s)===before,"input mutation");
   if(i===44){const replay=api.stepWorld(JSON.parse(before),f,model,undefined,n);assert(json(next)===json(replay),"restore mismatch")}
   s=next;const t=api.totals(s),l=s.ledger;
   const expected={C:start.C,N:start.N,P:start.P,O2:start.O2+l.gasO2+api.contract.oxygenKgPerKgC*(l.aquaticProduction-l.aquaticRespiration),energyMJ:start.energyMJ+l.lightInMJ-l.heatOutMJ,herb:start.herb+l.birth.herb-l.death.herb-l.predated,pred:start.pred+l.birth.pred-l.death.pred};
   for(const k of Object.keys(max)){max[k]=Math.max(max[k],Math.abs(t[k]-expected[k]));assert(max[k]<1e-7,"residual "+k)}
   for(const k of ["herb","pred"])if(firstZero[k]===null&&t[k]===0)firstZero[k]=i+1;
   for(const p of trace)if(p.startKg!==null){minO2=Math.min(minO2,p.beforeFinalExchangeKg,p.endKg);const q=p.maintenance.pred;oxygenDemand+=q.requiredKgC;oxygenPaid+=q.paidKgC;oxygenShort+=q.oxygenShortfallKgC}
   series.push({day:s.day,...t,aquaticPred:s.patches.filter(p=>p.oxygen!==null).reduce((a,p)=>a+p.pred.n,0),minEndDO:Math.min(...s.patches.filter(p=>p.oxygen!==null).map(p=>p.oxygen/p.volumeM3*1000))});
  }
  return {scenario,n,model,final:api.totals(s),firstZero,max,minO2:Number.isFinite(minO2)?minO2:null,predOxygenShortKgC:oxygenShort,predPaidFraction:oxygenDemand?oxygenPaid/oxygenDemand:null,series,state:s};
 }
 for(const scenario of ["normal","shade","hypoxia","starvation"]){
  const baseline=run(old,scenario,1,"producer-recovery");
  for(const n of [1,6,24,96]){
   const q=run(candidate,scenario,n,"producer-recovery");
   if(n===1)assert(json(q.state)===json(baseline.state),"baseline exact "+scenario);
   const {state,...row}=q;rows.push(row);
  }
 }
 const q=run(candidate,"normal",24,"producer-recovery");assert(json(q.series)===json(rows.find(x=>x.scenario==="normal"&&x.n===24).series),"determinism");
 let rejected=false;try{const x=candidate.createWorld();candidate.stepWorld(x,candidate.forcingFor(x),"producer-recovery",undefined,0)}catch(e){rejected=String(e).includes("SUBDIVISIONS")}assert(rejected,"invalid subdivision");
 for(const [mode,diag] of [["baseline",undefined],["producer-recovery",[]]]){let rejected=false;try{const x=candidate.createWorld();candidate.stepWorld(x,candidate.forcingFor(x),mode,diag,6)}catch(e){rejected=String(e).includes("SUBSTEP_SCOPE")}assert(rejected,"unsupported scope")}
 return {schema:"e-f08-substep-experiment-v1",base:"edcd27de6ee8201cd0bfebb98167753deee32b64",scope:"synthetic 4 scenarios, aquatic local processes subdivided; land, migration and dispersal remain daily; constant forcing per day; fractional mortality survival and births scaled; not field-calibrated",baselineExact:true,restoreEqual:true,deterministic:true,invalidRejected:true,rows};
}
// Node reproduction: node e-f08-substep-audit.mjs
import {readFileSync,writeFileSync} from 'node:fs';
const original=readFileSync(new URL('./e-f08-foodweb.js',import.meta.url),'utf8');
writeFileSync('e-f08-substep-results.json',JSON.stringify(audit(original),null,2));
