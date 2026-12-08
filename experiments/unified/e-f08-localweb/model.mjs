import {model as base} from '../e-f08-bioenergy/model.mjs';
import {models as previous} from '../e-f08-consumer/model.mjs';
function makeWeb(base,old){
 const V="F08-localweb-034",H=old.H,C=old.C,ticks=720,S=1000000,E=46,Q=[100,15,3],REF=[100000,500000],zero=()=>[0,0,0],arr=(n,f)=>Array.from({length:n},(_,i)=>f(i)),sum=a=>a.reduce((x,y)=>x+y,0),int=x=>Number.isSafeInteger(x)&&x>=0,vec=v=>Array.isArray(v)&&v.length===3&&v.every(int),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),clone=x=>JSON.parse(JSON.stringify(x)),check=(x,m)=>{if(!x)throw Error(m)},add=(a,b)=>a.map((x,k)=>x+b[k]),sub=(a,b)=>a.map((x,k)=>x-b[k]),quota=c=>Q.map(x=>x*c/100),cap=v=>v.map(x=>Math.floor(x/2)),part=(v,f)=>v.map(x=>Math.floor(x*f)),byC=(v,c)=>v[0]===0?zero():v.map((x,k)=>k===0?c:Number(BigInt(x)*BigInt(c)/BigInt(v[0])));
 const edges={fixation:[3,0],producerTurn:[0,2],dormancy:[0,8],germination:[8,0],dormantDecay:[8,2],herbIntake:[0,4],herbWaste:[0,2],predBody:[6,5],predReserve:[4,5],predBodyWaste:[6,2],predReserveWaste:[4,2],herbMaint:[4,3],predMaint:[5,3],herbGrowth:[4,6],predGrowth:[5,7],herbGrowthHeat:[4,3],predGrowthHeat:[5,3],herbBirth:[4,6],predBirth:[5,7],herbBirthHeat:[4,3],predBirthHeat:[5,3],herbDeathBody:[6,2],predDeathBody:[7,2],herbDeathReserve:[4,2],predDeathReserve:[5,2],decompIntake:[2,1],decompResp:[1,3],decompTurn:[1,2],mineralization:[2,3]};
 const fields=Object.keys(edges),spec=(h,c)=>{const o=old.spec(h,c);return {...o,s:o.s.map(v=>v.map(x=>x*1000)),oxygen:o.oxygen===null?null:o.oxygen*1000}},org=s=>sum(s.filter((_,i)=>i!==3).map(v=>v[0]))*E,totals=s=>arr(3,k=>sum(s.s.map(v=>v[k])));
 function init(h="land",c="baseline"){
  const a=spec(h,c),animals=[[],[]];let id=1;for(let g=0;g<2;g++)for(let j=0;j<a.count[g];j++){const reserve=a.s[4+g].map(x=>Math.floor(x/a.count[g])+(j<x%a.count[g]?1:0));animals[g].push({id:id++,born:0,lastBirth:0,body:quota(REF[g]),reserve,credit:0,dayIn:0,dayNeed:0})}
  const s={version:V,habitat:h,scenario:c,tick:0,s:a.s,animals,nextId:id,events:{birth:[0,0],death:[0,0],predated:0},flows:Object.fromEntries(fields.map(k=>[k,zero()])),birthReserve:[zero(),zero()],encounter:{accrued:0,discarded:0},maintenance:{demand:[0,0],paid:[0,0],unpaid:[0,0]},oxygen:a.oxygen,oxygenLedger:{photo:0,resp:0,airIn:0,airOut:0},photoEnergy:0,heat:0};validate(s);return s
 }
 function validate(s){
  check(s&&s.version===V&&H.includes(s.habitat)&&C.includes(s.scenario)&&int(s.tick)&&s.tick<=ticks,"SCHEMA");const a=spec(s.habitat,s.scenario);
  check(Array.isArray(s.s)&&s.s.length===9&&s.s.every(vec)&&Array.isArray(s.animals)&&s.animals.length===2&&s.animals.every(Array.isArray)&&s.animals[0].length+s.animals[1].length<=20000,"STOCK");
  const ev=s.events,f=s.flows,e=s.encounter,o=s.oxygenLedger,m=s.maintenance;
  check(ev&&[ev.birth,ev.death,m.demand,m.paid,m.unpaid].every(v=>Array.isArray(v)&&v.length===2&&v.every(int))&&[ev.predated,s.nextId,e.accrued,e.discarded,s.photoEnergy,s.heat].every(int),"EVENTS");
  check(f&&eq(Object.keys(f),fields)&&fields.every(k=>vec(f[k]))&&Array.isArray(s.birthReserve)&&s.birthReserve.length===2&&s.birthReserve.every(vec)&&o&&eq(Object.keys(o),["photo","resp","airIn","airOut"])&&Object.values(o).every(int),"FLOW");
  const ids=new Set();let credit=0;
  for(let g=0;g<2;g++){const name=g?"pred":"herb",b=zero(),r=zero();let last=0;
   for(const z of s.animals[g]){check([z.id,z.born,z.lastBirth,z.credit,z.dayIn,z.dayNeed].every(int)&&z.id>last&&z.id<s.nextId&&!ids.has(z.id)&&z.born<=s.tick&&z.lastBirth>=z.born&&z.lastBirth<=s.tick&&z.credit<S&&(g||!z.credit)&&vec(z.body)&&vec(z.reserve),"ANIMAL");last=z.id;ids.add(z.id);
    check(z.body[0]>=REF[g]/5&&z.body[0]<=REF[g]*1.5&&z.body[0]%100===0&&eq(z.body,quota(z.body[0]))&&z.reserve.every((x,k)=>x<=cap(z.body)[k]),"CAP");
    if(z.born===0)check(z.body[0]>=REF[g],"INITIAL_BODY");if(z.lastBirth!==z.born)check(z.lastBirth-z.born>=112&&z.lastBirth%8===0&&z.body[0]===REF[g]*1.5,"MATURITY");if(s.tick%8===0)check(z.dayIn===0&&z.dayNeed===0,"DAILY_RESET");
    for(let k=0;k<3;k++){b[k]+=z.body[k];r[k]+=z.reserve[k]}credit+=z.credit
   }
   check(eq(b,s.s[6+g])&&eq(r,s.s[4+g]),"ANIMAL_AGGREGATE");check(s.animals[g].length===a.count[g]+ev.birth[g]-ev.death[g]-(g?0:ev.predated),"COUNT");
   check(eq(f[name+"Birth"],quota(REF[g]/5).map(x=>x*ev.birth[g]))&&eq(s.birthReserve[g],quota(REF[g]/50).map(x=>x*ev.birth[g])),"BIRTH");
   check(eq(f[name+"Growth"],quota(f[name+"Growth"][0]))&&eq(f[name+"GrowthHeat"],[f[name+"Growth"][0]/10,0,0])&&eq(f[name+"BirthHeat"],[f[name+"Birth"][0]/10,0,0]),"COST");
   check(eq(f[name+"Maint"],[m.paid[g],0,0])&&m.demand[g]===m.paid[g]+m.unpaid[g]&&m.unpaid[g]>=ev.death[g],"MAINT");
  }
  check(s.nextId===1+sum(a.count)+sum(ev.birth)&&e.accrued===ev.predated*S+e.discarded+credit&&(!s.animals[0].length?credit===0:true),"ENCOUNTER");
  const net=clone(a.s);for(const k of fields){const [i,j]=edges[k];net[i]=sub(net[i],f[k]);net[j]=add(net[j],f[k])}
  check(eq(net,s.s),"REACTION_LEDGER");check(eq(totals(s),arr(3,k=>sum(a.s.map(v=>v[k])))),"CNP");
  const resp=sum(["herbMaint","predMaint","herbGrowthHeat","predGrowthHeat","herbBirthHeat","predBirthHeat","decompResp"].map(k=>f[k][0]));check(f.decompResp[1]===0&&f.decompResp[2]===0&&f.mineralization[0]===0,"STOICH");
  check(s.photoEnergy===f.fixation[0]*E&&s.heat===resp*E&&org(s.s)+s.heat===org(a.s)+s.photoEnergy,"ENERGY");
  if(s.habitat==="land")check(s.oxygen===null&&Object.values(o).every(x=>x===0),"LAND_O2");else check(int(s.oxygen)&&s.oxygen===a.oxygen+o.photo-o.resp+o.airIn-o.airOut&&o.photo===8*f.fixation[0]&&o.resp===8*resp&&(a.reaerate||o.airIn+o.airOut===0),"O2");
  if(!s.tick)check(fields.every(k=>f[k].every(x=>!x))&&sum(ev.birth)+sum(ev.death)+ev.predated+e.accrued+e.discarded+credit+sum(m.demand)+s.heat+s.photoEnergy===0,"ZERO");
  return true
 }
 function step(input){
  validate(input);check(input.tick<ticks,"TIME_END");const s=clone(input),a=spec(s.habitat,s.scenario),coast=s.habitat==="coast",env=coast?Math.max(0,1-Math.abs(a.salinity-30)/20):a.moisture;s.tick++;
  const transfer=(key,v)=>{const [i,j]=edges[key];check(vec(v)&&v.every((x,k)=>x<=s.s[i][k]),"DONOR_"+key);s.s[i]=sub(s.s[i],v);s.s[j]=add(s.s[j],v);s.flows[key]=add(s.flows[key],v)};
  const oCap=()=>coast?Math.floor(s.oxygen/8):Number.MAX_SAFE_INTEGER;
  const resp=(key,c,z)=>{check(int(c)&&c<=oCap(),"RESP");const v=[c,0,0];if(z){check(c<=z.reserve[0],"RESERVE");z.reserve=sub(z.reserve,v)}transfer(key,v);s.heat+=c*E;if(coast){s.oxygen-=8*c;s.oxygenLedger.resp+=8*c}};
  const daylight=s.scenario!=="dark"&&((s.tick-1)%8>=2&&(s.tick-1)%8<=5);
  if(daylight){transfer("dormancy",part(s.s[0],.01));const gate=Math.min(1,s.s[3][1]/1500000,s.s[3][2]/300000);transfer("germination",part(s.s[8],.02*env*gate))}
  transfer("dormantDecay",part(s.s[8],.001));
  if(daylight){const q=[100000,15000,3000],pack=Math.min(Math.floor(s.s[0][0]*.06*env/q[0]),...q.map((x,k)=>Math.floor(s.s[3][k]/x))),v=q.map(x=>x*pack);transfer("fixation",v);s.photoEnergy+=v[0]*E;if(coast){s.oxygen+=8*v[0];s.oxygenLedger.photo+=8*v[0]}}
  transfer("producerTurn",part(s.s[0],.006));
  const rate=(g,z,density)=>base.rate({habitat:s.habitat,guild:g?"pred":"herb",massMg:z.body[0]/1000,tempC:20,densityMg:density,doMgL:coast?s.oxygen/300000000:6});
  const gross=(r)=>Math.floor(r.grossUgDay/8*(coast?env:env/.65)),need=r=>Math.ceil(r.maintenanceUgDay/8),room=(z,n)=>cap(z.body).map((x,k)=>x-z.reserve[k]+(k===0?n:0));
  for(const z of s.animals[0]){const r=rate(0,z,s.s[0][0]/1000/base.geometry(s.habitat)),n=need(r),lim=room(z,n),c=Math.min(s.s[0][0],gross(r),Math.ceil(lim[0]/r.eff)),v=byC(s.s[0],c),take=v.map((x,k)=>Math.min(lim[k],Math.floor(x*r.eff)));transfer("herbIntake",take);transfer("herbWaste",sub(v,take));z.reserve=add(z.reserve,take);z.dayIn+=take[0]}
  // Whole prey; deterministic ascending identity, current live donor stocks only.
  let head=0;
  for(const z of s.animals[1]){
   const remaining=s.animals[0].length-head,liveC=s.s[6][0]+s.s[4][0],r=rate(1,z,liveC/1000/base.geometry(s.habitat)),n=need(r),lim=room(z,n);
   if(!remaining){s.encounter.discarded+=z.credit;z.credit=0;continue}
   const desired=Math.min(gross(r),Math.ceil(lim[0]/r.eff)),accrue=Math.floor(desired/(liveC/remaining)*S);s.encounter.accrued+=accrue;const t=z.credit+accrue;let whole=Math.floor(t/S);z.credit=t%S;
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
       check(s.animals[0].length+s.animals[1].length+newborn.length<20000,"POPULATION_GUARD");resp(name+"BirthHeat",cost,z);transfer(name+"Birth",body);z.reserve=sub(z.reserve,total);z.lastBirth=s.tick;s.birthReserve[g]=add(s.birthReserve[g],reserve);newborn.push({id:s.nextId++,born:s.tick,lastBirth:s.tick,body,reserve,credit:0,dayIn:0,dayNeed:0});s.events.birth[g]++
      }
     }
     z.dayIn=0;z.dayNeed=0
    }
    living.push(z)
   }
   s.animals[g]=living.concat(newborn)
  }
  if(!s.animals[0].length)for(const z of s.animals[1]){s.encounter.discarded+=z.credit;z.credit=0}
  const dC=Math.min(s.s[2][0],Math.floor(s.s[1][0]*.08*env),Math.floor(s.s[2][0]*.03*env),Math.floor(oCap()*2));
  if(dC){transfer("decompIntake",byC(s.s[2],dC));resp("decompResp",Math.floor(dC/2))}
  transfer("decompTurn",part(s.s[1],.012));transfer("mineralization",[0,Math.floor(s.s[2][1]*.002*env),Math.floor(s.s[2][2]*.002*env)]);
  if(coast&&a.reaerate){const flux=Math.trunc((2100000000-s.oxygen)*.25);s.oxygen+=flux;s.oxygenLedger[flux>=0?"airIn":"airOut"]+=Math.abs(flux)}
  validate(s);return s
 }
 function metrics(s){return {day:s.tick/8,herb:s.animals[0].length,pred:s.animals[1].length,producerC:s.s[0][0]/1e9,dormantC:s.s[8][0]/1e9,decomposerC:s.s[1][0]/1e9,detritusC:s.s[2][0]/1e9,inorganicC:s.s[3][0]/1e9,herbBodyC:s.s[6][0]/1e9,predBodyC:s.s[7][0]/1e9,totalCNP:totals(s).map(x=>x/1e9),oxygenMgL:s.oxygen===null?null:s.oxygen/300000000,events:clone(s.events),maxReserveRatio:Math.max(0,...s.animals.flat().map(z=>z.reserve[0]/z.body[0])),energyJ:org(s.s)/1000,heatJ:s.heat/1000,photoJ:s.photoEnergy/1000,maintenance:clone(s.maintenance),encounter:{...s.encounter,credit:sum(s.animals[1].map(z=>z.credit))}}}
 return {V,H,C,ticks,spec,init,validate,step,metrics,totals,edges};
}
export const model=makeWeb(base,previous[3]);
