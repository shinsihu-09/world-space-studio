import {model as fresh} from './local.mjs';
import {model as boundary} from '../e-f08-boundary/model.mjs';
function makeNetwork(fresh,boundary){
 const V="F08-weather-039-network",H=["land","fresh","coast"],R=["mobile","refuge"],C=["baseline","dark","no-food","no-predator","contrast","dormant","nutrient-gradient","mixed-stress"],ticks=720,S=1000000,E=46,zero=()=>[0,0,0],arr=(n,f)=>Array.from({length:n},(_,i)=>f(i)),mat=()=>arr(9,zero),int=x=>Number.isSafeInteger(x)&&x>=0,vec=v=>Array.isArray(v)&&v.length===3&&v.every(int),sum=a=>a.reduce((x,y)=>x+y,0),add=(a,b)=>a.map((x,k)=>x+b[k]),sub=(a,b)=>a.map((x,k)=>x-b[k]),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),check=(x,m)=>{if(!x)throw Error(m)},clone=x=>JSON.parse(JSON.stringify(x)),org=s=>sum(s.filter((_,i)=>i!==3).map(v=>v[0]))*E,quota=(x,n,d=S)=>Number(BigInt(x)*BigInt(n)/BigInt(d));
 const edges=boundary.edges.map(e=>({...e})),nodes=boundary.nodes.map(n=>({...n})),hab=i=>H[Math.floor(i/2)],scenarios=c=>c==="nutrient-gradient"?["baseline","low-N","low-P"]:c==="mixed-stress"?["no-food","baseline","contrast"]:[c,c,c],local=(r,i)=>fresh.mods(r)[i%2],geometry=(r,i)=>local(r,i).geometry(hab(i)),empty=()=>({stock:mat(),count:[0,0],credit:0,oxygen:0,waterL:0,moveCredit:[0,0],moveAccrued:[0,0],moveDiscarded:[0,0]});
 const spec=(c,r)=>arr(6,i=>local(r,i).spec(hab(i),scenarios(c)[Math.floor(i/2)])),total=s=>arr(3,k=>sum(s.patches.map(p=>sum(p.s.map(v=>v[k])))));
 function init(c="baseline",r="mobile",connected=true){
  check(C.includes(c)&&R.includes(r)&&typeof connected==="boolean","OPTIONS");
  const ss=scenarios(c),s={version:V,scenario:c,regime:r,connected,tick:0,patches:arr(6,i=>local(r,i).init(hab(i),ss[Math.floor(i/2)])),flux:edges.map(empty)};validate(s);return s
 }
 function pairState(s,h){
  const i=H.indexOf(h)*2;check(i>=0,"PAIR");
  return {version:fresh.V,habitat:h,scenario:scenarios(s.scenario)[i/2],regime:s.regime,tick:s.tick,patches:s.patches.slice(i,i+2),flux:edges.filter(e=>!e.boundary&&e.a>=i&&e.a<i+2).map(e=>s.flux[e.id])}
 }
 function validate(s){
  check(s&&s.version===V&&C.includes(s.scenario)&&R.includes(s.regime)&&typeof s.connected==="boolean"&&int(s.tick)&&s.tick<=ticks&&Array.isArray(s.patches)&&s.patches.length===6&&Array.isArray(s.flux)&&s.flux.length===edges.length,"SCHEMA");
  const orig=spec(s.scenario,s.regime),ids=new Set();
  for(const e of edges){
   const f=s.flux[e.id];check(f&&Array.isArray(f.stock)&&f.stock.length===9&&f.stock.every(vec)&&[f.count,f.moveCredit,f.moveAccrued,f.moveDiscarded].every(v=>Array.isArray(v)&&v.length===2&&v.every(int))&&int(f.credit)&&int(f.oxygen)&&int(f.waterL),"FLUX");
   for(let k=0;k<9;k++)if(k===0||k===1||k===8||e.boundary&&k!==2&&k!==3||e.boundary&&!s.connected||!s.tick)check(f.stock[k].every(x=>!x),"FORBIDDEN_STOCK");
   for(let g=0;g<2;g++){check(f.moveCredit[g]<S&&f.moveAccrued[g]===f.count[g]*S+f.moveCredit[g]+f.moveDiscarded[g],"MOVE_CREDIT");if(e.boundary||!s.tick)check(f.count[g]+f.moveCredit[g]+f.moveAccrued[g]+f.moveDiscarded[g]===0,"FORBIDDEN_MOVE");const b=f.stock[6+g],r=f.stock[4+g],ref=g?500000:100000;check(b[0]>=f.count[g]*ref/5&&b[0]<=f.count[g]*ref*1.5&&b[1]===b[0]*15/100&&b[2]===b[0]*3/100&&r.every((x,k)=>x<=b[k]/2),"MOVED_BODY")}
   check(f.credit<=f.count[1]*(S-1),"MOVED_ENCOUNTER");
   check(f.waterL===(!e.boundary&&hab(e.a)==="fresh"?360*s.tick:0),"WATER_LEDGER");if(!f.waterL)check(!f.oxygen,"FORBIDDEN_OXYGEN");
  }
  const ss=scenarios(s.scenario);
  for(let i=0;i<6;i++){
   const p=s.patches[i];check(p.tick===s.tick&&p.habitat===hab(i)&&p.scenario===ss[Math.floor(i/2)],"PATCH_CLOCK");local(s.regime,i).validate(p);
   const stock=mat(),count=[0,0];let credit=0,oxygen=0;
   for(const e of edges){const sign=e.b===i?1:e.a===i?-1:0,f=s.flux[e.id];if(!sign)continue;for(let k=0;k<9;k++)stock[k]=stock[k].map((x,j)=>x+sign*f.stock[k][j]);for(let g=0;g<2;g++)count[g]+=sign*f.count[g];credit+=sign*f.credit;oxygen+=sign*f.oxygen}
   check(eq(p.migration.stock,stock)&&eq(p.migration.count,count)&&p.migration.credit===credit&&p.migration.oxygen===oxygen,"EDGE_RECONSTRUCTION");
   for(const z of p.animals.flat()){const origin=i-i%2+z.id%2,seq=Math.floor(z.id/2),key=hab(i)+":"+z.id,n=sum(orig[origin].count);check(!ids.has(key)&&seq>=1&&seq<s.patches[origin].nextId&&(z.born===0?seq<=n:seq>n),"GLOBAL_ID");ids.add(key)}
  }
  check(eq(total(s),arr(3,k=>sum(orig.map(p=>sum(p.s.map(v=>v[k])))))),"GLOBAL_CNP");
  for(let h=0;h<3;h++)for(let g=0;g<2;g++){const pp=s.patches.slice(h*2,h*2+2);check(sum(pp.map(p=>p.animals[g].length))===sum(orig.slice(h*2,h*2+2).map(p=>p.count[g]))+sum(pp.map(p=>p.events.birth[g]-p.events.death[g]-(g?0:p.events.predated))),"HABITAT_COUNT")}
  check(sum(s.patches.map(p=>org(p.s)+p.heat-p.photoEnergy))===sum(orig.map(p=>org(p.s))),"GLOBAL_ENERGY");
  check(sum(s.patches.map(p=>p.encounter.accrued))===sum(s.patches.map(p=>p.events.predated*S+p.encounter.discarded+sum(p.animals[1].map(z=>z.credit)))),"GLOBAL_ENCOUNTER");
  check(sum(s.patches.slice(2).map(p=>p.oxygen))===sum(orig.slice(2).map(p=>p.oxygen))+sum(s.patches.slice(2).map(p=>p.oxygenLedger.photo-p.oxygenLedger.resp+p.oxygenLedger.airIn-p.oxygenLedger.airOut)),"GLOBAL_O2");
  return true
 }
 function reactions(s,forcing=null){return s.patches.map((p,i)=>local(s.regime,i).step(p,forcing===null?null:forcing[i]))}
 function step(input,rates=[4000,5000],forcing=null){
  check(forcing===null||Array.isArray(forcing)&&forcing.length===6&&forcing.every(f=>f&&Number.isFinite(f.tempC)&&f.tempC>=10&&f.tempC<=30&&Number.isFinite(f.light)&&f.light>=0&&f.light<=1),"WEATHER_INPUT");
  check(Array.isArray(rates)&&rates.length===2&&rates.every(x=>int(x)&&x<=S),"BOUNDARY_RATE");
  validate(input);check(input.tick<ticks,"TIME_END");const s=clone(input);s.tick++;s.patches=reactions(input,forcing);
  // Every request reads the same post-reaction, pre-transport state.
  const requests=edges.map(e=>{const from=s.patches[e.a],to=s.patches[e.b],f=s.flux[e.id],stock=mat(),selected=[[],[]],waterL=!e.boundary&&hab(e.a)==="fresh"?360:0,volumeL=geometry(s.regime,e.a)*1000;
   if(!e.boundary||s.connected)for(const k of [2,3])stock[k]=from.s[k].map(x=>waterL?quota(x,waterL,volumeL*(k===2?2:1)):quota(x,k===2?Math.floor((e.boundary?rates[e.id-6]:e.rate)/2):(e.boundary?rates[e.id-6]:e.rate)));
   const oxygen=waterL?quota(from.oxygen,waterL,volumeL):0;
   if(!e.boundary)for(let g=0;g<2;g++){const food=p=>g?p.s[6][0]+p.s[4][0]:p.s[0][0],n=from.animals[g].length,gradient=food(to)*geometry(s.regime,e.a)>food(from)*geometry(s.regime,e.b);
    if(gradient&&n){const a=n*(g?20000:30000),t=a+f.moveCredit[g],whole=Math.floor(t/S),count=Math.min(n,whole);f.moveAccrued[g]+=a;f.moveCredit[g]=t%S;f.moveDiscarded[g]+=(whole-count)*S;selected[g]=from.animals[g].slice(0,count)}
    else{f.moveDiscarded[g]+=f.moveCredit[g];f.moveCredit[g]=0}
    for(const z of selected[g]){stock[6+g]=add(stock[6+g],z.body);stock[4+g]=add(stock[4+g],z.reserve)}
   }
   return {stock,selected,count:selected.map(x=>x.length),credit:sum(selected[1].map(z=>z.credit)),oxygen,waterL}
  });
  // Cross exports are limited by the remaining frozen donor after within-habitat requests.
  for(const e of edges.filter(e=>e.boundary))for(const k of [2,3])for(let j=0;j<3;j++){const used=sum(edges.filter(x=>x.a===e.a&&!x.boundary).map(x=>requests[x.id].stock[k][j]));requests[e.id].stock[k][j]=Math.min(requests[e.id].stock[k][j],s.patches[e.a].s[k][j]-used)}
  for(let i=0;i<6;i++){const outgoing=edges.filter(e=>e.a===i).map(e=>requests[e.id]),p=s.patches[i];for(let k=0;k<9;k++)for(let j=0;j<3;j++)check(sum(outgoing.map(q=>q.stock[k][j]))<=p.s[k][j],"DONOR_CNP");for(let g=0;g<2;g++){const ids=outgoing.flatMap(q=>q.selected[g].map(z=>z.id));check(ids.length<=p.animals[g].length&&new Set(ids).size===ids.length,"DONOR_ID")}check(sum(outgoing.map(q=>q.oxygen))<=(p.oxygen??0),"DONOR_O2")}
  for(const e of edges){const q=requests[e.id],f=s.flux[e.id],from=s.patches[e.a],to=s.patches[e.b];for(let k=0;k<9;k++){from.s[k]=sub(from.s[k],q.stock[k]);to.s[k]=add(to.s[k],q.stock[k]);from.migration.stock[k]=sub(from.migration.stock[k],q.stock[k]);to.migration.stock[k]=add(to.migration.stock[k],q.stock[k]);f.stock[k]=add(f.stock[k],q.stock[k])}for(let g=0;g<2;g++){from.migration.count[g]-=q.count[g];to.migration.count[g]+=q.count[g];f.count[g]+=q.count[g]}from.migration.credit-=q.credit;to.migration.credit+=q.credit;f.credit+=q.credit;if(q.waterL){from.oxygen-=q.oxygen;to.oxygen+=q.oxygen;from.migration.oxygen-=q.oxygen;to.migration.oxygen+=q.oxygen;f.oxygen+=q.oxygen;f.waterL+=q.waterL}}
  for(let i=0;i<6;i++){const p=s.patches[i],out=edges.filter(e=>e.a===i),inc=edges.filter(e=>e.b===i);for(let g=0;g<2;g++){const gone=new Set(out.flatMap(e=>requests[e.id].selected[g].map(z=>z.id)));p.animals[g]=p.animals[g].filter(z=>!gone.has(z.id)).concat(inc.flatMap(e=>requests[e.id].selected[g])).sort((a,b)=>a.id-b.id)}if(!p.animals[0].length)for(const z of p.animals[1]){p.encounter.discarded+=z.credit;z.credit=0}}
  validate(s);return s
 }
 function metrics(s){
  const p=s.patches.map((v,i)=>({...local(s.regime,i).metrics(v),id:nodes[i].id,habitat:hab(i),geometry:geometry(s.regime,i),accessibility:s.regime==="refuge"&&i%2===1?.25:1})),sums=k=>sum(p.map(v=>v[k]));
  const links=edges.map(e=>({from:nodes[e.a].id,to:nodes[e.b].id,boundary:e.boundary,detritusKg:s.flux[e.id].stock[2].map(x=>x/1e9),dissolvedKg:s.flux[e.id].stock[3].map(x=>x/1e9),moves:s.flux[e.id].count.slice(),waterM3:s.flux[e.id].waterL/1000,oxygenMg:s.flux[e.id].oxygen/3000}));
  return {day:s.tick/8,herb:sums("herb"),pred:sums("pred"),producerC:sums("producerC"),dormantC:sums("dormantC"),decomposerC:sums("decomposerC"),detritusC:sums("detritusC"),totalCNP:total(s).map(x=>x/1e9),energyJ:sums("energyJ"),heatJ:sums("heatJ"),photoJ:sums("photoJ"),patches:p,links,boundaryCNP:arr(3,k=>sum(edges.filter(e=>e.boundary).map(e=>(s.flux[e.id].stock[2][k]+s.flux[e.id].stock[3][k])))/1e9),births:arr(2,g=>sum(p.map(v=>v.events.birth[g]))),deaths:arr(2,g=>sum(p.map(v=>v.events.death[g]))),predated:sum(p.map(v=>v.events.predated)),moves:arr(2,g=>sum(s.flux.map(f=>f.count[g]))),waterM3:sum(s.flux.map(f=>f.waterL))/1000}
 }
 return {V,H,R,C,ticks,edges,nodes,scenarios,init,validate,step,metrics,reactions,pairState,total};
}
export const model=makeNetwork(fresh,boundary);
