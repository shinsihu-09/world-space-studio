// Synthetic local land/coastal food-web reactions, isolated from transport.
export function makeConsumer(consumer=0){
 if(!Number.isInteger(consumer)||consumer<0||consumer>3)throw Error('CONSUMER_MASK');
 const recovery=3,SCALE=1000000;
 if(!Number.isInteger(recovery)||recovery<0||recovery>3)throw Error('RECOVERY_MASK');
 const mask=7;
 if(!Number.isInteger(mask)||mask<0||mask>7)throw Error('FACTOR_MASK');
 const V="F08-consumer-031",ticks=720,days=90,Q=[[100,15,3],[500,75,15]],P=["producer","decomposer","detritus","inorganic","herbReserve","predReserve","herbBody","predBody","dormant"],H=["land","coast"],C=["baseline","dark","stress","no-food","no-predator","low-N","low-P","contrast","dormant","sparse","pair"],VOL=100,area=1000;
 const check=(x,m)=>{if(!x)throw Error(m)},int=x=>Number.isSafeInteger(x)&&x>=0,arr=(n,f)=>Array.from({length:n},(_,i)=>f(i)),zero=()=>[0,0,0],clone=x=>JSON.parse(JSON.stringify(x)),sum=a=>a.reduce((a,b)=>a+b,0),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const fields=["fixation","herbIntake","predIntake","herbWaste","predWaste","herbResp","predResp","decompResp","decompIntake","mineralization","producerTurn","decompTurn","herbBirth","predBirth","herbDeath","predDeath","predatedBody","predatedReserve","dormancy","germination","dormantDecay"];
 const spec=(habitat,scenario)=>{
  check(H.includes(habitat)&&C.includes(scenario),"OPTIONS");
  const coast=habitat==="coast",s=arr(9,zero),count=[300,30];
  s[0]=scenario==="no-food"?zero():[1200000,180000,36000];s[1]=[150000,22500,4500];s[2]=[450000,67500,13500];s[3]=[2400000,scenario==="low-N"?0:480000,scenario==="low-P"?0:96000];
  if(scenario==="no-predator")count[1]=0;
  for(let g=0;g<2;g++){s[4+g]=Q[g].map(x=>Math.floor(x*count[g]/2));s[6+g]=Q[g].map(x=>x*count[g])}
  if(scenario==="sparse"||scenario==="pair"){
   const target=[scenario==="sparse"?12:1,1];
   for(let g=0;g<2;g++){for(const p of [4+g,6+g]){const keep=Q[g].map(x=>p===4+g?Math.floor(x*target[g]/2):x*target[g]);for(let k=0;k<3;k++){s[2][k]+=s[p][k]-keep[k];s[p][k]=keep[k]}}count[g]=target[g]}
  }
  if(scenario==="dormant"){const v=s[0].slice();s[0]=zero();const dest=recovery&1?8:2;s[dest]=s[dest].map((x,k)=>x+v[k]);}
  else if(recovery&1){s[8]=s[0].map(x=>Math.floor(x/10));s[0]=s[0].map((x,k)=>x-s[8][k]);}
  const oxygen=coast?(scenario==="contrast"?3000:1800000):null;
  return {s,count,oxygen,moisture:coast?null:scenario==="stress"?0.05:scenario==="contrast"?1:.65,salinity:coast?(scenario==="stress"?48:30):null,reaerate:coast&&scenario!=="contrast"};
 };
 function init(habitat="land",scenario="baseline"){
  const a=spec(habitat,scenario),s={version:V,mask,recovery,consumer,encounter:{credit:0,accrued:0,discarded:0},deathReserve:[[0,0,0],[0,0,0]],habitat,scenario,tick:0,s:a.s,count:a.count,oxygen:a.oxygen,oxygenLedger:{photo:0,resp:0,airIn:0,airOut:0},ledger:arr(9,()=>zero()),events:{birth:[0,0],death:[0,0],predated:0},flows:Object.fromEntries(fields.map(k=>[k,zero()]))};validate(s);return s
 }
 function totals(s){return arr(3,k=>sum(s.s.map(v=>v[k])))}
 function validate(s){
  check(s&&s.version===V&&s.mask===mask&&s.recovery===recovery&&s.consumer===consumer&&H.includes(s.habitat)&&C.includes(s.scenario)&&int(s.tick)&&s.tick<=ticks,"SCHEMA");
  const a=spec(s.habitat,s.scenario),vec=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(int),signed=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isSafeInteger);
  check(Array.isArray(s.s)&&s.s.length===9&&s.s.every(v=>vec(v,3))&&Array.isArray(s.ledger)&&s.ledger.length===9&&s.ledger.every(signed)&&vec(s.count,2),"STOCK");
  check(s.events&&vec(s.events.birth,2)&&vec(s.events.death,2)&&int(s.events.predated),"EVENTS");
  check(s.flows&&eq(Object.keys(s.flows),fields)&&fields.every(k=>vec(s.flows[k],3)),"FLOW");
  check(s.oxygenLedger&&eq(Object.keys(s.oxygenLedger),["photo","resp","airIn","airOut"])&&Object.values(s.oxygenLedger).every(int),"O2_LEDGER");
  for(let p=0;p<9;p++)for(let k=0;k<3;k++)check(s.s[p][k]===a.s[p][k]+s.ledger[p][k],"POOL_LEDGER");
  for(let k=0;k<3;k++)check(sum(s.ledger.map(v=>v[k]))===0&&totals(s)[k]===sum(a.s.map(v=>v[k])),"CNP");
  for(let g=0;g<2;g++){check(s.count[g]===a.count[g]+s.events.birth[g]-s.events.death[g]-(g===0?s.events.predated:0),"COUNT");check(eq(s.s[6+g],Q[g].map(x=>x*s.count[g])),"BODY");if(!s.count[g])check(s.s[4+g].every(x=>x===0),"ORPHAN_RESERVE")}
  // Independently reconstruct per-pool postings from the cumulative reaction totals.
  // Predation waste combines body and reserve; infer the body fraction from exact count.
  const e=s.encounter;check(e&&eq(Object.keys(e),["credit","accrued","discarded"])&&Object.values(e).every(int)&&e.credit<SCALE,"ENCOUNTER_SCHEMA");
  if(consumer&1){check(e.accrued===s.events.predated*SCALE+e.discarded+e.credit,"ENCOUNTER_LEDGER");if(!s.count[0]||!s.count[1])check(e.credit===0,"ORPHAN_CREDIT")}
  else check(Object.values(e).every(x=>x===0),"DISABLED_ENCOUNTER");
  check(Array.isArray(s.deathReserve)&&s.deathReserve.length===2&&s.deathReserve.every(v=>vec(v,3)),"DEATH_RESERVE");
  if(!(consumer&2))check(s.deathReserve.flat().every(x=>x===0),"DISABLED_DEATH_RESERVE");
  for(let g=0;g<2;g++)check(s.deathReserve[g].every((v,k)=>v<=s.flows[g?"predDeath":"herbDeath"][k]-Q[g][k]*s.events.death[g]),"DEATH_RESERVE_BOUND");
  if(s.tick===0)check(Object.values(e).every(x=>x===0)&&s.deathReserve.flat().every(x=>x===0),"ZERO_DIAGNOSTIC");
  const f=s.flows,net=arr(9,zero),post=(a,b,v)=>{check(v.every(int),"FLOW_COMPONENT");for(let k=0;k<3;k++){net[a][k]-=v[k];net[b][k]+=v[k]}};
  post(3,0,f.fixation);post(0,2,f.producerTurn);post(0,4,f.herbIntake);post(0,2,f.herbWaste);
  const eaten=Q[0].map(x=>x*s.events.predated),bodyWaste=eaten.map((x,k)=>x-f.predatedBody[k]),reserveWaste=f.predWaste.map((x,k)=>x-bodyWaste[k]);
  post(6,5,f.predatedBody);post(6,2,bodyWaste);post(4,5,f.predatedReserve);post(4,2,reserveWaste);
  check(eq(f.predIntake,arr(3,k=>f.predatedBody[k]+f.predatedReserve[k])),"PRED_ALIAS");
  for(let g=0;g<2;g++){
   const death=g?f.predDeath:f.herbDeath,birth=g?f.predBirth:f.herbBirth,body=Q[g].map(x=>x*s.events.death[g]);
   check(eq(birth,Q[g].map(x=>x*s.events.birth[g])),"BIRTH_FLOW");
   post(4+g,6+g,birth);post(6+g,2,body);post(4+g,2,death.map((x,k)=>x-body[k]));
   const rr=g?f.predResp:f.herbResp;check(rr[1]===0&&rr[2]===0,"RESP_C_ONLY");post(4+g,3,rr);
  }
  check(f.decompResp[1]===0&&f.decompResp[2]===0&&f.mineralization[0]===0,"DECOMP_STOICH");
  post(2,1,f.decompIntake);post(1,3,f.decompResp);post(1,2,f.decompTurn);post(2,3,f.mineralization);
  post(0,8,f.dormancy);post(8,0,f.germination);post(8,2,f.dormantDecay);
  if(!(recovery&1))check(s.s[8].every(x=>x===0)&&[f.dormancy,f.germination,f.dormantDecay].flat().every(x=>x===0),"DISABLED_DORMANCY");
  check(eq(net,s.ledger),"REACTION_LEDGER");
  const o=s.oxygenLedger;
  if(s.habitat==="land")check(s.oxygen===null&&Object.values(o).every(x=>x===0),"LAND_O2");
  else{check(int(s.oxygen)&&s.oxygen===a.oxygen+o.photo-o.resp+o.airIn-o.airOut,"O2");check(o.photo===8*s.flows.fixation[0]&&o.resp===8*(s.flows.herbResp[0]+s.flows.predResp[0]+s.flows.decompResp[0]),"O2_STOICH")}
  if(s.tick===0)check(s.ledger.flat().every(x=>x===0)&&Object.values(s.flows).flat().every(x=>x===0)&&s.events.birth.concat(s.events.death,[s.events.predated]).every(x=>x===0)&&Object.values(o).every(x=>x===0),"ZERO_TICK");
  return true
 }
 function step(input){
  validate(input);check(input.tick<ticks,"TIME_END");
  const s=clone(input),a=spec(s.habitat,s.scenario),coast=s.habitat==="coast";
  s.tick++;
  const transfer=(from,to,v,key)=>{
   check(v.length===3&&v.every((x,k)=>int(x)&&x<=s.s[from][k]),"DONOR_"+key);
   for(let k=0;k<3;k++){s.s[from][k]-=v[k];s.s[to][k]+=v[k];s.ledger[from][k]-=v[k];s.ledger[to][k]+=v[k];s.flows[key][k]+=v[k]}
  };
  const byC=(p,c)=>{let v=s.s[p];check(int(c)&&c<=v[0],"INTAKE");return v[0]===0?zero():v.map((x,k)=>k===0?c:Math.floor(x*c/v[0]))};
  const part=(v,f)=>v.map(x=>Math.floor(x*f));
  const intake=(from,to,v,eff,key,waste)=>{
   const assimilated=part(v,eff),rest=v.map((x,k)=>x-assimilated[k]);
   transfer(from,to,assimilated,key);transfer(from,2,rest,waste);
  };
  const oCap=()=>coast?Math.floor(s.oxygen/8):Number.MAX_SAFE_INTEGER;
  const resp=(p,c,key)=>{
   check(int(c)&&c<=oCap(),"OXYGEN_LIMIT");
   transfer(p,3,[c,0,0],key);if(coast){s.oxygen-=8*c;s.oxygenLedger.resp+=8*c}
  };
  const env=coast?Math.max(0,1-Math.abs(a.salinity-30)/20):a.moisture;
  const daylight=s.scenario!=="dark"&&((s.tick-1)%8>=2&&(s.tick-1)%8<=5);
  if(recovery&1){
   if(daylight){
    transfer(0,8,part(s.s[0],.01),"dormancy");
    const gate=Math.min(1,...Q[0].slice(1).map((q,i)=>s.s[3][i+1]/(q*100)));
    transfer(8,0,part(s.s[8],.02*env*gate),"germination");
   }
   transfer(8,2,part(s.s[8],.001),"dormantDecay");
  }
  if(daylight){
   const q=Q[0],pack=Math.min(Math.floor(s.s[0][0]*.06*env/q[0]),...q.map((x,k)=>Math.floor(s.s[3][k]/x)));
   const v=q.map(x=>x*pack);transfer(3,0,v,"fixation");if(coast){s.oxygen+=8*v[0];s.oxygenLedger.photo+=8*v[0]}
  }
  transfer(0,2,part(s.s[0],.006),"producerTurn");
  // Plant consumption uses available food and habitat gate; dissolved oxygen also gates coastal activity.
  const activity=()=>env*(coast?s.oxygen/(s.oxygen+300000):1);
  let c=Math.min(s.s[0][0],Math.floor(s.count[0]*45*activity()*(recovery&2?s.s[0][0]/(s.s[0][0]+300000):1)));
  intake(0,4,byC(0,c),.65,"herbIntake","herbWaste");
  // Predation is whole prey only; consume structural body and proportional reserve.
  const prey=s.count[0],demand=s.count[1]*.35*activity()*(mask&1?prey/(prey+300):1);
  let kill=Math.min(prey,Math.floor(demand));
  if(consumer&1){
   const e=s.encounter;
   if(prey&&s.count[1]){
    const add=Math.floor(demand*SCALE),total=e.credit+add,whole=Math.floor(total/SCALE);
    e.accrued+=add;kill=Math.min(prey,whole);e.discarded+=(whole-kill)*SCALE;e.credit=total%SCALE;
   }else{e.discarded+=e.credit;e.credit=0;kill=0}
  }
  if(kill){
   const reserve=kill===prey?s.s[4].slice():s.s[4].map(x=>Math.floor(x*kill/prey));
   const body=Q[0].map(x=>x*kill);
   const predEat=(p,v,key)=>{const take=part(v,.75),rest=v.map((x,k)=>x-take[k]);transfer(p,5,take,key);transfer(p,2,rest,"predWaste")};
   predEat(6,body,"predatedBody");predEat(4,reserve,"predatedReserve");
   // predIntake is a diagnostic total of assimilated predation (not an additional posting).
   s.flows.predIntake=arr(3,k=>s.flows.predatedBody[k]+s.flows.predatedReserve[k]);
   s.count[0]-=kill;s.events.predated+=kill;
  }
  for(let g=0;g<2;g++){
   const r=4+g,b=6+g,dk=g?"predDeath":"herbDeath",bk=g?"predBirth":"herbBirth",rk=g?"predResp":"herbResp",n=s.count[g],need=g?18:5;
   // Cohort shares reserves; only whole animals whose maintenance is affordable survive.
   const alive=Math.min(n,Math.floor(s.s[r][0]/need),Math.floor(oCap()/need));
   resp(r,alive*need,rk);
   const dead=n-alive;
   if(dead){
    if(consumer&2){const v=s.s[r].map(x=>Math.floor(x*dead/n));transfer(r,2,v,dk);for(let k=0;k<3;k++)s.deathReserve[g][k]+=v[k]}
    transfer(b,2,Q[g].map(x=>x*dead),dk);s.count[g]-=dead;s.events.death[g]+=dead
   }
   if(s.count[g]&&s.tick%8===0){
    const background=Math.floor(s.count[g]*.008);
    if(background){const reserve=s.s[r].map(x=>Math.floor(x*background/s.count[g]));transfer(r,2,reserve,dk);transfer(b,2,Q[g].map(x=>x*background),dk);s.count[g]-=background;s.events.death[g]+=background}
    const birth=Math.min(Math.max(1,Math.floor(s.count[g]*.12)),...Q[g].map((x,k)=>Math.floor(s.s[r][k]/x)),mask&2?Math.max(0,Math.floor((s.s[r][0]-8*need*s.count[g])/(Q[g][0]+8*need))):Number.MAX_SAFE_INTEGER);
    if(birth){transfer(r,b,Q[g].map(x=>x*birth),bk);s.count[g]+=birth;s.events.birth[g]+=birth}
   }
   if(!s.count[g])transfer(r,2,s.s[r].slice(),dk);
  }
  if((consumer&1)&&(!s.count[0]||!s.count[1])){s.encounter.discarded+=s.encounter.credit;s.encounter.credit=0}
  // Decomposer takes detrital CNP; respiration uses actual O2; remaining material becomes decomposer stock.
  const dC=Math.min(s.s[2][0],Math.floor(s.s[1][0]*.08*env),Math.floor(s.s[2][0]*.03*env),Math.floor(oCap()*2));
  if(dC){const v=byC(2,dC);transfer(2,1,v,"decompIntake");resp(1,Math.floor(dC/2),"decompResp")}
  transfer(1,2,part(s.s[1],.012),"decompTurn");
  // N/P mineralization only, bounded by detrital availability; C mineralization is respiration above.
  transfer(2,3,[0,Math.floor(s.s[2][1]*.002*env),Math.floor(s.s[2][2]*.002*env)],"mineralization");
  if(coast&&a.reaerate){const target=2100000,flux=Math.trunc((target-s.oxygen)*(mask&4?.25:.025));s.oxygen+=flux;s.oxygenLedger[flux>=0?"airIn":"airOut"]+=Math.abs(flux)}
  validate(s);return s
 }
 function metrics(s){
  const a=spec(s.habitat,s.scenario),d=s.habitat==="land"?area:VOL;
  return {tick:s.tick,day:s.tick/8,habitat:s.habitat,scenario:s.scenario,producerC:s.s[0][0]/1e6,dormantC:s.s[8][0]/1e6,decomposerC:s.s[1][0]/1e6,detritusC:s.s[2][0]/1e6,inorganicC:s.s[3][0]/1e6,herb:s.count[0],pred:s.count[1],reserveC:(s.s[4][0]+s.s[5][0])/1e6,totalCNP:totals(s).map(x=>x/1e6),oxygenMgL:s.oxygen===null?null:s.oxygen/3/(VOL*1000),moisture:a.moisture,salinity:a.salinity,unit:s.habitat==="land"?"kg C/m²":"kg C/m³",producerDensity:s.s[0][0]/1e6/d,events:clone(s.events),encounter:clone(s.encounter),deathReserve:clone(s.deathReserve),carbonFlux:Object.fromEntries(fields.map(k=>[k,s.flows[k][0]/1e6])),oxygenLedger:clone(s.oxygenLedger)}
 }
 return {V,ticks,Q,P,H,C,init,step,validate,metrics,spec,totals};
}
export const models=Array.from({length:4},(_,i)=>makeConsumer(i));
