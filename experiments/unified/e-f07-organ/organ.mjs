function model(){
 const pools=["air","mineral","leaf","root","crown","rootReserve","crownReserve","mobile","litter","soil","harvest"];
 const organs=["leaf","root","crown"], E=["C","N","P"], cap=(x,a=1)=>Math.min(a,Math.max(0,x)), nn=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
 const check=(v,m)=>{if(!v)throw Error(m)}, sum=a=>a.reduce((s,x)=>s+x,0), clone=x=>JSON.parse(JSON.stringify(x));
 const totals=s=>Object.fromEntries(E.map(k=>[k,sum(pools.map(p=>s.stock[k][p]))]));
 const near=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
 const cfg={cn:[22,35,55],cp:[250,400,650],maint:[.009,.005,.003],turn:[.006,.003,.004],alloc:[.45,.45,.10],sla:22,lue:1.6e-9,wue:.0035,capacity:255.34591194968556,uptakeV:.012,halfN:.002,uptakeCostC:1,reserveRate:.08,storageFraction:.15,mobileNCap:.003};
 function init({climate="seasonal",clip=15,nAdd=0,remob=true}={}){
  check(["dry","wet","seasonal"].includes(climate)&&[0,15,30].includes(clip)&&[0,.0028].includes(nAdd)&&typeof remob==="boolean","CONFIG");
  const stock=Object.fromEntries(E.map(k=>[k,Object.fromEntries(pools.map(p=>[p,0]))]));
  stock.C.air=5;stock.C.litter=.15;stock.C.soil=2;stock.N.litter=.006;stock.N.soil=.1;stock.N.mineral=.002;stock.P.litter=.0008;stock.P.soil=.01;stock.P.mineral=.0025;
  organs.forEach((p,i)=>{const c=[.045,.065,.025][i];stock.C[p]=c;stock.N[p]=c/cfg.cn[i];stock.P[p]=c/cfg.cp[i]});
  stock.C.rootReserve=.02;stock.C.crownReserve=.01;stock.N.rootReserve=.0008;stock.N.crownReserve=.0004;
  const s={schema:"ws-e-f07-organ-daily-v1",day:0,options:{climate,clip,nAdd,remob},stock,water:cfg.capacity*(climate==="dry"?.15:.65),ledger:{rain:0,evap:0,trans:0,runoff:0,Ninput:0,gpp:0,resp:0,uptakeN:0,uptakeCost:0,shootNewN:0,shootReserveN:0,shootNewC:0,shootReserveC:0,harvestC:0,harvestN:0,harvestP:0},maxResidual:{C:0,N:0,P:0,water:0}};
  s.initial={...totals(s),water:s.water};return s;
 }
 function validate(s){
  check(s&&s.schema==="ws-e-f07-organ-daily-v1"&&Number.isSafeInteger(s.day)&&s.day>=0&&s.day<=10000,"STATE");
  check(s.options&&["dry","wet","seasonal"].includes(s.options.climate)&&[0,15,30].includes(s.options.clip)&&[0,.0028].includes(s.options.nAdd)&&typeof s.options.remob==="boolean","CONFIG");
  for(const k of E){check(Object.keys(s.stock[k]).length===pools.length&&pools.every(p=>nn(s.stock[k][p])),"STOCK");check(nn(s.initial[k])&&nn(s.maxResidual[k]),"INITIAL");check(near(totals(s)[k],s.initial[k]+(k==="N"?s.ledger.Ninput:0)),"STATE_BALANCE")}
  check(nn(s.water)&&s.water<=cfg.capacity&&nn(s.initial.water)&&nn(s.maxResidual.water),"WATER");
  for(const key of Object.keys(initLedger))check(nn(s.ledger[key]),"LEDGER");
  check(near(s.water,s.initial.water+s.ledger.rain-s.ledger.runoff-s.ledger.evap-s.ledger.trans),"WATER_BALANCE");
 }
 const initLedger={rain:0,evap:0,trans:0,runoff:0,Ninput:0,gpp:0,resp:0,uptakeN:0,uptakeCost:0,shootNewN:0,shootReserveN:0,shootNewC:0,shootReserveC:0,harvestC:0,harvestN:0,harvestP:0};
 function forcing(s){
  const day=s.day+1,c=s.options.climate;
  return {rain:c==="dry"?(day%10===0?3:0):c==="wet"?(day%3===0?15:0):(day>=21&&day<=60?0:day%4===0?12:0),light:15+3*Math.sin(2*Math.PI*(day-1)/90),temp:18+4*Math.sin(2*Math.PI*(day-1)/90),demand:4};
 }
 function step(old,f=forcing(old)){
  validate(old);check(f&&[f.rain,f.light,f.demand].every(nn)&&Number.isFinite(f.temp)&&f.temp>=-40&&f.temp<=60,"FORCING");check(old.day<10000,"DURATION");
  const s=clone(old),a=s.stock,L=s.ledger,o=s.options,day=s.day+1;
  function move(k,from,to,q){check(nn(q)&&q<=a[k][from],"TRANSFER "+k+" "+from);a[k][from]-=q;a[k][to]+=q}
  const before=totals(s);if(day===1){a.N.mineral+=o.nAdd;L.Ninput+=o.nAdd}
  s.water+=f.rain;L.rain+=f.rain;const runoff=Math.max(0,s.water-cfg.capacity);s.water-=runoff;L.runoff+=runoff;
  const m=cap(s.water/cfg.capacity/.6),t=cap((f.temp+2)/22)*cap((42-f.temp)/16),q10=Math.min(3,2**((f.temp-20)/10));
  // Recycle dead organic matter, inherited daily rates.
  for(const p of ["litter","soil"]){const rate=-Math.expm1(-(p==="litter"?.008:.001)*m*q10);for(const k of E){const q=a[k][p]*rate,hum=p==="litter"?q*.4:0;if(hum)move(k,p,"soil",hum);move(k,p,k==="C"?"air":"mineral",q-hum);if(k==="C")L.resp+=q-hum}}
  // Clip before assimilation; exported material stays in harvest boundary stock.
  if(o.clip&&day%o.clip===0)for(const k of E){const q=a[k].leaf*.8;move(k,"leaf","harvest",q);L["harvest"+k]+=q}
  const absorbed=1-Math.exp(-.5*a.C.leaf*cfg.sla);
  const g=Math.min(a.C.air,f.light*1e6*.45*absorbed*cfg.lue*m*t,s.water*cfg.wue,f.demand*cfg.wue);
  move("C","air","mobile",g);L.gpp+=g;const gr=g*.25;move("C","mobile","air",gr);L.resp+=gr;
  const w=g/cfg.wue;s.water-=w;L.trans+=w;const ev=Math.min(s.water,Math.max(0,f.demand-w)*(1-absorbed));s.water-=ev;L.evap+=ev;
  // Maintenance uses mobile carbon first; if exhausted, structural tissue is consumed with N/P release.
  for(let i=0;i<3;i++){const p=organs[i],need=a.C[p]*(-Math.expm1(-cfg.maint[i]*q10)),pay=Math.min(a.C.mobile,need);move("C","mobile","air",pay);const rest=Math.min(a.C[p],need-pay),frac=a.C[p]>0?rest/a.C[p]:0;move("C",p,"air",rest);for(const k of ["N","P"])move(k,p,"mineral",a[k][p]*frac);L.resp+=pay+rest}
  // Root uptake is an independent finite flux with carbon cost and storage limit.
  const n=a.N.mineral,uptake=Math.min(n,cfg.uptakeV*a.C.root*m*t*n/(n+cfg.halfN),Math.max(0,cfg.mobileNCap-a.N.mobile),a.C.mobile/cfg.uptakeCostC);
  move("N","mineral","mobile",uptake);move("C","mobile","air",uptake*cfg.uptakeCostC);L.uptakeN+=uptake;L.uptakeCost+=uptake*cfg.uptakeCostC;L.resp+=uptake*cfg.uptakeCostC;
  // Explicit root/crown reserve release caps, no creation. Not an isotope tracer.
  const release={C:{},N:{}};for(const k of ["C","N"])for(const p of ["rootReserve","crownReserve"])release[k][p]=o.remob?a[k][p]*cfg.reserveRate*m*t:0;
  const available=k=>sum(Object.values(release[k]));
  function remobilize(k,to,q){let remaining=q;for(const p of ["rootReserve","crownReserve"]){const take=Math.min(remaining,release[k][p],a[k][p]);move(k,p,to,take);release[k][p]-=take;remaining-=take}check(remaining<=1e-12,"RESERVE_LIMIT");return q-remaining}
  const mobileC=a.C.mobile;
  for(let i=0;i<3;i++){
   const p=organs[i],target=mobileC*cfg.alloc[i]+(i===0?available("C"):0);
   const grow=Math.min(target,a.C.mobile+(i===0?available("C"):0),(a.N.mobile+(i===0?available("N"):0))*cfg.cn[i],a.P.mineral*cfg.cp[i]);
   const fromC=i===0?remobilize("C",p,Math.min(grow,available("C"))):0;
   move("C","mobile",p,Math.min(a.C.mobile,Math.max(0,grow-fromC)));
   const needN=grow/cfg.cn[i],fromN=i===0?remobilize("N",p,Math.min(needN,available("N"))):0;
   move("N","mobile",p,Math.min(a.N.mobile,Math.max(0,needN-fromN)));move("P","mineral",p,Math.min(a.P.mineral,grow/cfg.cp[i]));
   if(i===0){L.shootReserveC+=fromC;L.shootNewC+=grow-fromC;L.shootReserveN+=fromN;L.shootNewN+=needN-fromN}
  }
  if(o.remob){
   for(const [p,frac] of [["rootReserve",.6],["crownReserve",.4]]){
    const organ=p==="rootReserve"?"root":"crown";
    move("C","mobile",p,Math.min(a.C.mobile*cfg.storageFraction*frac,Math.max(0,a.C[organ]*.5-a.C[p])));
    move("N","mobile",p,Math.min(a.N.mobile*cfg.storageFraction*frac,Math.max(0,a.N[organ]*.5-a.N[p])));
   }
  }
  for(let i=0;i<3;i++){const p=organs[i],fTurn=-Math.expm1(-(cfg.turn[i]+.012*(1-m)));for(const k of E){const q=a[k][p]*fTurn;move(k,p,"litter",q)}}
  s.day=day;const after=totals(s);for(const k of E){check(near(after[k],before[k]+(k==="N"&&day===1?o.nAdd:0)),"STEP_BALANCE");s.maxResidual[k]=Math.max(s.maxResidual[k],Math.abs(after[k]-s.initial[k]-(k==="N"?L.Ninput:0)))}
  s.maxResidual.water=Math.max(s.maxResidual.water,Math.abs(s.water-(s.initial.water+L.rain-L.runoff-L.evap-L.trans)));validate(s);return s;
 }
 function metrics(s){const l=s.ledger;return {day:s.day,leafC:s.stock.C.leaf,rootC:s.stock.C.root,crownC:s.stock.C.crown,reserveC:s.stock.C.rootReserve+s.stock.C.crownReserve,reserveN:s.stock.N.rootReserve+s.stock.N.crownReserve,soilN:s.stock.N.mineral,uptakeN:l.uptakeN,shootNewN:l.shootNewN,shootReserveN:l.shootReserveN,shootNReserveShare:l.shootNewN+l.shootReserveN>0?l.shootReserveN/(l.shootNewN+l.shootReserveN):null,shootNewC:l.shootNewC,shootReserveC:l.shootReserveC,harvestC:l.harvestC,water:s.water}}
 return {init,step,forcing,metrics,totals,validate,cfg};
}
export const api = model();
