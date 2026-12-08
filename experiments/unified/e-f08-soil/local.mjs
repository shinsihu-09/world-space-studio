import {model as base} from '../e-f08-bioenergy/model.mjs';
import {models as previous} from '../e-f08-consumer/model.mjs';
import {model as boundary} from '../e-f08-boundary/model.mjs';
// Freshwater adapter: same synthetic stocks, explicit freshwater DO and zero salinity.
function freshInputs(base,old){
 return [{...base,rate:p=>base.rate({...p,habitat:p.habitat==="fresh"?"coast":p.habitat}),geometry:h=>base.geometry(h==="fresh"?"coast":h)},
 {...old,H:[...old.H,"fresh"],spec:(h,c)=>{if(h!=="fresh")return old.spec(h,c);const o=old.spec("coast",c);return {...o,salinity:0,oxygen:c==="contrast"?3000:c==="stress"?150000:2400000,reaerate:c!=="contrast"}}}];
}
function makePatch(base,old,boundary,idx,refuge){
 const V="F08-freshweb-036-local",H=old.H,C=old.C,ticks=720,S=1000000,E=46,Q=[100,15,3],REF=[100000,500000],zero=()=>[0,0,0],arr=(n,f)=>Array.from({length:n},(_,i)=>f(i)),sum=a=>a.reduce((x,y)=>x+y,0),int=x=>Number.isSafeInteger(x)&&x>=0,vec=v=>Array.isArray(v)&&v.length===3&&v.every(int),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),clone=x=>JSON.parse(JSON.stringify(x)),check=(x,m)=>{if(!x)throw Error(m)},add=(a,b)=>a.map((x,k)=>x+b[k]),sub=(a,b)=>a.map((x,k)=>x-b[k]),quota=c=>Q.map(x=>x*c/100),cap=v=>v.map(x=>Math.floor(x/2)),part=(v,f)=>v.map(x=>Math.floor(x*f)),byC=(v,c)=>v[0]===0?zero():v.map((x,k)=>k===0?c:Number(BigInt(x)*BigInt(c)/BigInt(v[0])));
 const edges={fixation:[3,0],producerTurn:[0,2],dormancy:[0,8],germination:[8,0],dormantDecay:[8,2],herbIntake:[0,4],herbWaste:[0,2],predBody:[6,5],predReserve:[4,5],predBodyWaste:[6,2],predReserveWaste:[4,2],herbMaint:[4,3],predMaint:[5,3],herbGrowth:[4,6],predGrowth:[5,7],herbGrowthHeat:[4,3],predGrowthHeat:[5,3],herbBirth:[4,6],predBirth:[5,7],herbBirthHeat:[4,3],predBirthHeat:[5,3],herbDeathBody:[6,2],predDeathBody:[7,2],herbDeathReserve:[4,2],predDeathReserve:[5,2],decompIntake:[2,1],decompResp:[1,3],decompTurn:[1,2],mineralization:[2,3]};
 const pair=h=>h==="land"?[0,1]:h==="fresh"?[2,3]:[4,5],size=i=>boundary.nodes[i].areaM2??boundary.nodes[i].volumeM3,frac=h=>size(pair(h)[idx])/(size(pair(h)[0])+size(pair(h)[1])),geometry=h=>base.geometry(h)*frac(h),split=(x,h)=>{const first=Math.floor(x*size(pair(h)[0])/(size(pair(h)[0])+size(pair(h)[1])));return idx===0?first:x-first},signed=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isSafeInteger);
 const fields=Object.keys(edges),spec=(h,c)=>{const o=old.spec(h,c),first=o.count.map(n=>Math.floor(n*size(pair(h)[0])/(size(pair(h)[0])+size(pair(h)[1])))),count=o.count.map((n,g)=>idx===0?first[g]:n-first[g]),s=o.s.map((v,k)=>v.map(x=>{x*=1000;if(k<4||k===8)return split(x,h);const g=(k-4)%2,n=o.count[g],f=n?Math.floor(x*first[g]/n):0;return idx===0?f:x-f}));return {...o,count,s,oxygen:o.oxygen===null?null:split(o.oxygen*1000,h)}},org=s=>sum(s.filter((_,i)=>i!==3).map(v=>v[0]))*E,totals=s=>arr(3,k=>sum(s.s.map(v=>v[k])));
 function init(h="land",c="baseline"){
  const a=spec(h,c),animals=[[],[]];let id=1;for(let g=0;g<2;g++)for(let j=0;j<a.count[g];j++){const reserve=a.s[4+g].map(x=>Math.floor(x/a.count[g])+(j<x%a.count[g]?1:0));animals[g].push({id:(id++)*2+idx,born:0,lastBirth:0,body:quota(REF[g]),reserve,credit:0,dayIn:0,dayNeed:0})}
  const s={version:V,patch:idx,refuge,migration:{stock:arr(9,zero),count:[0,0],credit:0,oxygen:0},habitat:h,scenario:c,tick:0,s:a.s,animals,nextId:id,events:{birth:[0,0],death:[0,0],predated:0},flows:Object.fromEntries(fields.map(k=>[k,zero()])),birthReserve:[zero(),zero()],encounter:{accrued:0,discarded:0},maintenance:{demand:[0,0],paid:[0,0],unpaid:[0,0]},oxygen:a.oxygen,oxygenLedger:{photo:0,resp:0,airIn:0,airOut:0},photoEnergy:0,heat:0};validate(s);return s
 }
 function validate(s){
  check(s&&s.version===V&&s.patch===idx&&s.refuge===refuge&&H.includes(s.habitat)&&C.includes(s.scenario)&&int(s.tick)&&s.tick<=ticks,"SCHEMA");const a=spec(s.habitat,s.scenario);
  check(Array.isArray(s.s)&&s.s.length===9&&s.s.every(vec)&&Array.isArray(s.animals)&&s.animals.length===2&&s.animals.every(Array.isArray)&&s.animals[0].length+s.animals[1].length<=20000,"STOCK");
  const ev=s.events,f=s.flows,e=s.encounter,o=s.oxygenLedger,m=s.maintenance,mi=s.migration;check(mi&&Array.isArray(mi.stock)&&mi.stock.length===9&&mi.stock.every(signed)&&Array.isArray(mi.count)&&mi.count.length===2&&mi.count.every(Number.isSafeInteger)&&Number.isSafeInteger(mi.credit)&&Number.isSafeInteger(mi.oxygen),"MIGRATION");
  check(ev&&[ev.birth,ev.death,m.demand,m.paid,m.unpaid].every(v=>Array.isArray(v)&&v.length===2&&v.every(int))&&[ev.predated,s.nextId,e.accrued,e.discarded,s.photoEnergy,s.heat].every(int),"EVENTS");
  check(f&&eq(Object.keys(f),fields)&&fields.every(k=>vec(f[k]))&&Array.isArray(s.birthReserve)&&s.birthReserve.length===2&&s.birthReserve.every(vec)&&o&&eq(Object.keys(o),["photo","resp","airIn","airOut"])&&Object.values(o).every(int),"FLOW");
  const ids=new Set();let credit=0;
  for(let g=0;g<2;g++){const name=g?"pred":"herb",b=zero(),r=zero();let last=0;
   for(const z of s.animals[g]){check([z.id,z.born,z.lastBirth,z.credit,z.dayIn,z.dayNeed].every(int)&&z.id>last&&z.id>=2&&(z.id%2!==idx||Math.floor(z.id/2)<s.nextId)&&!ids.has(z.id)&&z.born<=s.tick&&z.lastBirth>=z.born&&z.lastBirth<=s.tick&&z.credit<S&&(g||!z.credit)&&vec(z.body)&&vec(z.reserve),"ANIMAL");last=z.id;ids.add(z.id);
    check(z.body[0]>=REF[g]/5&&z.body[0]<=REF[g]*1.5&&z.body[0]%100===0&&eq(z.body,quota(z.body[0]))&&z.reserve.every((x,k)=>x<=cap(z.body)[k]),"CAP");
    if(z.born===0)check(z.body[0]>=REF[g],"INITIAL_BODY");if(z.lastBirth!==z.born)check(z.lastBirth-z.born>=112&&z.lastBirth%8===0&&z.body[0]===REF[g]*1.5,"MATURITY");if(s.tick%8===0)check(z.dayIn===0&&z.dayNeed===0,"DAILY_RESET");
    for(let k=0;k<3;k++){b[k]+=z.body[k];r[k]+=z.reserve[k]}credit+=z.credit
   }
   check(eq(b,s.s[6+g])&&eq(r,s.s[4+g]),"ANIMAL_AGGREGATE");check(s.animals[g].length===a.count[g]+ev.birth[g]-ev.death[g]-(g?0:ev.predated)+mi.count[g],"COUNT");
   check(eq(f[name+"Birth"],quota(REF[g]/5).map(x=>x*ev.birth[g]))&&eq(s.birthReserve[g],quota(REF[g]/50).map(x=>x*ev.birth[g])),"BIRTH");
   check(eq(f[name+"Growth"],quota(f[name+"Growth"][0]))&&eq(f[name+"GrowthHeat"],[f[name+"Growth"][0]/10,0,0])&&eq(f[name+"BirthHeat"],[f[name+"Birth"][0]/10,0,0]),"COST");
   check(eq(f[name+"Maint"],[m.paid[g],0,0])&&m.demand[g]===m.paid[g]+m.unpaid[g]&&m.unpaid[g]>=ev.death[g],"MAINT");
  }
  check(s.nextId===1+sum(a.count)+sum(ev.birth)&&e.accrued+mi.credit===ev.predated*S+e.discarded+credit&&(!s.animals[0].length?credit===0:true),"ENCOUNTER");
  const net=a.s.map((v,i)=>add(v,mi.stock[i]));for(const k of fields){const [i,j]=edges[k];net[i]=sub(net[i],f[k]);net[j]=add(net[j],f[k])}
  check(eq(net,s.s),"REACTION_LEDGER");check(eq(totals(s),arr(3,k=>sum(a.s.map(v=>v[k]))+sum(mi.stock.map(v=>v[k])))),"CNP");
  const resp=sum(["herbMaint","predMaint","herbGrowthHeat","predGrowthHeat","herbBirthHeat","predBirthHeat","decompResp"].map(k=>f[k][0]));check(f.decompResp[1]===0&&f.decompResp[2]===0&&f.mineralization[0]===0,"STOICH");
  check(s.photoEnergy===f.fixation[0]*E&&s.heat===resp*E&&org(s.s)+s.heat===org(a.s)+org(mi.stock)+s.photoEnergy,"ENERGY");
  if(s.habitat==="land")check(s.oxygen===null&&Object.values(o).every(x=>x===0),"LAND_O2");else check(int(s.oxygen)&&s.oxygen===a.oxygen+mi.oxygen+o.photo-o.resp+o.airIn-o.airOut&&o.photo===8*f.fixation[0]&&o.resp===8*resp&&(a.reaerate||o.airIn+o.airOut===0),"O2");
  if(!s.tick)check(mi.stock.flat().every(x=>!x)&&mi.count.every(x=>!x)&&!mi.credit&&!mi.oxygen&&fields.every(k=>f[k].every(x=>!x))&&sum(ev.birth)+sum(ev.death)+ev.predated+e.accrued+e.discarded+credit+sum(m.demand)+s.heat+s.photoEnergy===0,"ZERO");
  return true
 }
 function step(input,forcing=null){
  check(forcing===null||(Number.isFinite(forcing.tempC)&&forcing.tempC>=10&&forcing.tempC<=30&&Number.isFinite(forcing.light)&&forcing.light>=0&&forcing.light<=1),"WEATHER_INPUT");
  check(forcing===null||(forcing.moisture===undefined&&forcing.soilTempC===undefined)||(input.habitat==="land"&&Number.isFinite(forcing.moisture)&&forcing.moisture>=0&&forcing.moisture<=1&&Number.isFinite(forcing.soilTempC)&&forcing.soilTempC>=10&&forcing.soilTempC<=30),"SOIL_INPUT");
  validate(input);check(input.tick<ticks,"TIME_END");const s=clone(input),a=spec(s.habitat,s.scenario),coast=s.habitat!=="land",env=s.habitat==="fresh"?1:coast?Math.max(0,1-Math.abs(a.salinity-30)/20):(forcing?.moisture??a.moisture);s.tick++;
  const transfer=(key,v)=>{const [i,j]=edges[key];check(vec(v)&&v.every((x,k)=>x<=s.s[i][k]),"DONOR_"+key);s.s[i]=sub(s.s[i],v);s.s[j]=add(s.s[j],v);s.flows[key]=add(s.flows[key],v)};
  const oCap=()=>coast?Math.floor(s.oxygen/8):Number.MAX_SAFE_INTEGER;
  const resp=(key,c,z)=>{check(int(c)&&c<=oCap(),"RESP");const v=[c,0,0];if(z){check(c<=z.reserve[0],"RESERVE");z.reserve=sub(z.reserve,v)}transfer(key,v);s.heat+=c*E;if(coast){s.oxygen-=8*c;s.oxygenLedger.resp+=8*c}};
  const light=s.scenario==="dark"?0:forcing===null?(((s.tick-1)%8>=2&&(s.tick-1)%8<=5)?1:0):forcing.light,daylight=light>0;
  if(daylight){transfer("dormancy",part(s.s[0],.01));const gate=Math.min(1,s.s[3][1]/(1500000*frac(s.habitat)),s.s[3][2]/(300000*frac(s.habitat)));transfer("germination",part(s.s[8],.02*env*gate))}
  transfer("dormantDecay",part(s.s[8],.001));
  if(daylight){const q=[100000,15000,3000],pack=Math.min(Math.floor(s.s[0][0]*.06*env*light/q[0]),...q.map((x,k)=>Math.floor(s.s[3][k]/x))),v=q.map(x=>x*pack);transfer("fixation",v);s.photoEnergy+=v[0]*E;if(coast){s.oxygen+=8*v[0];s.oxygenLedger.photo+=8*v[0]}}
  transfer("producerTurn",part(s.s[0],.006));
  const rate=(g,z,density)=>base.rate({habitat:s.habitat,guild:g?"pred":"herb",massMg:z.body[0]/1000,tempC:forcing===null?20:forcing.tempC,densityMg:density,doMgL:coast?s.oxygen/(3000000*geometry(s.habitat)):6});
  const gross=(r)=>Math.floor(r.grossUgDay/8*(coast?env:env/.65)),need=r=>Math.ceil(r.maintenanceUgDay/8),room=(z,n)=>cap(z.body).map((x,k)=>x-z.reserve[k]+(k===0?n:0));
  for(const z of s.animals[0]){const r=rate(0,z,s.s[0][0]/1000/geometry(s.habitat)),n=need(r),lim=room(z,n),c=Math.min(s.s[0][0],gross(r),Math.ceil(lim[0]/r.eff)),v=byC(s.s[0],c),take=v.map((x,k)=>Math.min(lim[k],Math.floor(x*r.eff)));transfer("herbIntake",take);transfer("herbWaste",sub(v,take));z.reserve=add(z.reserve,take);z.dayIn+=take[0]}
  // Whole prey; deterministic ascending identity, current live donor stocks only.
  let head=0;
  for(const z of s.animals[1]){
   const remaining=s.animals[0].length-head,liveC=s.s[6][0]+s.s[4][0],r=rate(1,z,liveC/1000/geometry(s.habitat)),n=need(r),lim=room(z,n);
   if(!remaining){s.encounter.discarded+=z.credit;z.credit=0;continue}
   const desired=Math.min(gross(r),Math.ceil(lim[0]/r.eff)),accrue=Math.floor(desired/(liveC/remaining)*S*(refuge?.25:1));s.encounter.accrued+=accrue;const t=z.credit+accrue;let whole=Math.floor(t/S);z.credit=t%S;
   while(whole&&head<s.animals[0].length&&lim[0]>0){const victim=s.animals[0][head++];whole--;s.events.predated++;
    for(const [v,k,w] of [[victim.body,"predBody","predBodyWaste"],[victim.reserve,"predReserve","predReserveWaste"]]){const take=v.map((x,i)=>Math.min(lim[i],Math.floor(x*r.eff)));transfer(k,take);transfer(w,sub(v,take));z.reserve=add(z.reserve,take);z.dayIn+=take[0];for(let i=0;i<3;i++)lim[i]-=take[i]}
   }
   s.encounter.discarded+=whole*S
  }
  if(head)s.animals[0]=s.animals[0].slice(head);
  for(let g=0;g<2;g++){
   const name=g?"pred":"herb",living=[],newborn=[];
   for(const z of s.animals[g]){
    const r=rate(g,z,0),n=need(r),paid=Math.min(n,z.reserve[0],oCap());resp(name+"Maint",paid,z);z.dayNeed+=n;s.maintenance.demand[g]+=n;s.maintenance.paid[g]+=paid;s.maintenance.unpaid[g]+=n-paid;
    if(paid<n){transfer(name+"DeathBody",z.body);transfer(name+"DeathReserve",z.reserve);s.events.death[g]++;s.encounter.discarded+=z.credit;continue}
    if(s.tick%8===0){
     if(z.dayIn>=z.dayNeed){
      const retention=Math.ceil(z.body[0]/4),pack=Math.max(0,Math.min(Math.floor(z.body[0]*.02/100),Math.floor((REF[g]*1.5-z.body[0])/100),Math.floor((z.reserve[0]-retention)/135),Math.floor(z.reserve[1]/15),Math.floor(z.reserve[2]/3),Math.floor(oCap()/10)));
      if(pack){const v=quota(pack*100);resp(name+"GrowthHeat",pack*10,z);transfer(name+"Growth",v);z.reserve=sub(z.reserve,v);z.body=add(z.body,v)}
      const body=quota(REF[g]/5),reserve=quota(REF[g]/50),cost=body[0]/10,total=add(body,reserve);
      if(z.body[0]===REF[g]*1.5&&s.tick-z.born>=112&&s.tick-z.lastBirth>=112&&z.reserve[0]>=total[0]+cost+Math.ceil(z.body[0]/4)&&z.reserve[1]>=total[1]&&z.reserve[2]>=total[2]&&oCap()>=cost){
       check(s.animals[0].length+s.animals[1].length+newborn.length<20000,"POPULATION_GUARD");resp(name+"BirthHeat",cost,z);transfer(name+"Birth",body);z.reserve=sub(z.reserve,total);z.lastBirth=s.tick;s.birthReserve[g]=add(s.birthReserve[g],reserve);newborn.push({id:(s.nextId++)*2+idx,born:s.tick,lastBirth:s.tick,body,reserve,credit:0,dayIn:0,dayNeed:0});s.events.birth[g]++
      }
     }
     z.dayIn=0;z.dayNeed=0
    }
    living.push(z)
   }
   s.animals[g]=living.concat(newborn).sort((a,b)=>a.id-b.id)
  }
  if(!s.animals[0].length)for(const z of s.animals[1]){s.encounter.discarded+=z.credit;z.credit=0}
  const decompEnv=env*(forcing?.soilTempC===undefined?1:base.rate({habitat:"land",guild:"herb",massMg:100,tempC:forcing.soilTempC,densityMg:0}).tempFactor);
  const dC=Math.min(s.s[2][0],Math.floor(s.s[1][0]*.08*decompEnv),Math.floor(s.s[2][0]*.03*decompEnv),Math.floor(oCap()*2));
  if(dC){transfer("decompIntake",byC(s.s[2],dC));resp("decompResp",Math.floor(dC/2))}
  transfer("decompTurn",part(s.s[1],.012));transfer("mineralization",[0,Math.floor(s.s[2][1]*.002*decompEnv),Math.floor(s.s[2][2]*.002*decompEnv)]);
  if(coast&&a.reaerate){const flux=Math.trunc(((s.habitat==="fresh"?27300000:21000000)*geometry(s.habitat)-s.oxygen)*.25);s.oxygen+=flux;s.oxygenLedger[flux>=0?"airIn":"airOut"]+=Math.abs(flux)}
  validate(s);return s
 }
 function metrics(s){return {day:s.tick/8,herb:s.animals[0].length,pred:s.animals[1].length,producerC:s.s[0][0]/1e9,dormantC:s.s[8][0]/1e9,decomposerC:s.s[1][0]/1e9,detritusC:s.s[2][0]/1e9,inorganicC:s.s[3][0]/1e9,herbBodyC:s.s[6][0]/1e9,predBodyC:s.s[7][0]/1e9,totalCNP:totals(s).map(x=>x/1e9),oxygenMgL:s.oxygen===null?null:s.oxygen/(3000000*geometry(s.habitat)),events:clone(s.events),maxReserveRatio:Math.max(0,...s.animals.flat().map(z=>z.reserve[0]/z.body[0])),energyJ:org(s.s)/1000,heatJ:s.heat/1000,photoJ:s.photoEnergy/1000,maintenance:clone(s.maintenance),encounter:{...s.encounter,credit:sum(s.animals[1].map(z=>z.credit))}}}
 return {V,H,C,ticks,spec,init,validate,step,metrics,totals,edges,geometry};
}

function makeSpatial(base,old,boundary,makePatch){
 const V="F08-freshweb-036",H=old.H,C=old.C,R=["closed","exchange","mobile","refuge"],ticks=720,S=1000000,E=46,zero=()=>[0,0,0],arr=(n,f)=>Array.from({length:n},(_,i)=>f(i)),mat=()=>arr(9,zero),int=x=>Number.isSafeInteger(x)&&x>=0,vec=v=>Array.isArray(v)&&v.length===3&&v.every(int),sum=a=>a.reduce((x,y)=>x+y,0),add=(a,b)=>a.map((x,k)=>x+b[k]),sub=(a,b)=>a.map((x,k)=>x-b[k]),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),check=(x,m)=>{if(!x)throw Error(m)},clone=x=>JSON.parse(JSON.stringify(x)),org=s=>sum(s.filter((_,i)=>i!==3).map(v=>v[0]))*E;
 const nodes=h=>h==="land"?[0,1]:h==="fresh"?[2,3]:[4,5],edges=h=>nodes(h).map((n,i)=>{const e=boundary.edges.find(e=>e.a===n&&e.b===nodes(h)[1-i]);check(e&&!e.boundary,"BOUNDARY_SOURCE");return {a:i,b:1-i,rate:e.rate,sourceEdge:e.id}}),models=R.map(r=>[makePatch(base,old,boundary,0,false),makePatch(base,old,boundary,1,r==="refuge")]),mods=r=>models[R.indexOf(r)],mob=r=>r==="mobile"||r==="refuge",empty=()=>({stock:mat(),count:[0,0],credit:0,oxygen:0,waterL:0,moveCredit:[0,0],moveAccrued:[0,0],moveDiscarded:[0,0]}),ppm=(x,p)=>Number(BigInt(x)*BigInt(p)/BigInt(S));
 const total=s=>arr(3,k=>sum(s.patches.map(p=>sum(p.s.map(v=>v[k])))));
 function init(h="land",c="baseline",r="closed"){
  check(H.includes(h)&&C.includes(c)&&R.includes(r),"OPTIONS");const s={version:V,habitat:h,scenario:c,regime:r,tick:0,patches:mods(r).map(m=>m.init(h,c)),flux:arr(2,empty)};validate(s);return s
 }
 function validate(s){
  check(s&&s.version===V&&H.includes(s.habitat)&&C.includes(s.scenario)&&R.includes(s.regime)&&int(s.tick)&&s.tick<=ticks&&Array.isArray(s.patches)&&s.patches.length===2&&Array.isArray(s.flux)&&s.flux.length===2,"SCHEMA");
  const mm=mods(s.regime),ee=edges(s.habitat),orig=old.spec(s.habitat,s.scenario),ids=new Set(),initial=mm.map(m=>sum(m.spec(s.habitat,s.scenario).count));
  for(const e of ee){const f=s.flux[e.a];check(f&&Array.isArray(f.stock)&&f.stock.length===9&&f.stock.every(vec)&&[f.count,f.moveCredit,f.moveAccrued,f.moveDiscarded].every(v=>Array.isArray(v)&&v.length===2&&v.every(int))&&int(f.credit)&&int(f.oxygen)&&int(f.waterL),"FLUX");
   for(let k=0;k<9;k++){if(k===0||k===1||k===8||s.regime==="closed"||(!mob(s.regime)&&k>=4)||!s.tick)check(f.stock[k].every(x=>!x),"FORBIDDEN_STOCK")}
   for(let g=0;g<2;g++){check(f.moveCredit[g]<S&&f.moveAccrued[g]===f.count[g]*S+f.moveCredit[g]+f.moveDiscarded[g],"MOVE_CREDIT");if(!mob(s.regime)||!s.tick)check(f.count[g]+f.moveCredit[g]+f.moveAccrued[g]+f.moveDiscarded[g]===0,"FORBIDDEN_MOVE");const b=f.stock[6+g],r=f.stock[4+g],ref=g?500000:100000;check(b[0]>=f.count[g]*ref/5&&b[0]<=f.count[g]*ref*1.5&&b[1]===b[0]*15/100&&b[2]===b[0]*3/100&&r.every((x,k)=>x<=b[k]/2),"MOVED_BODY")}
   check(f.credit<=f.count[1]*(S-1),"MOVED_ENCOUNTER");check(f.waterL===(s.habitat==="fresh"&&s.regime!=="closed"?360*s.tick:0),"WATER_LEDGER");if(!f.waterL)check(!f.oxygen,"FORBIDDEN_OXYGEN");
  }
  for(let i=0;i<2;i++){const p=s.patches[i],incoming=s.flux[1-i],out=s.flux[i];check(p.tick===s.tick&&p.habitat===s.habitat&&p.scenario===s.scenario,"PATCH_CLOCK");mm[i].validate(p);
   check(eq(p.migration.stock,incoming.stock.map((v,k)=>sub(v,out.stock[k])))&&eq(p.migration.count,sub(incoming.count,out.count))&&p.migration.credit===incoming.credit-out.credit&&p.migration.oxygen===incoming.oxygen-out.oxygen,"EDGE_RECONSTRUCTION");
   for(const z of p.animals.flat()){const origin=z.id%2,seq=Math.floor(z.id/2),n=initial[origin];check(!ids.has(z.id)&&seq>=1&&seq<s.patches[origin].nextId&&(z.born===0?seq<=n:seq>n),"GLOBAL_ID");ids.add(z.id)}
  }
  check(eq(total(s),arr(3,k=>sum(orig.s.map(v=>v[k]))*1000)),"GLOBAL_CNP");
  for(let g=0;g<2;g++)check(sum(s.patches.map(p=>p.animals[g].length))===orig.count[g]+sum(s.patches.map(p=>p.events.birth[g]-p.events.death[g]-(g?0:p.events.predated))),"GLOBAL_COUNT");
  check(sum(s.patches.map(p=>org(p.s)+p.heat-p.photoEnergy))===org(orig.s.map(v=>v.map(x=>x*1000))),"GLOBAL_ENERGY");
  check(sum(s.patches.map(p=>p.encounter.accrued))===sum(s.patches.map(p=>p.events.predated*S+p.encounter.discarded+sum(p.animals[1].map(z=>z.credit)))),"GLOBAL_ENCOUNTER");
  if(s.habitat!=="land")check(sum(s.patches.map(p=>p.oxygen))===orig.oxygen*1000+sum(s.patches.map(p=>p.oxygenLedger.photo-p.oxygenLedger.resp+p.oxygenLedger.airIn-p.oxygenLedger.airOut)),"GLOBAL_O2");return true
 }
 function reactions(s){return mods(s.regime).map((m,i)=>m.step(s.patches[i]))}
 function step(input){
  validate(input);check(input.tick<ticks,"TIME_END");const s=clone(input);s.tick++;s.patches=reactions(input);const ee=edges(s.habitat),mm=mods(s.regime),requests=ee.map(e=>{const from=s.patches[e.a],to=s.patches[e.b],f=s.flux[e.a],stock=mat(),selected=[[],[]];
   const waterL=s.habitat==="fresh"&&s.regime!=="closed"?Math.floor(Math.min(...ee.map(x=>mm[x.a].geometry(s.habitat)*1000*x.rate))/S):0;
   const volumeL=mm[e.a].geometry(s.habitat)*1000,waterQuota=(x,half=false)=>Number(BigInt(x)*BigInt(waterL)/BigInt(volumeL*(half?2:1)));
   if(s.regime!=="closed")for(const k of [2,3])stock[k]=from.s[k].map(x=>waterL?waterQuota(x,k===2):ppm(x,k===2?Math.floor(e.rate/2):e.rate));
   const oxygen=waterL?waterQuota(from.oxygen):0;
   for(let g=0;g<2;g++){const food=p=>g?p.s[6][0]+p.s[4][0]:p.s[0][0],n=from.animals[g].length,gradient=food(to)*mm[e.a].geometry(s.habitat)>food(from)*mm[e.b].geometry(s.habitat);
    if(mob(s.regime)&&gradient&&n){const a=n*(g?20000:30000),t=a+f.moveCredit[g],whole=Math.floor(t/S),count=Math.min(n,whole);f.moveAccrued[g]+=a;f.moveCredit[g]=t%S;f.moveDiscarded[g]+=(whole-count)*S;selected[g]=from.animals[g].slice(0,count)}
    else{f.moveDiscarded[g]+=f.moveCredit[g];f.moveCredit[g]=0}for(const z of selected[g]){stock[6+g]=add(stock[6+g],z.body);stock[4+g]=add(stock[4+g],z.reserve)}
   }
   check(stock.every((v,k)=>v.every((x,j)=>x<=from.s[k][j])),"DONOR");return {stock,selected,count:selected.map(x=>x.length),credit:sum(selected[1].map(z=>z.credit)),oxygen,waterL}
  });
  for(const e of ee){const q=requests[e.a],f=s.flux[e.a],from=s.patches[e.a],to=s.patches[e.b];for(let k=0;k<9;k++){from.s[k]=sub(from.s[k],q.stock[k]);to.s[k]=add(to.s[k],q.stock[k]);from.migration.stock[k]=sub(from.migration.stock[k],q.stock[k]);to.migration.stock[k]=add(to.migration.stock[k],q.stock[k]);f.stock[k]=add(f.stock[k],q.stock[k])}for(let g=0;g<2;g++){from.migration.count[g]-=q.count[g];to.migration.count[g]+=q.count[g];f.count[g]+=q.count[g]}from.migration.credit-=q.credit;to.migration.credit+=q.credit;f.credit+=q.credit;if(q.waterL){from.oxygen-=q.oxygen;to.oxygen+=q.oxygen;from.migration.oxygen-=q.oxygen;to.migration.oxygen+=q.oxygen;f.oxygen+=q.oxygen;f.waterL+=q.waterL}}
  for(let i=0;i<2;i++){const p=s.patches[i];for(let g=0;g<2;g++){const gone=new Set(requests[i].selected[g].map(z=>z.id));p.animals[g]=p.animals[g].filter(z=>!gone.has(z.id)).concat(requests[1-i].selected[g]).sort((a,b)=>a.id-b.id)}if(!p.animals[0].length)for(const z of p.animals[1]){p.encounter.discarded+=z.credit;z.credit=0}}
  validate(s);return s
 }
 function metrics(s){const p=s.patches.map((v,i)=>({...mods(s.regime)[i].metrics(v),id:boundary.nodes[nodes(s.habitat)[i]].id,geometry:mods(s.regime)[i].geometry(s.habitat),accessibility:s.regime==="refuge"&&i===1?.25:1})),sums=k=>sum(p.map(v=>v[k]));return {day:s.tick/8,herb:sums("herb"),pred:sums("pred"),producerC:sums("producerC"),dormantC:sums("dormantC"),decomposerC:sums("decomposerC"),detritusC:sums("detritusC"),totalCNP:total(s).map(x=>x/1e9),energyJ:sums("energyJ"),heatJ:sums("heatJ"),photoJ:sums("photoJ"),maxReserveRatio:Math.max(...p.map(v=>v.maxReserveRatio)),patches:p,moves:arr(2,g=>sum(s.flux.map(f=>f.count[g]))),fluxKg:sum(s.flux.map(f=>f.stock[2][0]+f.stock[3][0]))/1e9,births:arr(2,g=>sum(p.map(v=>v.events.birth[g]))),predated:sum(p.map(v=>v.events.predated)),waterExchangeM3:sum(s.flux.map(f=>f.waterL))/1000,oxygenExchangeMg:sum(s.flux.map(f=>f.oxygen))/3000,doTargetMgL:s.habitat==="fresh"?9.1:s.habitat==="coast"?7:null}}
 return {V,H,C,R,ticks,init,validate,step,metrics,reactions,edges,mods,total};
}
const [freshBase,freshOld]=freshInputs(base,previous[3]);
export const model=makeSpatial(freshBase,freshOld,boundary,makePatch);
