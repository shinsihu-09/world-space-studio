import fs from 'node:fs';
import {loadModels,checkPredictions,predict,step,ledger,MODEL_SHA} from './couple.mjs';
const root=process.argv[2]||'frozen/f08-growth-evidence';
const models=loadModels(root+'/models.json'),parity=checkPredictions(models,root+'/predictions.csv');
const check=(x,m)=>{if(!x)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const tests=[],pass=(name,fn)=>{fn();tests.push(name)},reject=(fn,code)=>{let err;try{fn()}catch(e){err=e}check(err&&err.message===code,'expected '+code+' got '+err?.message)};
const species=Object.keys(models),stock=n=>({C:.01,N:n*14.0067/1e6,P:.001});
const base={temp:20,light:135.168,dt:1,respirationRate:.02,respirationSource:'synthetic-assumption'};
const cases=[],max={C:0,N:0,P:0};let steps=0,replaySteps=0,stopped=0,completed=0;
function run(s,f,days){
 const series=[];let reason=null;
 for(let i=0;i<days;i++){const before=JSON.stringify(s);let r;try{r=step(models,s,f)}catch(e){if(!e.message.startsWith('DOMAIN_'))throw e;check(JSON.stringify(s)===before,'domain mutation');reason=e.message;break}
 check(JSON.stringify(s)===before,'mutation');check(r.diagnostic.nitrogenUMolL===ledger.nitrogen(s),'N connection');check(r.flux.oxygen===null&&r.flux.grossPhotosynthesis===null,'unidentified flux');
 s=r.state;series.push({day:s.days,biomassC:s.biomass.C,...r.diagnostic,...r.flux});
 }return {s,series,reason};
}
for(const s of species)for(const n of [5.1,28,50])for(const light of [36.168,135.168,264])for(const biomass of [1e-12,1e-5]){
 const initial=ledger.init(s,biomass,stock(n)),f={...base,light};
 const a=run(initial,f,90);steps+=a.series.length;for(const x of a.series)for(const k of Object.keys(max))max[k]=Math.max(max[k],Math.abs(x.residual[k]));
 const mid=Math.floor(a.series.length/2),first=run(initial,f,mid),second=run(JSON.parse(JSON.stringify(first.s)),f,90-mid);replaySteps+=second.series.length;
 check(eq(a.s,second.s)&&a.reason===second.reason&&eq(a.series,[...first.series,...second.series]),'checkpoint replay');
 if(a.reason)stopped++;else{check(a.series.length===90,'length');completed++}
 cases.push({species:s,n,light,biomass,days:a.series.length,reason:a.reason,series:a.series});
}
pass('reference parity 460',()=>check(parity.n===460,'rows'));
pass('domain stop observed and full runs',()=>check(stopped>0&&completed>0,'both'));
pass('nitrogen conversion',()=>check(Math.abs(ledger.nitrogen(ledger.init(species[0],1e-5,stock(28)))-28)<1e-12,'N'));
const initial=ledger.init(species[0],1e-5,stock(28));
pass('RFU prediction used',()=>{const r=step(models,initial,base);check(r.diagnostic.netRate===predict(models,species[0],20,135.168,ledger.nitrogen(initial)),'rate');check(r.diagnostic.modelSHA===MODEL_SHA,'hash')});
pass('no arbitrary overrides',()=>{reject(()=>step(models,initial,{...base,nitrogen:28}),'OVERRIDE');reject(()=>step(models,initial,{...base,netRate:0}),'OVERRIDE')});
pass('respiration required',()=>{reject(()=>step(models,initial,{...base,respirationRate:undefined}),'RESPIRATION_PROVENANCE');reject(()=>step(models,initial,{...base,respirationRate:-.01}),'RESPIRATION_PROVENANCE');reject(()=>step(models,initial,{...base,respirationSource:'observed'}),'RESPIRATION_PROVENANCE')});
pass('temperature/light range',()=>{reject(()=>step(models,initial,{...base,temp:31}),'DOMAIN_temp');reject(()=>step(models,initial,{...base,light:0}),'DOMAIN_light')});
pass('N domain rejection',()=>{reject(()=>step(models,ledger.init(species[0],1e-5,stock(4.9)),base),'DOMAIN_nitrogen');reject(()=>step(models,ledger.init(species[0],1e-5,stock(52)),base),'DOMAIN_nitrogen')});
pass('zero biomass',()=>check(step(models,ledger.init(species[0],0,stock(28)),base).state.biomass.C===0,'zero'));
pass('model hash rejection',()=>{fs.writeFileSync('bad-model.json','{}');try{reject(()=>loadModels('bad-model.json'),'MODEL_HASH')}finally{fs.unlinkSync('bad-model.json')}});
pass('checkpoint corruption rejected',()=>{const a=JSON.parse(JSON.stringify(initial));a.dissolved.C+=1;reject(()=>step(models,a,base),'BALANCE')});
pass('all CNP residuals',()=>check(Object.values(max).every(x=>x<1e-12),'residual'));
const r={scope:'hypothetical transfer; synthetic respiration, not observed carbon, GPP or oxygen',parity,steps,replaySteps,stopped,completed,max,tests,cases};
fs.mkdirSync('f08-couple-evidence',{recursive:true});fs.writeFileSync('f08-couple-evidence/report.json',JSON.stringify(r));console.log(JSON.stringify({...r,cases:cases.length}));
