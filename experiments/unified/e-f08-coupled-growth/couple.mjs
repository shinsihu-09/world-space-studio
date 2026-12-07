import {api as ledger} from '../e-f08-netflux/netflux.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
const names=['Coelastrum','Cosmarium','Scenedesmus','Staurastrum'];
const check=(ok,m)=>{if(!ok)throw Error(m)},finite=x=>typeof x==='number'&&Number.isFinite(x);
const hash=b=>createHash('sha256').update(b).digest('hex');
export const MODEL_SHA='635cc91298a93a43c6b35b1384b7d40fda2d3e89ebd32aa9b226069fad07a76c';
export const PRED_SHA='d1a763302d505363e91edb277ad12d9344f5d8e117ce87aa8b9ea7e5e67b367f';
export function loadModels(path){
 const b=fs.readFileSync(path);check(hash(b)===MODEL_SHA,'MODEL_HASH');const models=JSON.parse(b);
 for(const s of names){const m=models[s]?.full;check(m?.species===s&&m.kind==='full'&&m.lambda===1&&JSON.stringify(m.fields)===JSON.stringify(['temp','nitrogen','light']),'MODEL_SCHEMA');
 for(const [k,n] of [['baseMean',3],['baseScale',3],['featureMean',9],['featureScale',9],['coef',10]])check(Array.isArray(m[k])&&m[k].length===n&&m[k].every(finite),'MODEL_ARRAY');
 check(m.baseScale.every(x=>x>0)&&m.featureScale.every(x=>x>0),'MODEL_SCALE');
 }return models;
}
export function predict(models,s,t,l,n){
 const m=models[s]?.full;check(names.includes(s)&&m?.species===s,'SPECIES');
 for(const [k,v] of [['temp',t],['light',l],['nitrogen',n]])check(finite(v)&&v>=m.bounds[k][0]&&v<=m.bounds[k][1],'DOMAIN_'+k);
 const z=[t,Math.log(n),Math.log(l)].map((x,i)=>(x-m.baseMean[i])/m.baseScale[i]);
 const f=[...z,...z.map(x=>x*x),z[0]*z[1],z[0]*z[2],z[1]*z[2]];
 const r=m.coef[0]+f.reduce((a,x,i)=>a+(x-m.featureMean[i])/m.featureScale[i]*m.coef[i+1],0);check(finite(r),'PREDICTION');return r;
}
export function step(models,state,f){
 ledger.validate(state);
 check(f&&finite(f.respirationRate)&&f.respirationRate>=0&&typeof f.respirationSource==='string'&&f.respirationSource==='synthetic-assumption','RESPIRATION_PROVENANCE');
 check(!Object.hasOwn(f,'nitrogen')&&!Object.hasOwn(f,'netRate'),'OVERRIDE');
 const n=ledger.nitrogen(state),r=predict(models,state.species,f.temp,f.light,n);
 const out=ledger.advance(state,{species:state.species,temp:f.temp,light:f.light,dt:f.dt,netRate:r,respirationRate:f.respirationRate,source:'RFU-net-proxy'});
 return {...out,diagnostic:{modelSHA:MODEL_SHA,netRate:r,temperatureC:f.temp,lightUMolM2S:f.light,nitrogenUMolL:n,nextNitrogenUMolL:ledger.nitrogen(out.state),respirationRate:f.respirationRate,respirationSource:f.respirationSource,scope:'hypothetical RFU to carbon-rate mapping; not calibrated'}};
}
export function checkPredictions(models,path){
 const b=fs.readFileSync(path);check(hash(b)===PRED_SHA,'PREDICTIONS_HASH');const lines=b.toString('utf8').trim().split(/\r?\n/);check(lines.shift()==='species,id,temp,light,nitrogen,r,split,combo,mean,noLight,full','CSV_HEADER');
 let max=0,train=0,test=0;for(const line of lines){const a=line.split(',');const [s,,t,l,n,,,]=a;const observed=Number(a.at(-1));const r=predict(models,s,+t,+l,+n);check(finite(observed),'CSV_VALUE');max=Math.max(max,Math.abs(r-observed));if(a[6]==='train')train++;else if(a[6]==='test')test++;else throw Error('CSV_SPLIT')}
 check(lines.length===460&&train===367&&test===93&&max<=1e-12,'REFERENCE_PARITY');return {n:lines.length,train,test,maxAbsDifference:max};
}
export {ledger};
