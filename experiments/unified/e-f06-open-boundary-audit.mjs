function build(source){
 let s=source;const rep=(a,b)=>{if(s.split(a).length!==2)throw Error("anchor "+a);s=s.replace(a,b)};
 rep("export function advectLiquid(cells,edges){","export function advectOpen(cells,edges,boundaries=[]){\n check(Array.isArray(boundaries),'BOUNDARIES');");
 rep(" out.forEach((v,i)=>check(v<=.5*states[i].liquid,'CFL'));",[" const faces=new Set(),bs=boundaries.map(b=>{","  check(b&&ids.has(b.cell)&&typeof b.face==='string'&&b.face.length>0&&Number.isFinite(b.massKg),'BOUNDARY');","  const key=JSON.stringify([b.cell,b.face]);check(!faces.has(key),'BOUNDARY_DUPLICATE');faces.add(key);","  if(b.massKg>0)check(Number.isFinite(b.temperatureC)&&Number.isFinite(b.salinityGKg)&&b.salinityGKg>=0&&b.salinityGKg<75&&b.temperatureC>=-.054*b.salinityGKg&&b.temperatureC<=45,'BOUNDARY_TRACER');","  const i=ids.get(b.cell);if(b.massKg<0)out[i]-=b.massKg;return {...b,i};"," }).sort((a,b)=>a.i-b.i||(a.face<b.face?-1:a.face>b.face?1:0));"," out.forEach((v,i)=>check(v<=.5*states[i].liquid,'CFL'));"].join("\n"));
 rep(" const next=cells.map",[" const boundaryReceipts=[],net={water:0,salt:0,H:0},gross={water:0,salt:0,H:0};"," for(const b of bs){","  const q=b.massKg,st=states[b.i],salt=q*(q>0?b.salinityGKg/1000:st.saltFraction),water=q-salt,H=CP*q*(q>0?b.temperatureC:st.p.T);","  for(const [k,v] of Object.entries({water,salt,H})){delta[b.i][k]+=v;net[k]+=v;gross[k]+=Math.abs(v);}","  boundaryReceipts.push({cell:b.cell,face:b.face,massKg:q,waterKg:water,saltKg:salt,enthalpyJ:H});"," }"," const next=cells.map"].join("\n"));
 rep("residual={waterKg:b.water-a.water,saltKg:b.salt-a.salt,enthalpyJ:b.H-a.H}","residual={waterKg:b.water-a.water-net.water,saltKg:b.salt-a.salt-net.salt,enthalpyJ:b.H-a.H-net.H}");
 rep("cells.reduce((v,c)=>v+Math.abs(c[k]),0))","cells.reduce((v,c)=>v+Math.abs(c[k]),0)+gross[k])");
 rep("return {cells:next,receipts,residual};","return {cells:next,receipts,residual,boundaryReceipts,net,gross};");
 rep("schema:'e-f06-directed-liquid-v1'","schema:'e-f06-open-liquid-v1'");
 rep("scheme:'first-order donor-cell simultaneous fluxes, no momentum solver'","scheme:'first-order donor-cell simultaneous fluxes, no momentum solver',boundary:'signed liquid seawater kg; inflow prescribed T and salinity, outflow donor; explicit net and gross ledger'");
 return s;
}
function load(a,o){
 const phase=new Function(o.slice(o.indexOf("const DT="),o.indexOf("function view(c)")).replace("export function","function")+"\nreturn phase")();
 return new Function("phase",a.replace(/^import .*;$/gm,"").replace(/\bexport /g,"")+"\nreturn {phase,totals,run:typeof advectOpen==='function'?advectOpen:advectLiquid}")(phase);
}
function audit(source,ocean){
 const assert=(x,m)=>{if(!x)throw Error(m)},j=JSON.stringify,api=load(build(source),ocean),old=load(source,ocean);
 const cell=(id,m,s,T)=>({id,water:m*(1-s),salt:m*s,H:3990*m*T}),close=(x,y)=>Math.abs(x-y)<=1e-8+1e-9*Math.max(1,Math.abs(x),Math.abs(y));
 const sample=[cell("a",1000,.03,20),cell("b",1000,.04,10)],snap=j(sample);
 const x=api.run(sample,[{from:"a",to:"b",massKg:100}],[{cell:"a",face:"west",massKg:100,temperatureC:5,salinityGKg:35},{cell:"b",face:"east",massKg:-100}]);
 assert(j(sample)===snap,"immutable");assert(close(x.cells[0].salt,30.5)&&close(x.cells[1].salt,39),"analytical salt");
 assert(close(x.cells[0].H,3990*(900*20+100*5))&&close(x.cells[1].H,3990*(900*10+100*20)),"analytical heat");
 assert(close(x.net.water,.5)&&close(x.net.salt,-.5),"analytical boundary");
 const invalid=[[{cell:"a",face:"a",massKg:1}], [{cell:"a",face:"a",massKg:-401}], [{cell:"b",face:"a",massKg:1,temperatureC:3,salinityGKg:80}], [{cell:"a",face:"a",massKg:0},{cell:"a",face:"a",massKg:0}], [{cell:"z",face:"a",massKg:-1}], [{cell:"a",face:"a",massKg:1,temperatureC:-10,salinityGKg:35}]];
 for(const b of invalid){let bad=false;try{api.run(sample,[{from:"a",to:"b",massKg:100}],b)}catch(e){bad=String(e).includes("E_F06_ADV_")}assert(bad,"invalid accepted")}
 const dt=60,steps=43200,area=1e10,depth=20,rho=1025,mass=area*depth*rho,width=100000;
 const initial=[cell("w",mass,.035,12),cell("m",mass,.035,12),cell("e",mass,.035,12)];
 function run(speed,T,S,restore){
  let c=JSON.parse(j(initial)),net={water:0,salt:0,H:0},gross={water:0,salt:0,H:0},max={water:0,salt:0,H:0},series=[],peakCFL=0;
  const t0=api.totals(c);const record=day=>series.push({day,cells:c.map(x=>({id:x.id,...api.phase(x.water,x.salt,x.H)})),net:{...net},gross:{...gross}});
  record(0);
  for(let t=0;t<steps;t++){
   if(restore&&t===21600){const z=JSON.parse(j({c,net,gross,max,series,peakCFL}));({c,net,gross,max,series,peakCFL}=z)}
   const q=Math.abs(speed)*rho*depth*width*dt,forward=speed>=0;
   const edges=q===0?[]:forward?[{from:"w",to:"m",massKg:q},{from:"m",to:"e",massKg:q}]:[{from:"e",to:"m",massKg:q},{from:"m",to:"w",massKg:q}];
   const b=q===0?[]:[{cell:forward?"w":"e",face:"in",massKg:q,temperatureC:T,salinityGKg:S},{cell:forward?"e":"w",face:"out",massKg:-q}];
   peakCFL=Math.max(peakCFL,q/Math.min(...c.map(x=>x.water+x.salt-api.phase(x.water,x.salt,x.H).ice)));
   const r=api.run(c,edges,b);c=r.cells;const now=api.totals(c);
   for(const k of Object.keys(net)){net[k]+=r.net[k];gross[k]+=r.gross[k];const residual=now[k]-t0[k]-net[k];max[k]=Math.max(max[k],Math.abs(residual));assert(Math.abs(residual)<=1e-8+1e-9*Math.max(1,Math.abs(t0[k])+gross[k]),"cumulative "+k)}
   if((t+1)%1440===0)record((t+1)/1440);
  }
  return {speed,steps,temperatureBoundary:T,salinityBoundary:S,peakCFL,max,series,initial:t0,final:api.totals(c)};
 }
 const runs=[run(0,24,37,false),run(.2,24,37,false),run(-.2,4,32,false)];
 assert(j(runs[1])===j(run(.2,24,37,true)),"restore exact");
 assert(j(runs[0].series[0].cells)===j(runs[0].series.at(-1).cells),"zero flow");
 assert(runs[1].series[1].cells[0].T>runs[1].series[1].cells[2].T,"forward");
 assert(runs[2].series[1].cells[2].T<runs[2].series[1].cells[0].T,"reverse");
 let seed=123456;const maxUnit={waterKg:0,saltKg:0,enthalpyJ:0};
 const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 for(let i=0;i<10000;i++){
  const c=[cell("a",1000+rng()*1000,.02+rng()*.02,2+rng()*25),cell("b",1000+rng()*1000,.02+rng()*.02,2+rng()*25)];
  const e=[{from:"a",to:"b",massKg:rng()*100}];
  const original=old.run(c,e),candidate=api.run(c,e);
  assert(j(original.cells)===j(candidate.cells)&&j(original.receipts)===j(candidate.receipts)&&j(original.residual)===j(candidate.residual),"closed regression");
  const b=[{cell:"a",face:"west",massKg:80,temperatureC:10,salinityGKg:35},{cell:"a",face:"south",massKg:-30},{cell:"b",face:"east",massKg:-50}];
  const q=api.run(c,e,b);assert(j(q)===j(api.run(c,e,b.slice().reverse())),"order");
  for(const k of Object.keys(maxUnit))maxUnit[k]=Math.max(maxUnit[k],Math.abs(q.residual[k]));
 }
 const ice=cell("ice",1000,.035,0);const iw=200,temperature=-.054*1000*ice.salt/(ice.water-iw+ice.salt);ice.H=3990*(ice.water-iw+ice.salt)*temperature+iw*(2100*temperature-334000);
 const cold=api.run([ice],[],[{cell:"ice",face:"west",massKg:10,temperatureC:10,salinityGKg:35},{cell:"ice",face:"east",massKg:-10}]);assert(api.phase(cold.cells[0].water,cold.cells[0].salt,cold.cells[0].H).ice<200,"ice melting");
 return {scope:"synthetic channel, prescribed current, fixed boundary T/S, no actual observation, momentum, atmosphere, ice advection or native coupling",geometry:{area,depth,width,rho,dt},unitCases:10000,invalidCases:invalid.length,maxUnit,analytical:x,iceAfterKg:api.phase(cold.cells[0].water,cold.cells[0].salt,cold.cells[0].H).ice,restoreExact:true,runs};
}
import {readFileSync,writeFileSync} from 'node:fs';
const read=n=>readFileSync(new URL(n,import.meta.url),'utf8');
const source=read('./e-f06-advection.js'),ocean=read('./e-f06-ocean.js');
if(build(source)!==read('./e-f06-open-boundary.js'))throw Error('candidate mismatch');
const raw=JSON.stringify(audit(source,ocean),null,2);if(raw!==read('./e-f06-open-boundary-results.json'))throw Error('report mismatch');console.log('OPEN_BOUNDARY_PASS');
