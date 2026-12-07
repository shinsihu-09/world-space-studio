import {step as empiricalStep,ledger} from '../e-f08-coupled-growth/couple.mjs';
const keys=['C','N','P'],q={C:1,N:16*14.0067/(106*12.011),P:30.973762/(106*12.011)};
const check=(ok,m)=>{if(!ok)throw Error(m)},finite=v=>typeof v==='number'&&Number.isFinite(v),clone=s=>JSON.parse(JSON.stringify(s));
const close=(a,b)=>Math.abs(a-b)<=1e-12+1e-10*Math.max(Math.abs(a),Math.abs(b));
export const assumptions=Object.freeze({maximumIncorporationPerDay:.3,halfSaturationNitrogenUMolL:5,halfSaturationPhosphorusUMolL:.3,halfSaturationLight:60,q10:2,organicTurnoverPerDay:.01});
export function recycle(state,dt,k){
 ledger.validate(state);check(finite(dt)&&dt>0&&dt<=1&&finite(k)&&k>=0&&k<=1,'RECYCLE_INPUT');
 const s=clone(state),a=-Math.expm1(-k*dt),recycled={};
 for(const e of keys){const x=s.detritus[e]*a;s.detritus[e]-=x;s.dissolved[e]+=x;recycled[e]=x}
 ledger.validate(s);return {state:s,recycled};
}
function fallback(s,f){
 const start=s.biomass.C, n=ledger.nitrogen(s),p=s.dissolved.P*1e6/30.973762,a=assumptions;
 const limitation=Math.min(n/(n+a.halfSaturationNitrogenUMolL),p/(p+a.halfSaturationPhosphorusUMolL),f.light/(f.light+a.halfSaturationLight));
 const potentialRate=a.maximumIncorporationPerDay*Math.pow(a.q10,(f.temp-20)/10)*limitation;
 const inc=Math.min(start*potentialRate*f.dt,...keys.map(e=>s.dissolved[e]/q[e]));
 const move=(from,to,c)=>{for(const e of keys){const x=Math.min(s[from][e],c*q[e]);s[from][e]-=x;s[to][e]+=x}};
 move('dissolved','biomass',inc);
 const maintenanceRequested=start*f.respirationRate*f.dt;check(finite(maintenanceRequested),'OVERFLOW');
 const maintenance=Math.min(s.biomass.C,maintenanceRequested);
 move('biomass','dissolved',maintenance);
 const loss=s.biomass.C*(-Math.expm1(-a.organicTurnoverPerDay*f.dt));
 move('biomass','detritus',loss);s.step++;s.days+=f.dt;ledger.validate(s);
 const net=s.biomass.C-start;check(close(net,inc-maintenance-loss),'FLUX_BALANCE');
 const residual=Object.fromEntries(keys.map(e=>[e,ledger.total(s)[e]-s.initial[e]]));
 return {state:s,flux:{unit:'kg element/m3/step',netActualC:net,netTargetC:null,netTargetGapC:null,incorporationC:inc,respirationC:maintenance,respirationRequestedC:maintenanceRequested,unresolvedOrganicLossC:loss,nitrogenInputUMolL:n,residual,source:'synthetic-process-fallback',oxygen:null,grossPhotosynthesis:null},diagnostic:{netRate:null,potentialIncorporationRate:potentialRate,limitation,temperatureC:f.temp,lightUMolM2S:f.light,nitrogenUMolL:n,nextNitrogenUMolL:ledger.nitrogen(s),respirationRate:f.respirationRate,respirationSource:f.respirationSource,scope:'assumed Monod-style incorporation and fixed-quota turnover, no RFU extrapolation'}};
}
export function advance(models,state,f){
 ledger.validate(state);check(f&&finite(f.dt)&&f.dt>0&&f.dt<=1&&finite(f.temp)&&finite(f.light)&&finite(f.respirationRate)&&f.respirationRate>=0&&f.respirationSource==='synthetic-assumption','INPUT');
 check(!Object.hasOwn(f,'nitrogen')&&!Object.hasOwn(f,'netRate'),'OVERRIDE');
 const m=models[state.species]?.full;check(m&&m.species===state.species,'MODEL');
 for(const [k,v] of [['temp',f.temp],['light',f.light]])check(v>=m.bounds[k][0]&&v<=m.bounds[k][1],'DOMAIN_'+k);
 const pre=ledger.nitrogen(state),r=recycle(state,f.dt,f.recycleRate),s=r.state,n=ledger.nitrogen(s);
 const inDomain=n>=m.bounds.nitrogen[0]&&n<=m.bounds.nitrogen[1];
 const out=inDomain?empiricalStep(models,s,{temp:f.temp,light:f.light,dt:f.dt,respirationRate:f.respirationRate,respirationSource:f.respirationSource}):fallback(s,f);
 return {...out,mode:inDomain?'RFU-proxy-in-domain':n<m.bounds.nitrogen[0]?'synthetic-low-N':'synthetic-high-N',recycled:r.recycled,preRecycleNitrogenUMolL:pre,postRecycleNitrogenUMolL:n};
}
