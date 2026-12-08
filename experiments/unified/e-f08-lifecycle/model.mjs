import {model as base} from '../e-f08-bioenergy/model.mjs';
function makeLife(base){
 const V="F08-lifecycle-033",Q=[100,15,3],EJ=46,TICKS=720,H=base.H,G=base.G,T=base.T,X=base.X,M=["cap","life"],F=["assim","waste","maint","growth","growthHeat","birthBody","birthReserve","birthHeat","deadBody","deadReserve"],zero=()=>[0,0,0],copy=x=>JSON.parse(JSON.stringify(x)),sum=a=>a.reduce((x,y)=>x+y,0),int=x=>Number.isSafeInteger(x)&&x>=0,vec=v=>Array.isArray(v)&&v.length===3&&v.every(int),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),check=(x,m)=>{if(!x)throw Error(m)},quota=c=>{check(int(c)&&c%100===0,"BODY_PACKET");return Q.map(x=>x*(c/100))},cap=b=>b.map(x=>Math.floor(x/2)),add=(a,b)=>a.map((x,k)=>x+b[k]),sub=(a,b)=>a.map((x,k)=>x-b[k]);
 const ref=(s)=>base.spec(s.habitat,s.guild,s.tempC,s.exposure);
 const aggregate=s=>[s.food,s.animals.reduce((a,z)=>add(a,z.body),zero()),s.animals.reduce((a,z)=>add(a,z.reserve),zero()),s.detritus,s.inorganic];
 const energy=stocks=>sum(stocks.slice(0,4).map(v=>v[0]*EJ));
 function init(mode="cap",habitat="land",guild="herb",tempC=20,exposure="fed"){
  check(M.includes(mode),"MODE");const a=base.spec(habitat,guild,tempC,exposure),s={version:V,mode,habitat,guild,tempC,exposure,tick:0,food:a.stocks[0],detritus:a.stocks[3],inorganic:a.stocks[4],animals:[{id:1,born:0,lastBirth:0,body:a.stocks[1],reserve:a.stocks[2]}],births:0,deaths:0,firstBirth:null,firstDeath:null,nextId:2,heat:0,oxygen:a.oxygen,airIn:0,airOut:0,flows:Object.fromEntries(F.map(k=>[k,zero()])),demand:0,paid:0,unpaid:0};validate(s);return s;
 }
 function validate(s){
  check(s&&s.version===V&&M.includes(s.mode)&&int(s.tick)&&s.tick<=TICKS,"SCHEMA");const a=ref(s),bodyRef=a.stocks[1][0],newBody=quota(bodyRef/5),newRes=quota(bodyRef/50);
  check([s.food,s.detritus,s.inorganic].every(vec)&&Array.isArray(s.animals)&&s.animals.length<=20000&&[s.births,s.deaths,s.nextId,s.heat,s.airIn,s.airOut,s.demand,s.paid,s.unpaid].every(int),"STOCK");
  check(s.flows&&eq(Object.keys(s.flows),F)&&F.every(k=>vec(s.flows[k])),"FLOW");
  check(s.animals.length===1+s.births-s.deaths&&s.nextId===s.births+2,"COUNT");
  const date=(v,n)=>n===0?v===null:int(v)&&v>=1&&v<=s.tick;check(date(s.firstBirth,s.births)&&date(s.firstDeath,s.deaths),"EVENT_DATE");
  let last=0;for(const z of s.animals){check(int(z.id)&&z.id>last&&z.id<s.nextId&&int(z.born)&&z.born<=s.tick&&int(z.lastBirth)&&z.lastBirth>=z.born&&z.lastBirth<=s.tick&&vec(z.body)&&vec(z.reserve),"INDIVIDUAL");last=z.id;check(z.body[0]>0&&z.body[0]<=bodyRef*1.5&&eq(z.body,quota(z.body[0]))&&z.reserve.every((v,k)=>v<=cap(z.body)[k]),"CAP");check(z.id===1?z.born===0&&z.body[0]>=bodyRef:z.born>=1&&z.body[0]>=newBody[0],"AGE_BODY");if(z.lastBirth!==z.born)check(z.lastBirth-z.born>=112&&z.lastBirth%8===0&&z.body[0]>=bodyRef*1.5,"MATURITY");if(s.mode==="cap")check(z.id===1&&eq(z.body,a.stocks[1]),"FIXED_BODY")}
  const stocks=aggregate(s),net=copy(a.stocks),post=(i,j,v)=>{for(let k=0;k<3;k++){net[i][k]-=v[k];net[j][k]+=v[k]}},f=s.flows;
  post(0,2,f.assim);post(0,3,f.waste);post(2,4,f.maint);post(2,1,f.growth);post(2,4,f.growthHeat);post(2,1,f.birthBody);post(2,4,f.birthHeat);post(1,3,f.deadBody);post(2,3,f.deadReserve);
  check(eq(stocks,net),"REACTION_LEDGER");for(let k=0;k<3;k++)check(sum(stocks.map(v=>v[k]))===sum(a.stocks.map(v=>v[k])),"CNP");
  check(eq(f.growth,quota(f.growth[0]))&&eq(f.birthBody,newBody.map(x=>x*s.births))&&eq(f.birthReserve,newRes.map(x=>x*s.births)),"GROWTH_BIRTH");
  check(f.maint[1]===0&&f.maint[2]===0&&eq(f.growthHeat,[f.growth[0]/10,0,0])&&eq(f.birthHeat,[f.birthBody[0]/10,0,0]),"COST");
  const resp=f.maint[0]+f.growthHeat[0]+f.birthHeat[0];check(s.heat===resp*EJ&&energy(stocks)+s.heat===energy(a.stocks),"ENERGY");
  check(s.paid===f.maint[0]&&s.demand===s.paid+s.unpaid&&(s.deaths===0?s.unpaid===0:s.unpaid>=s.deaths),"MAINTENANCE");
  if(s.habitat==="land")check(s.oxygen===null&&s.airIn+s.airOut===0,"LAND_O2");else check(int(s.oxygen)&&s.oxygen===a.oxygen+s.airIn-s.airOut-8*resp&&(s.exposure!=="oxygen-limited"||s.airIn+s.airOut===0),"O2");
  if(s.mode==="cap")check(s.births===0&&["growth","growthHeat","birthBody","birthReserve","birthHeat"].every(k=>f[k].every(x=>x===0)),"CAP_ONLY");
  if(!s.tick)check(F.every(k=>f[k].every(x=>x===0))&&s.births+s.deaths+s.heat+s.airIn+s.airOut+s.demand===0&&eq(s.animals,[{id:1,born:0,lastBirth:0,body:a.stocks[1],reserve:a.stocks[2]}]),"ZERO");
  return true;
 }
 function step(input){
  validate(input);check(input.tick<TICKS,"TIME_END");const s=copy(input),a=ref(s),bodyRef=a.stocks[1][0],f=s.flows;s.tick++;
  const record=(k,v)=>{f[k]=add(f[k],v)},oCap=()=>s.oxygen===null?Number.MAX_SAFE_INTEGER:Math.floor(s.oxygen/8);
  const resp=(z,c,key)=>{check(int(c)&&c<=z.reserve[0]&&c<=oCap(),"RESP");const v=[c,0,0];z.reserve=sub(z.reserve,v);s.inorganic=add(s.inorganic,v);record(key,v);s.heat+=c*EJ;if(s.oxygen!==null)s.oxygen-=8*c};
  if(s.oxygen!==null&&s.exposure!=="oxygen-limited"){const d=a.oxygenTarget-s.oxygen;s.oxygen+=d;s[d>=0?"airIn":"airOut"]+=Math.abs(d)}
  const living=[],newborn=[];
  for(const z of s.animals){
   const access=s.exposure!=="fast"&&(s.exposure!=="refeed"||s.tick>56),density=access?s.food[0]/1000/base.geometry(s.habitat):0;
   const r=base.rate({habitat:s.habitat,guild:s.guild,massMg:z.body[0]/1000,tempC:s.tempC,densityMg:density,doMgL:s.oxygen===null?6:s.oxygen/300000000}),need=Math.ceil(r.maintenanceUgDay/8),limit=cap(z.body),room=limit.map((v,k)=>v-z.reserve[k]+(k===0?need:0));
   const c=Math.min(s.food[0],Math.floor(r.grossUgDay/8),Math.ceil(room[0]/r.eff)),v=s.food[0]?s.food.map((x,k)=>k===0?c:Math.floor(x*c/s.food[0])):zero(),take=v.map((x,k)=>Math.min(room[k],Math.floor(x*r.eff))),waste=sub(v,take);
   s.food=sub(s.food,v);z.reserve=add(z.reserve,take);s.detritus=add(s.detritus,waste);record("assim",take);record("waste",waste);
   const paid=Math.min(need,z.reserve[0],oCap());resp(z,paid,"maint");s.demand+=need;s.paid+=paid;s.unpaid+=need-paid;
   if(paid<need){s.detritus=add(add(s.detritus,z.body),z.reserve);record("deadBody",z.body);record("deadReserve",z.reserve);s.deaths++;if(s.firstDeath===null)s.firstDeath=s.tick;continue}
   if(s.mode==="life"&&s.tick%8===0){
    const retention=Math.ceil(z.body[0]/4),pack=Math.max(0,Math.min(Math.floor(z.body[0]*.02/100),Math.floor((bodyRef*1.5-z.body[0])/100),Math.floor((z.reserve[0]-retention)/135),Math.floor(z.reserve[1]/15),Math.floor(z.reserve[2]/3),Math.floor(oCap()/10)));
    // 100 structure + 10 overhead + 25 added retention per packet.
    if(pack){const v=quota(pack*100);resp(z,pack*10,"growthHeat");z.reserve=sub(z.reserve,v);z.body=add(z.body,v);record("growth",v)}
    const body=quota(bodyRef/5),reserve=quota(bodyRef/50),cost=body[0]/10,total=add(body,reserve);
    if(z.body[0]>=bodyRef*1.5&&s.tick-z.born>=112&&s.tick-z.lastBirth>=112&&z.reserve[0]>=total[0]+cost+Math.ceil(z.body[0]/4)&&z.reserve[1]>=total[1]&&z.reserve[2]>=total[2]&&oCap()>=cost){
     check(s.nextId<=Number.MAX_SAFE_INTEGER&&living.length+newborn.length+s.animals.length<=20000,"POPULATION_GUARD");resp(z,cost,"birthHeat");z.reserve=sub(z.reserve,total);record("birthBody",body);record("birthReserve",reserve);z.lastBirth=s.tick;newborn.push({id:s.nextId++,born:s.tick,lastBirth:s.tick,body,reserve});s.births++;if(s.firstBirth===null)s.firstBirth=s.tick;
    }
   }
   living.push(z)
  }
  s.animals=living.concat(newborn);validate(s);return s
 }
 function metrics(s){const a=ref(s),stocks=aggregate(s),ratios=s.animals.map(z=>z.reserve[0]/z.body[0]),mature=s.animals.filter(z=>z.body[0]>=a.stocks[1][0]*1.5&&s.tick-z.born>=112).length;return {day:s.tick/8,count:s.animals.length,births:s.births,deaths:s.deaths,mature,firstBirth:s.firstBirth===null?null:s.firstBirth/8,firstDeath:s.firstDeath===null?null:s.firstDeath/8,foodMg:s.food[0]/1000,bodyMg:stocks[1][0]/1000,reserveMg:stocks[2][0]/1000,maxReserveRatio:Math.max(0,...ratios),storedJ:energy(stocks)/1000,heatJ:s.heat/1000,initialJ:energy(a.stocks)/1000,maintenanceJ:s.paid*EJ/1000,unpaidJ:s.unpaid*EJ/1000,growthMg:s.flows.growth[0]/1000,birthBodyMg:s.flows.birthBody[0]/1000,growthCostJ:s.flows.growthHeat[0]*EJ/1000,birthCostJ:s.flows.birthHeat[0]*EJ/1000,oxygenMgL:s.oxygen===null?null:s.oxygen/300000000}}
 return {V,H,G,T,X,M,TICKS,init,validate,step,metrics,aggregate};
}
export const model=makeLife(base);
