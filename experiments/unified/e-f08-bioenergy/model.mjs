// Isolated fixed-body consumer energy contract; no operational integration.
function makeContract(){
 const V="F08-bioenergy-032",EJ=46,TICKS=720,K=8.617333262e-5,REF=293.15,H=["land","coast"],G=["herb","pred"],T=[10,20,30],X=["fed","fast","refeed","low-food","oxygen-limited"],P=["food","body","reserve","detritus","inorganic"],F=["assim","waste","resp","deadBody","deadReserve"],zero=()=>[0,0,0],int=x=>Number.isSafeInteger(x)&&x>=0,check=(x,m)=>{if(!x)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),copy=x=>JSON.parse(JSON.stringify(x)),sum=a=>a.reduce((x,y)=>x+y,0),vec=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(int);
 const densityK=(h,g)=>h==="land"?(g==="herb"?300:30):(g==="herb"?3000:300);
 const geometry=h=>h==="land"?1000:100;
 function rate({habitat,guild,massMg,tempC,xref=.1,b=.75,E=.65,y=8,densityMg,doMgL=6}){
  check(H.includes(habitat)&&G.includes(guild)&&[massMg,tempC,xref,b,E,y,densityMg,doMgL].every(Number.isFinite)&&massMg>0&&tempC>=10&&tempC<=30&&xref>0&&b>0&&b<=1&&E>0&&y>0&&densityMg>=0&&doMgL>=0,"RATE_INPUT");
  const tempFactor=Math.exp(E/K*(1/REF-1/(tempC+273.15))),maintenanceUgDay=100000*xref*Math.pow(massMg/100,b)*tempFactor,half=densityK(habitat,guild),eff=guild==="herb"?.45:.85,activity=habitat==="land"?.65:doMgL/(doMgL+1),response=densityMg/(densityMg+half),grossUgDay=y*maintenanceUgDay*activity*response,assimilatedUgDay=grossUgDay*eff,asymptoticRatio=y*activity*eff;
  return {maintenanceUgDay,tempFactor,half,eff,activity,response,grossUgDay,assimilatedUgDay,ratio:assimilatedUgDay/maintenanceUgDay,asymptoticRatio,breakEvenDensity:asymptoticRatio>1?half/(asymptoticRatio-1):null};
 }
 const quota=c=>[c,Math.floor(c*.15),Math.floor(c*.03)];
 function spec(h,g,t,x){
  check(H.includes(h)&&G.includes(g)&&T.includes(t)&&X.includes(x),"OPTIONS");
  const mass=g==="herb"?100:500,food=Math.round(densityK(h,g)*geometry(h)*1000*(x==="low-food"?.1:4)),body=mass*1000,reserve=body/2;
  return {mass,stocks:[quota(food),quota(body),quota(reserve),zero(),zero()],oxygen:h==="land"?null:x==="oxygen-limited"?300000:1800000000,oxygenTarget:1800000000};
 }
 function init(habitat="land",guild="herb",tempC=20,exposure="fed"){
  const a=spec(habitat,guild,tempC,exposure),s={version:V,habitat,guild,tempC,exposure,tick:0,alive:1,deathTick:null,stocks:a.stocks,energy:a.stocks.map((v,i)=>i===4?0:v[0]*EJ),heat:0,oxygen:a.oxygen,airIn:0,airOut:0,flows:Object.fromEntries(F.map(k=>[k,zero()])),demandUg:0,paidUg:0,unpaidUg:0};validate(s);return s
 }
 function validate(s){
  check(s&&s.version===V&&int(s.tick)&&s.tick<=TICKS&&[0,1].includes(s.alive),"SCHEMA");const a=spec(s.habitat,s.guild,s.tempC,s.exposure);
  check(Array.isArray(s.stocks)&&s.stocks.length===5&&s.stocks.every(v=>vec(v,3))&&vec(s.energy,5)&&[s.heat,s.airIn,s.airOut,s.demandUg,s.paidUg,s.unpaidUg].every(int),"STOCK");
  check(s.flows&&eq(Object.keys(s.flows),F)&&F.every(k=>vec(s.flows[k],3)),"FLOW");
  const net=copy(a.stocks),energy=a.stocks.map((v,i)=>i===4?0:v[0]*EJ);
  const post=(i,j,v)=>{for(let k=0;k<3;k++){net[i][k]-=v[k];net[j][k]+=v[k]}energy[i]-=v[0]*EJ;if(j!==4)energy[j]+=v[0]*EJ};
  const f=s.flows;post(0,2,f.assim);post(0,3,f.waste);post(2,4,f.resp);post(1,3,f.deadBody);post(2,3,f.deadReserve);
  check(eq(net,s.stocks)&&eq(energy,s.energy),"REACTION_LEDGER");
  for(let k=0;k<3;k++)check(sum(s.stocks.map(v=>v[k]))===sum(a.stocks.map(v=>v[k])),"CNP");
  check(s.energy.every((v,i)=>v===(i===4?0:s.stocks[i][0]*EJ))&&s.heat===f.resp[0]*EJ&&sum(s.energy)+s.heat===sum(a.stocks.slice(0,4).map(v=>v[0]*EJ)),"ENERGY");
  check(f.resp[1]===0&&f.resp[2]===0&&s.paidUg===f.resp[0]&&s.demandUg===s.paidUg+s.unpaidUg,"MAINTENANCE");
  if(s.alive){check(s.deathTick===null&&eq(s.stocks[1],a.stocks[1])&&f.deadBody.every(x=>x===0)&&f.deadReserve.every(x=>x===0)&&s.unpaidUg===0,"ALIVE")}
  else check(int(s.deathTick)&&s.deathTick>=1&&s.deathTick<=s.tick&&s.stocks[1].concat(s.stocks[2]).every(x=>x===0)&&eq(f.deadBody,a.stocks[1])&&s.unpaidUg>0,"DEATH");
  if(s.habitat==="land")check(s.oxygen===null&&s.airIn===0&&s.airOut===0,"LAND_O2");else check(int(s.oxygen)&&s.oxygen===a.oxygen+s.airIn-s.airOut-8*f.resp[0]&&(s.exposure!=="oxygen-limited"||s.airIn+s.airOut===0),"O2");
  if(!s.tick)check(F.every(k=>s.flows[k].every(x=>x===0))&&s.demandUg+s.paidUg+s.unpaidUg+s.heat+s.airIn+s.airOut===0&&s.alive===1,"ZERO");
  return true
 }
 function step(input){
  validate(input);check(input.tick<TICKS,"TIME_END");const s=copy(input),a=spec(s.habitat,s.guild,s.tempC,s.exposure);s.tick++;
  const post=(i,j,v,key)=>{check(v.every((x,k)=>int(x)&&x<=s.stocks[i][k]),"DONOR");for(let k=0;k<3;k++){s.stocks[i][k]-=v[k];s.stocks[j][k]+=v[k];s.flows[key][k]+=v[k]}const e=v[0]*EJ;s.energy[i]-=e;if(j===4)s.heat+=e;else s.energy[j]+=e};
  // Explicit idealized external oxygen boundary, NOT a validated gas exchange solver.
  if(s.oxygen!==null&&s.exposure!=="oxygen-limited"){const d=a.oxygenTarget-s.oxygen;s.oxygen+=d;s[d>=0?"airIn":"airOut"]+=Math.abs(d)}
  if(s.alive){
   const access=s.exposure!=="fast"&&(s.exposure!=="refeed"||s.tick>56),density=access?s.stocks[0][0]/1000/geometry(s.habitat):0;
   const r=rate({habitat:s.habitat,guild:s.guild,massMg:a.mass,tempC:s.tempC,densityMg:density,doMgL:s.oxygen===null?6:s.oxygen/300000000});
   const c=Math.min(s.stocks[0][0],Math.floor(r.grossUgDay/8)),v=s.stocks[0][0]?s.stocks[0].map((x,k)=>k===0?c:Math.floor(x*c/s.stocks[0][0])):zero(),assim=v.map(x=>Math.floor(x*r.eff));
   post(0,2,assim,"assim");post(0,3,v.map((x,k)=>x-assim[k]),"waste");
   const need=Math.ceil(r.maintenanceUgDay/8),paid=Math.min(need,s.stocks[2][0],s.oxygen===null?Number.MAX_SAFE_INTEGER:Math.floor(s.oxygen/8));
   post(2,4,[paid,0,0],"resp");if(s.oxygen!==null)s.oxygen-=8*paid;s.demandUg+=need;s.paidUg+=paid;s.unpaidUg+=need-paid;
   if(paid<need){s.alive=0;s.deathTick=s.tick;post(1,3,s.stocks[1].slice(),"deadBody");post(2,3,s.stocks[2].slice(),"deadReserve")}
  }
  validate(s);return s
 }
 function metrics(s){const a=spec(s.habitat,s.guild,s.tempC,s.exposure);return {day:s.tick/8,alive:s.alive,deathDay:s.deathTick===null?null:s.deathTick/8,foodMg:s.stocks[0][0]/1000,reserveMg:s.stocks[2][0]/1000,bodyMg:s.stocks[1][0]/1000,storedJ:sum(s.energy)/1000,heatJ:s.heat/1000,demandJ:s.demandUg*EJ/1000,paidJ:s.paidUg*EJ/1000,unpaidJ:s.unpaidUg*EJ/1000,oxygenMgL:s.oxygen===null?null:s.oxygen/300000000,assimilatedJ:s.flows.assim[0]*EJ/1000,wasteJ:s.flows.waste[0]*EJ/1000,initialJ:sum(a.stocks.slice(0,4).map(v=>v[0]*EJ))/1000}}
 return {V,EJ,H,G,T,X,TICKS,rate,densityK,geometry,spec,init,validate,step,metrics};
}
export const model=makeContract();
