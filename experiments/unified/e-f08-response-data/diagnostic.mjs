import {api} from '../e-f08-plankton-budget/model.mjs';
import fs from 'node:fs';
const OUT='f08-response-evidence',V=500,A=100;
const check=(x,m)=>{if(!x)throw Error(m)};
const threshold=(m,a,f,k)=>a*f>m?k*m/(a*f-m):null;
const bounds=Object.fromEntries(Object.entries(api.T).map(([k,t])=>[k,threshold(t.maint,t.assim,t.feed,t.half)]));
check(Math.abs(bounds.herb-.0001*.045/(.6*.35-.045))<1e-15,'formula');
for(const [k,t] of Object.entries(api.T)){const c=bounds[k];check(Math.abs(t.assim*t.feed*c/(t.half+c)-t.maint)<1e-15,'balance')}
check(threshold(.2,.5,.3,.1)===null,'no break-even');
const results=[];let steps=0;
for(const d of Object.keys(api.DENS))for(const c of ['normal','shade']){
 let s=api.init(d,c,24),series=[api.metrics(s)],lightSteps=0,capBinding=0,biomassBinding=0,nutrientBinding=0,above={herb:0,pred:0},maxPotential=0,minCapRatio=null;
 for(let i=0;i<2160;i++){
  const hour=s.tick%s.sub,light=hour>=6&&hour<18?6*A*2/24*(1-Math.exp(-.35*5))*(c==='shade'?.1:1):0;
  const cap=light/.2175*.075*.012,potential=s.producer*.08/24*(light>0?2:0),nutr=Math.min(s.mineral.C,s.mineral.N/.05,s.mineral.P/.005);
  const old=api.metrics(s);if(light>0){lightSteps++;if(cap<=Math.min(potential,nutr))capBinding++;else if(potential<=nutr)biomassBinding++;else nutrientBinding++;maxPotential=Math.max(maxPotential,potential);if(potential>0)minCapRatio=Math.min(minCapRatio??Infinity,cap/potential)}
  if(old.producer>=bounds.herb)above.herb++;if(old.herb>=bounds.pred)above.pred++;
  const next=api.step(s);check(Math.abs(next.L.gpp-s.L.gpp-Math.min(cap,potential,nutr))<1e-10,'GPP audit');s=next;steps++;
  if((i+1)%24===0)series.push(api.metrics(s));
 }
 results.push({density:d,scenario:c,lightSteps,capBinding,biomassBinding,nutrientBinding,aboveHours:above,maxPotential,minCapRatio,series,final:api.metrics(s)});
}
const comparisons=Object.keys(api.DENS).map(d=>{const [a,b]=results.filter(x=>x.density===d);return {density:d,identical:JSON.stringify(a.series)===JSON.stringify(b.series),normalGPP:a.final.gpp,shadeGPP:b.final.gpp}});
const report={scope:'Inherited synthetic coefficient diagnosis only; thresholds cover maintenance, not reproduction, predation or sustainable equilibrium',bounds,steps,results,comparisons};
fs.mkdirSync(OUT,{recursive:true});fs.writeFileSync(OUT+'/diagnostic.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({bounds,steps,comparisons,cases:results.map(({series,final,...r})=>({...r,finalProducer:final.producer,finalHerb:final.herb}))}));
