function engine(){
 const species=["Coelastrum","Cosmarium","Scenedesmus","Staurastrum"],pools=["biomass","dissolved","detritus"],elements=["C","N","P"];
 const quota={C:1,N:16*14.0067/(106*12.011),P:30.973762/(106*12.011)},molN=14.0067;
 const require=(v,m)=>{if(!v)throw Error(m)},finite=v=>typeof v==="number"&&Number.isFinite(v),close=(a,b)=>Math.abs(a-b)<=1e-12+1e-10*Math.max(Math.abs(a),Math.abs(b)),copy=x=>JSON.parse(JSON.stringify(x));
 const total=s=>Object.fromEntries(elements.map(k=>[k,pools.reduce((a,p)=>a+s[p][k],0)])),nitrogen=s=>s.dissolved.N*1e6/molN;
 function validate(s){
  require(s&&s.version===1&&species.includes(s.species)&&Number.isInteger(s.step)&&s.step>=0&&finite(s.days)&&s.days>=0,"STATE_SCHEMA");
  for(const p of pools)for(const k of elements)require(finite(s[p]?.[k])&&s[p][k]>=0,"STOCK");
  const t=total(s);for(const k of elements){require(finite(s.initial?.[k])&&close(t[k],s.initial[k]),"BALANCE");require(close(s.biomass[k],s.biomass.C*quota[k]),"QUOTA")}
  return s;
 }
 function init(name,carbon,dissolved){
  require(species.includes(name)&&finite(carbon)&&carbon>=0,"INIT");
  for(const k of elements)require(finite(dissolved?.[k])&&dissolved[k]>=0,"INIT_STOCK");
  const s={version:1,species:name,step:0,days:0,biomass:Object.fromEntries(elements.map(k=>[k,carbon*quota[k]])),dissolved:Object.fromEntries(elements.map(k=>[k,dissolved[k]])),detritus:{C:0,N:0,P:0}};
  s.initial=total(s);return validate(s);
 }
 function advance(state,f){
  validate(state);require(f&&f.species===state.species&&["synthetic","RFU-net-proxy"].includes(f.source),"FORCING_SOURCE");
  require(finite(f.temp)&&f.temp>=10&&f.temp<=30&&finite(f.light)&&f.light>=36.168&&f.light<=264,"DOMAIN");
  const n=nitrogen(state);require(n>=5-1e-10&&n<=51.2+1e-10,"N_DOMAIN");
  require(finite(f.dt)&&f.dt>0&&f.dt<=1&&finite(f.netRate)&&finite(f.respirationRate)&&f.respirationRate>=0,"RATE");
  const initial=state.biomass.C,target=initial*Math.expm1(f.netRate*f.dt),request=initial*f.respirationRate*f.dt;
  require(finite(target)&&finite(request),"OVERFLOW");
  const s=copy(state),resp=Math.min(initial,request);
  const move=(from,to,c)=>{for(const k of elements){const amount=Math.min(s[from][k],c*quota[k]);s[from][k]-=amount;s[to][k]+=amount}};
  move("biomass","dissolved",resp);
  const balance=target+resp,inc=Math.min(Math.max(0,balance),...elements.map(k=>s.dissolved[k]/quota[k])),loss=Math.min(Math.max(0,-balance),s.biomass.C);
  move("dissolved","biomass",inc);move("biomass","detritus",loss);
  s.step++;s.days+=f.dt;validate(s);const actual=s.biomass.C-initial;
  require(close(actual,inc-resp-loss),"FLUX_BALANCE");
  return {state:s,flux:{unit:"kg element/m3/step",netTargetC:target,netActualC:actual,respirationRequestedC:request,respirationC:resp,incorporationC:inc,unresolvedOrganicLossC:loss,netTargetGapC:target-actual,respirationLimited:resp<request,incorporationLimited:inc<Math.max(0,balance),nitrogenInputUMolL:n,residual:Object.fromEntries(elements.map(k=>[k,total(s)[k]-s.initial[k]])),source:f.source,oxygen:null,grossPhotosynthesis:null}};
 }
 return {init,advance,validate,nitrogen,total};
}
export const api=engine();
