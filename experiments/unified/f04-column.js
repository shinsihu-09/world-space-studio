// F04 isolated illustrative column. All quantities per square metre.
// No mutation of historical native water, no forecast skill claim.
const DT=60,G=9.80665,L=2.45e6,SIGMA=5.670374419e-8,DRY=10000,EPS=.622;
const C=Object.freeze({surface:2e6,soil:5e6,air:1e7});
const check=(v,c)=>{if(!v)throw Error('F04_'+c);},finite=Number.isFinite;
const sum=a=>a.reduce((x,y)=>x+y,0),rad=Math.PI/180;
export function solar(t,lat,lon,day){const d=-23.44*rad*Math.cos(2*Math.PI*(day+10)/365),h=2*Math.PI*(t/86400-.5)+lon*rad;return Math.max(0,Math.sin(lat*rad)*Math.sin(d)+Math.cos(lat*rad)*Math.cos(d)*Math.cos(h));}
export function saturationPa(T){check(finite(T)&&T>=220&&T<=350,'TEMPERATURE_RANGE');const c=T-273.15;return 611.2*Math.exp(17.67*c/(c+243.5));}
const pressure=v=>G*(DRY+v),vapourPa=v=>pressure(v)*v/(EPS*DRY+v);
const water=s=>s.liquid+s.vapour,energy=s=>sum(Object.values(s.heat))+L*s.vapour;
const temp=s=>Object.fromEntries(Object.keys(C).map(k=>[k,s.heat[k]/C[k]]));
function validate(s){check(s&&Number.isSafeInteger(s.t)&&s.t>=0&&s.t%DT===0&&finite(s.liquid)&&s.liquid>=0&&finite(s.vapour)&&s.vapour>=0,'STATE');for(const x of Object.values(temp(s)))check(finite(x)&&x>=220&&x<=350,'TEMPERATURE_RANGE');}
function initial(T,liquid,vapour){const s={t:0,heat:Object.fromEntries(Object.entries(C).map(([k,c])=>[k,c*T])),liquid,vapour};validate(s);return s;}
function step(s,lat,lon,day){
 validate(s);const n={t:s.t+DT,heat:{...s.heat},liquid:s.liquid,vapour:s.vapour},T=()=>temp(n);
 const incoming=1361*solar(s.t+DT/2,lat,lon,day)*.7*DT;
 n.heat.surface+=incoming*.8;n.heat.air+=incoming*.2;
 const outgoing=DT*SIGMA*(.35*T().surface**4+.5*T().air**4);
 const surfaceLoss=DT*SIGMA*.35*T().surface**4;
 n.heat.surface-=surfaceLoss;n.heat.air-=outgoing-surfaceLoss;
 const exchange=(a,b,k)=>{const d=T()[a]-T()[b],q=Math.sign(d)*Math.min(Math.abs(d)*k*DT,Math.abs(d)/(1/C[a]+1/C[b]));n.heat[a]-=q;n.heat[b]+=q;};
 exchange('surface','soil',8);exchange('surface','air',5);
 // Latent energy is transferred, not created. Evaporation is availability-limited.
 const ev=Math.min(n.liquid,Math.max(0,(saturationPa(T().surface)-vapourPa(n.vapour))*1e-8*DT),Math.max(0,(n.heat.surface-220*C.surface)/L));
 n.liquid-=ev;n.vapour+=ev;n.heat.surface-=ev*L;
 // Relax supersaturation toward liquid-water saturation (illustrative precipitation).
 const e=saturationPa(T().air),vSat=EPS*DRY*e/Math.max(1,pressure(n.vapour)-e);
 const rain=Math.min(n.vapour,Math.max(0,n.vapour-vSat)*Math.min(1,DT/600),Math.max(0,(350*C.air-n.heat.air)/L));
 n.vapour-=rain;n.liquid+=rain;n.heat.air+=rain*L;
 validate(n);const w=water(n)-water(s),j=energy(n)-(energy(s)+incoming-outgoing);
 check(Math.abs(w)<=1e-10*Math.max(1,water(s))&&Math.abs(j)<=1e-10*Math.max(1,Math.abs(energy(s))),'BALANCE');
 return {state:n,ledger:{incomingJm2:incoming,outgoingJm2:outgoing,evapKgM2:ev,rainKgM2:rain,waterResidualKgM2:w,energyResidualJm2:j}};
}
function view(s){const t=temp(s);return {surfaceK:t.surface,soilK:t.soil,airK:t.air,liquidKgM2:s.liquid,vapourKgM2:s.vapour,pressurePa:pressure(s.vapour),relativeHumidity:vapourPa(s.vapour)/saturationPa(t.air),waterKgM2:water(s),energyJm2:energy(s)};}
export function runColumnExperiment({latitudeDeg=35,day=172,preset='temperate'}={}){
 check(finite(latitudeDeg)&&Math.abs(latitudeDeg)<=90&&Number.isInteger(day)&&day>=1&&day<=365&&['temperate','cold','humid','dry'].includes(preset),'INPUT');
 const [T,l,v]=({temperate:[288,20,20],cold:[255,20,2],humid:[295,20,180],dry:[315,0,0]})[preset];
 let s=initial(T,l,v),neighbor=initial(T,l,v),start=view(s),total={incomingJm2:0,outgoingJm2:0,evapKgM2:0,rainKgM2:0},maxWater=0,maxEnergy=0;const series=[{seconds:0,...start,windDiagnosticMs:0}];
 // Neighbor at +15 degrees longitude; pressure-gradient diagnostic only, no advective or kinetic-energy solver.
 for(let i=1;i<=1440;i++){const a=step(s,latitudeDeg,0,day),b=step(neighbor,latitudeDeg,15,day);s=a.state;neighbor=b.state;for(const k of Object.keys(total))total[k]+=a.ledger[k];maxWater=Math.max(maxWater,Math.abs(a.ledger.waterResidualKgM2),Math.abs(b.ledger.waterResidualKgM2));maxEnergy=Math.max(maxEnergy,Math.abs(a.ledger.energyResidualJm2),Math.abs(b.ledger.energyResidualJm2));
  if(i%60===0){const x=view(s),distance=Math.max(1000,6371000*Math.cos(latitudeDeg*rad)*15*rad),wind=(x.pressurePa-pressure(neighbor.vapour))/distance/1.2*600;series.push({seconds:s.t,...x,windDiagnosticMs:Math.max(-50,Math.min(50,wind))});}
 }
 const end=view(s),waterResidual=end.waterKgM2-start.waterKgM2,energyResidual=end.energyJm2-(start.energyJm2+total.incomingJm2-total.outgoingJm2);
 check(Math.abs(waterResidual)<=1e-9*Math.max(1,start.waterKgM2)&&Math.abs(energyResidual)<=1e-9*Math.max(1,start.energyJm2),'DAY_BALANCE');
 return {schema:'f04-isolated-column-v1',mode:'synthetic-autonomous-column-experiment',latitudeDeg,day,preset,steps:1440,seconds:86400,start,end,series,total,waterResidualKgM2:waterResidual,energyResidualJm2:energyResidual,maxStepWaterResidualKgM2:maxWater,maxStepEnergyResidualJm2:maxEnergy,scope:'fixed-capacity liquid-water column, approximate seasonal solar geometry, no cloud/ice/radiative transfer, no horizontal advection; wind diagnostic only; no observed initialization or forecast validation',activeWorldChanged:false};
}
