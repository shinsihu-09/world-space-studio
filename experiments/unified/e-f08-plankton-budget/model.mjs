function model(){
 const DENS={low:5.2714e-7,median:9.144397961e-6,high:.000197692613,legacy:.05},T={herb:{body:1e-8,feed:.35,assim:.6,maint:.045,birth:.12,death:.004,half:.0001},pred:{body:1e-5,feed:.22,assim:.75,maint:.035,birth:.06,death:.003,half:.00001}},A=100,V=500,NR=.05,PR=.005,O=32/12,MJ=40,K=["herb","pred"];
 const nn=x=>Number.isFinite(x)&&x>=0,sum=a=>a.reduce((s,x)=>s+x,0),check=(x,m)=>{if(!x)throw Error(m)},clone=x=>JSON.parse(JSON.stringify(x)),near=(a,b)=>Math.abs(a-b)<=1e-8+1e-10*Math.max(Math.abs(a),Math.abs(b)),mass=(s,k)=>s[k].n*T[k].body+s[k].reserve;
 function totals(s){const org=s.producer+s.detritus+s.microbe+sum(K.map(k=>mass(s,k)));return {C:org+s.mineral.C,N:org*NR+s.mineral.N,P:org*PR+s.mineral.P,energy:org*MJ,O2:s.oxygen,herb:s.herb.n,pred:s.pred.n}}
 function init(density="median",scenario="normal",sub=24){
  check(Object.hasOwn(DENS,density)&&["normal","shade","hypoxia","starvation"].includes(scenario)&&[24,96].includes(sub),"CONFIG");
  const make=(c,k)=>({n:c*.8/T[k].body,reserve:c*.2});
  const s={schema:"f08-plankton-v1",density,scenario,sub,tick:0,producer:scenario==="starvation"?0:.0004*V,detritus:.0001*V,microbe:.00002*V,mineral:{C:.02*V,N:.0005*V,P:.00005*V},oxygen:(scenario==="hypoxia"?.0001:.008)*V,herb:make(DENS[density]*V,"herb"),pred:make(DENS[density]*V*.1,"pred"),L:{gpp:0,resp:0,gas:0,light:0,heat:0,graze:0,predation:0,birth:{herb:0,pred:0},death:{herb:0,pred:0},predated:0,unpaid:{herb:0,pred:0}},correction:{birthHerb:0,birthPred:0,deathHerb:0,deathPred:0,predated:0},maxResidual:{C:0,N:0,P:0,energy:0,O2:0,herb:0,pred:0},maxPopulationRelative:0,maxLocalPopulationRelative:0,firstOldAuditFailure:null};
  if(scenario==="starvation")for(const k of K){s[k].n+=s[k].reserve/T[k].body;s[k].reserve=0}
  s.initial=totals(s);return s
 }
 function validate(s,observe=false){
  check(s&&s.schema==="f08-plankton-v1"&&Object.hasOwn(DENS,s.density)&&["normal","shade","hypoxia","starvation"].includes(s.scenario)&&[24,96].includes(s.sub)&&Number.isSafeInteger(s.tick)&&s.tick>=0&&s.tick<=365*s.sub,"STATE");
  check([s.producer,s.detritus,s.microbe,s.oxygen,...Object.values(s.mineral),...K.flatMap(k=>[s[k].n,s[k].reserve])].every(nn),"STOCK");
  const L=s.L;check([L.gpp,L.resp,L.light,L.heat,L.graze,L.predation,L.predated,...K.flatMap(k=>[L.birth[k],L.death[k],L.unpaid[k]])].every(nn)&&Number.isFinite(L.gas)&&Object.values(s.correction).every(Number.isFinite),"LEDGER");
  const v=totals(s),z=s.initial,e={C:z.C,N:z.N,P:z.P,energy:z.energy+L.light-L.heat,O2:z.O2+L.gas+O*(L.gpp-L.resp),herb:z.herb+L.birth.herb-L.death.herb-L.predated,pred:z.pred+L.birth.pred-L.death.pred};
  for(const k of Object.keys(e)){
   check(nn(z[k])&&nn(s.maxResidual[k]),"INITIAL");
   const err=Math.abs(v[k]-e[k]);
   if(K.includes(k)){
    const gross=z[k]+L.birth[k]+L.death[k]+(k==="herb"?L.predated:0);
    check(err<=1e-8+1e-10*gross,"POPULATION_GROSS "+k+" "+err);
    if(observe){s.maxPopulationRelative=Math.max(s.maxPopulationRelative,err/Math.max(1,gross));if(!near(v[k],e[k])&&s.firstOldAuditFailure===null)s.firstOldAuditFailure={tick:s.tick,k,actual:v[k],expected:e[k],signedResidual:v[k]-e[k],gross}}
   }else check(near(v[k],e[k]),"BALANCE "+k);
   if(observe)s.maxResidual[k]=Math.max(s.maxResidual[k],err)
  }
 }
 function gas(temp=20,wind=2){check(Number.isFinite(temp)&&temp>=4&&temp<=35&&nn(wind),"GAS_INPUT");const t=Math.log((298.15-temp)/(273.15+temp)),ln=2.00907+3.22014*t+4.05010*t*t+4.94457*t**3-.256847*t**4+3.88767*t**5,sc=1568-86.04*temp+2.142*temp*temp-.0216*temp**3,u=wind*5**.15;return {sat:Math.exp(ln)*1.42905/1000,k:.24*(2.07+.215*u**1.7)*(sc/600)**-.5}}
 function step(old){
  validate(old);check(old.tick<365*old.sub,"DURATION");const s=clone(old),L=s.L,dt=1/s.sub,flows={herb:{birth:0,death:0,predated:0},pred:{birth:0,death:0,predated:0}};
  // Compensated ledger accumulation; direct per-step flow audit uses separate increments.
  function add(obj,key,id,q){const y=q-s.correction[id],v=obj[key]+y;s.correction[id]=(v-obj[key])-y;obj[key]=v}
  const pop=(k,f,q)=>{flows[k][f]+=q;const id=f+k[0].toUpperCase()+k.slice(1);if(f==="predated")add(L,"predated","predated",q);else add(L[f],k,id,q)};
  const g=gas(),exchange=()=>{const q=(g.sat*V-s.oxygen)*(-Math.expm1(-g.k/5*dt/2));s.oxygen+=q;L.gas+=q};
  exchange();
  const hour=(s.tick%s.sub)/s.sub*24,light=hour>=6&&hour<18&&s.scenario!=="starvation"?6*A*2*dt*(1-Math.exp(-.35*5))*(s.scenario==="shade"?.1:1):0,cap=light/.2175*.075*.012;
  const p=Math.min(cap,s.producer*.08*dt*(light>0?2:0),s.mineral.C,s.mineral.N/NR,s.mineral.P/PR);
  s.mineral.C-=p;s.mineral.N-=p*NR;s.mineral.P-=p*PR;s.producer+=p;s.oxygen+=p*O;L.gpp+=p;L.light+=p*MJ;check(p<=cap+1e-12,"PHOTON");
  const eat=(prey,consumer,k)=>Math.min(prey,consumer*T[k].feed*dt*(prey/V)/(T[k].half+prey/V));
  const grazed=eat(s.producer,s.herb.n*T.herb.body,"herb");s.producer-=grazed;s.herb.reserve+=grazed*T.herb.assim;s.detritus+=grazed*(1-T.herb.assim);L.graze+=grazed;
  const prey=mass(s,"herb"),e=eat(prey,s.pred.n*T.pred.body,"pred"),frac=prey>0?e/prey:0,dead=s.herb.n*frac;
  s.herb.n-=dead;s.herb.reserve*=1-frac;s.pred.reserve+=e*T.pred.assim;s.detritus+=e*(1-T.pred.assim);L.predation+=e;pop("herb","predated",dead);
  const wants={producer:s.producer*.01*dt,microbe:s.microbe*.025*dt,dec:Math.min(s.detritus,s.microbe*.15*dt)*.7};
  for(const k of K)wants[k]=Math.min(s[k].reserve,s[k].n*T[k].body*T[k].maint*dt);
  const demand=sum(Object.values(wants)),share=demand>0?Math.min(1,s.oxygen/(O*demand)):1,paid=Object.fromEntries(Object.entries(wants).map(([k,v])=>[k,v*share]));
  function mineralize(c){s.mineral.C+=c;s.mineral.N+=c*NR;s.mineral.P+=c*PR;s.oxygen-=c*O;L.resp+=c;L.heat+=c*MJ}
  s.producer-=paid.producer;s.microbe-=paid.microbe;mineralize(paid.producer+paid.microbe);
  const dec=paid.dec/.7;s.detritus-=dec;s.microbe+=dec*.3;mineralize(paid.dec);
  for(const k of K){const a=s[k],t=T[k],need=a.n*t.body*t.maint*dt,unpaid=need>0?Math.max(0,1-paid[k]/need):0;a.reserve-=paid[k];mineralize(paid[k]);L.unpaid[k]+=Math.max(0,need-paid[k]);const loss=-Math.expm1(-(t.death+unpaid)*dt),death=a.n*loss,deadC=mass(s,k)*loss;a.n-=death;a.reserve*=1-loss;s.detritus+=deadC;pop(k,"death",death);const b=Math.min(a.n*t.birth*dt,Math.max(0,a.reserve-a.n*t.body*.1)/t.body);a.n+=b;a.reserve-=b*t.body;pop(k,"birth",b);if(a.n<1e-10){pop(k,"death",a.n);s.detritus+=mass(s,k);a.n=0;a.reserve=0}}
  for(const [k,rate] of [["producer",.01],["microbe",.015]]){const q=s[k]*(-Math.expm1(-rate*dt));s[k]-=q;s.detritus+=q}
  if(s.oxygen<0&&s.oxygen>=-1e-12)s.oxygen=0;
  exchange();s.tick++;
  for(const k of K){const f=flows[k],expected=old[k].n+f.birth-f.death-f.predated,err=Math.abs(s[k].n-expected),gross=old[k].n+f.birth+f.death+f.predated;check(err<=1e-8+1e-10*gross,"LOCAL_POPULATION");s.maxLocalPopulationRelative=Math.max(s.maxLocalPopulationRelative,err/Math.max(1,gross))}
  validate(s,true);return s
 }
 function metrics(s){return {day:s.tick/s.sub,producer:s.producer/V,herb:mass(s,"herb")/V,pred:mass(s,"pred")/V,herbCount:s.herb.n,predCount:s.pred.n,do:s.oxygen/V*1000,gpp:s.L.gpp,resp:s.L.resp,graze:s.L.graze,predation:s.L.predation,birthHerb:s.L.birth.herb,birthPred:s.L.birth.pred,deathHerb:s.L.death.herb,deathPred:s.L.death.pred,gas:s.L.gas,unpaidHerb:s.L.unpaid.herb,unpaidPred:s.L.unpaid.pred}}
 return {DENS,T,init,step,validate,metrics,totals,gas}
}
export const api=model();
