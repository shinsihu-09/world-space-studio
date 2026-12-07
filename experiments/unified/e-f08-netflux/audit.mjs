import {api} from './netflux.mjs';
import fs from 'node:fs';
function audit(api){
 const {init,advance}=api;const check=(v,m)=>{if(!v)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const q={species:"Coelastrum",temp:20,light:135.168,source:"synthetic",dt:1,netRate:.001,respirationRate:.02},stock={C:.01,N:28*14.0067/1e6,P:.001};
 let steps=0,restartSteps=0;const cases=[],max={C:0,N:0,P:0};
 for(const species of ["Coelastrum","Cosmarium","Scenedesmus","Staurastrum"])for(const rate of [-.01,0,.01])for(const respirationRate of [0,.02,.05]){
  let s=init(species,1e-5,stock),checkpoint;const series=[],f={...q,species,netRate:rate,respirationRate};
  for(let i=0;i<90;i++){const before=JSON.stringify(s),r=advance(s,f);check(before===JSON.stringify(s),"mutation");s=r.state;steps++;for(const k of Object.keys(max))max[k]=Math.max(max[k],Math.abs(r.flux.residual[k]));series.push({day:s.days,biomassC:s.biomass.C,...r.flux});if(i===44)checkpoint=JSON.stringify(s)}
  let replay=JSON.parse(checkpoint);for(let i=45;i<90;i++){replay=advance(replay,f).state;restartSteps++}
  check(eq(replay,s),"replay");cases.push({species,rate,respirationRate,series});
 }
 const tests=[],pass=(name,fn)=>{fn();tests.push(name)},reject=fn=>{let bad=false;try{fn()}catch{bad=true}check(bad,"expected rejection")};
 pass("positive net",()=>{const r=advance(init(q.species,1e-5,stock),{...q,netRate:.1});check(Math.abs(r.flux.netActualC-r.flux.netTargetC)<1e-12&&r.flux.incorporationC>r.flux.respirationC,"positive")});
 pass("negative organic transfer",()=>{const r=advance(init(q.species,1e-5,stock),{...q,netRate:-.2,respirationRate:0});check(r.flux.unresolvedOrganicLossC>0&&r.state.detritus.C>0,"loss")});
 pass("zero net with explicit respiration",()=>{const r=advance(init(q.species,1e-5,stock),{...q,netRate:0});check(Math.abs(r.flux.netActualC)<1e-12&&r.flux.respirationC>0&&r.flux.incorporationC>0,"turnover")});
 for(const k of ["C","P"])pass(k+" limitation",()=>{const r=advance(init(q.species,1e-5,{...stock,[k]:0}),{...q,netRate:1,respirationRate:0});check(r.flux.incorporationC===0&&r.flux.incorporationLimited,k)});
 pass("N limitation and next domain rejection",()=>{const r=advance(init(q.species,.01,{...stock,N:5*14.0067/1e6}),{...q,netRate:1,respirationRate:0});check(r.flux.incorporationLimited&&r.state.dissolved.N<1e-12,"N");reject(()=>advance(r.state,q))});
 pass("respiration donor cap",()=>{const r=advance(init(q.species,1e-5,stock),{...q,netRate:-1,respirationRate:100});check(r.flux.respirationLimited&&r.flux.respirationC===1e-5,"cap")});
 pass("zero biomass",()=>{const r=advance(init(q.species,0,stock),q);check(r.state.biomass.C===0&&r.flux.incorporationC===0,"zero")});
 pass("no inferred oxygen/GPP",()=>{const r=advance(init(q.species,1e-5,stock),q);check(r.flux.oxygen===null&&r.flux.grossPhotosynthesis===null,"unknown")});
 pass("wrong species/provenance",()=>{const s=init(q.species,1e-5,stock);reject(()=>advance(s,{...q,species:"Cosmarium"}));reject(()=>advance(s,{...q,source:"observed-GPP"}))});
 pass("invalid inputs",()=>{const s=init(q.species,1e-5,stock);for(const x of [{dt:0},{dt:2},{temp:31},{light:0},{respirationRate:-1},{respirationRate:undefined},{netRate:NaN},{netRate:1000}])reject(()=>advance(s,{...q,...x}))});
 pass("corrupt checkpoint",()=>{const s=init(q.species,1e-5,stock);s.dissolved.P+=1;reject(()=>advance(s,q))});
 pass("N domain from ledger",()=>{const s=init(q.species,1e-5,{...stock,N:1e-8});reject(()=>advance(s,{...q,nitrogen:28}))});
 return {scope:"synthetic fixed-quota CNP transfer, not observed photosynthesis or respiration",steps,restartSteps,max,tests,cases};
}
const r=audit(api);fs.mkdirSync('f08-netflux-evidence',{recursive:true});fs.writeFileSync('f08-netflux-evidence/report.json',JSON.stringify(r));console.log(JSON.stringify({...r,cases:r.cases.length}));
